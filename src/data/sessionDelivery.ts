import { referenceCorrectionRunning } from './resultReferenceRepair';
import { partialDeliveryRound } from './partialDelivery';
import { taskKey } from './collaboration';
import { resultExcerpt } from './resultExcerpt';
import { goalDeliveryReadiness } from './goalDelivery';
import type { Session, Snapshot } from './types';
import { pendingSessionStatus, waitingQuestion } from './derive';

export interface SessionDelivery {
  projectId: string;
  taskId: string;
  workItemId?: string;
  submissionId: string;
  title: string;
  accepted: boolean;
}

export function partialDeliveryPresentation(snapshot: Snapshot, session?: Session) {
  const round = partialDeliveryRound(session);
  const rt = session?.runtime, binding = rt?.collaboration;
  if (!round || !session || !rt || !binding || session.dispatchPhase !== 'acknowledged' ||
      !session.source?.sessionId || snapshot.tasks[binding.taskId]?.manualClosure || snapshot.tasks[binding.taskId]?.completion) return;
  const work = snapshot.collaboration?.tasks[taskKey(binding.taskId,binding.workItemId)];
  const run = snapshot.collaboration?.runs[binding.runId];
  if (!run || ['lost','failed','cancelled','succeeded'].includes(run.status) || !work || work.archived ||
      work.activeRunId !== binding.runId || work.claimEpoch !== binding.claimEpoch ||
      work.specRevision !== binding.specRevision || ['done','in_review','cancelled'].includes(work.status)) return;
  const automatic = rt.partialContinuation?.messageId === round.id ? rt.partialContinuation.state : undefined;
  const receipt = rt.controlDeliveries?.['continue-partial:' + round.id]?.status ?? automatic;
  const progress = resultExcerpt(round.reply, 140);
  if (receipt === 'unknown')
    return {round, label:'续做回执待核实', detail:'已保留进展，请打开原会话核对续做请求。', action:'inspect' as const};
  if (receipt === 'sent' || receipt === 'reserved' || receipt === 'sending')
    return {round, label:receipt === 'sent' ? '已请求续做' : '正在发送续做请求', detail:progress, action:'waiting' as const};
  return {round, label:'部分完成 · 待续做', detail:progress, action:'continue' as const};
}

/** A closed or paused source is not active just because a historical receipt failed. */
export function sessionSubmissionIssue(session?: Session): string | undefined {
  const runtime = session?.runtime;
  if (!runtime || runtime.relay || partialDeliveryRound(session) || referenceCorrectionRunning(session)) return;
  if (runtime.referenceRepair?.state === 'sending' && runtime.referenceRepair.messageId === runtime.submissionIssue?.messageId) return '正在核对原会话是否收到纠正指令。';
  if (runtime.referenceRepair?.state === 'unknown' && runtime.referenceRepair.messageId === runtime.submissionIssue?.messageId) return '原会话纠正回执待核对：' + (runtime.referenceRepair.error || '尚未确认收件。');
  if (runtime.evidenceRepair && ['reserved','sent'].includes(runtime.evidenceRepair.state) &&
      runtime.evidenceRepair.messageId === runtime.submissionIssue?.messageId && ['running','queued','waiting_reply'].includes(session!.status)) return;
  if (runtime.submissionIssue?.message) return `成果未入库：${runtime.submissionIssue.message}`;
  for (const receipt of [...(runtime.submissionReceipts ?? [])].reverse()) {
    const kind = (receipt as typeof receipt & { kind?: string }).kind;
    if (receipt.ok && (kind === 'result' || !kind)) return;
    if (!receipt.ok) return `成果未入库：${receipt.message || receipt.code || '请打开原会话查看并修正交付格式'}`;
  }
}

export function isIdleDeliveryStatus(status?: string) {
  return ['waiting_reply', 'paused', 'archived', 'done', 'cancelled'].includes(status ?? '');
}

/** Display-only: preserve the source lifecycle and never conceal a current request or error. */
export function idleSessionDelivery(snapshot: Snapshot, session?: Session): SessionDelivery | undefined {
  if (!session || !isIdleDeliveryStatus(session.status) || pendingSessionStatus(session) ||
      waitingQuestion(session) || sessionSubmissionIssue(session) || session.runtime?.incident?.status === 'open') return;
  return completedSessionDelivery(snapshot, session);
}

/** A source can remain open after delivery. Its latest complete candidate is a ledger fact,
 * not a new request for user input, and must never change the source lifecycle. */
export function completedSessionDelivery(snapshot: Snapshot, session?: Session): SessionDelivery | undefined {
  const binding = session?.runtime?.collaboration, c = snapshot.collaboration;
  if (!binding || !c || binding.projectId !== snapshot.project.id) return;
  const key = binding.workItemId ? `${binding.taskId}::${binding.workItemId}` : binding.taskId;
  const task = c.tasks[key];
  if (!task || task.archived || task.requiresRevalidation || !['in_review', 'done'].includes(task.status) || task.specRevision !== binding.specRevision) return;
  const readiness = goalDeliveryReadiness(snapshot, key), { submission, artifact } = readiness;
  if (!submission || !artifact || submission.runId !== binding.runId || artifact.runId !== binding.runId || !readiness.complete || readiness.applicable && !readiness.current) return;
  return { projectId: snapshot.project.id, taskId: task.taskId, workItemId: task.workItemId, submissionId: submission.id, title: artifact.title, accepted: task.status === 'done' && task.acceptedArtifactId === artifact.id };
}
