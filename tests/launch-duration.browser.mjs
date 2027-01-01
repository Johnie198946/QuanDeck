// Run after pnpm build. Measure the packaged renderer, independently of the
// dev server's module transforms. All requests stay in the test context.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {origin, checkAssetSize, serveRenderer, serveWorkspace} from './fixtures/packaged-renderer.mjs';

async function checkIntro(page, scenario) {
  const {errors, assets} = await serveWorkspace(page, scenario);
  await page.goto(origin);
  const screen = page.locator('.qd-launch');
  const input = page.locator('.qh-start textarea');
  if (scenario === 'slow') {
    await page.waitForFunction(() => performance.now() >
      (performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? 0) + 4200);
    await screen.getByRole('status').filter({hasText:'正在打开工作台'}).waitFor();
    assert.equal(await input.count(), 0);
    await page.evaluate(() => window.finishLoad());
  } else if (scenario === 'error') {
    await screen.getByRole('alert').filter({hasText:'读取失败'}).waitFor({timeout:2000});
    await page.evaluate(() => { window.retry = true; });
    await screen.getByRole('button',{name:'重新连接'}).click();
  } else {
    await input.waitFor({state:'attached'});
    assert.ok(await input.evaluate(node => !!node.closest('[inert]')), 'the covered workbench cannot take focus');
    await screen.locator('.qd-signal-field').waitFor();
    if (scenario === 'skip') await page.keyboard.press('Escape');
    if (scenario === 'reduce') await page.emulateMedia({reducedMotion:'reduce'});
  }
  await screen.waitFor({state:'detached', timeout:scenario === 'cold' ? 5500 : 1500});
  const elapsed = await page.evaluate(() =>
    performance.now() - (performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? 0));
  if (scenario === 'cold') {
    assert.ok(elapsed >= 3000 && elapsed <= 5000, 'cold launch duration: ' + elapsed);
    await page.reload();
    await input.waitFor({state:'attached'});
    await screen.waitFor({state:'detached', timeout:1500});
  }
  await input.focus();
  assert.equal(await input.evaluate(node => node === document.activeElement),true);
  assert.ok(!page.workers().some(worker => worker.url().includes('launchField.worker')));
  assert.deepEqual([...assets].filter(file =>
    /^(RuntimeConsole|runtime|NotesPage|UnifiedNote|NoteEditor|ProjectInboxReview|ProjectSpace|SettingsDialog|WorkReports|SentenceMaker|journey-ink|AgentWelcome|ProductMonitor|ProjectCreatePage|TemporaryConversation|WorkArrangementDialog)-/.test(file)), []);
  await checkAssetSize(assets, 5);
  assert.deepEqual(errors,[]);
  console.log('Launch', scenario, Math.round(elapsed), 'ms since first paint');
}

for (const scenario of ['cold', 'slow', 'skip', 'reduce', 'error']) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'no-preference'},
    page => checkIntro(page, scenario));
}

// Esc can arrive while only the static artwork is showing. Hold each side of
// the entry point separately, then keep the desktop snapshot pending as well.
for (const chunk of ['index', 'bootstrap']) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'no-preference'}, async page => {
    const {errors} = await serveWorkspace(page, 'slow');
    const script = new RegExp('/assets/' + chunk + '-[^/]+\\.js$');
    const gate = Promise.withResolvers();
    await page.route(script, async route => { await gate.promise; await route.fallback(); });
    const screen = page.locator('.qd-launch');
    const input = page.locator('.qh-start textarea');
    try {
      await Promise.all([page.waitForRequest(script), page.goto(origin, {waitUntil:'commit'})]);
      await screen.waitFor();
      await page.keyboard.press('Escape');
    } finally {
      gate.resolve();
    }
    await screen.getByRole('status').filter({hasText:'正在打开工作台'}).waitFor();
    assert.equal(await input.count(), 0);
    await page.evaluate(() => window.finishLoad());
    await input.waitFor({state:'attached'});
    assert.equal(await input.evaluate(node => !!node.closest('[inert]')), false);
    await screen.waitFor({state:'detached', timeout:1500});
    await input.focus();
    assert.ok(await input.evaluate(node => node === document.activeElement));
    assert.deepEqual(errors, []);
    console.log('Early Escape before', chunk, 'skips the intro but still waits for the snapshot.');
  });
}

