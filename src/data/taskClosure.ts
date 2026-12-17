import {currentRelayReply, matchesRelayReply, type RelayReplyRef} from './relayReply';
import {latestRootExecution} from './dispatchRecovery';
import type { Session, Snapshot, Task } from './types';

export type InterruptedDispatch = {sessionId:string; dispatchId:string};
export type DiscardTarget = RelayReplyRef | InterruptedDispatch;
export type TaskEndTarget = DiscardTarget | {manual:'complete'|'discard'};

export function isDiscarded(closure:Task['manualClosure']) {
  return !!(closure?.discardedReply || closure?.discardedDispatch || closure?.manual==='discard');
}

export function closureLabel(closure:NonNullable<Task['manualClosure']>) {
  return isDiscarded(closure) ? '已废止' : closure.manual==='complete'?'已手动完成':'已结束';
}

export const changedReply = '回复或任务已更新，请查看最新回复后再操作。';
export const changedDispatch = '执行状态已变更，请查看最新任务后再操作。';

/** A failed dispatch may have no provider session and no reply. Pin the
 * original dispatch, never a fabricated reply or a child execution. */
export function interruptedDispatch(snapshot:Snapshot,taskId:string):InterruptedDispatch|undefined {
  const task=snapshot.tasks[taskId], ledger=snapshot.collaboration?.tasks[taskId];
  if (!task || task.completion || task.manualClosure || snapshot.project.deletedAt || ledger?.archived ||
      ledger?.latestSubmissionId || ledger?.acceptedArtifactId || ledger?.activeRunId ||
      (ledger && ['done','cancelled','in_review'].includes(ledger.status))) return;
  const session=latestRootExecution(snapshot,taskId), rt=session?.runtime;
  if (!session || !rt?.relay || !rt.dispatchId || (session.dispatchId && session.dispatchId!==rt.dispatchId) ||
      session.origin!=='dispatch' || session.linkedAsHistory ||
      session.taskId!==taskId || rt.taskId!==taskId || rt.projectId!==snapshot.project.id ||
      session.status!=='failed' || rt.controlPending || rt.request || Object.keys(rt.requests??{}).length) return;
  const rejected=session.dispatchPhase==='rejected' && !rt.acceptedAt && !session.source?.sessionId;
  const stopped=session.dispatchPhase==='acknowledged' && rt.stoppedConfirmed===true;
  if (rejected || stopped) return {sessionId:session.id,dispatchId:rt.dispatchId};
}

export function matchesInterruptedDispatch(current:InterruptedDispatch|undefined,ref:unknown) {
  return !!current && !!ref && typeof ref==='object' && 'sessionId' in ref && 'dispatchId' in ref &&
    !('runId' in ref) && !('roundId' in ref) && current.sessionId===ref.sessionId && current.dispatchId===ref.dispatchId;
}

// Older relays sometimes saved the rejection without its stop receipt. Only
// the runtime can look up that exact receipt. The ledger never skips this check.
export function discardDispatchIssue(snapshot:Snapshot,taskId:string,ref:InterruptedDispatch,canReconcile:boolean) {
  if (!matchesInterruptedDispatch(interruptedDispatch(snapshot,taskId),ref)) return changedDispatch;
  const session=snapshot.sessions[ref.sessionId];
  return closureIssue(snapshot,taskId,canReconcile && session.dispatchPhase==='rejected' ? session : undefined);
}

/** Only a pending reply on this whole task can be discarded. A child reply never closes its parent. */
export function pendingDiscardReply(snapshot:Snapshot,taskId:string,ref:unknown) {
  const task=snapshot.collaboration?.tasks[taskId];
  if (!ref || typeof ref!=='object' || task?.archived || (task && ['done','cancelled','in_review'].includes(task.status))) return;
  const reply=currentRelayReply(snapshot,taskId);
  if (reply && !reply.confirmed && matchesRelayReply(reply,ref as Partial<RelayReplyRef>)) return reply;
}

/** Check all other work before requesting a stop. The commit always rechecks every session. */
export function discardReplyIssue(snapshot:Snapshot,taskId:string,ref:RelayReplyRef,canStop:boolean) {
  const reply=pendingDiscardReply(snapshot,taskId,ref);
  if (!reply) return changedReply;
  const session=reply.session;
  const waiting=canStop && session.status==='waiting_reply' && session.origin==='dispatch' &&
    !!session.source?.sessionId && !session.runtime?.stoppedConfirmed;
  return closureIssue(snapshot,taskId,waiting ? session : undefined);
}

/** A local disposition requires confirmation that the task has no executing work. */
export function taskEndIssue(snapshot: Snapshot, taskId: string): string | undefined {
  return closureIssue(snapshot,taskId);
}

function closureIssue(snapshot:Snapshot,taskId:string,aboutToStop?:Session): string | undefined {
  const task = snapshot.tasks[taskId];
  const ledger = snapshot.collaboration?.tasks[taskId];
  if (!task || snapshot.project.deletedAt || ledger?.archived) return '任务已不可用。';
  if (task.manualClosure) return '这项任务已结束。';
  if (task.completion || ledger?.status === 'done' || ledger?.status === 'cancelled') {
    return '这项任务已完成或取消。';
  }

  const stoppedRuns = new Set<string>();
  for (const session of Object.values(snapshot.sessions)) {
    const { runtime, dispatchPhase } = session;
    if (session.origin !== 'dispatch' || (runtime?.taskId ?? session.taskId) !== taskId) continue;
    const stopped = runtime
      ? runtime.stoppedConfirmed === true
      : ['archived', 'cancelled', 'failed'].includes(session.status);
    if ((!stopped && session!==aboutToStop) || runtime?.controlPending || dispatchPhase === 'unknown' || dispatchPhase === 'submitting') {
      return '请先停止当前执行，收到停止回执后即可结束任务。';
    }
    if (runtime?.collaboration) stoppedRuns.add(runtime.collaboration.runId);
  }

  for (const run of Object.values(snapshot.collaboration?.runs ?? {})) {
    if (snapshot.collaboration?.tasks[run.key]?.taskId !== taskId) continue;
    if (!['succeeded', 'failed', 'cancelled'].includes(run.status) && !stoppedRuns.has(run.id)) {
      return '执行状态尚待核对，请先确认执行已停止。';
    }
  }
}
