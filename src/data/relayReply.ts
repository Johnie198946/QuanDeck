import { hasSavedChecks, requiredDeliveries } from './projections/taskRequirements';
import {parallelMergeSession,parallelView} from './parallelTask';
import {relayReplyRound} from './relayRound';
export {relayReplyRound,preservePublicRelayReply} from './relayRound';
import { taskKey } from './collaboration';
import { currentDeliverySlots } from './deliveryContract';
import { noteDefaultDelivery, noteReplyDelivery, noteRequirement } from './noteRequirement';
import type { RuntimeExecutionMeta } from './runtimeContracts';
import { declaredOutcomeTemplate } from './outcomeNoteTemplate';
import { markdownFileReferences } from './projectFilePath';
import { isTaskExecution, rootExecution } from './sessionHistory';
import type { Session, Snapshot, Task } from './types';

export function currentRelayReply(snapshot: Snapshot, taskId: string, itemId?: string) {
  const task = snapshot.tasks[taskId];
  if (!task || task.manualClosure || snapshot.deletedTasks?.[taskId] || snapshot.project.deletedAt ||
      (task.routing?.master && (!task.routing.master.delivered || task.routing.master.halted)) ||
      (task.parallel && (itemId || !task.parallel.merge))) return;
  // A completed task keeps its original, run-scoped result readable. Never
  // replace it with a different round or use that result to confirm a child.
  const completion=task.completion;
  if(completion){
    if(itemId || completion.reason!=='reply')return;
    const source=task.personalRecords?.find(entry=>entry.id===completion.progressId)?.progressOrigin;
    if(source?.kind!=='reply' || !task.sessionIds.includes(source.sessionId))return;
    const session=snapshot.sessions[source.sessionId],rt=session?.runtime;
    if(!rt?.relay || !isTaskExecution(snapshot,session,taskId) ||
        rt.runId!==source.runId || rt.confirmedReplyId!==source.roundId)return;
    const round=session.rounds.find(row=>row.id===source.roundId);
    if(round)return {session,round,confirmed:true};
    return;
  }
  const sessions = Object.values(snapshot.sessions).filter(session => !session.runtime?.retiredOnReopen && isTaskExecution(snapshot,session,taskId,itemId));
  // A new dispatch supersedes the answer being read in another window.
  if (sessions.some(session => ['queued','pending','running'].includes(session.status))) return;
  const latest = sessions.sort((a,b) => (b.startedAt || b.lastActivity).localeCompare(a.startedAt || a.lastActivity))[0];
  if (task.parallel && latest!==parallelMergeSession(snapshot,task)) return;
  const round = latest && relayReplyRound(latest);
  if (!round) return;
  // Reopening preserves progress, but must never offer the already consumed
  // result again, even when the provider's clock was ahead of the local one.
  if (!itemId && task.personalRecords?.some(({progressOrigin:ref})=>ref?.kind==='reply' &&
    ref.sessionId===latest.id && ref.runId===latest.runtime?.runId && ref.roundId===round.id))return;
  const scope = taskKey(taskId,itemId);
  const superseded = snapshot.collaboration?.events.some(event => event.taskKey === scope &&
    (event.type === 'task_reopened' || event.type === 'spec_revised') && event.at >= round.at);
  if (!superseded) return {session:latest, round, confirmed:latest.runtime!.confirmedReplyId === round.id};
}

export function replyIncludesNoteInput(runtime: RuntimeExecutionMeta, inputId: string, at: string) {
  const delivery = runtime.controlDeliveries?.[(runtime.workItemId?'item-input:':'input:') + inputId];
  return runtime.taskInputIds?.includes(inputId) ||
    (delivery?.status === 'sent' && Date.parse(at) >= Date.parse(delivery.sentAt || delivery.at));
}

/** Closing the client can pause a completed turn while it waits for review.
 * A real failure, superseded round or different execution still needs action. */
export function returnedRelayReply(snapshot:Snapshot,taskId:string,itemId:string|undefined,session?:Session) {
  if(!session?.runtime?.relay || (session.status!=='waiting_reply' && session.status!=='archived' && !session.runtime.reviewWaitInterrupted) ||
    session.runtime.incident?.kind==='failure' && session.runtime.incident.status==='open')return;
  const reply=currentRelayReply(snapshot,taskId,itemId);
  return reply?.session.id===session.id?reply:undefined;
}

/** Runtime relays keep the collaboration record ready until a separate
 * submission. Scope live work and visible replies to the task's own execution. */