// CSS and JS requests fail independently. A retry has to restore both,
// without reloading the originating window or submitting its draft.
async function checkSettings(page, scenario) {
  const {errors} = await serveWorkspace(page, 'reduce');
  const slow = scenario === 'delay' || scenario === 'dismiss';
  let blocked = true, requests = 0, resume;
  const delayed = new Promise(resolve => { resume = resolve; });
  await page.route('**/SettingsDialog-*.' + (scenario === 'style' ? 'css' : 'js'), async route => {
    requests++;
    if (blocked && !slow) return route.abort();
    if (blocked) await delayed;
    await route.fallback();
  });
  await page.goto(origin);
  await page.locator('.qd-launch').waitFor({state:'detached'});
  const draft = page.locator('.qh-start textarea');
  await draft.fill('未提交的草稿');
  const trigger = page.getByRole('button',{name:'设置',exact:true});
  const open = async () => {
    await trigger.click();
    await page.locator('#qd-account-menu').getByRole('button',{name:'个人资料'}).click();
  };
  assert.equal(requests,0);
  await open();
  if (slow) {
    const loading = page.getByRole('dialog',{name:'正在打开我的设置'});
    const received = page.waitForResponse('**/SettingsDialog-*.js');
    try {
      await loading.waitFor();
      await page.keyboard.press('Escape');
      await loading.waitFor({state:'detached'});
      assert.ok(await trigger.evaluate(node => node === document.activeElement));
      if (scenario === 'delay') {
        await open();
        await loading.waitFor();
      }
    } finally {
      blocked = false;
      resume();
    }
    const response = await received;
    await response.finished();
    if (scenario === 'dismiss') {
      // The module can finish after the dialog was dismissed.
      await page.evaluate(async url => {
        await import(url);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, response.url());
      assert.equal(await page.locator('dialog[open]').count(),0);
      assert.ok(await trigger.evaluate(node => node === document.activeElement));
      await open();
    }
  } else {
    const retry = page.getByRole('button',{name:'重试',exact:true});
    await retry.waitFor();
    blocked = false;
    await retry.click();
  }
  const dialog = page.locator('dialog.qd-settings-dialog[open]');
  await dialog.waitFor();
  const width = await dialog.evaluate(node => getComputedStyle(node).width);
  if (slow) assert.equal(requests, 1, 'reopening should reuse the pending or completed import');
  else assert.ok(requests >= 2);
  await dialog.getByRole('button',{name:'关闭我的设置'}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await draft.inputValue(),'未提交的草稿');
  assert.ok(await trigger.evaluate(node => node === document.activeElement));
  assert.deepEqual(errors,[]);
  return width;
}

const sizes = [];
for (const scenario of ['delay','dismiss','script','style']) {
  sizes.push(await withIsolatedPage({viewport:{width:1280,height:800}, serviceWorkers:'block', reducedMotion:'reduce'},
    page => checkSettings(page, scenario)));
}
assert.equal(new Set(sizes).size,1,'settings recover their original layout on retry');
console.log('Deferred settings preserve focus, drafts and layout after cancellation or retry');

// A run window has no WorkdeckProvider. It may consult live recipients but
// must not read a project or transfer the conversation on selection alone.
async function prepareHandoff(page, status) {
  const {errors, assets} = await serveRenderer(page);
  await page.addInitScript(status => {
    const profiles = ['codex', 'claude', 'hermes'].map(tool => ({
      id:tool, tool, agentId:tool, displayName:tool, scope:'application', projectPath:'',
      connectionId:'fixture-' + tool, capabilities:{dispatch:true},
    }));
    window.operations = [];
    let connections = profiles.slice(0,2);
    window.disconnectRecipient = () => {
      connections = profiles.slice(0,1);
      window.dispatchEvent(new Event('quandeck:gateway-settings'));
    };
    window.quandeckDesktop = {
      platform:'darwin', bootstrap:async () => ({'quandeck.configured-agents.v1': JSON.stringify(profiles)}),
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:() => () => {}, onRunEvent:() => () => {},
      command:async name => { window.operations.push(name); throw Error('不应读取项目'); },
      controlRun:async (_, action) => { window.operations.push(action); },
      agentGateway:async path => {
        if (path !== '/v1/connections') window.operations.push(path);
        return {connections};
      },
      getRun:async runId => ({
        runId, projectId:'synthetic', taskId:'task', title:'核对清单', tool:'codex', agentId:'codex',
        status, purpose:'execution', controls:{canReply:true},
        events:[{id:'reply', at:'2026-01-02T08:00:00Z', message:{id:'m',role:'assistant',text:'请核对清单。'}}],
      }),
    };
  }, status);
  await page.goto(origin + '/?run=isolated');
  const composer = page.locator('#runtime-reply');
  await composer.fill('尚未发送的补充');
  const trigger = page.locator('.qd-runtime-message.is-agent .qd-chat-agent.is-author');
  await trigger.click();
  assert.equal(await page.getByRole('menuitemradio').count(),2);
  await page.getByRole('menuitemradio',{name:/claude/i}).click();
  const transfer = page.getByRole('button',{name:'转交并发送'});
  await transfer.waitFor();
  assert.ok(await transfer.isEnabled());
  assert.deepEqual(await page.evaluate(() => window.operations),[]);
  return {composer, transfer, errors, assets};
}

await withIsolatedPage({serviceWorkers:'block', reducedMotion:'reduce'}, async page => {
  const {composer, transfer, errors, assets} = await prepareHandoff(page, 'waiting_reply');
  await page.evaluate(() => window.disconnectRecipient());
  await page.getByText('连接已变化，请重新选择').waitFor();
  assert.ok(await transfer.isDisabled());
  await page.getByRole('button',{name:'取消转交'}).click();
  assert.equal(await composer.inputValue(),'尚未发送的补充');
  assert.deepEqual(await page.evaluate(() => window.operations),[]);
  assert.deepEqual([...assets].filter(file => /^(App|workbench|repository|journey-ink)-/.test(file)),[]);
  await checkAssetSize(assets, 3);
  assert.deepEqual(errors,[]);
  console.log('Standalone run blocks a disconnected recipient and preserves the unsent draft on cancellation');
});

await withIsolatedPage({serviceWorkers:'block', reducedMotion:'reduce'}, async page => {
  const {transfer, errors} = await prepareHandoff(page, 'paused');
  await page.evaluate(() => {
    const at='2026-01-02T08:00:00Z';
    const task={id:'task', title:'核对清单', owner:'agent', sessionIds:['original'], inputs:[], createdAt:at};
    const original={id:'original', agentId:'codex', taskId:task.id, status:'paused', origin:'dispatch',
      dispatchPhase:'acknowledged', lastActivity:at, rounds:[], subAgents:[],
      runtime:{projectId:'synthetic', taskId:task.id, purpose:'execution', runId:'isolated'}};
    const snapshot={
      version:1, project:{id:'synthetic', name:'核对材料'}, tasks:{task}, sessions:{original},
      agents:['codex','claude'].map(id=>({id, name:id})), journal:{blocks:[{kind:'task', taskId:task.id}]},
      plans:[], activity:[], orchestrations:{}, outputs:{}, ideaPlans:{},
    };
    window.quandeckDesktop.command = async (name,args) => {
      window.operations.push([name,...args]);
      if (name==='listProjects') return [structuredClone(snapshot)];
      if (name==='addTaskInput') {
        task.inputs.push({id:args[3], text:args[2], at});
      } else if (name==='handoffSession') {
        snapshot.sessions.next={...original, id:'next', agentId:args[1], lastActivity:'2026-01-02T08:01:00Z',
          status:'running', runtime:{...original.runtime, runId:'new-run', taskInputIds:task.inputs.map(input=>input.id)}};
        original.status='cancelled';
        original.runtime.handedOffTo='next';
        task.sessionIds.push('next');
      } else throw Error('意外命令 ' + name);
      snapshot.version++;
      return {ok:true};
    };
    window.quandeckDesktop.openRun = async id => { window.operations.push(['openRun',id]); };
  });
  await transfer.click();
  await page.waitForFunction(() => window.operations.some(([name])=>name==='openRun'), null, {timeout:5000});
  const calls = await page.evaluate(() => window.operations);
  const reads = calls.filter(([name])=>name==='listProjects');
  assert.ok(reads.length >= 2 && reads.every(([,id])=>id==='synthetic'));
  const writes = calls.filter(([name])=>name!=='listProjects');
  assert.deepEqual(writes.map(row=>row[0]),['addTaskInput','handoffSession','openRun']);
  assert.deepEqual(writes[0].slice(1,4),['synthetic','task','尚未发送的补充']);
  assert.match(writes[0][4],/^qps-send-/);
  assert.deepEqual(writes[1].slice(1,3),['original','claude']);
  assert.equal(writes[2][1],'new-run');
  assert.deepEqual(errors,[]);
  console.log('Confirmed handoff saves one input to the original task and opens the acknowledged successor');
});
