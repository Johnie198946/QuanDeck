import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {applyCollaboration,confirmRelayReplyCommand,ensureCollaboration} from '../src/data/collaboration';
import {currentRelayReply,relayReplyRef} from '../src/data/relayReply';
import {canCompleteReply} from '../src/data/taskClosure';
import {taskCloseouts} from '../src/data/taskCloseout';
import {noteDefaultDelivery} from '../src/data/noteRequirement';
import {linkedTasks} from '../src/data/projections/taskLinks';
import {progressByTask,replyProgress,writtenProgress} from '../src/data/projections/projectProgress';
import {scheduleEntries} from '../src/data/agendaSchedule';
import {workReport} from '../src/data/workReport';
import {weeklyWorkFacts} from '../src/data/weeklyWorkFacts';
import {automaticAcceptanceCriterion} from '../src/data/taskBriefFields';
import type {Snapshot} from '../src/data/types';

const projectId='local',title='核实首场放映时间',start=new Date(Date.now()-60000).toISOString();
const now=new Date().toISOString(),human={kind:'human' as const};
const note=blankNote('original');
note.body=title+'\n电话复核';
note.todos=[{id:'todo',text:title,lineIndex:0,createdAt:start,dueAt:now}];
const opening='首场放映时间已确定为 14 点。';
const reply='# 场次记录\n\n'+opening+'\n\n[场次表](</Users/example/Docs/secret-location.html>)\n\ntask_id: unrelated\nstatus: TESTED';
function create(s:Snapshot,key:string,fromNote=true){
  const result=applyCollaboration(s,{type:'create_task',projectId,idempotencyKey:key,payload:{
    title,goal:title,owner:fromNote?'agent':'me',criteria:[fromNote?title:automaticAcceptanceCriterion]}},human);
  assert(result.ok,result.message);
  const id=result.resourceId!,task=s.tasks[id],sessionId='session-'+key;
  if(fromNote){
    task.inputs=[{id:'source-'+id,at:start,text:title,noteSource:{noteId:note.id,lineIndex:0,todoId:'todo'}}];
    task.brief={background:'',plan:'',criteria:[],deliverable:noteDefaultDelivery};
    s.collaboration!.specs.find(r=>r.key===id)!.reason='note-requirement';
  }
  task.sessionIds=[sessionId];
  s.sessions[sessionId]={id:sessionId,taskId:id,title,origin:'dispatch',agentId:'codex',status:'archived',
    tokens:null,step:null,subAgents:[],startedAt:start,lastActivity:now,dispatchPhase:'acknowledged',
    rounds:[{id:'final',at:now,reply}],runtime:{runId:'run-'+key,dispatchId:key,purpose:'execution',
      taskId:id,projectId,relay:true,taskInputIds:task.inputs?.map(i=>i.id),finalReplyId:'final',stoppedConfirmed:true,
      sequence:1,eventIds:[],connection:{tool:'codex',connectionId:'test',projectPath:''},context:{taskTitle:title,prompt:'unshared',capturedAt:start}}};
  return id;
}
const source=createEmptySnapshot({id:projectId,name:'测试放映',ownerName:'负责人',createdAt:start});
ensureCollaboration(source);
const taskId=create(source,'first');
const direct=create(source,'direct',false);
const response=(s:Snapshot,id=taskId)=>currentRelayReply(s,id)!;
const confirmation=(s:Snapshot,id=taskId)=>confirmRelayReplyCommand(s,id,undefined,response(s,id));
const command=confirmation(source);
assert.equal(command.payload?.complete,true);
assert.deepEqual(command,confirmation(structuredClone(source)));
assert.equal(replyProgress(source).length,1,'unconfirmed public note replies are still visible');

