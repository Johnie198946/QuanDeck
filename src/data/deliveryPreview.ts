import type { CollaborationArtifact } from './collaboration';
import { buildExecutionIndex } from './executionProvenance';
import type { Snapshot } from './types';

/** Resolve this version's original native receipt, including earlier turns in the same chat. */
export function deliveryPreviewRunId(snapshot: Snapshot, artifact: CollaborationArtifact): string | undefined {
  const ledger = snapshot.collaboration;
  if (!ledger || !artifact.runId) return;
  const run = ledger.runs[artifact.runId];
  const task = ledger.tasks[artifact.key];
  if (!task || !run || run.key !== artifact.key) return;
  return buildExecutionIndex(snapshot).get(artifact.key)?.find(link =>
    link.runId === run.id && link.taskId === task.taskId && link.workItemId === task.workItemId &&
    (!run.sessionId || run.sessionId === link.sessionId) && link.contextPackageId === run.contextPackageId,
  )?.runtimeRunId;
}
