import type { ActivityModule, DailyActivityRow } from './activityReview';
import type { Snapshot } from './types';

export type WorkCategory = ActivityModule | 'mixed' | 'unknown';

export function workCategory(sources: { module: ActivityModule }[]): WorkCategory {
  const modules = new Set(sources.map(source => source.module));
  return modules.size > 1 ? 'mixed' : sources[0]?.module ?? 'unknown';
}

/** Reconcile one archived day's AI groups against exact task and work-item identities. */
export function reconcileRecapRows(rows: DailyActivityRow[], projects: Snapshot[]): DailyActivityRow[] {
  if (rows.length < 2) return rows;
  const workByRef = new Map<string, string>();
  for (const snapshot of projects) {
    const projectId = snapshot.project.id;
    const ledger = snapshot.collaboration;
    for (const task of Object.values(snapshot.tasks)) {
      const ref = 'task:' + projectId + ':' + task.id;
      const work = JSON.stringify([projectId, task.id]);
      for (const suffix of ['', ':start', ':complete', ':close']) workByRef.set(ref + suffix, work);
      for (const input of task.inputs ?? []) workByRef.set(ref + ':input:' + input.id, work);
    }
    for (const [kind, records] of [
      ['checkpoint', ledger?.checkpoints], ['submission', ledger?.submissions], ['review', ledger?.reviews],
    ] as const) {
      for (const record of records ?? []) {
        workByRef.set(kind + ':' + projectId + ':' + record.id, JSON.stringify([projectId, record.key]));
      }
    }
  }
  const groups = new Map<string, DailyActivityRow[]>();
  for (const row of rows) {
    const work = new Set(row.sources.map(source => workByRef.get(source.ref) ??
      workByRef.get(source.ref.replace(/:(?:event|output):.*$/, ''))).filter((id): id is string => !!id));
    if (work.size !== 1) continue;
    const [key] = work;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const replaced = new Map<DailyActivityRow, DailyActivityRow | undefined>();
  for (const group of groups.values()) {
    if (group.length < 2 || new Set(group.map(row => row.target).filter(Boolean)).size > 1) continue;
    const primary = group.find(row => row.target) ?? group[0];
    const sources = new Map(group.flatMap(row => row.sources.map(source => [source.ref, source] as const)));
    for (const row of group) replaced.set(row, undefined);
    replaced.set(group[0], { ...primary, sources: [...sources.values()],
      at: group.map(row => row.at).sort().at(-1) ?? primary.at, details: [...new Set(group.flatMap(row => row.details))] });
  }
  return rows.flatMap(row => replaced.has(row) ? replaced.get(row) ?? [] : row);
}
