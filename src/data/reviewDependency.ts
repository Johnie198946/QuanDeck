import {independentFlightLookup} from './noteWorkSharing';
import type { BlockedTaskInput } from './blockedTask';
import { isCollaborationArtifactFresh, type CollaborationCheckpoint } from './collaboration';
import { waitingQuestion } from './derive';
import { hashText } from './contentHash';
import { goalDeliveryReadiness } from './goalDelivery';
import type { RuntimeExecutionMeta } from './runtimeContracts';
import { readRuntimeSubmission } from './runtimeSubmission';
import type { Session, Snapshot } from './types';

interface ReviewWait {
  peerTaskId: string;
  checkpointId: string;
  reason: string;
}
export type ReviewDependencyState =
  | (ReviewWait & {status:'waiting'|'unavailable'; input?:undefined})
  | (ReviewWait & {status:'ready'; input:BlockedTaskInput; replayOnly?:boolean});

function recordedEnvelope(session:Session, id:string) {
  const text = session.rounds.find(round => round.id === id)?.reply;
  const parsed = text && readRuntimeSubmission(text);
  return parsed && 'envelope' in parsed ? parsed.envelope : undefined;
}

// Old releases persisted the authenticated overlap in the original bound round but
// did not store a machine-readable wait flag. Only migrate explicit deferred checks.
function checkpointPeer(checkpoint:CollaborationCheckpoint, session:Session, messageId:string) {
  if (checkpoint.reviewPeerTaskId) return checkpoint.reviewPeerTaskId;
  if (!checkpoint.remaining.length || !checkpoint.remaining.every(line =>
    /^(?:待|等(?:待)?).{1,160}(?:交付|交回|提交|产出|完成).{0,12}(?:后|再).{0,10}(?:核对|验证|复核|检查)/u.test(line.trim()))) return;
  const envelope = recordedEnvelope(session,messageId);
  if (envelope?.kind !== 'checkpoint' || envelope.binding.runId !== checkpoint.runId ||
      envelope.binding.taskId !== checkpoint.key || envelope.binding.projectId !== session.runtime?.projectId) return;
  const overlap = envelope.payload.overlap as {taskId?:unknown;mine?:unknown;waitForResult?:unknown} | undefined;
  if (typeof overlap?.mine==='string' && independentFlightLookup(overlap.mine)) return;
  return typeof overlap?.taskId === 'string' && overlap.waitForResult !== false ? overlap.taskId : undefined;
}

function latestWait(snapshot:Snapshot, session:Session, runtime:RuntimeExecutionMeta) {
  const receipt = (runtime.submissionReceipts ?? []).filter(row => row.ok && !row.replayed && row.kind === 'checkpoint').at(-1);
  const checkpoint = receipt && snapshot.collaboration?.checkpoints.find(row =>
    row.id === receipt.resourceId && row.key === runtime.taskId && row.runId === runtime.collaboration?.runId);
  const peerTaskId = checkpoint && checkpointPeer(checkpoint, session,receipt!.messageId);
  if (checkpoint && peerTaskId && peerTaskId !== runtime.taskId) return {checkpoint,peerTaskId};
}

function waitingOnResult(reason:string) {
  // A generic blocker (e.g. missing source access) must still reach its owner.
  return /(?:关联|引用|绑定|提供|等待).{0,36}(?:成果|交付)|(?:成果|交付).{0,20}(?:关联|引用|绑定)/u.test(reason) &&
    !/权限|授权|密码|登录|凭据|密钥|审批|访问权|permission|credential/iu.test(reason);
}

function dependencyCycle(snapshot:Snapshot, source:string, target:string) {
  const pending = [source], visited = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (id === target) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    const peer = snapshot.tasks[id], row = snapshot.collaboration?.tasks[id];
    if (!peer || !row || peer.manualClosure || row.archived || ['done','cancelled','in_review'].includes(row.status)) continue;
    pending.push(...row.dependencies, ...(peer.noteWork?.waitsFor ?? []));
    const session = peer.sessionIds.map(sid => snapshot.sessions[sid]).find(s =>
      s?.origin === 'dispatch' && s.dispatchPhase === 'acknowledged' && s.status === 'waiting_reply' &&
      s.runtime?.purpose === 'execution' && !s.runtime.workItemId && s.runtime.collaboration?.runId === row.activeRunId);
    const wait = session?.runtime && latestWait(snapshot,session,session.runtime);
    if (wait) pending.push(wait.peerTaskId);
  }
  return false;
}

/** An acknowledged wait yields exactly one immutable reference. Persisting the input
 * does not consume it. A new, acknowledged execution bound to that input does. */
