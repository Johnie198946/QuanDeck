import type {KnowledgeNote} from '../knowledgeNotes';
import {isUnreadReceipt,type ReceiptAnchor} from '../noteReceipts';
import {businessTaskFilter} from '../projectWorkflow';
import {resultExcerpt} from '../resultExcerpt';
import {isDiscarded} from '../taskClosure';
import {reviewableArtifact} from '../taskCloseout';
import {taskDisplayTitle} from '../taskDisplayTitle';
import type {Snapshot} from '../types';
import {taskKey} from '../workNote';
import {noteTaskProgress,noteTaskStatus} from './noteTaskProgress';
import {noteWorkGroups,type NoteWorkRow} from './noteWork';
import {pathLabel,taskScope,taskForTodo,progressSummary} from './projectProgress';
import {projectTaskStatuses} from './taskStatus';
import {taskDeadline} from '../agentScheduleTime';
import {visibleWork} from './visibleWork';
import {receiptPreview,type TaskPreview} from './taskPreview';
import {explicitTasks} from './noteConnections';

type Source=Pick<NoteWorkRow,'heading'|'files'|'taskId'|'title'|'done'|'attention'|'latest'|'request'|'material'|'status'|'reviewArtifact'|'progress'|'taskNext'|'steps'>;
type Live=ReturnType<typeof noteTaskProgress>[number];

function chatTask(note:KnowledgeNote,snapshot:Snapshot,row:Source,live?:Live){
  const {taskId,done,latest,request}=row;
  const task=snapshot.tasks[taskId],ledger=snapshot.collaboration?.tasks[taskId];
  const scope=taskScope(snapshot,task);
  const key=taskKey(scope.project,taskId);
  const progress=row.progress;
  const scheduled=!!task.scheduleDispatch&&!task.sessionIds.length&&!done&&
    snapshot.plans.some(p=>p.id===task.schedulePlanId&&!p.cancelled&&p.timing==='scheduled');
  const needsInput=!done&&(!!live?.pending||!!request);
  const review=row.reviewArtifact;
  const attention=!done&&(needsInput||!!review||row.attention);
  const unread=!!latest&&isUnreadReceipt(latest,note.readReceiptIds);
  const saved=!task.personalChecklist&&!task.sessionIds.length&&!task.scheduleDispatch&&!attention&&!done&&!task.plannedAgentId&&
    !task.workIntake&&!task.splitApproval&&!task.noteIntakeRequested&&task.inputs?.some(input=>input.noteSource?.noteId===note.id);
  const personal=!saved&&(ledger?.owner??task.owner)==='me'&&!task.scheduleDispatch&&!task.plannedAgentId&&
    !!(task.personalChecklist||task.workIntake||task.owner==='me');
  const status=noteTaskStatus(live,row.status);
  const dispatchNote=scheduled?'待定时派发':saved?'已保存，未派发':undefined;
  const recent=progress&&!review&&(!latest||progress.at>latest.at)?progress:undefined;
  const current=!!latest&&!needsInput&&!live&&!recent&&(!review||latest.entry?.artifactId===review);
  const excerpt=needsInput?request?.text:live?task.parallel?undefined:[live.progress.stage,live.progress.amount].filter(Boolean).join(' · '):
    review&&latest?.entry?.artifactId!==review?undefined:recent?(recent.nextStep?'下一步 · '+recent.nextStep:recent.text):row.material?.text||latest?.text;
  const taskNext=recent&&!done&&!needsInput&&!live&&row.taskNext&&(!latest||row.taskNext.at>latest.at)?
    row.taskNext.nextStep:undefined;
  const at=[task.createdAt,latest?.at,progress?.at,live?.at,request?.at].filter(Boolean).sort().at(-1)!;
  return {key,snapshot,task,scope,path:pathLabel(scope),title:row.heading??row.title,files:current?row.files?.length??0:0,at,status,dispatchNote,attention,unread,done,personal,
    result:current?{body:row.material?.text??'',files:row.files,edited:note.receiptEdits?.[latest.id]!==undefined}:undefined,
    steps:!done&&!needsInput&&!review?row.steps:undefined,
    request,latest,live,review,taskNext,deadline:taskDeadline(snapshot,task)?.display,preview:excerpt?resultExcerpt(excerpt,140):''};
}
export type ChatTask=ReturnType<typeof chatTask>;

