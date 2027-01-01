import { firstBy, groupRecords } from './recordLookup';
import { assertReviewSourcesCurrent, isCollaborationArtifactFresh, taskKey, type CollaborationSubmission } from './collaboration';
import { waitingQuestion } from './derive';
import { assessCriterionEvidence } from './evidencePreflight';
import { goalDeliveryReadiness } from './goalDelivery';
import { LOCAL_PRINCIPAL } from './governance';
import { checkResultReply, type ResultReplyTarget } from './resultReply';
import { unfinishedReviewChildren } from './reviewScope';
import type { Snapshot } from './types';

import { automaticRepairActor } from './receiptRepairInstruction';
export interface ReceiptRepair {
  state: 'pending' | 'sent' | 'needs_help';
  reason: string;
  target: ResultReplyTarget;
  error?: string;
  attempts?: number;
  chainLength?: number;
  retryAt?: number;
}
function requiresHuman(issue: string) {
  return /[?？]|(?:等待|需要|需|请)(?:由)?(?:你|您|人工|用户|负责人|管理员|业主|客户).{0,32}(?:确定|确认|决定|选择|批准|授权|许可|提供|输入|登录|回复|操作|同意)|(?:请|等待)(?:先)?(?:确认|批准|授权|选择)|(?:缺少|等待|需要|需)(?:人工决策|凭据|密码|用户授权|审批|账号授权)|(?:无权|权限不足|没有权限|permission denied|needs? (?:your |user )?(?:approval|permission|decision)|awaiting (?:approval|confirmation))/i.test(issue);
}

export function currentReceiptRepair(snapshot: Snapshot, taskId: string, itemId?: string) {
  return receiptRepairReader(snapshot).current(taskId, itemId);
}

/** Lists share references, never repair decisions. A dispatch still rechecks
 * the submitted version and the live runtime with automaticReceiptRepair. */
export function receiptRepairReader(snapshot: Snapshot) {
  const ledger = snapshot.collaboration;
  const rows = ledger?.submissions ?? [];
  const byArtifact = firstBy(rows, row => row.artifactId, true);
  let byKey: Map<string, CollaborationSubmission[]> | undefined;
  function forArtifact(id?: string) {
    return id ? repairFor(snapshot, byArtifact(id)) : undefined;
  }
  function current(taskId: string, itemId?: string) {
    const key = taskKey(taskId, itemId);
    const id = ledger?.tasks[key]?.latestSubmissionId;
    if (!id) return;
    byKey ??= groupRecords(rows, row => row.key);
    return forArtifact(byKey.get(key)?.find(row => row.id === id)?.artifactId);
  }
  return {current, forArtifact};
}

/** A sent receipt remains attached to its own version. */
export function automaticReceiptRepair(snapshot: Snapshot, artifactId?: string): ReceiptRepair | undefined {
  return artifactId ? repairFor(snapshot, findReceiptSubmission(snapshot, artifactId)) : undefined;
}

