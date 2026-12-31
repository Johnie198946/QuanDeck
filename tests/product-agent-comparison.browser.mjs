import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/product/comparison-browser';
await mkdir(output, { recursive: true });
await withIsolatedPage({ viewport: { width: 1440, height: 900 } }, async page=>{
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => {
    const source = () => import('/src/data/repository.ts').then(module => module.localDataSource);
    const alternatives = [
      { agentId: 'codex', title: '先试一场', summary: '用一场小型展览试行。', body: '收集观众反馈后再扩大规模。', sourceSessionId: 'test-a' },
      { agentId: 'claude', title: '先设计动线', summary: '先把导览路线画出来。', body: '安排演练，检查拥堵点。', sourceSessionId: 'test-b' },
    ];
    localStorage.setItem('quandeck.configured-agents.v1', JSON.stringify(alternatives.map(({ agentId }) => ({
      id: agentId, agentId, tool: agentId, scope: 'application', connectionId: 'test-' + agentId, projectPath: '/synthetic',
      capabilities: { dispatch: true },
    }))));
    window.comparisonRequests = [];
    window.quandeckDesktop = {
      platform: 'test',
      bootstrap: async entries => entries,
      getConnection: async () => ({ baseUrl: 'http://127.0.0.1:4175', token: '' }),
      onStorageError: () => () => {},
      onNavigate: () => () => {},
      onSnapshot: listener => {
        let cleanup;
        let mounted = true;
        void source().then(api => { if (mounted) cleanup = api.subscribe(listener); });
        return () => { mounted = false; cleanup?.(); };
      },
      command: async (name, args) => {
        const api = await source();
        if (typeof api[name] !== 'function') throw Error('Unexpected command ' + name);
        return api[name](...args);
      },
      compareTaskAgents: async input => {
        window.comparisonRequests.push(input);
        return { alternatives };
      },
    };
  });
  await page.goto(origin);
  await page.getByRole('navigation', { name: '主导航' }).waitFor();
  const target = await page.evaluate(async () => {
    const { localDataSource: api } = await import('/src/data/repository.ts');
    const projectId = (await api.createProject({ name: '展览排期', description: '规划展览现场', setup: {
      requestId: crypto.randomUUID(),
      tasks: [{ key: 'route', title: '安排展览', expected: '说明动线和时间', owner: 'unassigned', deps: [], lineIds: [], include: true, phase: '执行' }],
    } })).projectId;
    await api.registerAgent({ id: 'codex', name: 'Codex', short: 'C', color: '#527f9e' });
    await api.registerAgent({ id: 'claude', name: 'Claude Code', short: 'C', color: '#bd7856' });
    const snapshot = await api.load();
    const taskId = Object.values(snapshot.tasks).find(task => task.title === '安排展览').id;
    const task = snapshot.collaboration.tasks[taskId];
    const spec = snapshot.collaboration.specs.find(record => record.key === taskId && record.revision === task.specRevision);
    return { projectId, taskId, specId: spec.id, expectedSpecRevision: spec.revision };
  });
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '帮你管' }).click();
  await page.getByText('展览排期',{exact:true}).first().waitFor();
  const dispatch = () => page.evaluate(async target => {
    const { requestProductDispatch } = await import('/src/components/deck/ProductExecution.tsx');
    requestProductDispatch(target);
  }, target);
  await dispatch();
  const assignment=page.getByRole('dialog',{name:'分派任务'});
  const picker=assignment.getByLabel('选择执行 Agent',{exact:true});
  await picker.locator('option[value="codex"]').waitFor({state:'attached'});
  assert.equal(await picker.inputValue(),'@auto');
  await picker.selectOption('codex');
  const compareButton=assignment.getByRole('button',{name:'请多个 Agent 出方案'});
  await compareButton.click();
  await assignment.getByRole('button',{name:'返回分派任务'}).click();
  assert.equal(await picker.inputValue(),'codex');
  await assignment.getByRole('button',{name:'取消'}).click();
  assert.equal(await page.evaluate(() => window.comparisonRequests.length), 0);
  await dispatch();
  assert.equal(await picker.inputValue(),'@auto');
  await compareButton.click();
  const relay=assignment.locator('.qd-agent-relay');
  await relay.locator('.qf-pearl').waitFor();
  assert.ok(await relay.locator('input').evaluateAll(list=>list.length>1 && list.every(el=>getComputedStyle(el).opacity==='0')));
  await assignment.getByRole('checkbox',{name:/Codex/}).check();
  const routes=assignment.locator('.qd-relay-links g[data-active=true]');
  assert.equal(await routes.count(),1);
  await assignment.getByRole('checkbox',{name:/Claude/}).press('Space');
  assert.equal(await routes.count(),2);
  await assignment.getByRole('checkbox',{name:/Claude/}).press('Space');
  assert.equal(await routes.count(),1);
  const claude=assignment.getByRole('checkbox',{name:/Claude/});
  await claude.click();
  assert.ok(await claude.isChecked());
  assert.equal(await relay.locator('.qf-packet').count(),2);
  assert.equal(await relay.locator('[data-loop]').count(),0);
  assert.equal(await relay.locator('label[data-state=selected] .qf-lens').count(),2);
  assert.equal(await relay.locator('.qf-current').last().evaluate(el=>getComputedStyle(el).animationIterationCount),'1');
  // Sample the rendered dash. A long ease-out can still finish visually in a flash.
  const timing=await relay.evaluate(root=>{
    const pulse=root.querySelector('.qf-current');
    const flight=pulse.getAnimations().find(a=>a.animationName==='qf-flow');
    const lens=root.querySelector('label[data-state=selected] .qf-lens');
    const arrival=lens.getAnimations().find(a=>a.animationName==='qd-relay-arrive');
    const {duration}=flight.effect.getTiming();
    const {delay}=arrival.effect.getTiming();
    flight.pause();
    const positions=[.25,.5,.75].map(fraction=>{
      flight.currentTime=duration*fraction;
      return -parseFloat(getComputedStyle(pulse).strokeDashoffset);
    });
    flight.play();
    return {duration,delay,positions};
  });
  assert.ok(timing.duration>=1350 && timing.duration<=1800,JSON.stringify(timing));
  assert.ok(timing.delay>=timing.duration*.65 && timing.delay<timing.duration*.85);
  const [early,mid,late]=timing.positions;
  assert.ok(early>20 && early<40 && mid>40 && mid<65 && late>65 && late<90,JSON.stringify(timing));
  assert.equal(await routes.count(),2);
  assert.equal(await page.evaluate(()=>window.comparisonRequests.length),0);
  await assignment.screenshot({path:path.join(output,'agent-relay.png'),animations:'disabled'});
  await page.setViewportSize({width:604,height:777});
  await relay.screenshot({path:path.join(output,'agent-relay-604.png'),animations:'disabled'});
  const offsets=await relay.evaluate(el=>{
    const lenses=el.querySelectorAll('.qf-lens');
    return Array.from(el.querySelectorAll('.qf-rail'),(rail,i)=>{
      const end=rail.getPointAtLength(rail.getTotalLength()).matrixTransform(rail.getScreenCTM());
      const lens=lenses[i].getBoundingClientRect();
      return Math.hypot(end.x-lens.left-lens.width/2,end.y-lens.top-lens.height/2);
    });
  });
  assert.ok(offsets.length>1 && offsets.every(v=>v<2),JSON.stringify(offsets));
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await relay.locator('.qf-packet .qf-current').first().evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.equal(await relay.locator('label[data-state=selected] .qf-lens').first().evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.setViewportSize({width:310,height:650});
  await assignment.locator('.qd-relay-links').waitFor({state:'hidden'});
  assert.equal(await assignment.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
  assert.equal(await assignment.getByRole('checkbox',{checked:true}).count(),2);
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await assignment.getByRole('button',{name:'分别生成方案'}).click();
  const compare = page.getByRole('dialog', { name: '对比方案' });
  await compare.getByRole('heading', { name: '先试一场' }).waitFor();
  await compare.getByRole('heading', { name: '先设计动线' }).waitFor();
  await page.screenshot({ path: path.join(output, 'two-proposals.png'), animations: 'disabled' });
  const current = await page.evaluate(() => window.comparisonRequests[0]);
  assert.deepEqual(current, { ...target, itemId: undefined, agentIds: ['codex', 'claude'] });
  await compare.getByRole('button', { name: '合并方案' }).click();
  await compare.getByLabel('候选标题').fill('先画动线，再小范围试行');
  await compare.getByRole('button', { name: '提交候选成果' }).click();
  await page.getByText('已提交为候选成果，可以在成果页验收。', { exact: true }).waitFor();
  const saved = await page.evaluate(async taskId => {
    const { localDataSource: api } = await import('/src/data/repository.ts');
    const snap = await api.load();
    return { outputs: Object.values(snap.outputs).filter(output => output.taskId === taskId),
      receipts: snap.collaboration.artifacts.filter(artifact => artifact.key === taskId).flatMap(artifact => artifact.deliveryReceipts ?? []),
      status: snap.collaboration.tasks[taskId].status, runs: Object.keys(snap.collaboration.runs).length };
  }, target.taskId);
  assert.equal(saved.outputs.length, 1);
  assert.match(saved.outputs[0].body, /test-a.*test-b/s);
  assert.equal(saved.receipts[0]?.format, 'markdown');
  assert.equal(saved.status, 'in_review');
  assert.equal(saved.runs, 0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ twoMockProposals: true, confirmationBeforeSend: true, explicitMerge: true, candidateNeedsReview: true, noExecutionLaunched: true, errors }));
});
