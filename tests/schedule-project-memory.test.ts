import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createScheduleTodo,editScheduleTodo,readKnowledge,addNoteTodoProgress} from '../src/data/knowledgeStore';
import {updateNote,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {freshLibrary} from '../src/data/projectStorage';
import {registerProjectTodo} from '../src/data/projectTodo';
import {projectTodoProgress} from '../src/data/projectTodoMemory';
import {checkScheduleBinding,scheduleNoteProjects,scheduleConversation} from '../src/data/projections/scheduleNoteProjects';
import {buildProjectBrief,renderProjectBriefDocument} from '../src/data/projectMemory';
import {exportCollaboration} from '../src/data/collaboration';
import {previewProjectMemory,savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {projectDispatchRecords} from '../src/data/projectRelayMemory';
import {inStudio,linkStudioProject,submitStudio} from '../src/data/studioStore';
import {scopeKey} from '../src/data/workNote';
import {studioChatHandoff} from '../src/data/chat/handoff';
import {noteEntry,temporaryOwner,temporarySourceText} from '../src/data/temporaryConversation';
import type {ScheduleAssociation} from '../src/data/noteTodos';
import type {StudioTurn} from '../src/data/travelStudio';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>memory.set(k,v),removeItem:(k:string)=>memory.delete(k),
}});
const zone='Asia/Shanghai',day='2031-04-09',title='复核展架样稿',privateText='不共享的私人段落';
const reload=async(id:string)=>(await readKnowledge()).notes.find(n=>n.id===id)!;
const at='2031-04-01T01:30:00.000Z';
const round=(question:string,extra:Partial<StudioTurn>={}):StudioTurn=>({
  id:crypto.randomUUID(),at,question,mode:'note',memoryInput:true,
  result:{shape:{answer:'一份建议',places:[],days:[],sources:[],flights:[]}} as StudioTurn['result'],...extra,
});

