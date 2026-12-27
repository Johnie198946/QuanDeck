import { readableHtmlFeedback } from './htmlAnnotationFeedback';
import { goalDeliveryReadiness } from './goalDelivery';
import { unfinishedReviewChildren } from './reviewScope';
import { assertReviewSourcesCurrent, isCollaborationArtifactFresh, type CollaborationCommand, type CollaborationReview, type CollaborationSubmission, type CollaborationTask } from './collaboration';
import { currentDeliverySlots, receiptForSlot } from './deliveryContract';
import { assessCriterionEvidence } from './evidencePreflight';
import type { OutputAttachment, Snapshot } from './types';

/** A returned candidate remains actionable until a new submission or spec replaces it. */
export function currentChangeRequest(task?: CollaborationTask, submission?: CollaborationSubmission, review?: CollaborationReview) {
  if (!task || task.archived || ['done', 'cancelled', 'in_review'].includes(task.status)) return;
  if (!submission || submission.id !== task.latestSubmissionId || submission.key !== task.key || submission.specRevision !== task.specRevision) return;
  if (review?.verdict === 'needs_changes' && review.key === task.key && review.submissionId === submission.id) return review;
}

/** v0.34.23 stored its automatic supplement message as a user reply.
 * Hide only the exact preset. A user addition, even one word, is their feedback. */
export function reviewFeedback(review:CollaborationReview,submission?:CollaborationSubmission) {
  const missing=submission?.unresolved?.join('；');
  if(review.verdict==='needs_changes'&&review.reviewer==='用户回复成果'&&!review.attachments?.length&&
      missing&&review.note==='请补齐本版交付后重新提交。'+missing)return {note:'',supplement:missing};
  return {note:readableHtmlFeedback(review.note)};
}

export function currentChangeRequestFor(snapshot: Snapshot, key: string) {
  const ledger = snapshot.collaboration;
  const task = ledger?.tasks[key];
  if (!ledger || !task?.latestSubmissionId) return;
  const submission = ledger.submissions.find(entry => entry.id === task.latestSubmissionId);
  const review = [...ledger.reviews].reverse().find(entry => entry.submissionId === task.latestSubmissionId);
  return currentChangeRequest(task, submission, review);
}

export function isApprovalReply(text: string) {
  return /^(?:ok(?:ay)?|好(?:的)?|我同意|同意(?:验收)?|确认验收|验收通过|按现状验收)[。.!！]*$/iu.test(text.trim());
}

/** An execution can pause after submitting a current revision for human review. */
export function pendingReviewSubmission(snapshot: Snapshot, key: string) {
  const ledger = snapshot.collaboration;
  const task = ledger?.tasks[key];
  if (!ledger || task?.status !== 'in_review' || task.archived || snapshot.tasks[task.taskId]?.manualClosure) return;
  return ledger.submissions.find(row => row.id===task.latestSubmissionId && row.key===key && row.specRevision===task.specRevision);
}

export function deliveryReview(snapshot: Snapshot, artifactId?: string, acknowledgeRemaining = false) {
  const c = snapshot.collaboration, artifact = c?.artifacts.find(item => item.id === artifactId);
  const task = artifact && c?.tasks[artifact.key];
  if (!c || !artifact || !task) return null;
  const submission = c.submissions.find(item => item.id === task.latestSubmissionId && item.key === artifact.key);
  const spec = c.specs.find(item => item.key === artifact.key && item.revision === task.specRevision);
  const current = submission?.artifactId === artifact.id && submission.specRevision === task.specRevision;
  const accepted = task.acceptedArtifactId === artifact.id && task.status === 'done';
  const fresh = isCollaborationArtifactFresh(snapshot, artifact.id);
  const readiness = goalDeliveryReadiness(snapshot, task.key);
  const unfinishedChildren = unfinishedReviewChildren(snapshot, task);
  const acceptanceReason = unfinishedChildren.length ? `还有 ${unfinishedChildren.length} 项子任务未结束，请先完成并核对各子任务；当前只能查看候选或要求修改。` :
    readiness.missingSlots.length || (!acknowledgeRemaining && readiness.unresolved.length) ? readiness.reason || readiness.unresolved.join('；') :
    readiness.applicable && !readiness.current ? '方向或交付要求已变化，请更新候选后再验收。' :
    task.requiresRevalidation || !fresh ? '成果或引用来源已失效，请要求更新后再认可。' :
    task.dependencies.some(key => { const dep = c.tasks[key]; return !dep || dep.status !== 'done' || dep.requiresRevalidation || dep.legacyCompletion || !dep.acceptedArtifactId || !isCollaborationArtifactFresh(snapshot, dep.acceptedArtifactId); }) ? '依赖任务尚未验收，请先核对前置成果。' : '';
  const reason = task.archived ? '任务已归档，不能验收。' : !current ? '这不是当前要求下的最新候选，请选择新的成果。' :
    accepted ? '这份成果已认可。' : task.status !== 'in_review' ? task.blockReason || '这份交付尚未进入待验收状态。' :
    acceptanceReason;
  return { artifact, task, submission, spec, accepted, current, fresh, reason, acceptanceReason, unfinishedChildren,
    canAccept: !!spec && current && !task.archived && task.status === 'in_review' && !acceptanceReason,
    reviewable: !!spec && current && !task.archived && task.status === 'in_review' };
}

