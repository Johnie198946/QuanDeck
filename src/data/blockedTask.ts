import { reviewDependencyState } from './reviewDependency';
import { taskKey } from './collaboration';
import { sourceOwner } from './taskSourceDirectory';
import { noteImageLimitIssue, validateTaskAttachments } from './taskAttachments';
import type { OutputAttachment, Session, Snapshot, Task } from './types';

export interface BlockedTaskInput {
  inputId:string;
  text?:string;
  attachments?:OutputAttachment[];
  sourceDirectory?:string;
  referenceDirectory?:string;
  resultReference?:string;
}

// A result version is immutable and project-local. Use its exact ID even when several versions share a title.
export function blockedResultChoices(snapshot:Snapshot, retainedId?:string) {
  return (snapshot.collaboration?.artifacts ?? []).filter(artifact => {
    const taskId = snapshot.collaboration?.tasks[artifact.key]?.taskId;
    return artifact.id === retainedId || (taskId && snapshot.tasks[taskId] && !snapshot.collaboration?.tasks[artifact.key]?.archived);
  }).sort((left,right)=>right.createdAt.localeCompare(left.createdAt) || right.version-left.version);
}

export function blockedResultPrompt(snapshot:Snapshot, versionId:string, automatic = false) {
  const source = snapshot.collaboration?.artifacts.find(artifact=>artifact.id === versionId);
  if (!source) throw Error('所选成果版本已不可用，请重新选择');
  return [
    automatic ? '关联任务的交付成果（仅作复核资料）：' : '用户指定据此继续的项目成果（作为参考资料）：',
    source.title + ' · v' + source.version + ' · 成果版本 ' + source.id,
    source.body,
    ...(source.links ?? []).map(link => link.label + ' ' + link.url),
  ].join('\n');
}

export function blockedTaskSession(snapshot:Snapshot, session?:Session) {
  if (session?.runtime?.relay) return;
  const rt = session?.runtime, binding = rt?.collaboration;
  if (!session || !rt || snapshot.tasks[rt.taskId]?.manualClosure || !binding || rt.purpose !== 'execution' || rt.submissionIssue?.code !== 'AGENT_BLOCKED' ||
      session.origin !== 'dispatch' || session.dispatchPhase !== 'acknowledged' || !session.source?.sessionId) return false;
  const current = snapshot.collaboration?.tasks[taskKey(rt.taskId,rt.workItemId)];
  const successor = rt.handedOffTo && snapshot.sessions[rt.handedOffTo];
  if (successor && successor.dispatchPhase !== 'rejected') return false;
  return !!current && !current.archived && !['done','in_review','cancelled'].includes(current.status) &&
    current.specRevision === binding.specRevision && (!current.activeRunId || current.activeRunId === binding.runId ||
      current.activeRunId === (successor && successor.runtime?.collaboration?.runId));
}

export function sameBlockedInput(previous:NonNullable<Task['inputs']>[number] | undefined, sessionId:string, input:BlockedTaskInput) {
  return previous?.blockedSessionId === sessionId && previous.text === (input.text?.trim() ?? '') &&
    previous.sourceDirectory === input.sourceDirectory && previous.referenceDirectory === input.referenceDirectory && previous.resultReference === input.resultReference &&
    JSON.stringify(previous.attachments ?? []) === JSON.stringify(validateTaskAttachments(input.attachments ?? []));
}

export function canContinueWithReview(snapshot:Snapshot,session:Session,inputId:string,reference:string) {
  const dependency = reviewDependencyState(snapshot,session);
  return dependency?.status === 'ready' && !dependency.replayOnly && dependency.input.inputId === inputId && dependency.input.resultReference === reference;
}

export interface ReviewAttachmentScope {
  sessionId:string;
  inputId:string;
  reference:string;
}

/** Only a trusted, saved reservation for this task's current peer version may
 * export its files. A valid project artifact ID on its own grants no access. */
