import type {KnowledgeNote} from '../knowledgeNotes';
import {isUnreadReceipt,type ReceiptAnchor} from '../noteReceipts';
import {isBusinessTask} from '../projectWorkflow';
import {resultExcerpt} from '../resultExcerpt';
import {isDiscarded} from '../taskClosure';
import {reviewableArtifact,taskCloseouts} from '../taskCloseout';
import {taskDisplayTitle} from '../taskDisplayTitle';
import type {Snapshot} from '../types';
import {taskKey} from '../workNote';
import {noteTaskProgress,noteTaskStatus} from './noteTaskProgress';
import {noteWorkGroups,type NoteWorkRow} from './noteWork';
import {pathLabel,taskScope,progressByTask,taskForTodo,progressSummary} from './projectProgress';
import {personalTask,taskActivity} from './subprojects';
import {taskDeadline} from '../agentScheduleTime';
import {visibleWork} from './visibleWork';
import {explicitTasks} from './noteConnections';

type Source=Pick<NoteWorkRow,'taskId'|'title'|'done'|'attention'|'latest'|'request'|'material'|'status'|'reviewArtifact'|'progress'|'taskNext'>;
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
  const status=noteTaskStatus(task,live,scheduled?'待定时派发':saved?'已保存，未派发':row.status);
  const recent=progress&&!review&&(!latest||progress.at>latest.at)?progress:undefined;
  const excerpt=needsInput?request?.text:live?task.parallel?undefined:[live.progress.stage,live.progress.amount].filter(Boolean).join(' · '):
    review&&latest?.entry?.artifactId!==review?undefined:recent?(recent.nextStep?'下一步 · '+recent.nextStep:recent.text):row.material?.text||latest?.text;
  const taskNext=recent&&!done&&!needsInput&&!live&&row.taskNext&&(!latest||row.taskNext.at>latest.at)?
    row.taskNext.nextStep:undefined;
  const at=[task.createdAt,latest?.at,progress?.at,live?.at,request?.at].filter(Boolean).sort().at(-1)!;
  return {key,snapshot,task,scope,path:pathLabel(scope),title:row.title,at,status,attention,unread,done,personal,
    request,latest,live,review,taskNext,deadline:taskDeadline(snapshot,task)?.display,preview:excerpt?resultExcerpt(excerpt,140):''};
}
export type ChatTask=ReturnType<typeof chatTask>;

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
  const rows=groups.flatMap(({snapshot,rows})=>rows.flatMap(row=>isBusinessTask(snapshot,row.taskId)?
    [chatTask(note,snapshot,row,live.get(taskKey(snapshot.project.id,row.taskId)))]:[]));
  const existing=new Set(rows.map(row=>row.key));
  for(const project of sources){
    const idSet=explicitTasks(note,project.project.id);
    if(!idSet.size)continue;
    const states=taskCloseouts(project);
    const updates=progressByTask(project,{notes:[note],lookup:taskForTodo(sources,undefined,[note])});
    for(const id of idSet){
      const task=project.tasks[id],state=states.get(id);
      if(!task||!state||existing.has(taskKey(project.project.id,id))||!isBusinessTask(project,id)||
        (work?.owner?.sub&&work.owner.sub!==task.subprojectId&&
          !note.relatedWork?.some(r=>r.kind==='task'&&r.project===project.project.id&&r.task===id))||isDiscarded(task.manualClosure)||
        project.collaboration?.tasks[id]?.archived||(!task.manualClosure&&project.collaboration?.tasks[id]?.status==='cancelled'))continue;
      const {progress,taskNext}=progressSummary(updates.get(id));
      const status=taskActivity(state.root.label,personalTask(project,task,state),state.done,!!progress);
      rows.push(chatTask(note,project,{taskId:id,title:taskDisplayTitle(task,[]),done:state.done,
        status,progress,taskNext,reviewArtifact:reviewableArtifact(state),attention:state.root.pending||state.root.needsUpdate||state.root.returned}));
    }
  }
  rows.sort((a,b)=>Number(b.attention)-Number(a.attention)||Number(a.done)-Number(b.done)||
    Number(b.unread)-Number(a.unread)||b.at.localeCompare(a.at));
  return {groups,running,rows};
}