// Project visual details only while the menu is open. No previous receipt
// metadata should compete with a newer update, live request or review.
export function chatPreview(row:ChatTask):TaskPreview|undefined{
  const {latest,result,steps}=row;
  if(result&&latest)return receiptPreview(latest,result.body,result.files,result.edited);
  if(steps?.length)return {lead:row.preview,view:{kind:'checks',items:steps,source:'任务分工'}};
}

/** One entry per (project, task). This read model never becomes an Agent turn.
 * Linked existing work has no permission to import a different note's replies. */
export function noteChatActivity(note:KnowledgeNote,projects:Snapshot[],anchors:ReceiptAnchor[]){
  const work=note.studio?.work;
  const linked=work?.intake&&!work.intake.pending&&work.intake.project===work.owner?.project?work.intake:undefined;
  const relevant=anchors.filter(a=>a.noteId===note.id);
  const ids=new Set(relevant.flatMap(a=>a.sources?.map(s=>s.projectId)??[]));
  if(linked?.linked.length)ids.add(linked.project);
  for(const link of note.relatedWork??[])if(link.kind==='task')ids.add(link.project);
  const sources=note.archivedAt?[]:projects.filter(s=>ids.has(s.project.id)&&!s.project.deletedAt).map(visibleWork);
  const groups=noteWorkGroups(note,sources,relevant);
  const running=noteTaskProgress(note.id,relevant,sources);
  const live=new Map<string,Live>();
  for(const row of running){
    const key=taskKey(row.project.project.id,row.taskId);
    if(row.pending||!live.get(key)?.pending)live.set(key,row);
  }
  const rows=groups.flatMap(({snapshot,rows})=>{
    const include=businessTaskFilter(snapshot);
    return rows.flatMap(row=>include(row.taskId)?
      [chatTask(note,snapshot,row,live.get(taskKey(snapshot.project.id,row.taskId)))]:[]);
  });
  const existing=new Set(rows.map(row=>row.key));
  for(const project of sources){
    const idSet=explicitTasks(note,project.project.id);
    if(!idSet.size)continue;
    const include=businessTaskFilter(project);
    const states=projectTaskStatuses(project,{notes:[note],lookup:taskForTodo(sources,undefined,[note])});
    const updates=states.updates();
    for(const id of idSet){
      const task=project.tasks[id],view=states.get(id);
      if(!task||!view||existing.has(taskKey(project.project.id,id))||!include(id)||
        (work?.owner?.sub&&work.owner.sub!==task.subprojectId&&
          !note.relatedWork?.some(r=>r.kind==='task'&&r.project===project.project.id&&r.task===id))||isDiscarded(task.manualClosure)||
        project.collaboration?.tasks[id]?.archived||(!task.manualClosure&&project.collaboration?.tasks[id]?.status==='cancelled'))continue;
      const {progress,taskNext}=progressSummary(updates.get(id));
      const {state,label:status}=view;
      rows.push(chatTask(note,project,{taskId:id,title:taskDisplayTitle(task,[]),done:state.done,
        status,progress,taskNext,reviewArtifact:reviewableArtifact(state),attention:state.root.pending||state.root.needsUpdate||state.root.returned}));
    }
  }
  rows.sort((a,b)=>Number(b.attention)-Number(a.attention)||Number(a.done)-Number(b.done)||
    Number(b.unread)-Number(a.unread)||b.at.localeCompare(a.at));
  return {groups,running,rows};
}
