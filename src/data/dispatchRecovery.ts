import { hashText } from './contentHash';
import type { Session, Snapshot } from './types';
import type { RuntimeRunRecord } from './runtimeContracts';

/** One driver read per recovery. Keep duplicates in source order so identity
 * checks still see every candidate, including fallback connections. */
export function indexRecoveryRuns(records: RuntimeRunRecord[]) {
  function groupBy(key: 'runId' | 'dispatchId') {
    const groups = new Map<string, RuntimeRunRecord[]>();
    for (const record of records) {
      const id = record[key];
      if (id === undefined) continue;
      const group = groups.get(id);
      if (group) group.push(record);
      else groups.set(id, [record]);
    }
    return groups;
  }
  return {byRun: groupBy('runId'), byDispatch: groupBy('dispatchId')};
}

export function latestRootExecution(project: Snapshot, taskId: string) {
  return project.tasks[taskId]?.sessionIds.slice().reverse().map(id => project.sessions[id])
    .find(session => session?.runtime?.purpose === 'execution' && !session.runtime.workItemId);
}

/** A runtime container ID is not an admitted provider session ID. */
export function ownedAdmissionRecord(session: Session, record: RuntimeRunRecord): boolean {
  const meta = session.runtime;
  return !!meta && !!record.runId && record.dispatchId === meta.dispatchId && record.projectId === meta.projectId &&
    record.taskId === meta.taskId && record.workItemId === meta.workItemId && record.parallelGroupId === meta.parallelGroupId &&
    (record.connectionId === meta.connection.connectionId || record.fallback?.acceptanceNotSent === true && record.fallback.fromConnectionId === meta.connection.connectionId && record.fallback.toConnectionId === record.connectionId);
}
export function rejectedAdmissionStopped(session?: Session | null): boolean {
  return session?.dispatchPhase === 'rejected' && session.runtime?.stoppedConfirmed === true &&
    (!session.source?.sessionId || !!session.runtime.resumeFromRunId) && !session.runtime.acceptedAt;
}

/** Neither a local error nor a failed status proves that the provider stopped. */
export function canRestoreRejection(session: Session, record: RuntimeRunRecord): boolean {
  const rt = session.runtime;
  return !!rt && ownedAdmissionRecord(session,record) && record.acceptance === 'rejected' &&
    record.stoppedConfirmed === true && !record.acceptedAt && !rt.acceptedAt &&
    (!rt.relay || !record.status || record.status==='failed') &&
    (!session.dispatchId || session.dispatchId===rt.dispatchId) &&
    (!rt.runId || rt.runId === record.runId) && (!record.purpose || record.purpose === rt.purpose) &&
    (!record.agentId || record.agentId === session.agentId || record.agentId === rt.fallback?.fromAgentId) &&
    (!record.tool || record.tool === rt.connection.tool || record.fallback?.acceptanceNotSent === true) &&
    session.dispatchPhase !== 'acknowledged' && (!session.source?.sessionId || !!rt.resumeFromRunId);
}

/** Translate old and current discovery diagnostics only after matching a stopped rejection. */
export function rejectionMessage(session:Session, failure?:string) {
  if (session.runtime?.connection.tool === 'codex' && failure) {
    const method = /^源端 (account\/read|config\/read|model\/list) 超时，受理结果未知$/.exec(failure)?.[1] ??
      /^Agent 连接准备超时（(account\/read|config\/read|model\/list)）$/.exec(failure)?.[1];
    if (method) {
      const field = method === 'account/read' ? '账户信息' : method === 'model/list' ? '模型列表' : '配置';
      return '读取 Codex ' + field + '超时，任务尚未发送。请稍后重试。';
    }
  }
  return failure || 'Agent 未受理此次派发，可以修复连接后重试';
}
export function admissionAttemptState(session?: Session | null): 'sent' | 'failed' | 'unknown' {
  if (session?.dispatchPhase === 'acknowledged') return 'sent';
  if (rejectedAdmissionStopped(session)) return 'failed';
  return 'unknown';
}
export function canRetryDispatch(session?: Session | null): boolean {
  const incident = session?.runtime?.incident;
  const stoppedFailure = session?.status === 'paused' && incident?.status === 'open' && incident.kind === 'failure';
  return !!session?.runtime && !session.runtime.retiredOnReopen && (stoppedFailure || ['failed', 'cancelled'].includes(session.status)) && session.dispatchPhase !== 'unknown' &&
    (rejectedAdmissionStopped(session) || session.dispatchPhase === 'acknowledged' && session.runtime.stoppedConfirmed === true);
}

/** Recover only the opinion proven by the recorded fingerprint, including legacy drafts. */
export function rejectedDirectionDraft(session?: Session): {text:string; messageId:string} | undefined {
  const rt = session?.runtime, marker = rt?.initialDirectionMessage;
  if (!rt || !marker || !rejectedAdmissionStopped(session)) return;
  const heading = '本轮用户的方案意见：\n';
  const start = rt.context.prompt.indexOf(heading);
  if (start < 0) return;
  const excerpt = rt.context.prompt.slice(start + heading.length, start + heading.length + 10002);
  const matches = (text:string) => text.length > 0 && text.length <= 10000 && hashText(text) === marker.hash;
  if (marker.length !== undefined) {
    const text = excerpt.slice(0, marker.length);
    if (matches(text)) return {text, messageId:marker.id};
    return;
  }
  // Historical prompts delimit blocks with a blank line. An opinion may contain
  // blank lines of its own, so verify the fingerprint before recovering it.
  let attempts = 0;
  for (const boundary of excerpt.matchAll(/\n\n/g)) {
    if (++attempts > 64) break;
    const text = excerpt.slice(0, boundary.index);
    if (matches(text)) return {text, messageId:marker.id};
  }
}