{
  const s=structuredClone(source),task=s.tasks[taskId];
  note.todos!.push({id:'extra',text:'电话复核',lineIndex:1,createdAt:start,dueAt:now,association:{projectId,taskId}});
  task.personalRecords=[{id:'private',at:start,text:'私人备忘'},{id:'manual',at:start,text:'核对屏幕尺寸',progressOrigin:{kind:'project'}}];
  assert(applyCollaboration(s,command,human).ok);
  assert.equal(applyCollaboration(s,command,human).replayed,true);
  const persisted:Snapshot=JSON.parse(JSON.stringify(s));
  const confirmed=persisted.tasks[taskId];
  const link=linkedTasks([persisted]);
  assert.equal(link.resolve(note.id,'todo')?.done,true);
  assert.equal(link.todos(note.id,note.todos)[0].completedAt,confirmed.completion?.at);
  assert.equal(note.todos[0].completedAt,undefined,'never rewrite a note checkbox out of transaction');
  const entries=scheduleEntries([note],[persisted]);
  const root=entries.find(e=>'todoId' in e && e.todoId==='todo')!,other=entries.find(e=>'todoId' in e && e.todoId==='extra')!;
  assert(root.done && !other.done);
  assert.equal(root.progress?.filter(p=>p.source==='reply').length,1);
  assert.equal(other.progress?.some(p=>p.source==='reply')??false,false);
  assert.equal(confirmed.personalRecords?.[0].text,'私人备忘');
  assert.deepEqual(writtenProgress(confirmed).map(p=>p.text),['核对屏幕尺寸',opening]);
  assert.equal(replyProgress(persisted).length,0,'the recorded round must not appear twice');
  assert.equal(progressByTask(persisted,{includeAgent:true}).get(taskId)?.filter(p=>p.origin==='reply'||p.origin==='agent').length,1);
  assert.equal(response(persisted).round.reply,reply);
  assert(!persisted.tasks[direct].completion,'a same-title sibling is independent');
  const day=confirmed.completion!.at.slice(0,10);
  for(const facts of [workReport([persisted],[note],undefined,day,day,'UTC',true),weeklyWorkFacts([persisted],[note],undefined,day,day,'UTC')]){
    const rows=facts.filter(r=>r.task===taskId);
    assert.deepEqual(rows.filter(r=>r.progressSource==='reply'||r.progressSource==='agent').map(r=>r.detail),[opening]);
    assert.equal(rows.filter(r=>r.kind==='done').length,1);
  }
  const delayed=structuredClone(persisted);
  delayed.sessions['session-first'].rounds[0].at='2022-06-01T10:00:00.000Z';
  assert.equal(replyProgress(delayed,undefined,Date.parse('2022-06-01'),Date.parse('2022-06-02')).length,1,
    'a later confirmation cannot erase a reply from an earlier daily report');
}
{
  const s=structuredClone(source),task=s.tasks[taskId];
  task.schedulePlanId='appointment';
  s.plans.push({id:'appointment',taskId,title,kind:'fixed',start:'11:00',minutes:0,actual:[]});
  assert(applyCollaboration(s,command,human).ok);
  // Detaching the original session must not reopen the agenda or expose a different project's reply.
  s.sessions['session-first'].runtime!.projectId='elsewhere';
  assert(!currentRelayReply(s,taskId));
  const entry=scheduleEntries([],[s]).find(row=>'planId' in row && row.planId==='appointment');
  assert(entry?.done);
  assert.equal(entry.completedAt,s.tasks[taskId].completion?.at);
  assert.deepEqual(entry.progress?.map(p=>p.text),[opening]);
}
{
  const s=structuredClone(source),sibling=create(s,'linked');
  assert(applyCollaboration(s,command,human).ok);
  const link=linkedTasks([s]).resolve(note.id,'todo');
  assert.equal(link?.status,'1 / 2 已完成');
  assert(!link?.done && !taskCloseouts(s).get(sibling)?.done);
  assert(applyCollaboration(s,confirmation(s,sibling),human).ok);
  assert(linkedTasks([s]).resolve(note.id,'todo')?.done);
}
{
  const s=structuredClone(source),current=response(s,direct);
  const before=confirmation(s,direct);
  assert.equal(before.payload?.complete,true);
  assert(applyCollaboration(s,{...before,payload:{...relayReplyRef(current)},idempotencyKey:'legacy'},human).ok);
  assert(!s.tasks[direct].completion);
  assert.equal(writtenProgress(s.tasks[direct]).length,0);
  const finish=confirmation(s,direct);
  assert.equal(finish.payload?.complete,true);
  assert(applyCollaboration(s,finish,human).ok);
  assert.equal(s.collaboration!.events.filter(e=>e.taskKey===direct&&e.type==='relay_reply_confirmed').length,1);
  assert.equal(writtenProgress(s.tasks[direct]).length,1);
}
{
  const s=structuredClone(source);
  response(s).round.reply='仅本机 请勿转发这段私人记录';
  assert(applyCollaboration(s,confirmation(s),human).ok);
  assert.equal(writtenProgress(s.tasks[taskId])[0].text,'已确认任务回复，详情见原文。');
}
const reject=(change:(s:Snapshot)=>void,id=taskId)=>{
  const s=structuredClone(source),saved=confirmation(s,id);
  change(s);
  if(response(s,id))assert.equal(canCompleteReply(s,id,response(s,id)),false);
  const before=structuredClone(s);
  assert.equal(applyCollaboration(s,saved,human).ok,false);
  assert.deepEqual(s,before);
};
reject(s=>{s.tasks[taskId].brief!.deliverable='带签章的纸质报告';});
reject(s=>{s.tasks[taskId].inputs!.push({at:'2100-01-01T00:00:00Z',text:'追加问题',id:'extra'});});
reject(s=>{s.collaboration!.tasks[taskId].dependencies=['extra'];});
reject(s=>{s.collaboration!.tasks[taskId].latestSubmissionId='pending';});
reject(s=>{s.collaboration!.tasks[taskId].status='in_review';});
reject(s=>{s.collaboration!.tasks[taskId].requiresRevalidation=true;});
reject(s=>{s.sessions['session-first'].runtime!.taskInputIds=[];});
reject(s=>{s.sessions['session-first'].runtime!.handedOffTo='new-session';});
reject(s=>{s.sessions['session-first'].runtime!.workItemId='child';});
reject(s=>{s.sessions['session-first'].runtime!.stoppedConfirmed=false;});
reject(s=>{s.sessions['session-first'].status='running';});
reject(s=>{s.collaboration!.specs.find(x=>x.key===direct)!.criteria=['现场逐项验收'];},direct);
reject(s=>{s.tasks[direct].brief={background:'',plan:'',criteria:[],deliverable:'打印稿'};},direct);
{
  const s=structuredClone(source);
  response(s).round.reply='相同编号的另一份回复';
  assert.equal(applyCollaboration(s,command,human).ok,false);
  assert(!s.tasks[taskId].completion);
}
console.log('PASS confirmed reply progress, independent appointments, shared todo, old acknowledgements, daily and weekly reports, stale results and delivery boundaries');
