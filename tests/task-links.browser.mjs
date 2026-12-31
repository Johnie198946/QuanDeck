import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

await withIsolatedPage({viewport:{width:1380,height:850},timezoneId:'Asia/Shanghai'},async page=>{
page.setDefaultTimeout(7000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/task-links';
await mkdir(out,{recursive:true});
const shot=name=>page.screenshot({path:join(out,'linked-'+name+'.png'),animations:'disabled'});
const btn=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'}).first();
const task='复核采购预算';
const noteName='展览手记';
const agenda=page.getByRole('region',{name:'日程',exact:true});
const board=page.getByRole('region',{name:'任务管理',exact:true});
const detail=page.locator('dialog.qh-agenda-dialog:modal');
const taskPanel=page.locator('dialog.qps-task-drawer:modal');
const checkbox=page.getByRole('checkbox',{name:/待办 · 复核采购预算/});
const checkState=async(done,archived=false)=>{
  await page.waitForFunction(async({done,archived})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {homeBoardCards}=await import('/src/data/projections/homeBoardData.ts');
    const {scheduleEntries}=await import('/src/data/agendaSchedule.ts');
    const {subprojectOverview}=await import('/src/data/projections/subprojects.ts');
    const {linkedTasks}=await import('/src/data/projections/taskLinks.ts');
    const projects=await api.listProjects(),{notes}=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
    const agenda=scheduleEntries(notes,projects);
    const live=linkedTasks(projects).todos('journal',notes[0].todos);
    const cards=homeBoardCards(projects,notes,new Map(),Date.now());
    const rows=subprojectOverview(projects[0]).groups.flatMap(g=>g.tasks);
    return archived ? cards.length===1&&cards[0].reason==='已废止'&&cards[0].state==='done'&&!live.length&&!rows.length&&agenda.every(row=>row.done&&row.cancelled)
      : rows.length===1&&rows[0].done===done&&cards.length===1&&(cards[0].state==='done')===done&&agenda.length===1&&
      agenda[0].done===done&&live.length===1&&!!live[0].completedAt===done;
  },{done,archived},{timeout:4500});
};
async function confirm(label){
  const dialog=page.locator('dialog.qd-task-disposition:modal');
  await btn(label,dialog).click();
  await dialog.waitFor({state:'detached'});
}
try{
  await openWorkspace(page,url);
  await btn('帮你记').waitFor();
  await page.evaluate(async({task,noteName})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const at=new Date().toISOString();
    const noteId='journal',todoId='budget';
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title:noteName,body:task,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      todos:[{id:todoId,lineIndex:0,text:task,dueAt:at,createdAt:at}]}]}));
    const {projectId}=await api.createProject({name:'展览计划'});
    const result=await api.createTaskWithAttachments(task,[],projectId,{key:noteTaskKey(noteId,0,task),title:noteName,
      noteSource:{noteId,todoId,lineIndex:0},sourceDueAt:at,organization:{expectedRevision:0,name:'预算',personal:true}});
    if(!result.ok)throw Error(result.message);
  },{task,noteName});
  await openWorkspace(page);
  await checkState(false);
  await btn('帮你记').click();
  await btn(noteName).click();
  await btn(/查看待办操作/).click();
  await btn('编辑日程',page.locator('[popover]:popover-open')).click();
  const edit=page.getByRole('dialog',{name:'编辑日程'});
  const renamed='复核采购预算与税费';
  await edit.getByLabel('日程标题').fill(renamed);
  await btn(/选择待办时间/,edit).click();
  const clock=page.getByRole('dialog',{name:'选择时间'});
  await clock.getByRole('spinbutton',{name:'小时'}).fill('19');
  await clock.getByRole('spinbutton',{name:'分钟'}).fill('35');
  await btn('确定',clock).click();
  await btn('保存',edit).click();
  await edit.waitFor({state:'hidden'});
  await btn(/19:35，查看待办操作/).click();
  await page.locator('[popover]:popover-open').getByText(renamed,{exact:true}).waitFor();
  await shot('edit-note');
  await page.keyboard.press('Escape');
  await btn('首页').click();
  await btn('查看日程 '+renamed,agenda).click();
  await btn('编辑日程「'+renamed+'」',detail).click();
  await btn('选择待办时间，19:35',edit).waitFor();
  await edit.getByLabel('日程标题').fill(task);
  await btn('保存',edit).click();
  await edit.waitFor({state:'hidden'});
  await openWorkspace(page);
  await checkState(false);
  await btn('查看日程 '+task,agenda).click();
  await detail.locator('summary[aria-label=更多日程操作]').click();
  await btn('完成任务 · '+task,detail).click();
  await shot('confirm');
  await confirm('确认完成');
  await checkState(true);
  await btn('关闭详情',detail).click();
  await btn('帮你记').click();
  await btn(noteName).click();
  await page.getByRole('checkbox',{name:/重新打开待办/,checked:true}).waitFor();
  await checkbox.click();
  await confirm('重新打开');
  await checkState(false);
  await btn('首页').click();
  await btn('查看任务 '+task,board).click();
  await btn('完成任务 · '+task,taskPanel).click();
  await confirm('确认完成');
  await checkState(true);
  await btn('关闭任务面板',taskPanel).click();
  await openWorkspace(page);
  await checkState(true);
  await btn('帮你管').click();
  await page.locator('.qdesk-groups').filter({hasText:'预算'}).locator('summary').click();
  await btn(/打开子项目 预算/).click();
  const group=page.getByRole('region',{name:'子项目',exact:true});
  await group.getByRole('checkbox',{name:task,checked:true}).click();
  await checkState(false);
  await btn('管理',group).click();
  await btn('废止任务 · '+task,group).click();
  await confirm('确认废止');
  await checkState(false,true);
  await openWorkspace(page);
  await checkState(false,true);
  await btn('帮你记').click();
  await btn(noteName).click();
  await page.getByRole('textbox',{name:'笔记正文'}).getByText(task,{exact:true}).waitFor();
  assert.equal(await checkbox.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS agenda → note → task board → project → reload → discard with source retained');
}catch(e){
  await shot('error');
  console.error(await page.locator('body').innerText().then(t=>t.slice(-900)),errors);
  throw e;
}
});
