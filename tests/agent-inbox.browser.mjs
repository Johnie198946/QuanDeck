import assert from 'node:assert/strict';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4727';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/simple-inbox';
await mkdir(output, { recursive: true });
await withBrowser(async newPage=>{
const page = await newPage({ viewport: { width: 1280, height: 850 } });
page.setDefaultTimeout(7500);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const quote = '比较京都到和歌山的路线。';
const aiTitle = '对比京都至和歌山路线';
const first = '第一版建议在大阪换乘。';
const revised = '第二版建议九点从京都站出发。';
const transfer = '在大阪站换乘，可少走一段路。';

  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await seedNoteAgentSession(page, {aiTitle});
  await page.goto(origin);
  const navigate = name => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name, exact: true }).click();
  await navigate('帮你管');
  const projects = page.getByRole('main', { name: '项目管理', exact: true });
  await projects.getByRole('button',{name:'打开项目：旅行计划'}).waitFor();
  assert.equal(await projects.getByRole('button',{name:new RegExp(aiTitle)}).count(),0);
  await navigate('帮你记');
  const editor = page.getByRole('textbox', { name: '笔记正文' });
  if (!await editor.isVisible()) await page.getByRole('button',{name:'旅行准备',exact:true}).first().click();
  await editor.getByText(quote, { exact: false }).waitFor();
  const points = await editor.evaluate((root, text) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, start = node.textContent.indexOf(text);
      if (start < 0) continue;
      return [start, start + text.length - 1].map((i, k) => {
        const range = new Range();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        return { x: k ? rect.right - 1 : rect.left + 1, y: rect.top + rect.height / 2 };
      });
    }
    throw Error('测试原文不存在');
  }, quote);
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  await page.mouse.move(points[1].x, points[1].y, { steps: 12 });
  await page.mouse.up();
  await page.getByRole('button', { name: '发送选段到项目' }).click();
  const send = page.getByRole('dialog', { name: '发送到项目' });
  await send.getByLabel('交给谁',{exact:true}).selectOption('codex');
  const submit = send.getByRole('button', { name: '发给 Codex', exact: true });
  await submit.waitFor();
  await page.screenshot({ path: path.join(output, 'send.png') });
  await submit.click();
  await send.waitFor({ state: 'hidden' });
  const taskId = await page.evaluate(async ({aiTitle, quote}) => {
    const { runs, projectId, base } = window.inboxTest;
    const tasks = Object.values((await base.getProjectSnapshot(projectId)).tasks);
    if (runs.length !== 1 || tasks.length !== 1 || tasks[0].id !== runs[0].taskId) throw Error('未收到唯一的执行');
    if (tasks[0].title !== aiTitle || runs[0].title !== aiTitle || !runs[0].prompt.includes(quote))
      throw Error('标题须在创建时保存，并带着完整选段派发原任务');
    if (Object.values((await base.getProjectSnapshot(projectId)).intelligence.jobs).filter(job => job.kind === 'title').length !== 1)
      throw Error('一次发送只能创建一个命名请求');
    return tasks[0].id;
  }, {aiTitle, quote});
  const inbox = page.getByRole('region',{name:'任务管理',exact:true});
  const task = inbox.getByRole('button',{name:new RegExp('^查看任务 .*'+aiTitle)}).first();
  const drawer = page.locator('dialog.qps-task-drawer:modal');
  const detail = drawer.locator('section.qi-detail');
  async function openDetails(){
    await navigate('首页');
    await task.click();
    await drawer.getByRole('tab',{name:'任务处理'}).click();
    await detail.waitFor({state:'attached'});
  }
  const closeDetails=()=>drawer.getByRole('button',{name:'关闭任务面板'}).click();
  await openDetails();
  await page.screenshot({path:path.join(output,'created-title.png')});
  // Paused runs without a failure message or result used to offer only "结束任务".
  const ownerSessionId = await page.evaluate(async () => {
    const {api,base,projectId,runs} = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    const session = Object.values(snapshot.sessions).find(s => s.runtime?.runId === runs[0].runId);
    const stopped = await api.controlSession(session.id,'stop');
    if (!stopped.ok) throw Error(stopped.message);
    window.resumeCalls = [];
    window.inboxTest.beforeControl = async (id, action) => {
      if (action !== 'resume') return;
      window.resumeCalls.push(id);
      if (window.resumeCalls.length === 1) throw Error('测试连接暂不可用');
      await new Promise(resolve => {window.releaseResume = resolve;});
    };
    return session.id;
  });
  const resume = detail.getByRole('button',{name:'继续执行',exact:true});
  await resume.waitFor();
  const resumeColors = await resume.evaluate(button => [getComputedStyle(button).color,getComputedStyle(button).backgroundColor]);
  assert.notEqual(resumeColors[0],resumeColors[1]);
  assert(!['rgba(0, 0, 0, 0)','transparent'].includes(resumeColors[1]),'resume should have a visible primary background');
  const eligibility = await page.evaluate(async id => {
    const {inboxRows,inboxPausedExecution} = await import('/src/data/projections/agentInboxData.ts');
    const {base,projectId} = window.inboxTest;
    const row = inboxRows([await base.getProjectSnapshot(projectId)]).find(row=>row.session?.id===id);
    const state = change => {
      const copy = structuredClone(row);
      change(copy);
      return inboxPausedExecution(copy)?.available ?? null;
    };
    return {
      paused:state(()=>{}),
      legacy:state(row=>{row.session.runtime.protocol='legacy-rc2';}),
      noSource:state(row=>{delete row.session.source;}),
      ended:state(row=>{row.task.manualClosure={note:'结束',at:new Date().toISOString()};}),
      permission:state(row=>{row.session.runtime.requests={perm:{id:'perm',kind:'permission'}};}),
      accepted:state(row=>{row.snapshot.collaboration.tasks[row.task.id].status='done';}),
      transferred:state(row=>{row.session.linkedAsHistory=true;}),
    };
  },ownerSessionId);
  assert.deepEqual(eligibility,{paused:true,legacy:false,noSource:false,ended:null,permission:null,accepted:null,transferred:null});
  await page.screenshot({path:path.join(output,'paused-resume.png')});
  await resume.click();
  await detail.getByRole('status').getByText('测试连接暂不可用',{exact:true}).waitFor();
  await resume.evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>typeof window.releaseResume==='function');
  assert(await detail.getByRole('button',{name:'正在恢复…'}).isDisabled());
  await page.evaluate(()=>window.releaseResume());
  await detail.getByText('已将继续执行的请求发给原会话。',{exact:true}).waitFor();
  await drawer.locator('.qps-task-status').filter({hasText:/执行中|进行中/}).waitFor();
  const restored = await page.evaluate(async () => {
    const {base,projectId,runs} = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    return {controls:window.resumeCalls, localSessions:Object.keys(snapshot.sessions), nativeSessions:runs.map(run=>run.sessionId)};
  });
  assert.deepEqual(restored,{controls:['run0','run0'],localSessions:[ownerSessionId],nativeSessions:['session0']});

  async function finish(index, id, text) {
    await page.evaluate(async ({ index, id, text }) => {
      const { runs, finish } = window.inboxTest;
      await finish(runs[index], id, text);
    }, { index, id, text });
  }
  // A legacy partial return contains usable work but no question for the user.
  const partialReply = '已完成换乘路线补丁。校验受阻，尚未完成时刻表验证。';
  await finish(0, 'partial-v1', partialReply);
  await page.evaluate(async sessionId => {
    const {base,projectId} = window.inboxTest;
    base.mutateRuntimeProject(projectId, snapshot => {
      snapshot.sessions[sessionId].runtime.submissionIssue.code = 'RESULT_REQUIRED';
    });
    window.partialControls = [];
    window.inboxTest.beforeControl = (id, action, payload) => {
      window.partialControls.push([id,action,payload?.prompt]);
    };
  }, ownerSessionId);
  await detail.getByText(partialReply,{exact:false}).first().waitFor();
  await closeDetails();
  await openDetails();
  await detail.getByRole('button',{name:'继续原任务'}).waitFor();
  assert.equal(await detail.getByRole('textbox').count(),0);
  assert.equal(await drawer.locator('.qps-task-accept:enabled').count(),0);
  await detail.getByRole('button',{name:'继续原任务'}).evaluate(button=>{button.click();button.click();});
  await drawer.locator('.qps-task-status').filter({hasText:/执行中|进行中/}).waitFor();
  const continuation = await page.evaluate(()=>({calls:window.partialControls, runs:window.inboxTest.runs.length}));
  assert.equal(continuation.runs,1);
  assert.deepEqual(continuation.calls.map(call=>call.slice(0,2)),[['run0','reply']]);
  assert.match(continuation.calls[0][2],/上轮|部分/);
  console.log('passed legacy partial return → same-session continuation without a duplicate dispatch or a user reply');

  const imageName = '换乘路线示意';
  const picturePath = 'https://media.example.invalid/fixture/transfer-map.svg';
  await page.route(picturePath, route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="360" height="180" fill="#eaf3f0"/><path d="M30 145L120 75L230 75L330 35" fill="none" stroke="#30655a" stroke-width="6"/></svg>',
  }));
  await finish(0, 'v1', [first, transfer, '![' + imageName + '](' + picturePath + ')'].join('\n\n'));
  await drawer.getByRole('tab',{name:'任务处理'}).click();
  await detail.getByText(first, { exact: true }).filter({visible:true}).first().waitFor();
  await drawer.getByRole('button',{name:'验收',exact:true}).waitFor();
  const full = detail.getByRole('button',{name:'查看完整成果'});
  const propose = detail.getByText('提修改意见', { exact: true });
  await propose.waitFor();
  assert.equal(await detail.getByText(transfer, { exact: true }).isVisible(), false);
  assert.equal(await detail.getByRole('form', { name: '回复成果' }).isVisible(), false);
  await page.screenshot({ path: path.join(output, 'received.png') });
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({width, height: 850});
    assert(await detail.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Task detail overflows at ' + width);
    assert((await propose.boundingBox()).y < 850, 'Feedback action below the first screen at ' + width);
    if (width === 320) await page.screenshot({path: path.join(output, 'received-mobile.png')});
  }
  await full.focus();
  await page.keyboard.press('Enter');
  const document=page.locator('dialog:modal').last();
  await document.getByText(transfer,{exact:true}).first().waitFor();
  // Review mode intentionally renders the alt text. The original result in the note displays its illustration.
  await document.getByText(imageName,{exact:true}).waitFor();
  assert.equal(await document.getByRole('img',{name:imageName}).count(),0);
  await page.keyboard.press('Escape');
  await full.waitFor();
  await page.setViewportSize({width:1280, height:850});

  await closeDetails();
  await navigate('帮你记');
  if (!await editor.isVisible()) await page.getByRole('button',{name:'旅行准备',exact:true}).first().click();
  async function openReceipts(count){
    await page.locator('.qds-header').getByRole('button',{name:'更多',exact:true}).click();
    const trigger=page.locator('.qr-reply-trigger');
    await trigger.and(page.getByRole('button',{name:new RegExp('共'+count+'条')})).click();
    const popover=page.locator('.qr-reply-inbox');
    if(count===2)await popover.locator('button[data-new="true"]').first().waitFor();
    await popover.getByRole('button',{name:/全部记录/}).click();
  }
  await openReceipts(1);
  const receipt=page.locator('.qr-message-list');
  const records=receipt.locator('li[data-kind="成果"]');
  const latest=records.first().locator('.qnr-record-head');
  if(await latest.getAttribute('aria-expanded')!=='true')await latest.click();
  await receipt.getByText(first, { exact: true }).waitFor();
  const illustration = receipt.getByRole('img', {name: imageName});
  await illustration.waitFor();
  await illustration.evaluate(img => img.decode());
  assert.equal(await illustration.evaluate(img => img.naturalWidth), 360);
  const reply = receipt.getByRole('form', { name: '回复成果' });
  assert(await reply.isHidden());
  await receipt.getByText('提修改意见', { exact: true }).click();
  const feedback = '请补充京都站的出发时间。';
  await reply.getByRole('textbox').fill(feedback);
  await reply.getByRole('button', { name: '继续修改' }).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 2);
  const next = await page.evaluate(() => {
    const { runs } = window.inboxTest;
    return { taskId: runs[1].taskId, projectId: runs[1].projectId, originalProject: runs[0].projectId,
      agentId: runs[1].agentId, prompt: runs[1].prompt };
  });
  assert.equal(next.taskId, taskId);
  assert.equal(next.projectId, next.originalProject);
  assert.equal(next.agentId, 'codex');
  assert.ok(next.prompt.includes(feedback) && next.prompt.includes(first));
  await finish(1, 'v2', revised);
  // An open receipt keeps the version being read. Reopen to include the new delivery.
  await receipt.getByText(first,{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await receipt.waitFor({state:'hidden'});
  await openReceipts(2);
  const updated=records.filter({hasText:'v2'}).locator('.qnr-record-head');
  if(await updated.getAttribute('aria-expanded')!=='true')await updated.click();
  await receipt.getByText(revised, { exact: true }).waitFor();
  // A historical receipt displays its own version even when a newer reply exists.
  let originalReceipt;
  for (const record of await records.all()) {
    const head = record.locator('.qnr-record-head');
    if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
    if (await record.getByText(first, { exact: true }).isVisible()) { originalReceipt = record; break; }
  }
  assert.ok(originalReceipt, 'the original returned version remains available at the note');
  assert.equal(await originalReceipt.getByRole('button', { name: '验收通过' }).count(), 0);
  assert.equal(await originalReceipt.getByRole('button', { name: '打开这版成果' }).count(), 0);
  await originalReceipt.locator('.qnr-content').getByText(transfer, {exact:true}).waitFor();
  assert.equal(await originalReceipt.getByText(revised, {exact:true}).count(), 0);
  await page.keyboard.press('Escape');
  await openDetails();
  await detail.getByText(revised, { exact: true }).filter({visible:true}).first().waitFor();
  // Reading a result from another project must keep the reply on the originating task.
  const unrelated = await page.evaluate(async () => {
    const result = await window.inboxTest.api.createProject({ name: '另一项计划' });
    if (!result.ok) throw Error(result.message);
    return result.projectId;
  });
  await closeDetails();
  await navigate('帮你记');
  await openDetails();
  await propose.click();
  const deskReply = detail.getByRole('form', { name: '回复成果' });
  await deskReply.getByRole('textbox').fill('请再补充预计车程。');
  await deskReply.getByRole('button', { name: '继续修改' }).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 3);
  const third = await page.evaluate(async foreign => {
    const { runs, base } = window.inboxTest;
    return {
      owners: runs.map(r => [r.taskId, r.projectId, r.agentId]),
      nativeSessionIds:runs.map(run=>run.sessionId),
      predecessors:runs.slice(1).map(run=>run.resumeFromRunId),
      prompt: runs.at(-1).prompt,
      otherTasks: Object.keys((await base.getProjectSnapshot(foreign)).tasks),
    };
  }, unrelated);
  assert.deepEqual(third.owners, Array(3).fill([taskId, next.originalProject, 'codex']));
  assert.deepEqual(third.otherTasks, []);
  assert.deepEqual(third.nativeSessionIds,['session0','session0','session0']);
  assert.deepEqual(third.predecessors,['run0','run1']);
  assert.ok(third.prompt.includes('请再补充预计车程。') && third.prompt.includes(revised));
  await finish(2, 'v3', '第三版补齐车程。');
  const confirm = drawer.getByRole('button', { name: '验收',exact:true });
  const versions=detail.getByRole('combobox',{name:'选择成果记录'});
  const thirdVersion=versions.locator('option').filter({hasText:/^v3 · 待验收/});
  await thirdVersion.waitFor({state:'attached'});
  assert.match(await versions.locator('option:checked').textContent(),/^v2/);
  assert(await confirm.isDisabled());
  await versions.selectOption(await thirdVersion.getAttribute('value'));
  await detail.getByText('第三版补齐车程。',{exact:true}).filter({visible:true}).first().waitFor();
  await confirm.waitFor();
  assert.equal(await detail.getByRole('checkbox').count(), 0);
  assert(await confirm.isEnabled());
  await confirm.click();
  await drawer.getByText(/v3\s*[·・]?\s*已验收/).filter({visible:true}).first().waitFor();
  const accepted = await page.evaluate(async () => {
    const { base, projectId } = window.inboxTest;
    const ledger = (await base.getProjectSnapshot(projectId)).collaboration;
    return ledger.tasks[ledger.artifacts.at(-1).key].acceptedArtifactId === ledger.artifacts.at(-1).id;
  });
  assert.equal(accepted, true);
  assert.deepEqual(errors, []);
  console.log('PASS: paused task → resume original session, failure and repeat click → results, review and feedback in both views on the original task.');
});
