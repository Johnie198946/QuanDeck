import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/receipt-rework/ui';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
const openIssue = '尚未把补丁安装到本机客户端。';

async function createPage(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(9000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
  await seedNoteAgentSession(page, { received: true, ...options });
  await page.goto(url,{timeout:30000});
  await page.waitForFunction(() => !!window.inboxTest?.taskId);
  return page;
}

async function openReceipt(page) {
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '帮你记', exact: true }).click();
  await page.getByRole('button',{name:'旅行准备',exact:true}).click();
  if(page.viewportSize().width<=840)await page.getByRole('button',{name:'批注与对话',exact:true}).click();
  const work=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  if(!await work.isVisible())await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const row=work.locator('.qn-work-row[data-comment-kind=task]').first();
  if(await row.locator('.qn-work-open').getAttribute('aria-expanded')!=='true')await row.locator('.qn-work-open').click();
  const receipt=page.locator('dialog.qps-task-drawer[open]');
  if(!await receipt.isVisible())await row.getByRole('button',{name:/^查看任务(详情)?$/}).first().click();
  const processing=receipt.getByRole('tab',{name:'任务处理'});
  if(await processing.getAttribute('aria-selected')!=='true')await processing.click();
  await receipt.getByRole('tab',{name:'任务处理',selected:true}).waitFor();
  await receipt.locator('.qi-detail').waitFor();
  return receipt;
}

async function readReview(page) {
  return page.evaluate(async () => {
    const { base, projectId, taskId, other } = window.inboxTest;
    const ledger = (await base.getProjectSnapshot(projectId)).collaboration;
    const task = ledger.tasks[taskId];
    const submission = ledger.submissions.find(entry => entry.id === task.latestSubmissionId);
    const reviews = ledger.reviews.filter(review => review.key === task.key);
    return { status: task.status, accepted: task.acceptedArtifactId === submission.artifactId,
      verdicts: reviews.map(review => review.verdict), foreignTasks: Object.keys((await base.getProjectSnapshot(other)).tasks) };
  });
}

async function userAttention(page) {
  return page.evaluate(async () => {
    const {base,projectId,taskId}=window.inboxTest;
    const snapshot=await base.getProjectSnapshot(projectId);
    const notes=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes;
    const {selectProductAttention}=await import('/src/data/productAttention.ts');
    const {projectNoteActivity,unreadReceiptCount}=await import('/src/data/noteReceipts.ts');
    const {homeBoardCards}=await import('/src/data/projections/homeBoardData.ts');
    const {inboxRows}=await import('/src/data/projections/agentInboxData.ts');
    const projects=[snapshot], now=Date.now();
    const anchors=projectNoteActivity(projects,notes,now).receipts.get('route');
    const row=inboxRows(projects).find(item=>item.task.id===taskId);
    const card=homeBoardCards(projects,notes,new Map(),now).find(item=>item.taskId===taskId);
    if (!anchors || !row || !card) throw Error('Missing task on a tracked product surface');
    return {attention:selectProductAttention(projects,now).filter(item=>item.taskId===taskId).map(item=>item.kind),
      unread:unreadReceiptCount(anchors), inbox:row.group, board:card.state};
  });
}

function accept(receipt) {
  return receipt.locator('.qps-task-accept');
}

async function assertNoReviewForm(receipt) {
  assert.equal(await receipt.getByRole('checkbox').count(), 0);
  assert.equal(await receipt.getByRole('textbox', { name: '验收说明' }).count(), 0);
  assert.equal(await receipt.getByRole('button', { name: '确认通过' }).count(), 0);
}

