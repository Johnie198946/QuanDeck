import { hashText, runContinuationReferences, taskDependencyReady, taskKey, type CollaborationContext } from './collaboration';
import { waitingQuestion } from './derive';
import { LOCAL_PRINCIPAL } from './governance';
import { runLessonPins } from './projectMemoryNotes';
import { reviewEvidenceArtifact } from './reviewEvidence';
import { inspectContextRestart } from './runtimeContextRestart';
import { goalDeliveryReadiness } from './goalDelivery';
import type { Snapshot, Session } from './types';

/** Used by admission and by the correction prompt, so instructing the source cannot widen its binding. */
export function allowedResultSourceIds(snapshot: Snapshot, context: CollaborationContext) {
  const ids = new Set(context.sources.map(source => source.id));
  const review = reviewEvidenceArtifact(snapshot, context);
  if (review) ids.add(review.id);
  for (const pin of runLessonPins(snapshot, context)) if (pin.sourceArtifactId) ids.add(pin.sourceArtifactId);
  for (const pin of runContinuationReferences(snapshot, context)) ids.add(pin.artifactId);
  return ids;
}

export function referenceCorrectionRunning(session?: Session) {
  const rt = session?.runtime, saved = rt?.referenceRepair;
  return !!session && !rt?.relay && !!saved && saved.state === 'sent' &&
    saved.messageId === rt?.submissionIssue?.messageId && !rt.stoppedConfirmed &&
    ['running','queued','waiting_reply'].includes(session.status) && (session.status !== 'waiting_reply' || rt.finalReplyId === saved.messageId) &&
    !rt.request && !Object.keys(rt.requests ?? {}).length && !waitingQuestion(session);
}

export function currentReferenceFailure(snapshot: Snapshot, session?: Session) {
  const rt = session?.runtime, b = rt?.collaboration, ledger = snapshot.collaboration, issue = rt?.submissionIssue;
  if (!session || !rt || rt.relay || !b || !ledger || issue?.code !== 'REFERENCE_INVALID' || rt.finalReplyId !== issue.messageId ||
      session.origin !== 'dispatch' || session.dispatchPhase !== 'acknowledged' || !session.source?.sessionId ||
      !rt.runId || rt.purpose !== 'execution' || session.linkedAsHistory || rt.handedOffTo ||
      rt.request || Object.keys(rt.requests ?? {}).length || waitingQuestion(session) || rt.controlPending ||
      snapshot.project.deletedAt || snapshot.tasks[b.taskId]?.manualClosure || rt.connection.capabilities?.resume === false ||
      !['paused','waiting_reply'].includes(session.status) || rt.incident?.status === 'open') return;
  const owner = ledger.governance?.members[LOCAL_PRINCIPAL];
  if (ledger.governance && (!owner?.active || owner.role === 'reader')) return;
  const key = taskKey(b.taskId,b.workItemId), task = ledger.tasks[key], run = ledger.runs[b.runId];
  const context = ledger.contextPackages.find(pack => pack.id === b.contextPackageId);
  const receipt = rt.submissionReceipts?.some(row => row.messageId === issue.messageId && row.kind === 'result' && !row.ok && row.code === issue.code);
  if (!receipt || !context || session.taskId !== b.taskId || snapshot.project.id !== b.projectId ||
      context.key !== key || context.runId !== b.runId || context.prompt !== rt.context.prompt || hashText(context.prompt) !== context.hash ||
      !task || task.archived || task.owner !== 'agent' || task.activeRunId !== b.runId ||
      task.dependencies.some(dep=>!taskDependencyReady(snapshot,key,dep)) || task.specRevision !== b.specRevision || task.claimEpoch !== b.claimEpoch || ['done','cancelled','in_review'].includes(task.status) ||
      !run || run.sessionId !== session.id || !['waiting_input','running','paused'].includes(run.status) || inspectContextRestart(snapshot,session)) return;
  const readiness = goalDeliveryReadiness(snapshot,key);
  if (readiness.applicable && !readiness.current) return;
  return {binding:b, context, issue, receipt};
}
