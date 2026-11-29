import type { Snapshot } from './types';

/** A local disposition requires confirmation that the task has no executing work. */
export function taskEndIssue(snapshot: Snapshot, taskId: string): string | undefined {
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
    if (!stopped || runtime?.controlPending || dispatchPhase === 'unknown' || dispatchPhase === 'submitting') {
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
