import { visibleWorkspaceAnswer, type WorkspaceAnswer } from '../src/data/workspaceQuestion';
import { purposeMetrics } from '../src/data/purposeMetrics';
import { progressByTask } from '../src/data/projections/projectProgress';
import { workReport } from '../src/data/workReport';
import { weeklyWorkFacts } from '../src/data/weeklyWorkFacts';
import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createScheduleTodo, mutateKnowledge, readKnowledge, removeNoteTodo } from '../src/data/knowledgeStore';
import { buildKnowledgeIndex, searchKnowledge } from '../src/data/knowledgeIndex';
import { homeBoardCards } from '../src/data/projections/homeBoardData';
import { projectRegister } from '../src/data/projections/projectRegister';
import { visibleWork } from '../src/data/projections/visibleWork';
import { agendaReminders } from '../src/data/agendaReminders';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { dailySchedule } from '../src/data/dailySchedule';
import { instant, plansForDay } from '../src/data/timeline';
import { forgetProductReminders, readProductReminderActions, selectProductAttention, updateProductReminder } from '../src/data/productAttention';
import { buildProjectRelayMemory } from '../src/data/projectRelayMemory';
import { projectLedgerTable } from '../src/data/projectLedgerTable';
import { submitAndReviewOutput } from './manual-acceptance.fixture';

const memory = new Map<string,string>();
const events = new EventTarget();
Object.defineProperties(globalThis, {
  window: {configurable:true,value:events},
  dispatchEvent: {configurable:true,value:events.dispatchEvent.bind(events)},
  localStorage: {configurable:true,value:{
    getItem:(key:string)=>memory.get(key) ?? null,
    setItem:(key:string,value:string)=>memory.set(key,value),
    removeItem:(key:string)=>memory.delete(key),
    key:(i:number)=>[...memory.keys()][i] ?? null,
    get length(){return memory.size;},
  }},
});