try {
  const fullBody = '第一版建议在大阪换乘。\n\n## 行程与票价\n\n| 区间 | 时长 |\n| --- | --- |\n| 京都到大阪 | 30 分钟 |\n\n建议在第二站预留十五分钟换乘。';
  const page = await createPage({ resultBody: fullBody });
  const receipt = await openReceipt(page);
  const button = accept(receipt);
  await button.waitFor();
  assert(await button.isEnabled());
  assert(await receipt.getByRole('form', { name: '回复成果' }).isHidden());
  await receipt.getByRole('tab',{name:'任务成果'}).click();
  await receipt.getByRole('cell', { name:'30 分钟' }).waitFor();
  const tail = receipt.getByText('建议在第二站预留十五分钟换乘。', { exact:true });
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const header=receipt.locator('.qps-task-drawer-head');
    await header.getByText('待验收',{exact:true}).waitFor();
    const [area,primary,bodyEnd]=await Promise.all([header,button,tail].map(el=>el.boundingBox()));
    assert(bodyEnd.y>primary.y && primary.y+primary.height<=area.y+area.height+1,'Review stays in the fixed header above the full result.');
    assert(!await receipt.evaluate(el=>el.scrollWidth>el.clientWidth+1),'Receipt overflow at '+width);
    assert.equal(await receipt.getByRole('button',{name:'验收',exact:true}).count(),1);
    assert.equal(await receipt.getByText(/^(打开这版成果|引用这版发新任务|让 Agent 补齐)$/u).count(),0);
    await receipt.screenshot({ path: path.join(output, width === 1440 ? 'receipt-ready.png' : 'receipt-narrow.png') });
  }
  await assertNoReviewForm(receipt);
  await page.evaluate(() => {
    const host = window.quandeckDesktop;
    const command = host.command;
    window.reviewWrites = 0;
    host.command = async (name, args) => {
      if (name === 'collaborate' && args[0]?.type === 'review') {
        window.reviewWrites++;
        await new Promise(resolve => { window.releaseReview = resolve; });
      }
      return command(name, args);
    };
  });
  const originalButton = await button.elementHandle();
  await button.click();
  await page.waitForFunction(() => window.reviewWrites === 1);
  await originalButton.evaluate(node => node.click());
  assert.equal(await page.evaluate(() => window.reviewWrites), 1);
  await page.evaluate(() => window.releaseReview());
  await receipt.getByText(/已验收/).first().waitFor();
  assert.ok(await button.isDisabled());
  await assertNoReviewForm(receipt);
  const expected = { status: 'done', accepted: true, verdicts: ['accepted'], foreignTasks: [] };
  assert.deepEqual(await readReview(page), expected);
  await receipt.screenshot({ path: path.join(output, 'receipt-accepted.png') });
  await page.reload();
  const reopened = await openReceipt(page);
  await reopened.getByText(/已验收/).first().waitFor();
  assert.ok(await accept(reopened).isDisabled());
  assert.deepEqual(await readReview(page), expected);
  await reopened.getByText('v1 · 已验收',{exact:true}).waitFor();
  await reopened.getByRole('tab',{name:'任务成果'}).click();
  await reopened.getByText(/京都到大阪/).first().waitFor();
  assert.ok(await accept(reopened).isDisabled());
  await reopened.getByRole('tab',{name:'进展记录'}).click();
  assert.equal(await reopened.getByRole('button',{name:/通过|补证|补齐/}).count(),0);
  await page.close();

  const blocked = await createPage({ taskTitle: '在甘特图显示首次执行时间', resultBody: '甘特图预览已显示首次执行时间。' });
  await blocked.evaluate(async reason => {
    const started=await window.inboxTest.api.syncRuntime();
    if (!started.ok) throw Error(started.message);
    const { base, projectId, taskId } = window.inboxTest;
    base.mutateRuntimeProject(projectId, snapshot => {
      const ledger = snapshot.collaboration;
      const submission = ledger.submissions.find(entry => entry.id === ledger.tasks[taskId].latestSubmissionId);
      submission.unresolved = [reason];
      ledger.artifacts.find(record => record.id === submission.artifactId).title = '在甘特图显示首次执行时间';
      snapshot.project.name = '日程改进';
    });
  }, openIssue);
  // No note, receipt, or task-management view is open when the repair starts.
  await blocked.waitForFunction(() => window.inboxTest.runs.length === 2);
  const automatic=await userAttention(blocked);
  assert.deepEqual(automatic.attention, []);
  assert.equal(automatic.unread, 0, 'An unread returned delivery does not create a note badge');
  assert.notEqual(automatic.inbox, 'attention');
  assert.notEqual(automatic.board, 'review');
  const blockedReceipt = await openReceipt(blocked);
  assert.ok(await accept(blockedReceipt).isDisabled());
  assert.equal(await blockedReceipt.getByRole('button',{name:/让 Agent 补齐|退回补齐/}).count(),0);
  assert.equal(await blockedReceipt.getByText(/^v\d+ 已退回/).count(),0);
  await assertNoReviewForm(blockedReceipt);
  await blockedReceipt.screenshot({ path: path.join(output, 'receipt-blocked.png') });
  await blockedReceipt.getByRole('tab',{name:'进展记录'}).click();
  assert.ok(await accept(blockedReceipt).isDisabled());
  await blockedReceipt.getByRole('tab',{name:'任务处理'}).click();
  await blockedReceipt.locator('.qi-detail').waitFor();
  await blocked.evaluate(()=>window.inboxTest.api.syncReviewDependencies());
  assert.equal(await blocked.evaluate(()=>window.inboxTest.runs.length),2);
  const revision = await blocked.evaluate(() => {
    const { projectId, taskId, runs } = window.inboxTest;
    const [original, next] = runs;
    return { originalTask: next.projectId === projectId && next.taskId === taskId,
      originalSession: next.resumeFromRunId === original.runId && next.sessionId === original.sessionId,
      prompt: next.prompt };
  });
  assert(revision.originalTask && revision.originalSession);
  assert(revision.prompt.includes(openIssue));
  assert.deepEqual((await readReview(blocked)).verdicts, ['needs_changes']);
  await blocked.evaluate(()=>window.inboxTest.finish(window.inboxTest.runs[1],'v2','甘特图已安装到客户端。操作验证通过，当前任务的首次执行时间已显示。'));
  const repaired=await userAttention(blocked);
  assert(repaired.attention.includes('review'), JSON.stringify(repaired));
  assert(repaired.unread>0);
  assert.equal(repaired.board, 'review');
  await blocked.close();

  const returned = await createPage({ returnedNote: '请补充第二条路线的票价。' });
  const oldReceipt = await openReceipt(returned);
  // This older review was persisted before its revision could be sent.
  await oldReceipt.getByText('修改意见待发送，内容已保存。重试时会发到原会话。',{exact:true}).waitFor();
  await oldReceipt.getByText('v1 · 尚未收到新版',{exact:true}).waitFor();
  assert.ok(await oldReceipt.getByRole('button',{name:'重试发送',exact:true}).isEnabled());
  assert.equal(await oldReceipt.getByText(/成果已退回/).count(),0);
  assert.equal(await oldReceipt.getByText(/v\d+ 已退回，收到新版后可验收/).count(), 0);
  assert.ok(await accept(oldReceipt).isDisabled());
  await assertNoReviewForm(oldReceipt);
  const end = oldReceipt.getByRole('button',{name:'结束任务',exact:true});
  await end.click();
  await oldReceipt.getByRole('button',{name:'取消',exact:true}).click();
  await oldReceipt.getByRole('tab',{name:'进展记录'}).click();
  assert.ok(await accept(oldReceipt).isDisabled());
  const oldReview = await readReview(returned);
  assert.equal(oldReview.accepted, false);
  assert.deepEqual(oldReview.verdicts, ['needs_changes']);
  await returned.close();

  const long = await createPage({resultBody:Array.from({length:35},(_,i)=>'行程第 '+(i+1)+' 段。步行至下一站。').join('\n\n')});
  await long.setViewportSize({width:375,height:700});
  const longReceipt=await openReceipt(long);
  await longReceipt.getByRole('tab',{name:'任务成果'}).click();
  const visibleAction=await accept(longReceipt).boundingBox();
  const lastParagraph=await longReceipt.getByText('行程第 35 段。步行至下一站。',{exact:true}).boundingBox();
  assert(lastParagraph.y>700, 'The result crosses the fold.');
  assert(visibleAction.y>=0 && visibleAction.y+visibleAction.height<=700,'The primary action is available without scrolling.');
  await longReceipt.screenshot({path:path.join(output,'receipt-long-narrow.png')});
  await long.close();

  const retry = await createPage();
  const retryReceipt = await openReceipt(retry);
  await retry.evaluate(() => {
    const host = window.quandeckDesktop;
    const command = host.command;
    host.command = async (name, args) => {
      if (name === 'collaborate' && args[0]?.type === 'review') {
        host.command = command;
        return { ok: false, message: '写入暂时失败，请重试。' };
      }
      return command(name, args);
    };
  });
  await accept(retryReceipt).click();
  await retryReceipt.getByRole('status').filter({ hasText: '写入暂时失败，请重试。' }).waitFor();
  assert.deepEqual((await readReview(retry)).verdicts, []);
  await accept(retryReceipt).click();
  await retryReceipt.getByText(/已验收/).first().waitFor();
  assert.deepEqual(await readReview(retry), expected);
  await retry.close();

  // Corrupt evidence is exercised using a real byte reader in criterion-evidence.browser.mjs.
  assert.deepEqual(errors, []);
  console.log('PASS: one-click receipt review, reload persistence, repeated-click suppression, incomplete delivery rework in the same Agent session, historical result protection and retry after a failed save.');
} finally {
  await browser.close();
}
