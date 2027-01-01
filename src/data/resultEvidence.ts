import type { CollaborationArtifact, CollaborationReview, CollaborationSubmission } from './collaboration';
import { createArtifactFreshnessReader } from './artifactFreshness';
import { buildExecutionIndex } from './executionProvenance';
import type { Snapshot } from './types';
import { groupRecords } from './recordLookup';

// Only share lookups for the duration of one synchronous read. Live expiry,
// source freshness and replacement checks still run for each exact version.
export function createEvidenceReader(snapshot: Snapshot, onlyTaskId?: string) {
  const c = snapshot.collaboration!;
  const fresh = createArtifactFreshnessReader(snapshot);
  const submissions = groupRecords(c.submissions, s => s.artifactId);
  const accepted = new Map<string, {review: CollaborationReview; position: number}>();
  c.reviews.forEach((review, position) => {
    if (review.verdict === 'accepted') accepted.set(review.submissionId, {review, position});
  });
  let executions: ReturnType<typeof buildExecutionIndex> | undefined;

  return function evidence(artifact: CollaborationArtifact) {
    const task = c.tasks[artifact.key];
    // Review order, not the order of submission or its timestamp, decides
    // which acceptance is current for an artifact submitted more than once.
    let submission: CollaborationSubmission | undefined, review: CollaborationReview | undefined;
    let latest = -1;
    for (const row of submissions.get(artifact.id) ?? []) {
      if (row.key !== artifact.key) continue;
      const receipt = accepted.get(row.id);
      if (receipt && receipt.review.key === artifact.key && receipt.position > latest) {
        latest = receipt.position;
        submission = row;
        review = receipt.review;
      }
    }
    if (artifact.runId) executions ??= buildExecutionIndex(snapshot, onlyTaskId);
    const execution = artifact.runId
      ? executions?.get(artifact.key)?.find(e => e.runId === artifact.runId) : undefined;
    const reasons = [
      ...(!review || !submission ? ['尚未人工验收'] : []),
      ...(!task || task.status !== 'done' || task.archived || task.legacyCompletion || task.requiresRevalidation
        ? ['任务尚未完成有效验收'] : []),
      ...(task?.acceptedArtifactId && task.acceptedArtifactId !== artifact.id ? ['已被其他成果版本替代'] : []),
      ...(submission && submission.specRevision !== task?.specRevision ? ['任务要求已变化'] : []),
      ...(!fresh(artifact.id) ? ['来源已失效或过期'] : []),
    ];
    return {task, review, submission, execution, reasons, eligible: task?.acceptedArtifactId === artifact.id && !reasons.length};
  };
}