(async () => {
  const api = new LocalWorkdeckDataSource();
  const zone = 'Asia/Shanghai';
  const project = (await api.createProject({name:'春季画展'})).projectId!;
  const day = (await api.load()).date;
  const now = Date.parse(instant('20:00',day,zone));
  const {noteId} = await createScheduleTodo('编写乐谱目录',day,'09:30',zone,'only');
  await createScheduleTodo('交接紫檀木雕',day,'17:00',zone,'keep');
  const root = (await api.createTaskWithAttachments('审查樟木文档',[],project)).taskId!;
  const keep = (await api.createTaskWithAttachments('布置春雨会场',[],project)).taskId!;
  const child = (await api.addManualSubtask(root,root,'核对雕刻纹样')).itemId!;
  const nested = (await api.addManualSubtask(root,child,'雕刻底稿')).itemId!;
  const sibling = (await api.addManualSubtask(root,root,'青花瓷器清单')).itemId!;
  const output = await submitAndReviewOutput(api,{projectId:project,taskId:root,workItemId:nested,title:'底稿成果',body:'木版年画交付样本'});
  assert(output.ok);
  api.mutateRuntimeProject(project,s=>{
    for (const id of [root,keep]) s.tasks[id].due={date:'2020-01-10',precision:'date',rawText:'2020-01-10'};
    s.plans.push({id:'actual',title:'退休纪念册会议',date:day,kind:'fixed',start:'13:10',minutes:20,actual:[['13:10','13:25']]},
      {id:'later',title:'补充会议',date:day,kind:'fixed',start:'14:10',minutes:30,actual:[],follows:{parentId:'actual',progressId:'line'}},
      {id:'child',taskId:root,workItemId:nested,title:'底稿进展',date:day,kind:'fixed',start:'15:00',minutes:30,actual:[['15:00','15:30']]});
  });
  const pages = async (source = api) => {
    const snapshot = (await source.listProjects())[0];
    const library = await readKnowledge();
    const projects = [snapshot];
    const index = buildKnowledgeIndex(library,projects);
    const entries = scheduleEntries(library.notes,projects);
    return {library,snapshot,entries,index,search:(term:string)=>searchKnowledge(index,term),
      board:homeBoardCards(projects,library.notes,new Map(),now), register:projectRegister(snapshot,now),
      agenda:dailySchedule(projects,day), plans:plansForDay(snapshot), attention:selectProductAttention(projects,now),
      ledger:projectLedgerTable(buildProjectRelayMemory(snapshot,project)).rows};
  };
  const before = await pages();
  const initial = agendaReminders(before.entries,{},now,zone);
  const saved: WorkspaceAnswer = {area:'projects',total:7,summary:'7 条查询结果',rows:[
    {group:'任务',label:'已删任务',target:{page:'projects',id:project,taskId:root}},
    {group:'子任务',label:'已删子任务',target:{page:'projects',id:project,taskId:root,itemId:nested}},
    {group:'任务',label:'保留任务',target:{page:'projects',id:project,taskId:keep}},
    {group:'提醒',label:'逾期任务',target:{page:'monitor',id:before.attention.find(row=>row.taskId===root)!.id}},
    {group:'日历',label:'已删日程',target:{page:'home',key:'plan:'+project+':actual',at:now}},
    {group:'日历',label:'保留日程',target:{page:'home',key:'note:'+noteId+':keep',at:now}},
    {group:'待办',label:'已删待办',target:{page:'notes',id:noteId,todoId:'only'}},
  ]};
  assert.equal(visibleWorkspaceAnswer(saved,[before.snapshot],before.library),saved);
  assert(before.search('编写乐谱目录').length && initial.alerts.some(row=>row.entry.title==='编写乐谱目录'));
  assert(before.search('审查樟木文档').length && before.board.some(row=>row.taskId===root));
  assert(before.agenda.rows.some(row=>row.plan.id==='actual' && row.actualMinutes===15));
  assert(JSON.stringify(before.ledger).includes('审查樟木文档'));
  assert(before.attention.some(row=>row.taskId===root));
  for(const row of before.attention) updateProductReminder(row.id,'later',now);
  updateProductReminder(project+':overdue:'+root+':2020-01-09','handled',now);
  updateProductReminder(project+':overdue:'+root+'-suffix:2020-01-09','later',now);
  updateProductReminder(project+'-other:overdue:'+root+':2020-01-09','later',now);

  // A schedule can be removed without deleting its parent task. Test this
  // before any task tombstones exist, including hours and authored progress.
  const scheduled = structuredClone(before.snapshot);
  scheduled.plans = [{id:'work',taskId:keep,title:'临时展板安排',kind:'fixed',date:day,start:'08:00',minutes:15,actual:[],
    manualActual:[[instant('08:00',day,zone),instant('08:15',day,zone)]],
    progress:[{id:'check',at:instant('08:11',day,zone),text:'标尺复核进展'}]}];
  const removed = structuredClone(scheduled);
  removed.plans[0].cancelled = true;
  for (const [snapshot, live] of [[scheduled,true],[removed,false]] as const) {
    assert.equal(purposeMetrics(snapshot).manual.minutes,live?15:0);
    assert.equal(progressByTask(snapshot).get(keep)?.some(row=>row.id==='check')??false,live);
    assert.equal(workReport([snapshot],[],undefined,day,day,zone).some(row=>row.detail==='标尺复核进展'),live);
    assert.equal(weeklyWorkFacts([snapshot],[],undefined,day,day,zone).some(row=>row.detail==='标尺复核进展'),live);
    assert.equal(JSON.stringify(buildProjectRelayMemory(snapshot,project)).includes('标尺复核进展'),live);
    assert(visibleWork(snapshot).tasks[keep]);
  }
  await removeNoteTodo(noteId,'only');
  await api.removePlan('actual',project);
  assert((await api.deleteTask(root,project,child)).ok);
  const partial = await pages();
  const filtered = visibleWork(partial.snapshot);
  assert(filtered.tasks[root] && filtered.orchestrations![root].items[sibling]);
  assert(partial.snapshot.outputs![output.outputId!], 'audit evidence stays byte-for-byte in the store');
  assert(!filtered.outputs![output.outputId!]);
  assert(!partial.index.some(row=>row.itemId===nested || row.text.includes('木版年画交付样本')));
  assert(!JSON.stringify(partial.ledger).includes('雕刻底稿'));
  assert(!JSON.stringify(partial.board).includes('核对雕刻纹样'));
  assert(!partial.plans.some(row=>['actual','later','child'].includes(row.id)));
  assert.equal(partial.agenda.actual,0);
  assert.equal(partial.search('编写乐谱目录').length,0);
  const survivor = partial.library.notes.find(note=>note.id===noteId)!;
  assert.equal(survivor.body,'交接紫檀木雕');
  assert.equal(survivor.todos![0].lineIndex,0);
  assert(partial.search('交接紫檀木雕').length);
  const remaining = agendaReminders(partial.entries,initial.ledger,now,zone);
  assert(!Object.keys(remaining.ledger).some(key=>key.includes('only')));
  assert(Object.keys(remaining.ledger).some(key=>key.includes('keep')));
  assert(!remaining.alerts.length, 'no second alert for unaffected reminders');

  assert((await api.deleteTask(root,project)).ok);
  forgetProductReminders(project,{snapshot:partial.snapshot,taskId:root});
  const marks = readProductReminderActions();
  assert(!Object.keys(marks).some(key=>key.startsWith(project+':overdue:'+root+':')));
  assert(marks[project+':overdue:'+root+'-suffix:2020-01-09']);
  for (const view of [await pages(),await pages(new LocalWorkdeckDataSource())]) {
    assert(view.snapshot.deletedTasks?.[root]);
    const recent = visibleWorkspaceAnswer(saved,[view.snapshot],view.library);
    assert.deepEqual(recent.rows.map(row=>row.label),['保留任务','保留日程']);
    assert.equal(recent.summary,'2 条查询结果');
    assert.equal(recent.total,2);
    assert.equal(saved.total,7,'reading linked results cannot rewrite the original answer');
    assert(!view.search('审查樟木文档').length && !view.board.some(row=>row.taskId===root));
    assert(!view.register.children.some(row=>row.taskId===root));
    assert(!view.attention.some(row=>row.taskId===root));
    assert(!JSON.stringify(view.ledger).includes('审查樟木文档'));
    assert(view.search('布置春雨会场').length && view.board.some(row=>row.taskId===keep));
    assert(view.attention.some(row=>row.taskId===keep));
  }

  // Legacy app-generated rows are safe to remove, including the last row.
  await mutateKnowledge(library=>{
    delete library.notes.find(n=>n.id===noteId)!.todos![0].scheduleLine;
  });
  await removeNoteTodo(noteId,'keep');
  assert(!(await readKnowledge()).notes.some(note=>note.id===noteId));
  assert.equal(visibleWorkspaceAnswer(saved,[],await readKnowledge()).total,0);
  assert((await readKnowledge()).deletedNoteIds?.includes(noteId));
  const edited = await createScheduleTodo('个人安排',day,'09:30',zone,'edited');
  await mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===edited.noteId)!;
    note.body='这段个人原文需要保留';
    note.todos![0].text=note.body;
  });
  await removeNoteTodo(edited.noteId,'edited');
  assert.equal((await readKnowledge()).notes.find(note=>note.id===edited.noteId)?.body,'这段个人原文需要保留');
  const archived = structuredClone(partial.snapshot);
  archived.project.deletedAt = new Date(now).toISOString();
  assert(!homeBoardCards([archived],[],new Map(),now).length);
  assert(!selectProductAttention([archived],now).length && !scheduleEntries([],[archived]).length);
  assert(!buildKnowledgeIndex({...(await readKnowledge()),notes:[]},[archived]).length);
  forgetProductReminders(project);
  assert.deepEqual(Object.keys(readProductReminderActions()),[project+'-other:overdue:'+root+':2020-01-09']);
  console.log('Cross-page deletion passed: search, agenda, task board, project register/ledger, reminder ledger, reload.');
})().catch(error=>{console.error(error); process.exitCode=1;});
