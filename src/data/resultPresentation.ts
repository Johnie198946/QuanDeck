import { createResultRecords, type ResultRecord } from './results';
import { createEvidenceReader } from './resultEvidence';
import { groupRecords } from './recordLookup';
import type { Snapshot } from './types';
import { stableContent } from './contentHash';
import { taskKey, type CollaborationArtifact } from './collaboration';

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

/** Reuse the indexes only within this synchronous projection. Every new
 * snapshot, refresh or publication checks the current receipts again. */
export function createResultReader(snapshot: Snapshot) {
  return resultReader(snapshot);
}

function resultReader(snapshot: Snapshot, onlyTaskId?: string) {
  const ledger = snapshot.collaboration;
  const submissions = ledger?.submissions ?? [];
  let evidence: ReturnType<typeof createEvidenceReader> | undefined;
  let byOutput: Map<string, CollaborationArtifact[]> | undefined;
  let byId: Map<string, CollaborationArtifact[]> | undefined;
  let byScope: Map<string, number[]> | undefined;
  const {records, sessions} = createResultRecords(snapshot);

  function versionsFor(id: string) {
    byId ??= groupRecords(ledger?.artifacts ?? [], row => row.id);
    return byId.get(id);
  }

  function resolveArtifact(key: string, record: ResultRecord) {
    if (record.artifactId) return versionsFor(record.artifactId)?.find(row => row.key === key);
    if (!record.outputId || !ledger) return;
    byOutput ??= groupRecords(ledger.artifacts, row => row.outputId);
    const versions = byOutput.get(record.outputId);
    if (!versions) return;
    for (let i = versions.length - 1; i >= 0; i--) {
      const row = versions[i];
      if (row.key === key && row.body === record.text) return row;
    }
  }

  /** Published is a storage state, not evidence of acceptance. Source runs come only from saved bindings. */
  function present(taskId: string, record: ResultRecord, pending = false): PresentedResult {
    const key = taskKey(taskId, record.itemId);
    const artifact = resolveArtifact(key, record);
    if (artifact) evidence ??= createEvidenceReader(snapshot, onlyTaskId);
    const source = artifact && evidence?.(artifact);
    const sessionId = source?.execution?.sessionId ?? record.sessionId;
    const session = sessionId ? snapshot.sessions[sessionId] : undefined;
    const runtime = session?.runtime;
    const bound = runtime?.projectId === snapshot.project.id && runtime.taskId === taskId && session?.taskId === taskId;
    const runId = source?.execution?.runtimeRunId ?? (bound ? runtime?.runId : undefined);
    const state = artifact && snapshot.collaboration?.tasks[artifact.key];
    const status = source?.eligible ? '已确认' : state?.acceptedArtifactId === artifact?.id && artifact ? '需重新核对' :
      pending || artifact && !artifact.legacy ? '待核对' : record.outputId ? '已提交' : '执行回报';
    return { record, artifactId: artifact?.id, status, sessionId, runId };
  }

  /** A submitted artifact and its transport reply are one delivery, not two. */
  function entries(taskId: string, itemId: string | null): PresentedResult[] {
    if (!snapshot.tasks[taskId]) return [];
    const branch = records(taskId, itemId);
    const scopes = new Map<string, string | undefined>();
    if (!itemId) scopes.set(taskKey(taskId), undefined);
    for (const item of branch.items) scopes.set(taskKey(taskId, item.id), item.id);
    const candidates = branch.drafts();
    const rounds = candidates.some(row => row.replyRoundId) ?
      groupRecords(candidates, row => row.replyRoundId ? row.sessionId : undefined) : undefined;
    const saved = branch.completed().map(record => {
      const archived = record.sessionId && rounds?.get(record.sessionId)?.find(candidate =>
        candidate.itemId === record.itemId && candidate.at === record.at && candidate.text === record.text);
      // An execution that just closed is still the same reply already read in a note.
      return present(taskId, archived ? { ...record, id: archived.id, replyRoundId: archived.replyRoundId } : record);
    });
    const published = new Set(saved.map(entry => entry.artifactId));
    const seen = new Set(candidates.map(record => record.artifactId));
    byScope ??= groupRecords(submissions.map((_, i) => i), i => submissions[i].key);
    // Interleaved work items can have the same timestamp. Preserve reverse
    // ledger order across the whole branch, including ties.
    const positions: number[] = [];
    for (const key of scopes.keys()) {
      for (const index of byScope.get(key) ?? []) positions.push(index);
    }
    if (scopes.size > 1) positions.sort((a, b) => b - a);
    else positions.reverse();
    for (const position of positions) {
      const submission = submissions[position];
      if (published.has(submission.artifactId) || seen.has(submission.artifactId)) continue;
      const artifact = versionsFor(submission.artifactId)?.at(-1);
      if (!artifact || artifact.key !== submission.key) continue;
      seen.add(artifact.id);
      const sessionId = submission.runId ? ledger?.runs[submission.runId]?.sessionId : undefined;
      candidates.push({
        id: 'submission:' + artifact.id, artifactId: artifact.id, outputId: artifact.outputId,
        title: artifact.title, text: artifact.body, at: submission.at, itemId: scopes.get(submission.key),
        origin: submission.runId ? 'agent' : 'human', sessionId, links: artifact.links, attachments: artifact.attachments,
      });
    }
    let delivered: Map<string, PresentedResult[]> | undefined;
    const drafts = candidates.filter(record => {
      if (record.artifactId && published.has(record.artifactId)) return false;
      // Two manual versions can have identical text and no execution at all.
      if (!record.sessionId) return true;
      delivered ??= groupRecords(saved, entry => entry.sessionId);
      return !delivered.get(record.sessionId)?.some(entry =>
        !(record.artifactId && entry.artifactId) && entry.record.itemId === record.itemId &&
        entry.record.text === record.text && (!record.replyRoundId || entry.record.at === record.at));
    }).map(record => present(taskId, record, true));
    return [...saved, ...drafts].sort((a, b) => b.record.at.localeCompare(a.record.at));
  }

  return {present, entries, sessions};
}

export function presentResult(snapshot: Snapshot, taskId: string, record: ResultRecord, pending = false) {
  return resultReader(snapshot, taskId).present(taskId, record, pending);
}

export function taskResultEntries(snapshot: Snapshot, taskId: string, itemId: string | null) {
  return resultReader(snapshot, taskId).entries(taskId, itemId);
}

export { resultExcerpt } from './resultExcerpt';
