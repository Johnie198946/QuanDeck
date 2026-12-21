import type { LedgerRow } from './collaboration';
import type { PlanItem,Snapshot } from './types';
import {taskScheduleAt} from './agentScheduleTime';
import {clean,hasSecret,isLocalOnly} from './chat/privacy';
import type { ScheduleAssociation } from './noteTodos';
import { currentRelayReply, noteQueryOutcome, relayTaskProgress, replyIncludesNoteInput } from './relayReply';
import { planRoots, writtenProgress, type ProgressPoint } from './projections/projectProgress';
import { currentChangeRequest } from './deliveryReview';
import { hashText } from './contentHash';
import { resultExcerpt } from './resultExcerpt';

export function memoryExcerpt(value:string, max=220) {
  const plain = value.replace(/^\s*\|.*\|\s*$/gm,'').replace(/(?:~~~|```)html\b[\s\S]*?(?:~~~|```)/gi,'')
    .replace(/<!doctype html\b[\s\S]*?<\/html>|<html\b[\s\S]*?<\/html>/gi,'').trim();
  return plain ? resultExcerpt(plain,max) : value.trim() ? '查看原文中的图表或网页' : '';
}

export const workStateNames: Record<string,string> = {
  waiting_input:'等待答复',waiting_permission:'等待授权',paused:'已暂停',failed:'执行失败',lost:'执行中断',
  queued:'排队中',blocked:'有阻碍',changes_requested:'待修改',needs_revalidation:'需复核',
  cancelled:'已取消',draft:'待明确',running:'进行中',ready:'待开始',done:'已完成',in_review:'待验收',
  updated:'有进展',reply_pending:'回复待确认',reply_confirmed:'回复已确认',query_complete:'问答完成',
  archived:'已归档',closed:'已结束',accepted:'已验收',
};
export const workActions:Record<string,string> = {
  needs_revalidation:'recheck_delivery',blocked:'resolve_blocker',changes_requested:'revise_delivery',
  in_review:'review_delivery',waiting_input:'answer_question',waiting_permission:'decide_permission',
  paused:'resume_when_ready',failed:'inspect_failure',lost:'inspect_failure',draft:'clarify_scope',
  ready:'start_work',updated:'continue_work',reply_pending:'confirm_reply',reply_confirmed:'check_remaining_work',
};

export type MemoryProgress = Pick<ProgressPoint,'id'|'at'|'text'|'origin'|'nextStep'|'noteId'|'correctsProgressId'> & {
  planId?:string;todoId?:string;
  /** Calendar instant, distinct from the instant the user recorded the update. */
  scheduledAt?:string;dayEnd?:boolean;
};
export type TodoUpdate = MemoryProgress & {todoId:string;association?:ScheduleAssociation} & (
  {taskId:string;title?:never;done?:never}|{taskId?:never;title:string;done:boolean}
);
export function calendarInstant(snapshot:Snapshot,plan:PlanItem){
  if(plan.timing==='immediate'&&(!plan.reminder||plan.reminder.source==='default'))return;
  try{
    const at=taskScheduleAt(snapshot,plan);
    if(Number.isFinite(at))return {scheduledAt:new Date(at).toISOString(),dayEnd:Date.parse(plan.scheduleDayEndAt??'')===at||undefined};
  }catch{ /* A damaged legacy time must not turn the progress timestamp into a deadline. */ }
}
// Progress ids are local to the originating schedule item or note checkbox.
// A correction in one stream must never hide an entry in another.
export function progressIdentity(point:MemoryProgress,id=point.id) {
  return JSON.stringify([point.origin,point.planId,point.noteId,point.todoId,id]);
}
export function supersededProgress(points:MemoryProgress[]) {
  const keys=new Set(points.flatMap(p=>p.correctsProgressId?[progressIdentity(p,p.correctsProgressId)]:[]));
  return (point:MemoryProgress)=>keys.has(progressIdentity(point));
}

/** A progress link shares a single statement, never a local command or a
 * credential. A hidden correction must still invalidate what it corrected. */