export function relayTaskProgress(snapshot:Snapshot,taskId:string) {
  const task=snapshot.tasks[taskId],record=snapshot.collaboration?.tasks[taskId];
  if(!task?.sessionIds.length || task.manualClosure || task.completion || snapshot.project.deletedAt)return;
  if(record && (record.status!=='ready' || record.archived || record.latestSubmissionId || record.requiresRevalidation ||
      record.legacyCompletion || record.blockReason || record.activeRunId || record.acceptedArtifactId))return;
  const evidence=task.inputs?.filter((i,index)=>i.noteSource || index===0 && task.splitApproval?.outlineId);
  const master=task.routing?.master;
  if(master && !master.delivered && (master.issue || master.phase==='planning')){
    const blocked=master.issue || ['unknown','rejected'].includes(snapshot.sessions[master.sessionId]?.dispatchPhase??'');
    const label=master.stopped?'已停止':blocked?'主会话待核对':'理解任务与拆分';
    return {state:blocked?'parallel_blocked' as const:'running' as const,label,phase:label,receipts:[]};
  }
  if(task.parallel && !task.parallel.merge) {
    const view=parallelView(snapshot,task);
    if (view) return {state:(view.label==='正在整理结果'||view.label==='并行执行中')?'running' as const:'parallel_blocked' as const,
      label:view.label+' · '+view.sources.length+'/'+view.rows.length,
      receipts:view.rows.map(row=>!!row.source),phase:view.label};
  }
  // Tasks created directly in a project carry their requirement on the task,
  // not in a note input. Acknowledged execution is their evidence. Split and
  // note tasks still have to match the original input of that dispatch.
  const direct=!task.parallel&&!task.splitApproval&&!task.noteWork&&!evidence?.length;
  const execution=rootExecution(snapshot,task);
  const runtime=execution?.runtime;
  if(!execution || !runtime?.relay || runtime.handedOffTo || execution.dispatchPhase!=='acknowledged' || runtime.disconnected || execution.failure)return;
  if(!runtime.stoppedConfirmed && ['pending','queued','running'].includes(execution.status) && (direct || task.parallel || evidence?.some(i=>runtime.taskInputIds?.includes(i.id))))
    return execution.status==='running'?{state:'running' as const,label:'进行中'}:{state:'queued' as const,label:'排队中'};
  // A legacy snapshot may have a running execution before its first ledger
  // record. Reporting it must never make a reply eligible for delivery.
  if(!record)return;
  const answer=currentRelayReply(snapshot,taskId);
  if(!answer || answer.session.id!==execution.id || (!direct && !task.parallel && !evidence?.some(i=>replyIncludesNoteInput(runtime,i.id,answer.round.at))) ||
      task.inputs?.some(i=>!i.autoReviewCheckpointId && Date.parse(i.at)>Date.parse(answer.round.at)))return;
  // Acknowledging an intermediate answer leaves the task open. A stopped
  // review session still owns its answer, but is no longer doing work.
  return answer.confirmed ? {state:'reply_confirmed' as const,label:execution.status==='paused'?'已暂停':'进行中'} :
    {state:'reply_pending' as const,label:task.parallel?'结果已生成':'回复待确认'};
}

// Only the confirmed reply of the still-current task can seed a first delivery.
// A work item, a later request, or a version under review must keep its own text.
export function confirmedDeliveryReply(snapshot:Snapshot,taskId:string,itemId?:string|null){
  if(itemId || relayTaskProgress(snapshot,taskId)?.state!=='reply_confirmed')return;
  return currentRelayReply(snapshot,taskId)?.round;
}