function repairFor(snapshot: Snapshot, submission?: CollaborationSubmission): ReceiptRepair | undefined {
  const ledger = snapshot.collaboration;
  if (!ledger || !submission || snapshot.project.deletedAt) return;
  const {artifactId} = submission;
  if (submission.publicResearch) return; // Public lookups keep the current candidate open for review.
  const saved = submission.automaticRepair;
  if (saved?.state === 'sent') {
    const task = ledger.tasks[submission.key];
    const session = snapshot.sessions[saved.target.sessionId];
    const rt = session?.runtime;
    if (task?.latestSubmissionId === submission.id && rt?.resultRevision?.messageId === 'repair-' + submission.id) {
      const problem = rt.incident?.status === 'open' ? rt.incident.message :
        ['failed','cancelled','archived','paused'].includes(session.status) ? session.failure || '原会话已停止，本次补齐尚未收到新版成果。' : '';
      if (problem) return {...saved,state:'needs_help',reason:problem};
    }
    return saved;
  }
  const task = ledger.tasks[submission.key];
  const run = submission.runId && ledger.runs[submission.runId];
  const session = run && run.sessionId && snapshot.sessions[run.sessionId];
  if (!task || !run || !session || !session.source?.sessionId ||
      run.purpose !== 'execution' || task.owner !== 'agent' || task.archived || snapshot.tasks[task.taskId]?.manualClosure ||
      task.latestSubmissionId !== submission.id || submission.specRevision !== task.specRevision ||
      ['done','cancelled'].includes(task.status)) return;
  const artifact = ledger.artifacts.find(row => row.id === artifactId && row.key === task.key);
  if (!artifact || artifact.runId !== run.id) return;
  const member = ledger.governance?.members[LOCAL_PRINCIPAL];
  if (ledger.governance && (!member?.active || member.role === 'reader')) return;
  const target = saved?.target ?? {projectId:snapshot.project.id,taskId:task.taskId,itemId:task.workItemId,
    sessionId:session.id,agentId:session.agentId,artifactId,hash:artifact.hash};
  const latestReview = ledger.reviews.filter(row => row.submissionId === submission.id).at(-1);
  const ourReviewId = ledger.receipts['result-reply:repair-' + submission.id]?.result.resourceId;
  if (latestReview && (latestReview.id !== ourReviewId || latestReview.reviewer !== automaticRepairActor)) return;
  const rt = session.runtime;
  if (!rt || waitingQuestion(session) || session.linkedAsHistory || rt.handedOffTo || rt.request || Object.keys(rt.requests ?? {}).length ||
      task.requiresRevalidation || unfinishedReviewChildren(snapshot, task).length ||
      task.dependencies.some(key => {
        const dep = ledger.tasks[key];
        return !dep || dep.status !== 'done' || dep.requiresRevalidation || !dep.acceptedArtifactId ||
          !isCollaborationArtifactFresh(snapshot, dep.acceptedArtifactId);
      })) return;
  try { assertReviewSourcesCurrent(snapshot, task, artifact); } catch { return; }
  const readiness = goalDeliveryReadiness(snapshot, task.key, artifact, submission);
  if (readiness.applicable && !readiness.current || submission.unresolved.some(requiresHuman)) return;
  if (Object.values(ledger.goalAutomation ?? {}).some(policy => !policy.enabled &&
      ledger.goalPlans?.[policy.planId]?.at(-1)?.tasks.some(binding => binding.key === task.key))) return;
  if (saved) {
    if (saved.state === 'needs_help') return {...saved, reason:saved.error || saved.reason};
    // Recovery may see our own recorded return, stop receipt, or native admission before its local acknowledgement.
    if (latestReview || !checkResultReply(snapshot, target) && ['in_review','paused','ready'].includes(task.status)) return saved;
    return;
  }
  const pausedForDelivery = task.status === 'paused' && readiness.partial &&
    !!readiness.reason && task.blockReason === readiness.reason;
  if (rt.incident?.status === 'open' || ['failed','cancelled','archived','paused'].includes(session.status) ||
      task.status !== 'in_review' && !pausedForDelivery || !isCollaborationArtifactFresh(snapshot, artifactId)) return;
  const formatRepair = rt.submissionRepair;
  const collectingFormat = formatRepair && rt.submissionReceipts?.some(receipt => receipt.ok &&
    receipt.kind === 'result' && receipt.resourceId === submission.id && receipt.messageId === formatRepair.messageId);
  if (collectingFormat && formatRepair.state !== 'reserved') {
    if (formatRepair.state !== 'sent')
      return {state:'needs_help',reason:formatRepair.error || '补交格式的源会话回执待核实。',target};
    return {state:'sent',reason:readiness.reason || '已在原会话请求补齐交付。',target};
  }
  if (checkResultReply(snapshot,target)) return;
  const reasons = [...submission.unresolved, ...readiness.missingSlots.map(slot => '尚未交付「' + slot.title + '」'),
    ...assessCriterionEvidence(snapshot,artifact).rows.filter(row => !row.ready).map(row => '第 ' + (row.index + 1) + ' 项' + row.reason),
    submission.acceptanceEvidenceError];
  const reason = [...new Set(reasons.filter(Boolean))].join('\n');
  if (!reason) return;
  const previousReview = rt.resultRevision && ledger.reviews.find(row => row.id === rt.resultRevision!.reviewId);
  let chainLength = 1;
  if (previousReview?.reviewer === automaticRepairActor) {
    const previous = ledger.submissions.find(row => row.id === previousReview.submissionId)?.automaticRepair;
    const gaps = (text:string) => [...new Set(text.split('\n').map(line => line.trim()).filter(Boolean))].sort().join('\n');
    if (previous && gaps(previous.reason) === gaps(reason))
      return {state:'needs_help',reason:'Agent 再次提交后仍缺少同一项交付：' + reason,target};
    chainLength = (previous?.chainLength ?? 1) + 1;
    if (chainLength > 3) return {state:'needs_help',reason:'连续三次自动补交仍未满足交付要求：' + reason,target};
  }
  return {state:'pending',reason,target,chainLength};
}

export function findReceiptSubmission(snapshot: Snapshot, artifactId: string): CollaborationSubmission | undefined {
  return snapshot.collaboration?.submissions.find(row => row.artifactId === artifactId);
}