export function reviewFilesForDispatch(snapshot:Snapshot, taskId:string, scope?:ReviewAttachmentScope) {
  if (!scope) return [];
  const session = snapshot.sessions[scope.sessionId];
  const input = snapshot.tasks[taskId]?.inputs?.find(row => row.id === scope.inputId);
  const dependency = session && reviewDependencyState(snapshot,session);
  if (!session || session.taskId !== taskId || session.runtime?.workItemId ||
      dependency?.status !== 'ready' || dependency.replayOnly || dependency.input.inputId !== scope.inputId ||
      dependency.input.resultReference !== scope.reference || !input || input.blockedSessionId !== session.id ||
      input.autoReviewCheckpointId !== dependency.checkpointId || input.resultReference !== scope.reference)
    throw Error('关联成果或复核任务已变化，未读取附件');
  const artifact = snapshot.collaboration?.artifacts.find(row => row.id === scope.reference && row.key === dependency.peerTaskId);
  if (!artifact) throw Error('关联成果已移除');
  return artifact.attachments ?? [];
}

export function saveBlockedTaskInput(snapshot:Snapshot, session:Session, input:BlockedTaskInput, reviewReference?:string) {
  const review = reviewReference ? reviewDependencyState(snapshot,session) : undefined;
  if (reviewReference ? review?.status !== 'ready' || review.replayOnly || review.input.inputId !== input.inputId ||
        review.input.resultReference !== reviewReference || input.resultReference !== reviewReference ||
        input.sourceDirectory || input.referenceDirectory || input.attachments?.length || review.input.text !== input.text : !blockedTaskSession(snapshot,session))
    throw Error('原任务或阻塞原因已经变化，请重新查看');
  const owner = sourceOwner(snapshot,session.runtime!.taskId,session.runtime!.workItemId);
  if (!owner) throw Error('原任务不存在');
  const text = input.text?.trim() ?? '';
  const attachments = validateTaskAttachments(input.attachments ?? []);
  const directory = input.referenceDirectory;
  if (directory !== undefined && (typeof directory !== 'string' || !directory.trim() || directory.length > 4096 || /[\0\r\n]/.test(directory)))
    throw Error('资料文件夹路径无效，请重新选择');
  if (!/^[\w-]{1,128}$/.test(input.inputId) || text.length > 10000 || !(text || attachments.length || input.sourceDirectory || directory || input.resultReference))
    throw Error('请添加回复或资料');
  const previous = owner.inputs?.find(row => row.id === input.inputId);
  if (previous) {
    if (review && previous.autoReviewCheckpointId !== review.checkpointId) throw Error('已有同编号的补充材料');
    if (!sameBlockedInput(previous,session.id,input))
      throw Error('这条补充材料已变化，请作为新补充提交');
    return;
  }
  const retained = owner.inputs?.find(row=>row.blockedSessionId === session.id && row.resultReference === input.resultReference);
  const result = input.resultReference ? blockedResultChoices(snapshot,retained?.resultReference).find(row=>row.id === input.resultReference) : undefined;
  if (input.resultReference && !result) throw Error('所选成果版本已不可用，请重新选择');
  const saved = owner.attachments ?? [];
  const merged = [...saved];
  for (const file of [...(result?.attachments ?? []), ...attachments]) {
    const other = merged.find(known=>known.id === file.id);
    if (!other) merged.push(file);
    else if (other.name !== file.name || other.size !== file.size || other.type !== file.type ||
        (other.sha256 && file.sha256 && other.sha256 !== file.sha256)) throw Error('附件内容已变化，请重新选择');
  }
  validateTaskAttachments(merged);
  const meta = session.runtime!;
  const original = snapshot.tasks[meta.taskId];
  if (!review && meta.connection.tool === 'codex' && original.inputs?.some(row=>row.noteSource)) {
    const issue = noteImageLimitIssue(meta.workItemId ? [...(original.attachments ?? []),...merged] : merged);
    if (issue) throw Error(issue);
  }
  if (review) {
    // Replace only an unsent system reservation. Files are staged for the chosen
    // turn at dispatch time and never become permanent user task attachments.
    owner.inputs = (owner.inputs ?? []).filter(row => !(row.blockedSessionId === session.id && row.autoReviewCheckpointId === review.checkpointId));
  } else {
    owner.attachments = merged;
  }
  (owner.inputs ??= []).push({id:input.inputId, at:new Date().toISOString(), text, blockedSessionId:session.id,
    ...(review && {autoReviewCheckpointId:review.checkpointId}),
    ...(directory && {referenceDirectory:directory}), ...(result && {resultReference:result.id}), ...(input.sourceDirectory && {sourceDirectory:input.sourceDirectory}), ...(attachments.length && {attachments})});
}
