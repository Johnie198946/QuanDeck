import assert from 'node:assert/strict';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
const question = '行程第一天是哪一天？';
try {
  const page = await browser.newPage({viewport:{width:1440,height:928}});
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await seedNoteAgentSession(page);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  await agenda.waitFor();
  await page.evaluate(async question => {
    const {base,api,emit,runs,projectId} = window.inboxTest;
    const {noteSelectionTaskKey} = await import('/src/data/noteTaskSource.ts');
    const title = '京都抵达当天行程';
    const noteSource = {noteId:'route',lineIndex:0};
    const created = await base.createTaskWithAttachments(title,[],projectId,{
      key:noteSelectionTaskKey(noteSource,title),title,noteSource,dispatch:{agentId:'codex',logic:[]},
    });
    if (!created.ok) throw Error(created.message);
    const tid = created.taskId;
    const started=await api.dispatchProjectTask(projectId,tid,'codex');
    if(!started.ok)throw Error(started.message);
    emit(runs[0],{status:'waiting_reply',request:{id:'date',token:'date-token',kind:'question',prompt:question,
      questions:[{id:'date',question}]}});
    await api.flushRuntime();
    window.inboxTest.attempts=[];
    window.inboxTest.beforeControl=async (id,action,payload)=>{
      window.inboxTest.attempts.push({id,action,payload});
      throw Error('暂时无法连接，请重试。');
    };
  },question);
  const title='京都抵达当天行程';
  const scheduleRow=agenda.getByRole('button').filter({hasText:title});
  const details=page.getByRole('dialog',{name:title,exact:true});
  const chip=details.getByRole('button',{name:'待你回复 · '+question});
  const dialog=page.getByRole('dialog',{name:'回答任务问题'});
  const field=dialog.getByRole('textbox');
  for(const width of [1440,680]){
    await page.setViewportSize({width,height:850});
    const row=scheduleRow.locator('xpath=ancestor::li[1]');
    await row.waitFor();
    const height=(await row.boundingBox()).height;
    await scheduleRow.click();
    await chip.click();
    await field.waitFor();
    assert.equal(await field.evaluate(el=>document.activeElement===el),true);
    assert.equal(await row.locator('textarea').count(),0);
    assert.ok(Math.abs((await row.boundingBox()).height-height)<=1,'Opening the answer must not stretch the card');
    const bounds=await dialog.boundingBox();assert(bounds.x>=0 && bounds.x+bounds.width<=width);
    await field.fill('2 月 4 日');
    await dialog.getByRole('button',{name:'确认并继续'}).click();
    await dialog.getByRole('alert').filter({hasText:'暂时无法连接'}).waitFor();
    assert.equal(await field.inputValue(),'2 月 4 日');
    await field.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await chip.evaluate(el=>document.activeElement===el),true);
    await details.getByRole('button',{name:'关闭详情'}).click();
  }
  const board=page.getByRole('region',{name:'任务管理',exact:true});
  await page.setViewportSize({width:1440,height:928});
  await board.getByRole('button',{name:'任务管理',exact:true}).click();
  await board.getByRole('button',{name:'任务列表',exact:true}).click();
  await board.getByRole('button',{name:'查看任务 '+title}).click();
  const task=page.getByRole('dialog',{name:title,exact:true});
  const sourceQuestion=task.getByRole('region',{name:'Agent 提问'});
  await sourceQuestion.getByText(question,{exact:true}).first().waitFor();
  assert.deepEqual(await page.evaluate(()=>{const {runs,attempts}=window.inboxTest;return attempts.map(a=>[
    a.action,a.id===runs[0].runId,a.payload.requestId,a.payload.answer.answers.date.answers]);}),
    [['reply',true,'date',['2 月 4 日']],['reply',true,'date',['2 月 4 日']]]);
  await page.evaluate(()=>{
    window.inboxTest.beforeControl=async (id,action,payload)=>{window.inboxTest.reply={id,action,payload};};
  });
  await sourceQuestion.getByRole('textbox').fill('2 月 4 日');
  await sourceQuestion.getByRole('button',{name:'发送回答'}).click();
  await sourceQuestion.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>{const {reply,runs}=window.inboxTest;return [
    runs.length,reply.id===runs[0].runId,reply.payload.requestId,reply.payload.answer.answers.date.answers];}),
    [1,true,'date',['2 月 4 日']]);
  const nextQuestion='你想在哪个出口集合？';
  await page.evaluate(async prompt=>{
    const {api,emit,runs}=window.inboxTest;
    emit(runs[0],{status:'waiting_reply',request:{id:'exit',token:'exit-token',kind:'question',prompt,questions:[{id:'gate',question:prompt,options:[{label:'中央口'},{label:'东口'}]}]}});
    await api.flushRuntime();
  },nextQuestion);
  await sourceQuestion.getByRole('radio',{name:'中央口'}).check();
  await sourceQuestion.getByRole('button',{name:'发送回答'}).click();
  await sourceQuestion.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>{const {reply,runs}=window.inboxTest;return [runs.length,reply.id===runs[0].runId,reply.payload.answer.answers.gate.answers];}),[1,true,['中央口']]);
  assert.deepEqual(errors,[]);
  console.log('PASS schedule confirmation at two widths, focus restoration, retained reply on failure, and task-board replies to the same Agent run.');
} finally {await browser.close();}
