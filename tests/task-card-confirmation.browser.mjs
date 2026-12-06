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
    const {base,projectId} = window.inboxTest;
    const {noteSelectionTaskKey} = await import('/src/data/noteTaskSource.ts');
    const title = '京都抵达当天行程';
    const noteSource = {noteId:'route',lineIndex:0};
    const created = await base.createTaskWithAttachments(title,[],projectId,{
      key:noteSelectionTaskKey(noteSource,title),title,noteSource,dispatch:{agentId:'codex',logic:[]},
    });
    if (!created.ok) throw Error(created.message);
    const tid = created.taskId;
    base.mutateRuntimeProject(projectId,snapshot=>{
      delete snapshot.tasks[tid].scheduleDispatch;
      const plan=snapshot.projectPlanning;
      delete plan.tasks[tid].priority;
      plan.priorityAssessments[tid]={taskId:tid,status:'question',question};
    });
    window.inboxTest.questionTask=tid;
    window.inboxTest.answers=[];
    window.quandeckDesktop.answerTaskPriority=async input=>{
      window.inboxTest.answers.push(input);
      return {ok:false,message:'暂时无法连接，请重试。'};
    };
  },question);
  const chip = agenda.getByRole('button',{name:'待你确认 · '+question});
  const dialog = page.getByRole('dialog',{name:'确认任务信息'});
  const field = dialog.getByRole('textbox',{name:question});
  for (const width of [1440,680]) {
    await page.setViewportSize({width,height:850});
    await chip.waitFor();
    const row=chip.locator('xpath=ancestor::li[1]');
    const height=(await row.boundingBox()).height;
    await chip.click();
    await field.waitFor();
    assert.equal(await field.evaluate(el=>document.activeElement===el),true);
    assert.equal(await row.locator('textarea').count(),0);
    assert.ok(Math.abs((await row.boundingBox()).height-height)<=1,'Opening the answer must not stretch the card');
    const bounds=await dialog.boundingBox();assert(bounds.x>=0 && bounds.x+bounds.width<=width);
    await field.fill('2 月 4 日');
    await dialog.getByRole('button',{name:'确认并启动'}).click();
    await dialog.getByRole('alert').filter({hasText:'暂时无法连接'}).waitFor();
    assert.equal(await field.inputValue(),'2 月 4 日');
    await field.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await chip.evaluate(el=>document.activeElement===el),true);
  }
  const board=page.getByRole('region',{name:'任务管理',exact:true});
  await page.setViewportSize({width:1440,height:928});
  await board.getByRole('button',{name:'任务管理',exact:true}).click();
  await board.getByRole('button',{name:'待你确认 · '+question}).click();
  await dialog.getByText('京都抵达当天行程',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'取消'}).click();
  assert.deepEqual(await page.evaluate(()=>window.inboxTest.answers.map(a=>[a.start,a.answer,a.taskId===window.inboxTest.questionTask])),[[true,'2 月 4 日',true],[true,'2 月 4 日',true]]);
  const nextQuestion='你想在哪个出口集合？';
  await page.evaluate(async prompt=>{
    const {base,api,emit,runs,projectId,questionTask:tid}=window.inboxTest;
    base.mutateRuntimeProject(projectId,s=>{
      s.projectPlanning.tasks[tid].priority='P2';
      delete s.projectPlanning.priorityAssessments[tid];
    });
    const started=await api.dispatchProjectTask(projectId,tid,'codex');
    if(!started.ok)throw Error(started.message);
    emit(runs[0],{status:'waiting_reply',request:{id:'exit',token:'exit-token',kind:'question',prompt,questions:[{id:'gate',question:prompt,options:[{label:'中央口'},{label:'东口'}]}]}});
    await api.flushRuntime();
    window.inboxTest.beforeControl=async (id,action,payload)=>{window.inboxTest.reply={id,action,payload};};
  },nextQuestion);
  const reply=page.getByRole('dialog',{name:'回答任务问题'});
  await board.getByRole('button',{name:'待你回复 · '+nextQuestion}).click();
  await reply.getByRole('radio',{name:'中央口'}).check();
  await reply.getByRole('button',{name:'确认并继续'}).click();
  await reply.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>{const {reply,runs}=window.inboxTest;return [runs.length,reply.id===runs[0].runId,reply.payload.answer.answers.gate.answers];}),[1,true,['中央口']]);
  assert.deepEqual(errors,[]);
  console.log('PASS confirmation modal on schedule and task board, compact card geometry at two widths, focus restoration, retry draft and original task dispatch intent.');
} finally {await browser.close();}
