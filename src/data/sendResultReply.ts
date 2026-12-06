import { automaticReceiptRepair } from './automaticReceiptRepair';
import { automaticRepairActor, repairInstruction } from './receiptRepairInstruction';
import { applyCollaboration, revisionAttemptLimit, taskKey } from './collaboration';
import { checkResultReply, resultReplyFingerprint, type ResultReplyInput, type ResultRevision } from './resultReply';
import type { CommandResult, Snapshot } from './types';
import { rejectedAdmissionStopped } from './dispatchRecovery';

type Receipt = CommandResult & {sessionId?:string};
interface Ports {
  load(): Promise<Snapshot | undefined>;
  mutate(update: (snapshot:Snapshot) => void): void;
  sendText(): Promise<Receipt>;
  stop(): Promise<Receipt>;
  reconcile(sessionId:string): Promise<Receipt>;
  submit(snapshot: Snapshot, revision: ResultRevision): Promise<Receipt>;
}

export async function sendResultReply(input:ResultReplyInput, ports:Ports, automatic = false):Promise<Receipt> {
  const {target, text, messageId, attachments} = input;
  let snapshot = await ports.load();
  if (!snapshot) return {ok:false,message:'项目不存在'};
  const fingerprint = resultReplyFingerprint(target,text,attachments);
  const targetSession = snapshot.sessions[target.sessionId];
  const finished = targetSession?.previousTurns?.find(turn => turn.dispatchPhase === 'acknowledged' && turn.runtime.resultRevision?.messageId === messageId);
  if (finished?.runtime.resultRevision) return finished.runtime.resultRevision.fingerprint === fingerprint
    ? {ok:true,sessionId:target.sessionId,message:'修改意见已送达原会话'} : {ok:false,message:'这条修改意见已发生变化'};
  const attempts = Object.values(snapshot.sessions).filter(s => s.runtime?.resultRevision?.messageId === messageId);
  if (attempts.some(s => s.runtime!.resultRevision!.fingerprint !== fingerprint)) return {ok:false,message:'这条修改意见已发生变化，请重新发送'};
  let previous = attempts.at(-1);
  if (previous && previous.dispatchPhase !== 'acknowledged' && !rejectedAdmissionStopped(previous)) {
    await ports.reconcile(previous.id);
    snapshot = await ports.load();
    if (!snapshot) return {ok:false,message:'项目不存在'};
    previous = snapshot.sessions[previous.id];
  }
  if (previous?.dispatchPhase === 'acknowledged') return {ok:true,sessionId:previous.id,message:'修改意见已送达'};
  if (previous && !rejectedAdmissionStopped(previous)) return {ok:false,sessionId:previous.id,message:'上次发送的回执待核对，请在执行记录中查看'};

  if (attachments?.length && !target.artifactId) return {ok:false,message:"截图需要绑定到正式交付版本。"};
  if (!target.artifactId) return automatic ? {ok:false,message:'缺少原成果'} : ports.sendText();
  const canRepair = (draft:Snapshot) => {
    if (!automatic) return true;
    const repair = automaticReceiptRepair(draft,target.artifactId);
    const sub = draft.collaboration?.submissions.find(row => row.artifactId === target.artifactId);
    return repair?.state === 'pending' && sub?.automaticRepair?.state === 'pending' &&
      'repair-' + sub.id === messageId && repairInstruction(repair.reason) === text;
  };
  if (!canRepair(snapshot)) return {ok:false,message:'任务或成果已变化'};
  const original = snapshot.sessions[target.sessionId];
  const reason = checkResultReply(snapshot,target);
  if (reason || !original?.runtime) return {ok:false,message:reason || '原执行已不存在'};
  const key = taskKey(target.taskId,target.itemId);
  const limit=revisionAttemptLimit(snapshot,key,!automatic);
  if (limit) return {ok:false,message:limit};
  if (original.runtime.stoppedConfirmed !== true) {
    // The native driver allows only one live executor for a work item. Await its stop receipt.
    const stopped = await ports.stop();
    if (!stopped.ok) return stopped;
  }
  const receiptKey = 'result-reply:' + messageId;
  let reviewId = '';
  const reviewer = automatic ? automaticRepairActor : '用户回复成果';
  ports.mutate(draft => {
    if (!canRepair(draft)) throw Error('任务或成果已变化');
    const limit=revisionAttemptLimit(draft,key,!automatic);
    if (limit) throw Error(limit);
    const reason = checkResultReply(draft,target);
    if (reason) throw Error(reason);
    if (!draft.sessions[target.sessionId].runtime?.stoppedConfirmed) throw Error('原执行尚未停稳，请稍后重试');
    const ledger = draft.collaboration!, task = ledger.tasks[key];
    const saved = ledger.receipts[receiptKey]?.result.resourceId;
    if (saved) {
      const review = ledger.reviews.find(r => r.id === saved);
      if (review?.submissionId !== task.latestSubmissionId || review?.note !== text ||
          JSON.stringify(review?.attachments??[])!==JSON.stringify(attachments??[]) || review?.key !== key || review.verdict !== 'needs_changes' || review.reviewer !== reviewer) throw Error('上次登记的修改意见已变化，请重新发送');
      reviewId = saved;
      return;
    }
    const existingReview = ledger.reviews.filter(row => row.submissionId === task.latestSubmissionId).at(-1);
    if (existingReview?.verdict === 'needs_changes' && existingReview.reviewer === reviewer && existingReview.note === text && JSON.stringify(existingReview.attachments??[])===JSON.stringify(attachments??[])) {
      reviewId = existingReview.id;
      return;
    }
    const reply = applyCollaboration(draft, {
      projectId:target.projectId, taskId:target.taskId, workItemId:target.itemId, type:'review',
      expectedVersion:task.version, idempotencyKey:receiptKey,
      payload:{submissionId:task.latestSubmissionId,verdict:'needs_changes',checks:[],note:text,attachments,resultReply:true},
    },{kind:automatic ? 'service' : 'human',name:reviewer});
    if (!reply.ok || !reply.resourceId) throw Error(reply.message || '修改意见未保存');
    reviewId = reply.resourceId;
  });
  const current = await ports.load();
  if (!current) return {ok:false,message:'项目已不存在'};
  const receipt=await ports.submit(current,{messageId,reviewId,fingerprint,sourceSessionId:target.sessionId});
  if (!receipt.ok && !receipt.sessionId)
    return {...receipt,message:'修改意见已保存，尚未送到原会话。'+(receipt.message || '请打开本版成果，点击重新发送。')};
  return receipt;
}
