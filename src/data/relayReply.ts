import { taskKey } from './collaboration';
import { currentDeliverySlots } from './deliveryContract';
import { noteDefaultDelivery, noteReplyDelivery, noteRequirement } from './noteRequirement';
import type { RuntimeExecutionMeta } from './runtimeContracts';
import { declaredOutcomeTemplate } from './outcomeNoteTemplate';
import { markdownFileReferences } from './projectFilePath';
import type { Session, Snapshot, Task } from './types';

/** A replied turn is available for human acknowledgement independently of artifact acceptance. */
export function relayReplyRound(session: Session) {
  const rt = session.runtime;
  if (!rt?.relay || rt.purpose !== 'execution' || session.linkedAsHistory || !rt.runId ||
      !rt.finalReplyId || rt.request || Object.keys(rt.requests ?? {}).length ||
      rt.controlPending || rt.disconnected || session.failure || session.dispatchPhase !== 'acknowledged') return;
  const settled = session.status === 'waiting_reply' || session.status === 'archived' ||
    (session.status === 'paused' && rt.reviewWaitInterrupted && rt.stoppedConfirmed);
  const reply = session.rounds.at(-1);
  if (settled && reply?.id === rt.finalReplyId && reply.reply.trim()) return reply;
}

export function preservePublicRelayReply(session:Session) {
  const reply=relayReplyRound(session);
  const runtime=session.runtime;
  if(!reply || !runtime)return;
  const history=runtime.publicReplyIds ??= [];
  if(!history.includes(reply.id))history.push(reply.id);
}

export function currentRelayReply(snapshot: Snapshot, taskId: string, itemId?: string) {
  const task = snapshot.tasks[taskId];
  if (!task || task.manualClosure || task.completion || snapshot.project.deletedAt) return;
  const sessions = Object.values(snapshot.sessions).filter(session => session.taskId === taskId &&
    !session.linkedAsHistory && session.runtime?.taskId === taskId && session.runtime.projectId === snapshot.project.id &&
    session.runtime.workItemId === itemId && session.runtime.purpose === 'execution');
  // A new dispatch supersedes the answer being read in another window.
  if (sessions.some(session => ['queued','pending','running'].includes(session.status))) return;
  const latest = sessions.sort((a,b) => (b.startedAt || b.lastActivity).localeCompare(a.startedAt || a.lastActivity))[0];
  const round = latest && relayReplyRound(latest);
  if (!round) return;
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

type RelayReply = NonNullable<ReturnType<typeof currentRelayReply>>;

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
  if (!task?.inputs?.some(input => input.noteSource) || task.noteIntakeRequested || task.noteWork?.waitsFor.length) return;
  if (record && (record.archived || record.activeRunId || record.latestSubmissionId || record.requiresRevalidation ||
      record.legacyCompletion || record.acceptedArtifactId || record.blockReason ||
      record.dependencies.length || !['ready','draft','paused'].includes(record.status))) return;
  if (Object.keys(snapshot.orchestrations?.[taskId]?.items ?? {}).length || currentDeliverySlots(snapshot,taskId).length) return;
  const reply = currentRelayReply(snapshot,taskId);
  if (!reply) return;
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
    if (!task.inputs.some(input => input.noteSource && !input.noteSource.answerRef &&
        replyIncludesNoteInput(runtime,input.id,reply.round.at))) return;
    const contracts=[task.brief?.deliverable,snapshot.projectPlanning?.tasks[taskId]?.deliverable].filter(Boolean);
    if(contracts.some(value=>value!==noteDefaultDelivery&&value!==noteReplyDelivery))return;
    const deliverable=contracts[0];
    if(task.inputs.some(i=>i.noteSource?.answerRef) || Object.values(snapshot.outputs??{}).some(o=>o.taskId===taskId))return;
    if(record && record.specRevision>1 && deliverable!==noteReplyDelivery)return;
    if(task.inputs.some(i=>!i.autoReviewCheckpointId && !i.noteSource &&
      ![noteReplyDelivery,noteDefaultDelivery].includes(noteRequirement(i.text).deliverable)))return;
    const spec = ledger?.specs.find(row => row.key === taskId && row.revision === record?.specRevision);
    const requirement = spec?.goal || task.originalTitle || task.title;
    // Older paper-plane tasks stored the generic delivery and cloned the goal
    // into criteria. The reviewed round is the result when there is no separate
    // contract. Never infer completion for an edited specification or a file.
    const inferred = noteRequirement(requirement).deliverable;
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