export function reviewDependencyState(snapshot:Snapshot, session?:Session): ReviewDependencyState | undefined {
  const runtime = session?.runtime, binding = runtime?.collaboration;
  if (!session || !runtime || !binding || !runtime.runId || session.origin !== 'dispatch' || session.linkedAsHistory ||
      session.dispatchPhase !== 'acknowledged' || !session.source?.sessionId || runtime.purpose !== 'execution' ||
      runtime.workItemId || runtime.taskId !== session.taskId || binding.taskId !== runtime.taskId ||
      runtime.projectId !== snapshot.project.id || binding.projectId !== snapshot.project.id ||
      (session.status !== 'waiting_reply' && session.status !== 'paused') || runtime.handedOffTo ||
      runtime.controlPending || runtime.request || Object.keys(runtime.requests ?? {}).length || waitingQuestion(session)) return;
  const c = snapshot.collaboration, task = snapshot.tasks[runtime.taskId], row = c?.tasks[runtime.taskId];
  if (!c || !task || task.manualClosure || !row || row.archived || row.specRevision !== binding.specRevision ||
      (row.activeRunId && row.activeRunId !== binding.runId) || ['in_review','done','cancelled'].includes(row.status)) return;

  const issue = runtime.submissionIssue;
  if (issue && !(issue.code === 'AGENT_BLOCKED' && waitingOnResult(issue.message)) && issue.code !== 'REFERENCE_INVALID') return;
  const currentMessage = runtime.finalReplyId;
  if (issue && currentMessage !== undefined && currentMessage !== issue.messageId) return;
  let wait = latestWait(snapshot,session,runtime);
  let failedReferences:string[] | undefined;
  if (issue?.code === 'REFERENCE_INVALID') {
    const result = recordedEnvelope(session,issue.messageId);
    const ids = result?.payload.sourceIds;
    if (result?.kind !== 'result' || result.binding.runId !== binding.runId || !Array.isArray(ids) ||
        !ids.length || !ids.every((id):id is string => typeof id === 'string')) return;
    failedReferences = ids;
    // A user's manual continuation may have hit the old fixed-context citation bug.
    // Only bridge consecutive attempts of the same task, and only that exact citation.
    const last = session.previousTurns?.at(-1);
    if (!wait && last?.dispatchPhase === 'acknowledged' && last.runtime.taskId === runtime.taskId &&
        last.runtime.collaboration?.specRevision === binding.specRevision &&
        last.runtime.submissionIssue?.code === 'AGENT_BLOCKED' && waitingOnResult(last.runtime.submissionIssue.message)) {
      wait = latestWait(snapshot,session,last.runtime);
    }
  } else if (!issue) {
    const last = (runtime.submissionReceipts ?? []).filter(receipt => !receipt.replayed).at(-1);
    if (!last?.ok || last.kind !== 'checkpoint' || currentMessage !== undefined && currentMessage !== last.messageId) return;
  }
  if (!wait) return;
  const {checkpoint, peerTaskId} = wait;
  const peer = c.tasks[peerTaskId];
  const prefix = 'review-' + hashText(JSON.stringify([session.id, checkpoint.id])).slice(0,32) + '-';
  // A manually paused run stays paused. This exception is for the confirmed stop
  // between saving our input and dispatching it to the original conversation.
  const saved = task.inputs?.find(input => input.blockedSessionId === session.id && input.autoReviewCheckpointId === checkpoint.id);
  // An already returned result can be admitted locally even if the operator stopped its
  // source. Only an explicitly recorded app-exit interruption can resume unsent work.
  const replayOnly = session.status === 'paused' && !saved && runtime.reviewWaitInterrupted !== true;
  if (replayOnly && !failedReferences) return;
  if ([runtime, ...(session.previousTurns ?? []).filter(turn=>turn.dispatchPhase==='acknowledged').map(turn=>turn.runtime)]
    .some(attempt => attempt.blockedInputId?.startsWith(prefix))) return;
  const base = {peerTaskId,checkpointId:checkpoint.id};
  const waiting = { ...base,status:'waiting' as const, reason:'等待关联任务交付可复核的成果'};
  if (!snapshot.tasks[peerTaskId] || !peer || peer.workItemId || peer.archived || ['cancelled','failed'].includes(peer.status)) {
    return {...base,status:'unavailable',reason:'关联任务已移除、取消或执行失败，暂时无法复核'};
  }
  const wrongSpec = checkpoint.reviewPeerSpecRevision !== undefined ? peer.specRevision !== checkpoint.reviewPeerSpecRevision :
    c.specs.some(spec => spec.key === peerTaskId && spec.revision === peer.specRevision && spec.at > checkpoint.at);
  if (wrongSpec) return {...base,status:'unavailable',reason:'关联任务的要求已经变化，需要重新确定复核范围'};
  if (dependencyCycle(snapshot,peerTaskId,runtime.taskId)) return {...base,status:'unavailable',reason:'关联任务形成循环等待，需要确定由哪项任务先交付'};
  if (!['in_review','done'].includes(peer.status)) {
    if (snapshot.tasks[peerTaskId].manualClosure) return {...base,status:'unavailable',reason:'关联任务已结束，尚无可复核的成果'};
    return waiting;
  }
  const submission = c.submissions.find(s => s.id === peer.latestSubmissionId && s.key === peerTaskId);
  const artifact = submission && c.artifacts.find(a => a.id === submission.artifactId && a.key === peerTaskId);
  const review = submission && c.reviews.filter(r=>r.submissionId===submission.id && r.key===peerTaskId).at(-1);
  if (!submission || !artifact || submission.specRevision !== peer.specRevision || (submission.unresolved.length && !review?.acknowledgedRemaining?.length) ||
      peer.requiresRevalidation || review?.verdict === 'needs_changes' || !isCollaborationArtifactFresh(snapshot,artifact.id)) return waiting;
  const readiness = goalDeliveryReadiness(snapshot,peerTaskId,artifact,submission);
  if (!readiness.complete || readiness.applicable && !readiness.current ||
      peer.status === 'done' && peer.acceptedArtifactId !== artifact.id) return waiting;
  if (failedReferences && !failedReferences.includes(artifact.id)) return;
  const input:BlockedTaskInput = {
    inputId:prefix + hashText(artifact.id).slice(0,32),resultReference:artifact.id,
    text:'关联任务已交付「' + artifact.title + '」v' + artifact.version + '。请只复核以下事项，将核对结果交回本任务：\n' +
      (checkpoint.remaining.length ? checkpoint.remaining.join('\n') : checkpoint.note).slice(0,8000) +
      '\n该成果用于独立复核，原实现仍由关联任务维护。',
  };
  return {...base,status:'ready',reason:'关联成果已交付，可在原会话继续复核',input,...(replayOnly && {replayOnly:true})};
}
