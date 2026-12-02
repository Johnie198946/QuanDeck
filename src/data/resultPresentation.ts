import { completedResults, executionDrafts, type ResultRecord } from './results';
import { listIntegrationSources } from './resultIntegration';
import type { Snapshot } from './types';
import { workBranch } from './results';
import { stableContent } from './contentHash';
import { taskKey } from './collaboration';

export interface PresentedResult {
  record: ResultRecord;
  artifactId?: string;
  status: '待核对' | '已确认' | '已提交' | '执行回报' | '需重新核对';
  sessionId?: string;
  runId?: string;
  inlineAttachments?: ResultRecord['attachments'];
}

/** A raw reader resolves the exact saved output in this task, including the attachment and link revision. */
export function isCurrentPublishedOutput(snapshot:Snapshot,taskId:string,itemId:string|undefined,record:ResultRecord) {
  const output=record.outputId ? snapshot.outputs?.[record.outputId] : undefined;
  return !!output && output.id===record.outputId && output.status==='published' && output.taskId===taskId &&
    (output.workItemId??undefined)===itemId && record.itemId===itemId && record.at===output.updatedAt &&
    record.text===output.body && record.title===output.title && stableContent(record.attachments??[])===stableContent(output.attachments??[]) &&
    stableContent(record.links??[])===stableContent(output.links??[]);
}

/** Published is a storage state, not evidence of acceptance. Source runs come only from saved bindings. */
export function presentResult(snapshot: Snapshot, taskId: string, record: ResultRecord, pending = false): PresentedResult {
  const key = taskKey(taskId, record.itemId);
  const artifact = record.artifactId
    ? snapshot.collaboration?.artifacts.find(item => item.id === record.artifactId && item.key === key)
    : record.outputId ? [...(snapshot.collaboration?.artifacts ?? [])].reverse().find(item =>
      item.key === key && item.outputId === record.outputId && item.body === record.text,
    ) : undefined;
  const source = artifact ? listIntegrationSources(snapshot).find(item => item.artifactId === artifact.id) : undefined;
  const sessionId = source?.sessionId ?? record.sessionId;
  const session = sessionId ? snapshot.sessions[sessionId] : undefined;
  const runtime = session?.runtime;
  const bound = runtime?.projectId === snapshot.project.id && runtime.taskId === taskId && session?.taskId === taskId;
  const runId = source?.runtimeRunId ?? (bound ? runtime?.runId : undefined);
  const state = artifact && snapshot.collaboration?.tasks[artifact.key];
  const status = source?.eligible ? '已确认' : state?.acceptedArtifactId === artifact?.id && artifact ? '需重新核对' :
    pending || artifact && !artifact.legacy ? '待核对' : record.outputId ? '已提交' : '执行回报';
  return { record, artifactId: artifact?.id, status, sessionId, runId };
}

/** A submitted artifact and its transport reply are one delivery, not two. */
export function taskResultEntries(snapshot: Snapshot, taskId: string, itemId: string | null): PresentedResult[] {
  if (!snapshot.tasks[taskId]) return [];
  const tree = snapshot.orchestrations?.[taskId];
  const scopes = new Map<string, string | undefined>();
  if (!itemId) scopes.set(taskKey(taskId), undefined);
  if (tree) for (const item of workBranch(tree, itemId)) scopes.set(taskKey(taskId, item.id), item.id);
  const candidates = executionDrafts(snapshot, taskId, itemId);
  const ledger = snapshot.collaboration;
  const seen = new Set(candidates.map(record => record.artifactId));
  const artifacts = new Map(ledger?.artifacts.map(artifact => [artifact.id, artifact]));
  for (const submission of [...(ledger?.submissions ?? [])].reverse()) {
    const artifact = artifacts.get(submission.artifactId);
    if (!artifact || artifact.key !== submission.key || !scopes.has(submission.key) || seen.has(artifact.id)) continue;
    seen.add(artifact.id);
    const sessionId = submission.runId ? ledger?.runs[submission.runId]?.sessionId : undefined;
    candidates.push({
      id: 'submission:' + artifact.id, artifactId: artifact.id, outputId: artifact.outputId,
      title: artifact.title, text: artifact.body, at: submission.at, itemId: scopes.get(submission.key),
      origin: submission.runId ? 'agent' : 'human', sessionId, links: artifact.links, attachments: artifact.attachments,
    });
  }
  const saved = completedResults(snapshot, taskId, itemId).map(record => {
    const archived = candidates.find(candidate => candidate.replyRoundId && candidate.sessionId === record.sessionId
      && candidate.at === record.at && candidate.text === record.text);
    // An execution that just closed is still the same reply already read in a note.
    return presentResult(snapshot, taskId, archived ? { ...record, id: archived.id, replyRoundId: archived.replyRoundId } : record);
  });
  const drafts = candidates.filter(record => !saved.some(entry =>
    (record.artifactId && entry.artifactId === record.artifactId) ||
    (entry.sessionId === record.sessionId && entry.record.text === record.text && (!record.replyRoundId || entry.record.at === record.at)),
  )).map(record => presentResult(snapshot, taskId, record, true));
  return [...saved, ...drafts].sort((a, b) => b.record.at.localeCompare(a.record.at));
}

export { resultExcerpt } from './resultExcerpt';
