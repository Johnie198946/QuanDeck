import type { CollaborationContext } from './collaboration';
import { isCollaborationArtifactFresh, taskDependencyReady, taskKey } from './collaboration';
import { canRetryDispatch } from './dispatchRecovery';
import { hashText } from './contentHash';
import { readRuntimeSubmission, sameSubmissionBinding } from './runtimeSubmission';
import type { Session, Snapshot } from './types';

export interface ReviewEvidencePin {
  projectId: string;
  sourceKey: string;
  artifactId: string;
  hash: string;
  recoveredFrom?: { checkpointId: string; messageId: string };
}

/** A review can cite the current candidate without changing its acceptance or granting write access. */
export function reviewCandidate(snapshot: Snapshot, artifactId: string) {
  const c = snapshot.collaboration;
  const artifact = c?.artifacts.find(a => a.id === artifactId);
  if (!c || !artifact || snapshot.project.deletedAt) return;
  const owner = c.tasks[artifact.key];
  const submission = c.submissions.find(row => row.id === owner?.latestSubmissionId);
  if (!owner || owner.archived || owner.requiresRevalidation ||
      !['in_review', 'done'].includes(owner.status) ||
      owner.status === 'done' && owner.acceptedArtifactId !== artifact.id ||
      submission?.artifactId !== artifact.id || submission.key !== owner.key ||
      submission.specRevision !== owner.specRevision ||
      c.reviews.some(review => review.submissionId === submission.id && review.verdict === 'needs_changes') ||
      !isCollaborationArtifactFresh(snapshot, artifact.id) || hashText(artifact.body) !== artifact.hash) return;
  return artifact;
}

/** A stopped failed attempt can continue from the exact unreviewed delivery chosen by the user. */
export function pendingHandoffSubmission(snapshot: Snapshot, session?: Session): string | undefined {
  const rt = session?.runtime, binding = rt?.collaboration;
  if (!session || !rt || !binding || session.origin !== 'dispatch' || session.linkedAsHistory ||
      session.status !== 'failed' || !canRetryDispatch(session) || rt.stoppedConfirmed !== true ||
      rt.controlPending || rt.purpose !== 'execution' || rt.projectId !== snapshot.project.id) return;
  const c = snapshot.collaboration, key = taskKey(rt.taskId, rt.workItemId);
  const task = snapshot.tasks[rt.taskId], unit = c?.tasks[key];
  if (!c || !unit || !task || task.manualClosure || task.completion || unit.archived ||
      unit.status !== 'in_review' || unit.activeRunId || unit.specRevision !== binding.specRevision ||
      c.runs[binding.runId]?.key !== key || c.runs[binding.runId]?.sessionId !== session.id ||
      unit.dependencies.some(dependency => !taskDependencyReady(snapshot, key, dependency))) return;
  const successor = rt.handedOffTo && snapshot.sessions[rt.handedOffTo];
  if (successor && successor.dispatchPhase !== 'rejected') return;
  const candidate = c.submissions.find(row => row.id === unit.latestSubmissionId);
  if (candidate && candidate.key === key && candidate.artifactId !== unit.acceptedArtifactId &&
      !c.reviews.some(review => review.submissionId === candidate.id) && reviewCandidate(snapshot, candidate.artifactId))
    return candidate.id;
}

/** Called by the dispatcher only after it resolves the selected input or a verified peer wait. */
export function pinReviewEvidence(snapshot: Snapshot, context: CollaborationContext, artifactId: string) {
  const artifact = reviewCandidate(snapshot, artifactId);
  if (!artifact || context.key === artifact.key) return;
  context.reviewEvidence = { projectId: snapshot.project.id, sourceKey: artifact.key, artifactId, hash: artifact.hash };
  return artifact;
}

export function reviewEvidenceArtifact(snapshot: Snapshot, context: CollaborationContext) {
  const pin = context.reviewEvidence;
  const run = context.runId && snapshot.collaboration?.runs[context.runId];
  if (!pin || pin.projectId !== snapshot.project.id || !run || run.purpose !== 'execution' ||
      run.contextPackageId !== context.id || run.key !== context.key || pin.sourceKey === run.key) return;
  const artifact = reviewCandidate(snapshot, pin.artifactId);
  if (artifact?.key === pin.sourceKey && artifact.hash === pin.hash) return artifact;
}

/** Read-only preflight. The caller separately proves the original checkpoint relationship. */
export function retainedReviewResult(snapshot: Snapshot, session: Session, artifactId: string) {
  const rt = session.runtime, binding = rt?.collaboration, c = snapshot.collaboration;
  const issue = rt?.submissionIssue;
  if (!c || !rt || !binding || !session.source || session.dispatchPhase !== 'acknowledged' ||
      session.linkedAsHistory || snapshot.tasks[binding.taskId]?.manualClosure ||
      rt.request || rt.controlPending || !['waiting_reply','paused'].includes(session.status) ||
      rt.finalReplyId !== issue?.messageId || issue?.code !== 'REFERENCE_INVALID') return;
  const round = session.rounds.find(row => row.id === issue.messageId);
  const parsed = round && readRuntimeSubmission(round.reply);
  const receipt = [...(rt.submissionReceipts ?? [])].reverse().find(row => row.messageId === round?.id);
  if (!round || !parsed || !('envelope' in parsed) || !receipt || receipt.ok || receipt.code !== issue.code ||
      parsed.envelope.kind !== 'result' || !sameSubmissionBinding(binding, parsed.envelope.binding)) return;
  const run = c.runs[binding.runId], task = c.tasks[run?.key], context = c.contextPackages.find(p => p.id === binding.contextPackageId);
  const artifact = reviewCandidate(snapshot, artifactId);
  if (!run || !task || !context || !artifact || artifact.key === task.key || task.archived ||
      task.activeRunId !== run.id || task.claimEpoch !== binding.claimEpoch || task.specRevision !== binding.specRevision ||
      ['in_review','done','cancelled'].includes(task.status) || !['running','waiting_input','paused'].includes(run.status) ||
      run.sessionId !== session.id || context.runId !== run.id || context.key !== task.key ||
      context.prompt !== rt.context.prompt || hashText(context.prompt) !== context.hash ||
      !Array.isArray(parsed.envelope.payload.sourceIds) || !parsed.envelope.payload.sourceIds.includes(artifact.id)) return;
  // Older builds printed peer version IDs in their immutable dispatch index without registering citation pins.
  // Only recover a version that existed at dispatch and was shown in the bound task's own ledger.
  const index = context.projectIndexHash && c.projectIndexes?.[context.projectIndexHash];
  const ledger = index && hashText(index) === context.projectIndexHash ? index : context.prompt;
  const prefix = 'v' + artifact.version + ' ' + artifact.title + ' [';
  const lines = ledger.split('\n');
  const cited = context.projectArtifactPins
    ? context.projectArtifactPins.some(pin => pin.id === artifact.id && pin.key === artifact.key && pin.hash === artifact.hash)
    : lines.some(line => line.startsWith(artifact.key + ' ') &&
    ['未验收','已验收'].some(status => {
      const id = prefix + status + '] ' + artifact.id;
      return line.endsWith(id) || line.includes(id + '，');
    }));
  if (Date.parse(artifact.createdAt) > Date.parse(context.createdAt) || !cited) return;
  return { context, artifact, reply: { id: round.id, text: round.reply }, envelope: parsed.envelope, receipt };
}
