import {openWorkspace} from './fixtures/workspace-ready.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/dispatch-home-actions/home';
await mkdir(output, { recursive: true });
await withIsolatedPage({viewport:{width:1280,height:850}},async page=>{
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const feedback = '请补充京都站的出发时间。';
  await seedNoteAgentSession(page, { received: true, returnedNote: feedback, taskTitle: '源代码：/local/.worktrees/quandeck-travel' });
  await openWorkspace(page,origin);
  const board = page.getByRole('region', { name: '任务管理', exact: true });
  const tile = board.getByRole('button', { name: /^查看任务 / });
  await tile.locator('em').filter({hasText:'受阻'}).waitFor({timeout:45000});
  const schedule=page.getByRole('region',{name:'日程',exact:true});
  const title='比较京都到和歌山的路线。';
  await schedule.getByRole('button',{name:'查看日程 '+title,exact:true}).waitFor();
  const progress=schedule.getByRole('region',{name:'当天项目进展'});
  await progress.getByRole('button',{name:'查看当天项目进展'}).click();
  await progress.getByText(/比较京都到和歌山的路线/).first().waitFor();
  await progress.getByRole('button',{name:'查看当天项目进展'}).click();
  assert.doesNotMatch(await schedule.innerText(),/源代码|\.worktrees/);
  await tile.click();
  const dialog = page.getByRole('dialog');
  const detail = dialog;
  await detail.getByRole('tab',{name:'目标与验收',selected:true}).waitFor();
  await detail.getByText(feedback,{exact:true}).first().waitFor();
  const goal=detail.getByRole('region',{name:'任务目标',exact:true});
  await goal.getByText('比较京都到和歌山的路线。',{exact:true}).waitFor();
  assert.doesNotMatch(await goal.innerText(),/send-[a-f0-9]{64}/);
  const retryLink=detail.getByRole('button',{name:'前往重试发送',exact:true});
  await retryLink.waitFor();
  await page.screenshot({path:path.join(output,'home-goal.png'),animations:'disabled'});
  await detail.getByRole('tab',{name:'任务成果',exact:true}).click();
  await detail.getByText('第一版建议在大阪换乘。', { exact: true }).first().waitFor();
  assert.doesNotMatch(await dialog.locator('h2').first().innerText(), /源代码|\.worktrees/);

  await detail.getByRole('tab',{name:'目标与验收',exact:true}).click();
  await retryLink.press('Enter');
  await detail.getByRole('tab',{name:'任务处理',selected:true}).waitFor();
  await detail.getByRole('button',{name:'重试发送',exact:true}).waitFor();
  assert.doesNotMatch(await detail.innerText(),/等修好后重新提交/);
  assert.equal(await page.evaluate(() => window.inboxTest.runs.length),1);
  await page.screenshot({path:path.join(output,'home-retry.png'),animations:'disabled'});
  const reply = detail.getByRole('form', { name: '回复成果' });
  await reply.getByRole('textbox').waitFor();
  assert.equal(await reply.getByRole('textbox').inputValue(),feedback);
  assert.equal((await dialog.locator('.qps-task-status').first().innerText()).trim(),'受阻');
  assert.match(await reply.innerText(), /修改意见待发送/);
  await page.evaluate(() => {
    const invoke = window.quandeckDesktop.command;
    const fixture = window.inboxTest;
    fixture.sentOpinions = [];
    window.quandeckDesktop.command = async (command, args) => {
      if (command === 'replyToResult') {
        fixture.sentOpinions.push(args[0]);
        if (fixture.sentOpinions.length === 1) return new Promise(resolve => {
          fixture.rejectReply = () => resolve({ok:false,message:'原会话暂不可用，请重试。'});
        });
      }
      return invoke(command,args);
    };
  });
  const retry = reply.getByRole('button',{name:'重试发送'});
  await retry.click();
  await reply.getByRole('button',{name:'正在发送…'}).waitFor();
  assert.equal(await reply.getByRole('button',{name:'正在发送…'}).isDisabled(),true);
  await reply.getByRole('textbox').press('Control+Enter');
  await page.evaluate(() => window.inboxTest.rejectReply());
  await reply.getByRole('alert').filter({hasText:'原会话暂不可用'}).waitFor();
  assert.equal(await reply.getByRole('textbox').inputValue(),feedback);
  assert.equal(await page.evaluate(() => window.inboxTest.runs.length), 1);
  await retry.click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 2);
  assert.deepEqual(await page.evaluate(() => window.inboxTest.sentOpinions.map(input => input.messageId)),
    ['fixture-persisted-opinion','fixture-persisted-opinion']);
  await page.getByText('修改意见已送达 Codex 的原会话',{exact:true}).first().waitFor();
  await dialog.getByRole('button',{name:'关闭任务面板'}).click();
  await tile.click();
  await detail.getByRole('tab',{name:'任务处理',exact:true}).click();
  await detail.getByText('修改意见已送达 Codex 的原会话',{exact:true}).waitFor();
  const permissionText = '允许读取测试时刻表？';
  await page.evaluate(async prompt => {
    const { base, api, projectId, runs, emit } = window.inboxTest;
    // Model the Electron control bridge while leaving request validation and persistence to the runtime.
    window.quandeckDesktop.controlRun = async (runId, action, payload) => {
      const snapshot = await base.getProjectSnapshot(projectId);
      const session = Object.values(snapshot.sessions).find(item => item.runtime?.runId === runId);
      return api.controlSession(session.id, action, payload);
    };
    emit(runs[1], { status: 'waiting_permission', request: { id: 'read-test-timetable', kind: 'permission', prompt } });
    await api.flushRuntime();
  }, permissionText);
  await dialog.locator('.qps-task-status').filter({hasText:'待确认'}).first().waitFor();
  await detail.getByRole('button',{name:'前往权限设置'}).click();
  const settings=page.getByRole('dialog',{name:'我的设置'});
  const permission = settings.getByRole('region', { name: '操作授权' });
  await permission.getByText(permissionText, { exact: true }).waitFor();
  await permission.getByRole('button', { name: /^允许本次/ }).click();
  await permission.getByText(permissionText,{exact:true}).waitFor({state:'hidden'});
  await settings.getByRole('button',{name:'关闭我的设置'}).click();
  if(!await detail.getByRole('tab',{name:'任务处理'}).isVisible()){
    await tile.click();
    await detail.getByRole('tab',{name:'任务处理'}).click();
  }
  await page.waitForFunction(async () => {
    const { base, projectId, runs } = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    const session = Object.values(snapshot.sessions).find(item => item.runtime?.runId === runs[1].runId);
    return !session.runtime.requests?.['read-test-timetable'] && !session.runtime.request && runs.length === 2;
  });

  const reason = '请补充从京都出发的时间。';
  await page.evaluate(async reason => {
    const { base, projectId, runs, finish } = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    const session = Object.values(snapshot.sessions).find(item => item.runtime?.runId === runs[1].runId);
    const blocker = { schemaVersion: 'quandeck.runtime.v1', kind: 'blocker', binding: session.runtime.collaboration,
      idempotencyKey: 'departure-time', payload: { reason } };
    await finish(runs[1], 'missing-departure', '<quandeck-submission>' + JSON.stringify(blocker) + '</quandeck-submission>');
  }, reason);
  await detail.getByText(reason, { exact: true }).first().waitFor();
  await detail.getByRole('button', { name: '标记提醒已处理' }).click();
  const resume = detail.locator('summary').filter({ hasText: '继续原任务' });
  await resume.waitFor();
  assert.equal(await dialog.getByRole('button', { name: '验收通过' }).count(), 0);
  await dialog.screenshot({ path: path.join(output, 'home-handled-returned.png') });
  await resume.press('Enter');
  const materials = detail.getByRole('form', { name: '补充任务材料' });
  const departure = '请按上午九点出发安排。';
  await materials.getByRole('textbox').fill(departure);
  assert.equal(await page.evaluate(() => window.inboxTest.runs.length), 2);
  await materials.getByRole('button', { name: '发送并继续原任务' }).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 3);
  await page.evaluate(async () => {
    const { runs, finish } = window.inboxTest;
    await finish(runs[2], 'v2', '第二版建议九点从京都站出发。');
  });
  const latest=detail.getByRole('button',{name:'查看 v2 · 待验收',exact:true});
  await latest.waitFor();
  const switcher=detail.getByRole('combobox',{name:'选择成果记录'});
  assert.match(await switcher.locator('option:checked').textContent(),/^v1/);
  assert.equal(await dialog.getByRole('button',{name:'验收',exact:true}).isEnabled(),false);
  await latest.click();
  await latest.waitFor({state:'hidden'});
  assert.match(await switcher.locator('option:checked').textContent(),/^v2/);
  await detail.getByText('第二版建议九点从京都站出发。', { exact: true }).filter({visible:true}).first().waitFor();
  const acceptance = detail.locator('.qd-receipt-acceptance');
  const confirm = dialog.getByRole('button', { name: '验收',exact:true });
  await detail.getByRole('button', { name: '结束任务' }).waitFor();
  assert(await confirm.isEnabled());
  assert.equal((await dialog.locator('.qps-task-status').first().innerText()).trim(),'待确认');
  assert.equal(await acceptance.getByRole('checkbox').count(), 0);
  await dialog.screenshot({ path: path.join(output, 'home-review.png') });
  await confirm.click();
  await dialog.getByRole('button',{name:'已验收',exact:true}).waitFor();

  const state = await page.evaluate(async () => {
    const { base, runs, projectId, taskId, other } = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    const ledger = snapshot.collaboration;
    return {
      correctTarget: runs.every(run => run.projectId === projectId && run.taskId === taskId && run.agentId === 'codex'),
      prompts: runs.map(run => run.prompt),
      taskCount: Object.keys(snapshot.tasks).length,
      sessions: Object.values(snapshot.sessions).filter(session=>session.taskId===taskId).length,
      nativeSessions: [...new Set(runs.map(run=>run.sessionId))],
      oldReviewCount: ledger.reviews.filter(review=>review.note==='请补充京都站的出发时间。').length,
      otherTaskCount: Object.keys((await base.getProjectSnapshot(other)).tasks).length,
      acceptedCurrent: ledger.tasks[taskId].acceptedArtifactId === ledger.artifacts.at(-1).id,
    };
  });
  assert(state.correctTarget && state.acceptedCurrent);
  assert.equal(state.prompts.length, 3);
  assert(state.prompts[1].includes(feedback) && state.prompts[2].includes(departure));
  assert.equal(state.taskCount, 1);
  assert.equal(state.sessions,1);
  assert.deepEqual(state.nativeSessions,['session0']);
  assert.equal(state.oldReviewCount,1);
  assert.equal(state.otherTaskCount, 0);
  assert.equal(await page.getByRole('main', { name: 'Agent 任务收件箱' }).count(), 0);
  await dialog.getByRole('button', { name: '关闭任务面板' }).click();
  await board.getByRole('button',{name:'已完成 1'}).click();
  await tile.waitFor();
  assert.equal(await tile.locator('em').innerText(),'已完成');
  assert.deepEqual(errors, []);
  console.log('PASS: review, return, answer a permission request, handle a blocker, resume the same task, and accept its revised result directly from Home.');
});