async function verify(){
  const api=new LocalWorkdeckDataSource();
  const projectId=(await api.createProject({name:'春季展览'})).projectId!;
  api.mutateRuntimeProject(projectId,s=>{s.project.timeZone=zone});
  const b=(await api.createProject({name:'秋季展览'})).projectId!;
  const group={id:'east',name:'东区'},other={projectId:b};
  const association={projectId},owner={project:projectId};
  const {noteId,todoId}=await createScheduleTodo(title,day,'13:30',zone,'proof',45,{association});
  const projects=await api.listProjects();
  const library={...freshLibrary(),projects:Object.fromEntries(projects.map(s=>[s.project.id,s])),activeProjectId:b};
  const header=(source:KnowledgeNote)=>scheduleNoteProjects(source,Object.values(library.projects));
  const saved=await reload(noteId),source=JSON.stringify(saved);
  const linked=header(saved)!;
  assert.equal(linked.label,'春季展览');
  assert.deepEqual(linked.binding?.scope,owner);
  assert.deepEqual(header(JSON.parse(source)),linked);
  assert.equal(JSON.stringify(saved),source,'no mutation on open');
  assert.equal(saved.studio,undefined);
  const expanded=updateNote(saved,{title:'改过的日程标题',body:saved.body+'\n\n'+privateText},at);
  assert.deepEqual(header(expanded),linked);
  const reference=noteEntry(expanded).source;
  assert.ok(reference?.kind==='note');
  assert.equal(temporaryOwner(reference),undefined,'a calendar label does not grant a temporary chat project membership');
  assert.throws(()=>temporarySourceText({...reference,owner},expanded),/参考笔记已变化/);
  assert.equal(header({...expanded,id:'ordinary'}),undefined);
  assert.equal(header({...expanded,archivedAt:at}),undefined);
  assert.equal(header({...expanded,todos:[]}),undefined);
  const live=library.projects[projectId];
  live.projectPlanning={revision:1,subprojects:[group],tasks:{}};
  const child=structuredClone(expanded);
  child.todos![0].association={projectId,subprojectId:group.id};
  assert.equal(header(child)?.label,'春季展览 / 东区');
  assert.deepEqual(header(child)?.binding?.scope,{project:projectId,sub:group.id});
  const invalid=structuredClone(child);
  invalid.todos![0].association!.subprojectId='missing';
  assert.equal(header(invalid),undefined);
  const manual=inStudio(expanded);
  manual.studio!.work={owner:{project:b},refs:[]};
  assert.equal(header(manual),undefined,'explicit document owner wins');
  assert.deepEqual(temporaryOwner(noteEntry(manual).source),{project:b});
  delete manual.studio!.work;
  manual.studio!.membershipRevision=2;
  assert.equal(header(manual)?.binding,undefined,'explicit detachment stays detached');
  const neighbor=(link?:ScheduleAssociation)=>({...expanded.todos![0],id:'other',lineIndex:2,association:link,text:'家庭聚会'});
  const together=(link?:ScheduleAssociation)=>({...expanded,todos:[expanded.todos![0],neighbor(link)]});
  assert.deepEqual(header(together(association))?.binding?.scope,owner);
  for(const mixed of [together(),together(other),together({projectId,subprojectId:group.id}),together({projectId:'removed'})]){
    assert.ok(header(mixed)?.label.includes('春季展览')||header(mixed)?.title.includes('春季展览'));
    assert.equal(header(mixed)?.binding,undefined);
  }
  const mixed=together(other);
  assert.ok(projectTodoProgress(library,[mixed]));
  assert.equal(projectTodoProgress(library,[mixed]),false);
  const read=()=>library.projects[projectId];
  const discussion=(n:KnowledgeNote)=>savedProjectDiscussion(read(),[n],undefined,{noteId});
  const packet=discussion(mixed);
  assert.deepEqual(packet.sourceNoteIds,[noteId]);
  assert.equal(packet.ledger.appointments?.length,1);
  assert.equal(packet.ledger.appointments?.[0].scheduled,day+' 13:30');
  assert.equal(packet.ledger.appointments?.[0].reservedMinutes,45);
  assert.equal(packet.ledger.agendaProgress,undefined);
  assert.equal(packet.ledger.tasks.length,0);
  assert.doesNotMatch(JSON.stringify(packet),/家庭聚会|不共享的私人段落/);
  assert.doesNotMatch(JSON.stringify(savedProjectDiscussion(library.projects[b],[mixed])),/复核展架样稿|不共享的私人段落/);
  const preview=previewProjectMemory(read(),projects,[mixed]);
  assert.deepEqual(buildProjectBrief(preview).appointments,buildProjectBrief(read()).appointments);
  const brief=buildProjectBrief(read()),docs=exportCollaboration(read());
  assert.equal(brief.counts.total,0);
  for(const doc of [renderProjectBriefDocument(brief),docs.blackboard,docs.memory]){
    assert.match(doc,/## 关联日程[\s\S]*复核展架样稿[\s\S]*2031-04-09 13:30/);
    assert.doesNotMatch(doc,/家庭聚会|不共享的私人段落|## 日程进展/);
  }
  const moved=structuredClone(expanded),visit=moved.todos![0];
  visit.scheduleTitle='改到展厅核对';
  visit.dueAt='2031-04-13T16:00:00.000Z';
  visit.dayEnd=true;visit.completedAt=at;
  const closed=discussion(moved).ledger.appointments?.[0];
  assert.equal(closed?.title,visit.scheduleTitle);
  assert.equal(closed?.scheduled,'2031-04-13 全天');
  assert.ok(closed?.done);
  assert.equal(discussion({...moved,archivedAt:at}).ledger.appointments,undefined);
  assert.equal(discussion({...moved,todos:[]}).ledger.appointments,undefined);
  assert.equal(discussion({...moved,todos:[{...visit,association:other}]}).ledger.appointments,undefined);
  for(const scheduleTitle of ['/本机 个人行程','密码为未公开数据']){
    assert.equal(discussion({...moved,todos:[{...visit,scheduleTitle}]}).ledger.appointments,undefined);
  }
  const newly=await createScheduleTodo('新建项目任务','2031-04-10','',zone,'new');
  const taskId=await registerProjectTodo(api,projectId,newly);
  assert.equal(await registerProjectTodo(api,projectId,newly),taskId);
  const taskNote=await reload(newly.noteId);
  const all=await api.listProjects();
  assert.deepEqual(scheduleNoteProjects(taskNote,all)?.binding?.scope,owner);
  assert.equal(previewProjectMemory(all.find(s=>s.project.id===projectId)!,all,[taskNote]).project.notebookMemory?.appointments,undefined);
  const existing={projectId,taskId};
  const another=await createScheduleTodo('复核进度','2031-04-11','10:30',zone,'existing',0,{association:existing});
  const note=await reload(another.noteId);
  const active=all.find(s=>s.project.id===projectId)!;
  assert.deepEqual(scheduleNoteProjects(note,all)?.binding?.scope,owner);
  const agenda=previewProjectMemory(active,all,[note,mixed]);
  assert.equal(savedProjectDiscussion(agenda,[note,mixed],undefined,{noteId:note.id}).writingTasks?.[taskId].linked,true);
  const target=JSON.stringify(projectDispatchRecords(agenda,taskId));
  assert.match(target,/复核进度/);
  assert.doesNotMatch(target,/复核展架样稿|家庭聚会/);
  const conflict=structuredClone(active);
  conflict.tasks[taskId].inputs=[{id:'second',text:title,at,noteSource:{noteId,todoId,lineIndex:0}}];
  assert.equal(scheduleNoteProjects(saved,[conflict]),undefined,'multiple binding paths cannot grant memory');
  assert.equal(previewProjectMemory(conflict,[conflict],[saved]).project.notebookMemory?.appointments,undefined);
  const removed=structuredClone(active);
  delete removed.tasks[taskId];
  assert.equal(scheduleNoteProjects(note,[removed]),undefined);
  assert.equal(scheduleNoteProjects(taskNote,[removed]),undefined);
  removed.project.deletedAt=at;
  assert.equal(scheduleNoteProjects(saved,[removed]),undefined);

  const time=Date.parse(saved.todos![0].dueAt);
  const edit=(expected?:ScheduleAssociation,next?:ScheduleAssociation)=>
    editScheduleTodo(noteId,todoId,{title,expectedTitle:title,expectedAt:time,at:time,timeChanged:false,dayEnd:false},
      {expected,association:next});
  const turn=round('保留本次的限制',{memoryScope:scopeKey(owner),scheduleStamp:linked.binding!.stamp});
  const view=inStudio(expanded).studio!;
  const next=round('接着核对',{...turn,id:'next',result:undefined,question:'接着核对',agentConnectionId:'next'});
  view.turns=[round('关联之前的个人讨论'),turn,round('另一项目的要求',{memoryScope:scopeKey({project:b})}),next];
  const scoped=scheduleConversation(view,linked.binding);
  assert.deepEqual(scoped.turns,[turn,next]);
  assert.deepEqual(scheduleConversation(view,header(together(association))!.binding).turns,[turn,next],
    'another appointment in the same scope must not lose prior requirements');
  assert.throws(()=>checkScheduleBinding(together(association),projects,next),/已变化/);
  assert.equal(view.turns.length,4);
  assert.match(JSON.stringify(studioChatHandoff(scoped,next)),/保留本次的限制/);
  assert.doesNotMatch(JSON.stringify(studioChatHandoff(scoped,next)),/关联之前|另一项目/);
  checkScheduleBinding(saved,projects,turn);
  await edit(association,other);
  assert.equal(header(await reload(noteId))?.label,'秋季展览');
  assert.throws(()=>checkScheduleBinding(mixed,projects,turn),/已变化/);
  await edit(other,association);
  const returned=await reload(noteId);
  assert.notEqual(header(returned)?.binding?.stamp,turn.scheduleStamp);
  assert.throws(()=>checkScheduleBinding(returned,projects,turn),/已变化/);
  assert.equal(discussion(returned).ledger.appointments,undefined,'waiting for the new index cannot restore an old grant');
  await edit(association);
  assert.equal(header(await reload(noteId)),undefined);
  assert.ok(projectTodoProgress(library,[await reload(noteId)]));
  assert.equal(read().project.notebookMemory,undefined);
  await edit(undefined,association);

  // A real submission persists its exact owner before calling the host. Only
  // the original note receives the answer. Direct turns never attach a project.
  const requests:{question:string;context?:string;direct?:boolean}[]=[];
  let onSend:(()=>Promise<void>)|undefined;
  let storage=JSON.stringify(await readKnowledge());
  Object.assign(window,{quandeckDesktop:{
    readKnowledge:async()=>storage,
    compareKnowledge:async(before:string,next:string)=>{if(storage!==before)return false;storage=next;return true},
    composeStudio:async(input:{
    mode:string;requestId:string;revision:number;question:string;context?:string;direct?:boolean;
  })=>{
    const current=await reload(noteId),pending=current.studio!.turns.at(-1)!;
    assert.equal(pending.id,input.requestId);
    assert.equal(pending.question,input.question);
    assert.equal(pending.result,undefined);
    if(input.direct){
      assert.equal(input.context,undefined);
      assert.equal(pending.scheduleStamp,undefined);
    }else checkScheduleBinding(current,all,pending);
    requests.push(input);
    await onSend?.();
    return {mode:input.mode,noteId,requestId:input.requestId,revision:input.revision,at,sourceIds:[noteId+'@'+input.revision],stats:[],
      raw:'答复',shape:{answer:'已读本轮',title:'',document:'',area:'',start:'',sources:[],profiles:[],places:[],days:[],legs:[],flights:[],tables:[],assumptions:[],check:[]}};
  }}});
  const send=async(q:string,direct=false)=>{
    const current=inStudio(await reload(noteId)),binding=scheduleNoteProjects(current,all)!.binding!;
    await submitStudio(current,'note',q,undefined,undefined,{calendar:{binding,projects:all},direct,explicitDirect:direct});
  };
  await send('本次核对必须保留纸质清单');
  await send('原话专用文字',true);
  await send('还要核实什么');
  assert.match(requests.at(-1)!.context!,/纸质清单/);
  assert.doesNotMatch(requests.at(-1)!.context!,/原话专用/);
  const after=await reload(noteId);
  assert.equal(after.studio!.work,undefined);
  assert.equal(after.studio!.turns.length,3);
  assert.ok(after.studio!.turns[0].result);
  assert.equal(discussion(after).ledger.notebook.conversations,undefined);
  await edit(association,other);
  await send('新项目的清单');
  assert.doesNotMatch(requests.at(-1)!.context!,/纸质清单|原话专用/);
  onSend=async()=>{await edit(other,association);await edit(association,other)};
  await send('迟到的回执');
  const latest=await reload(noteId);
  assert.equal(latest.studio!.turns.at(-1)?.result,undefined);
  assert.match(latest.studio!.turns.at(-1)?.error??'',/已变化/);
  assert.equal(latest.studio!.turns[0].question,'本次核对必须保留纸质清单');
  const bound=await linkStudioProject(latest,{owner,refs:[]});
  assert.equal(bound.studio!.work?.owner?.project,projectId);
  assert.equal(header(bound),undefined);
  assert.equal(bound.todos![0].association!.projectId,b);
  const personal=await createScheduleTodo('新的私人预约',day,'18:30',zone,'personal');
  assert.notEqual(personal.noteId,noteId);
  assert.doesNotMatch((await reload(noteId)).body,/新的私人预约/);
  await addNoteTodoProgress(noteId,todoId,'one','等确认新日期');
  assert.ok(projectTodoProgress(library,[await reload(noteId)]));
  assert.equal(buildProjectBrief(library.projects[b]).agendaProgress.length,1);
  assert.equal(buildProjectBrief(library.projects[b]).appointments.length,0);
  assert.doesNotMatch(JSON.stringify(discussion(await reload(noteId))),/等确认新日期|原话专用|新项目的清单/);
  console.log('Schedule header, stored appointments, scoped turns, handoff and stale receipts passed');
}
void verify().catch(error=>{console.error(error);process.exitCode=1});
