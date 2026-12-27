import type { CollaborationState } from './collaboration';
import type { ScheduleProgress } from './scheduleProgress';

export type AgendaProgress = ScheduleProgress & { source?: 'checkpoint' | 'submission' | 'review' | 'activity' | 'progress' | 'reply' };

/** Project immutable execution receipts into the original schedule log. No second copy is saved. */
export function agentScheduleProgress(ledger?: CollaborationState) {
  const byTask = new Map<string, AgendaProgress[]>();
  if (!ledger) return byTask;
  function append(taskKey: string, source: NonNullable<AgendaProgress['source']>, id: string, at: string, text: string) {
    if (!text || !Number.isFinite(Date.parse(at))) return;
    const row = {id: source + ':' + id, at, text, source};
    const rows = byTask.get(taskKey);
    if (rows) rows.push(row);
    else byTask.set(taskKey, [row]);
  }
  for (const point of ledger.checkpoints) {
    const details = [...new Set([...point.completed, point.note].map(line => line.trim()).filter(Boolean))];
    append(point.key, 'checkpoint', point.id, point.at, details.join('；'));
  }
  const artifacts = new Map(ledger.artifacts.map(artifact => [artifact.id, artifact]));
  const submissions = new Map(ledger.submissions.map(submission => [submission.id, submission]));
  for (const submission of ledger.submissions) {
    const artifact = artifacts.get(submission.artifactId);
    if (artifact?.key === submission.key)
      append(submission.key, 'submission', submission.id, submission.at, '已提交' + (artifact.title ? '《' + artifact.title + '》' : '成果'));
  }
  for (const review of ledger.reviews) {
    if (submissions.get(review.submissionId)?.key !== review.key) continue;
    const decision = review.verdict === 'accepted' ? '验收通过' : '退回修改';
    append(review.key, 'review', review.id, review.at, review.note ? decision + ' · ' + review.note : decision);
  }
  return byTask;
}

export function mergeScheduleProgress(manual?: ScheduleProgress[], receipts?: AgendaProgress[]): AgendaProgress[] | undefined {
  if (!receipts?.length) return manual;
  return [...(manual ?? []), ...receipts].sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
}
