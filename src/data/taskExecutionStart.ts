import { taskKey } from './collaboration';
import type { Snapshot } from './types';

/** Root tasks use the earliest recorded execution, including a child dispatched first. */
export function taskExecutionStarts(project: Snapshot) {
  const starts = new Map<string, number>();
  function record(key: string, value?: string | null) {
    if (!value) return;
    const at = Date.parse(value);
    if (Number.isFinite(at) && at < (starts.get(key) ?? Infinity)) starts.set(key, at);
  }
  for (const task of Object.values(project.tasks)) record(task.id, task.firstExecutionAt);
  // Older tasks store their first running event on the execution session.
  for (const session of Object.values(project.sessions)) {
    const run = session.runtime;
    if (!run || run.purpose !== 'execution' || session.linkedAsHistory || run.taskId !== session.taskId) continue;
    record(run.taskId, session.startedAt);
    if (run.workItemId) record(taskKey(run.taskId, run.workItemId), session.startedAt);
  }
  return starts;
}