export function projectUpdates<T extends MemoryProgress&{title?:string}>(points:T[]):T[]{
  const visible:T[]=[],hidden:string[]=[];
  const safe=(s?:string)=>s&&!isLocalOnly(s)&&!hasSecret(s)?clean(s):undefined;
  for(const point of points){
    const text=safe(point.text),title=safe(point.title);
    if(!text||point.title!==undefined&&!title){
      if(point.correctsProgressId)hidden.push(progressIdentity(point,point.correctsProgressId));
      continue;
    }
    const nextStep=safe(point.nextStep);
    visible.push({...point,text,...(title&&{title}),nextStep});
  }
  if(!hidden.length)return visible;
  const byKey=new Map(visible.map(p=>[progressIdentity(p),p]));
  for(const key of hidden){
    const point=byKey.get(key);
    byKey.delete(key);
    if(point?.correctsProgressId)hidden.push(progressIdentity(point,point.correctsProgressId));
  }
  return [...byKey.values()];
}
const liveRun = new Set(['queued','running','waiting_input','waiting_permission','paused']);

/** This is the read side of the existing task, reply, plan and review commands.
 * Keep work state, public progress, and formal acceptance independent. */
export function projectWorkFacts(snapshot:Snapshot, rows:LedgerRow[], todos=snapshot.project.notebookMemory?.todoUpdates) {
  const progress = new Map<string,MemoryProgress[]>();
  const schedules = new Map<string,{id:string;date:string;start:string;minutes:number;kind:string}[]>();
  const byKey = new Map(rows.map(row=>[row.key,row]));
  function add(key:string, point:MemoryProgress) {
    if(!byKey.has(key) || !Number.isFinite(Date.parse(point.at)) || !point.text.trim())return;
    const list = progress.get(key)??[];
    list.push(point);progress.set(key,list);
  }
  const resolve=planRoots(snapshot);
  for(const plan of snapshot.plans) {
    if (plan.cancelled) continue;
    const root=resolve(plan);
    if(!root?.taskId||root.cancelled)continue;
    const key=root.workItemId ? root.taskId+'::'+root.workItemId : root.taskId;
    if(!byKey.has(key))continue;
    if(!plan.completedAt && plan.timing!=='immediate'){
      const list = schedules.get(key)??[];
      list.push({id:plan.id,date:plan.date??snapshot.date,start:plan.start,minutes:plan.minutes??0,kind:plan.kind});
      schedules.set(key,list);
    }
    const schedule=plan.progress?.length?calendarInstant(snapshot,plan):undefined;
    for(const {id,at,text,nextStep,correctsProgressId} of plan.progress??[])
      add(key,{id,at,text,nextStep:plan.completedAt?undefined:nextStep,correctsProgressId,planId:plan.id,origin:'schedule',...schedule});
  }
  for (const {taskId,todoId,association,...point} of todos??[]) {
    if (!taskId||!snapshot.tasks[taskId])continue;
    const current=association ? association.projectId===snapshot.project.id&&association.taskId===taskId :
      snapshot.tasks[taskId].inputs?.some(i=>i.noteSource?.noteId===point.noteId && i.noteSource?.todoId===todoId);
    if(current)add(taskId,{...point,todoId});
  }
  const reviews=new Map(snapshot.collaboration?.reviews.map(item=>[item.submissionId,item]));
  const groups=new Map(snapshot.projectPlanning?.subprojects?.map(group=>[group.id,group.name]));
  const checkpoints=new Map(snapshot.collaboration?.checkpoints.map(item=>[item.key,item]));
  function read(row:LedgerRow) {
    const task=snapshot.tasks[row.taskId];
    const root= !row.workItemId && task;
    if(root)for(const point of writtenProgress(root))add(row.key,point);
    const updates=projectUpdates([...new Map((progress.get(row.key)??[]).map(point=>[progressIdentity(point),point])).values()])
      .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id));
    const corrected=supersededProgress(updates);
    const latest=updates.find(point=>!corrected(point));
    const checkpoint=checkpoints.get(row.key);
    const stale=!!(row.requiresRevalidation || row.legacyCompletion || row.handoff?.stale || row.freshness==='stale');
    const review=row.latestSubmissionId ? reviews.get(row.latestSubmissionId) : undefined;
    const returned=currentChangeRequest(row,row.submission,review);
    const closed=!!task?.manualClosure || row.archived || row.status==='cancelled';
    const accepted=!!(row.status==='done' && row.acceptedArtifactId && !stale && row.freshness==='current'
      && row.submission?.artifactId===row.acceptedArtifactId && review?.verdict==='accepted');
    // A public answer can finish a simple query only. It never satisfies an artifact contract.
    const tree=row.workItemId ? snapshot.orchestrations?.[row.taskId] : undefined;
    const child=row.workItemId ? tree?.items[row.workItemId] : undefined;
    const attempt=child?.attemptIds.at(-1);
    const execution=attempt && tree?.attempts[attempt];
    const sessions=row.workItemId
      ? execution && execution.workItemId===row.workItemId ? [execution.sessionId] : []
      : task?.sessionIds??[];
    const answer=!closed && !stale && !row.latestSubmissionId && sessions.length ?
      currentRelayReply(snapshot,row.taskId,row.workItemId) : undefined;
    const inputs=(root || child)?.inputs??[];
    const noteInputs=inputs.filter(i=>i.noteSource);
    const source=answer && [...noteInputs].reverse().find(i=>replyIncludesNoteInput(answer.session.runtime!,i.id,answer.round.at));
    const valid=answer && (!noteInputs.length || source) && sessions.includes(answer.session.id)
      && !inputs.some(i=>!i.autoReviewCheckpointId && Date.parse(i.at)>Date.parse(answer.round.at));
    const reply=answer && valid ? {
      at:answer.round.at, roundId:answer.round.id, runId:answer.session.runtime!.runId!, sessionId:answer.session.id,
      ...(source?.noteSource && {noteId:source.noteSource.noteId, inputId:source.id}),
      confirmed:answer.confirmed, hash:hashText(answer.round.reply), excerpt:memoryExcerpt(answer.round.reply),
    }:undefined;
    const query=root && reply ? noteQueryOutcome(snapshot,row.taskId) : undefined;
    const queryDone=!!query?.confirmed;
    const live=row.status==='running' && row.run && liveRun.has(row.run.status) ? row.run : undefined;
    const relay=!row.workItemId && row.status==='ready' && !reply && sessions.length ? relayTaskProgress(snapshot,row.taskId) : undefined;
    let state:string=row.status;
    if(row.archived)state='archived';
    else if(task?.manualClosure)state='closed';
    else if(row.status==='cancelled')state='cancelled';
    else if(returned && !live && !row.requiresRevalidation && !row.blockReason)state='changes_requested';
    else if(stale)state='needs_revalidation';
    else if(accepted)state='accepted';
    else if(live)state=live.status;
    else if(row.status==='running' || row.status==='blocked' || row.status==='in_review' || row.status==='done')state=row.status;
    else if(returned)state='changes_requested';
    else if(queryDone)state='query_complete';
    else if(reply)state=reply.confirmed?'reply_confirmed':'reply_pending';
    else if(relay)state=relay.state;
    else if((latest || checkpoint) && (state==='ready' || state==='draft'))state='updated';
    const settled=closed || queryDone || (row.status==='done' && !stale);
    const group=task?.subprojectId && groups.get(task.subprojectId);
    const nextStep=!settled && !stale && !returned && !row.latestSubmissionId && !row.blockReason &&
      (state==='updated' || state==='running' || state==='reply_confirmed') ? latest?.nextStep : undefined;
    return {key:row.key,state,label:workStateNames[state]??state,settled,accepted,stale,
      ...(group && {subproject:{id:task!.subprojectId!,name:group}}),
      updates,latest,reply:reply && {...reply,confirmedAt:query?.confirmedAt},nextStep,checkpoint,returned,live,
      plans:(schedules.get(row.key)??[]).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start)),
      next:settled ? undefined : workActions[state]??'await_progress'};
  }
  return new Map(rows.map(row=>[row.key,read(row)]));
}
export type ProjectWorkFact = ReturnType<typeof projectWorkFacts> extends Map<string,infer T>?T:never;