// Keep the original link for the run-scoped host reader, which verifies the real path before opening it.
function localHtmlFile(address:string) {
  let path=address;
  if(/^file:/iu.test(path)){
    try {const url=new URL(path);if(url.hostname && url.hostname!=='localhost')return;path=url.pathname;}
    catch{return;}
  } else if(/^[a-z][a-z0-9+.-]*:/iu.test(path) && !/^[a-z]:[\\/]/iu.test(path))return;
  try{path=decodeURIComponent(path).replace(/\\/gu,'/');}catch{return;}
  if(path.startsWith('//') || /[?#\u0000-\u001f]/u.test(path) || path.split('/').includes('..') || !/\.html?$/iu.test(path))return;
  return path.split('/').at(-1);
}

export type RelayReply = NonNullable<ReturnType<typeof currentRelayReply>>;
export interface RelayReplyRef { sessionId:string; runId:string; roundId:string }

export function relayReplyRef(reply:RelayReply): RelayReplyRef {
  return {sessionId:reply.session.id,runId:reply.session.runtime!.runId!,roundId:reply.round.id};
}

export function matchesRelayReply(reply:RelayReply, ref:Partial<RelayReplyRef>) {
  return reply.session.id===ref.sessionId && reply.session.runtime!.runId===ref.runId && reply.round.id===ref.roundId;
}

function replyConfirmationTime(snapshot: Snapshot, taskId: string, reply: RelayReply) {
  if (!reply.confirmed) return;
  const identity = JSON.stringify([reply.session.id, reply.session.runtime!.runId, reply.round.id]);
  return snapshot.collaboration?.events.find(event => event.taskKey === taskId &&
    event.type === 'relay_reply_confirmed' && event.detail === identity)?.at;
}

/** Use the same scoped HTML delivery for the notebook, the agenda and the task board. */
export function noteBriefingReply(snapshot: Snapshot, task: Task, reply: RelayReply) {
  const runtime = reply.session.runtime!;
  if (declaredOutcomeTemplate({},[task]) !== 'briefing' || !runtime.runId || !task.sessionIds.includes(reply.session.id)) return;
  if (!task.inputs?.some(input => input.noteSource && replyIncludesNoteInput(runtime,input.id,reply.round.at))) return;
  const files = new Map<string, {name:string; path:string}>();
  for (const {address,image} of markdownFileReferences(reply.round.reply)) {
    const name = !image && localHtmlFile(address);
    if (name) files.set(address,{name,path:address});
  }
  if (!files.size) return;
  const confirmedAt = replyConfirmationTime(snapshot,task.id,reply);
  if (reply.confirmed && !confirmedAt) return;
  return {runId:runtime.runId, files:[...files.values()], confirmedAt};
}

/** A note may deliver its requested answer or HTML briefing in the final reply. Formal artifacts retain their review lifecycle. */
export function noteQueryOutcome(snapshot: Snapshot, taskId: string) {
  const task = snapshot.tasks[taskId];
  const ledger = snapshot.collaboration;
  const record = ledger?.tasks[taskId];
  if(task?.completion?.reason==='reply' && !record?.archived && record?.status==='done'){
    const reply=currentRelayReply(snapshot,taskId);
    if(reply)return {confirmed:true,confirmedAt:task.completion.at,label:'已完成' as const,
      text:reply.round.reply,at:reply.round.at};
    return;
  }
  const split=!!task?.splitApproval?.outlineId && snapshot.projectPlanning?.approvedOutlines?.some(
    row=>row.id===task.splitApproval!.outlineId && row.projectId===snapshot.project.id);
  if (!task?.inputs?.length || (!split && !task.inputs.some(input=>input.noteSource)) ||
      task.noteIntakeRequested || task.noteWork?.waitsFor.length) return;
  if (record && (record.archived || record.activeRunId || record.latestSubmissionId || record.requiresRevalidation ||
      record.legacyCompletion || record.acceptedArtifactId || record.blockReason ||
      record.dependencies.length || !['ready','draft','paused'].includes(record.status))) return;
  if (Object.keys(snapshot.orchestrations?.[taskId]?.items ?? {}).length || currentDeliverySlots(snapshot,taskId).length) return;
  const reply = currentRelayReply(snapshot,taskId);
  if (!reply) return;
  if(hasSavedChecks(snapshot,taskId))return;
  const runtime = reply.session.runtime!;
  if (!task.sessionIds.includes(reply.session.id) || task.inputs.some(input =>
      !input.autoReviewCheckpointId && Date.parse(input.at) > Date.parse(reply.round.at))) return;
  let confirmedAt: string | undefined;
  if (declaredOutcomeTemplate({},[task]) === 'briefing') {
    if (Object.values(snapshot.outputs ?? {}).some(output => output.taskId === taskId)) return;
    const briefing = noteBriefingReply(snapshot,task,reply);
    if (!briefing) return;
    confirmedAt = briefing.confirmedAt;
  } else {
    if (!task.inputs.some((input,index) => (input.noteSource || split && index===0) && !input.noteSource?.answerRef &&
        replyIncludesNoteInput(runtime,input.id,reply.round.at))) return;
    const contracts=requiredDeliveries(snapshot,taskId);
    if(contracts.some(value=>value!==noteDefaultDelivery&&value!==noteReplyDelivery))return;
    const deliverable=contracts[0];
    if(task.inputs.some(i=>i.noteSource?.answerRef) || Object.values(snapshot.outputs??{}).some(o=>o.taskId===taskId))return;
    if(record && record.specRevision>1 && deliverable!==noteReplyDelivery)return;
    if(task.inputs.some((i,index)=>!i.autoReviewCheckpointId && !i.noteSource && !(split && index===0) &&
      ![noteReplyDelivery,noteDefaultDelivery].includes(noteRequirement(i.text).deliverable)))return;
    const spec = ledger?.specs.find(row => row.key === taskId && row.revision === record?.specRevision);
    const requirement = spec?.goal || task.originalTitle || task.title;
    // Older paper-plane tasks stored the generic delivery and cloned the goal
    // into criteria. The reviewed round is the result when there is no separate
    // contract. Never infer completion for an edited specification or a file.
    // A split can inherit a long parent brief (including other deliverables).
    // Only the approved child contract decides if its own reply is sufficient.
    const inferred = noteRequirement(requirement).deliverable;
    if(split && ![noteDefaultDelivery,noteReplyDelivery].includes(noteRequirement(task.title+'\n'+requirement).deliverable))return;
    if (inferred !== noteReplyDelivery && inferred !== noteDefaultDelivery) return;
    if (deliverable===noteDefaultDelivery || (!deliverable && inferred!==noteReplyDelivery)) {
      if (deliverable !== noteDefaultDelivery || task.owner !== 'agent' ||
          spec?.reason !== 'note-requirement' || spec.revision !== 1 ||
          spec.criteria.join('\n') !== spec.goal) return;
    }
    confirmedAt = replyConfirmationTime(snapshot,taskId,reply);
    if(reply.confirmed && !confirmedAt && ledger?.events.some(e=>e.type==='relay_reply_confirmed' && e.taskKey===taskId))return;
  }
  return {confirmed:reply.confirmed, confirmedAt, label:reply.confirmed ? '已完成' as const : '回复待确认' as const,
    text:reply.round.reply, at:reply.round.at};
}