export function deliveryReviewCommand(snapshot: Snapshot, artifactId: string, verdict: 'accepted' | 'needs_changes', checks: boolean[], note: string, attachments: OutputAttachment[] = [], acknowledgeRemaining = false): CollaborationCommand {
  const view = deliveryReview(snapshot, artifactId, acknowledgeRemaining);
  if (!view?.reviewable || !view.submission || !view.spec) throw Error(view?.reason || '候选或验收条件已变化，请重新核对');
  if (verdict === 'accepted' && !view.canAccept) throw Error(view.acceptanceReason || view.reason);
  if (checks.length !== view.spec.criteria.length || checks.some(value => typeof value !== 'boolean')) throw Error('请逐条核对验收条件');
  if (verdict === 'needs_changes' && !note.trim() && !attachments.length) throw Error('请写下修改意见或粘贴截图');
  if (verdict === 'accepted' && (!view.fresh || !checks.every(Boolean))) throw Error(view.fresh ? '请逐条确认所有验收条件' : view.reason);
  return { projectId: snapshot.project.id, taskId: view.task.taskId, workItemId: view.task.workItemId,
    type: 'review', expectedVersion: view.task.version, idempotencyKey: crypto.randomUUID(),
    payload: { submissionId: view.submission.id, verdict, checks, note: note.trim(), ...(attachments.length ? { attachments } : {}) } };
}

/** Only facts known before clicking. The repository rechecks versions and reads the actual evidence on submit. */
export function directAcceptanceBlocker(snapshot: Snapshot, artifactId: string, acknowledgeRemaining = false): string {
  const view = deliveryReview(snapshot, artifactId, acknowledgeRemaining);
  if (!view) return '找不到这份成果。';
  if (snapshot.tasks[view.task.taskId]?.manualClosure) return '任务已结束。';
  if (!view.canAccept) return view.reason || '当前成果还不能验收。';
  try {
    assertReviewSourcesCurrent(snapshot, view.task, view.artifact);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return assessCriterionEvidence(snapshot, view.artifact).rows.find(row => !row.ready)?.reason ?? '';
}

/** A single human verdict covers this revision and its delivered items. Evidence is supplied by the delivery. */
export function directAcceptanceCommand(snapshot: Snapshot, artifactId: string, note = '', attachments: OutputAttachment[] = [], acknowledgeRemaining = false): CollaborationCommand {
  const reason = directAcceptanceBlocker(snapshot, artifactId, acknowledgeRemaining);
  if (reason) throw Error(reason);
  const view = deliveryReview(snapshot, artifactId)!;
  const command = deliveryReviewCommand(snapshot, artifactId, 'accepted', view.spec!.criteria.map(() => true), note, attachments, acknowledgeRemaining);
  if (acknowledgeRemaining && view.submission!.unresolved.length) command.payload!.acknowledgedRemaining = [...view.submission!.unresolved];
  const slots = currentDeliverySlots(snapshot, view.task.key).filter(slot =>
    slot.contract && (slot.contract.required || receiptForSlot(view.artifact, slot)));
  command.payload!.approvalScope = 'submission';
  if (slots.length) command.payload!.deliveryChecks = Object.fromEntries(
    slots.map(slot => [slot.id, slot.contract!.criteria.map(() => true)]),
  );
  if (!note.trim() && !attachments.length) command.idempotencyKey = `accept:${view.submission!.id}:${view.task.version}`;
  return command;
}
