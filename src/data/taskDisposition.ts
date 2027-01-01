import { readProjectById } from './projectUpdates';
import {canReopenTask} from './projections/taskLinks';
import type {WorkdeckDataSource} from './repository';
import type {Session,Snapshot} from './types';
import {currentRelayReply,relayReplyRef} from './relayReply';
import {interruptedDispatch,taskEndIssue} from './taskClosure';

export type TaskDisposition='complete'|'discard'|'reopen';
export function canSettleTask(snapshot:Snapshot,taskId:string,action:TaskDisposition) {
  const task=snapshot.tasks[taskId],state=snapshot.collaboration?.tasks[taskId];
  if(!task || state?.archived) return false;
  if(action==='reopen') return canReopenTask(snapshot,task);
  return !task.manualClosure && !task.completion && state?.status!=='done' && state?.status!=='cancelled'
    && !(action==='complete' && state?.status==='in_review');
}

type Commands=Pick<WorkdeckDataSource,'listProjects'|'cancelDispatch'|'collaborate'|'endTask'>;
function pendingDispatch(session:Session) {
  return session.origin==='dispatch' && (session.runtime ? session.runtime.stoppedConfirmed!==true
    : !['archived','cancelled','failed'].includes(session.status));
}
export function pendingTaskSessions(snapshot:Snapshot,taskId:string){
  return Object.values(snapshot.sessions).filter(s=>(s.runtime?.taskId??s.taskId)===taskId && pendingDispatch(s));
}

// Index executions once per snapshot. An older dispatch can still be running
// even if the task's own list of sessions has not caught up yet.
export function taskCheckMode(snapshot:Snapshot) {
  const pending=new Set(Object.values(snapshot.sessions).filter(pendingDispatch).map(s=>s.runtime?.taskId??s.taskId));
  return (taskId:string,action:'complete'|'reopen')=>{
    if (!canSettleTask(snapshot,taskId,action)) return;
    const task=snapshot.tasks[taskId],state=snapshot.collaboration?.tasks[taskId];
    if (task.owner==='agent' || state?.owner==='agent' || task.plannedAgentId || task.noteWork ||
        task.sessionIds.length || task.scheduleDispatch || task.manualClosure?.note || pending.has(taskId) ||
        state?.latestSubmissionId || state?.activeRunId || Object.keys(snapshot.orchestrations?.[taskId]?.items??{}).length)
      return 'confirm';
    return 'direct';
  };
}

// The user confirms a specific set of executions. A new round, changed
// requirement, or missing acknowledgement requires another review.
export async function settleTask(api:Commands,source:Snapshot,taskId:string,action:TaskDisposition,note=''){
  const projectId=source.project.id;
  const read=async()=>{
    const current=await readProjectById(api, projectId);
    if(!current?.tasks[taskId])throw Error('任务已变化，请重新打开。');
    return current;
  };
  let current=await read();
  const state=source.collaboration?.tasks[taskId];
  if(state?.version!==current.collaboration?.tasks[taskId]?.version)throw Error('任务有新进展，请重新核对。');
  const sessions=pendingTaskSessions(source,taskId);
  if(action==='reopen'){
    if(!canReopenTask(current,current.tasks[taskId])||!canReopenTask(source,source.tasks[taskId])||pendingTaskSessions(current,taskId).length)
      throw Error('这项任务的状态已变化，请打开任务核对。');
    const result=await api.collaborate({projectId,taskId,type:'reopen',expectedVersion:state?.version,
      idempotencyKey:crypto.randomUUID(),payload:{reason:'用户重新打开任务'}});
    if(!result.ok)throw Error(result.message||'未能重新打开任务。');
    return;
  }
  if(action==='discard'){
    // Preserve the exact reply/dispatch guard used by the receipt action. Never
    // turn an unanswered question into a confirmed reply or resend a failed turn.
    const reply=currentRelayReply(source,taskId);
    const target=interruptedDispatch(source,taskId)??(reply&&!reply.confirmed?relayReplyRef(reply):undefined);
    if(target){
      const result=await api.endTask(projectId,taskId,note.trim(),state?.version??1,target);
      if(!result.ok)throw Error(result.message||'废止未保存，请检查当前任务。');
      return;
    }
  }
  const validate=()=>{
    const record=current.collaboration?.tasks[taskId];
    if(current.tasks[taskId].title!==source.tasks[taskId].title || record?.specRevision!==state?.specRevision ||
       record?.latestSubmissionId!==state?.latestSubmissionId || record?.archived || record?.status==='done' ||
       current.tasks[taskId].manualClosure || current.tasks[taskId].completion)
      throw Error('任务已有变更，请重新核对。');
    if(action==='complete'&&record?.status==='in_review')throw Error('已提交正式成果，请在任务中验收。');
    for(const session of pendingTaskSessions(current,taskId)){
      const original=sessions.find(s=>s.id===session.id);
      if(!original||!session.runtime?.runId||session.runtime.runId!==original.runtime?.runId||
        session.runtime.projectId!==projectId||session.rounds.at(-1)?.id!==original.rounds.at(-1)?.id||
        session.runtime.controlPending||['unknown','submitting'].includes(session.dispatchPhase??'')){
        throw Error('执行状态已变化或尚未确认，请打开原会话核对。');
      }
    }
  };
  validate();
  for(const session of sessions){
    if(!pendingTaskSessions(current,taskId).some(s=>s.id===session.id))continue;
    const result=await api.cancelDispatch(session.id);
    if(!result.ok)throw Error(result.message||'未收到停止回执，请稍后重试。');
    current=await read();
    validate();
  }
  const issue=taskEndIssue(current,taskId);
  if(issue)throw Error(issue);
  const version=current.collaboration?.tasks[taskId]?.version??1;
  const task=current.tasks[taskId];
  const personal=task.personalChecklist&&state?.owner==='me'&&!task.sessionIds.length&&!state.latestSubmissionId&&
    !state.acceptedArtifactId&&!state.dependencies.length&&!Object.keys(current.orchestrations?.[taskId]?.items??{}).length;
  const result=action==='complete'&&personal&&!note.trim()
    ? await api.collaborate({type:'set_task_state',projectId,taskId,expectedVersion:version,
        idempotencyKey:crypto.randomUUID(),payload:{status:'done'}})
    : await api.endTask(projectId,taskId,note.trim(),version,{manual:action});
  if(!result.ok)throw Error(result.message||'任务状态未更新，请重新核对。');
}
