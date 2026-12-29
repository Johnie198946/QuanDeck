import {hashText} from './contentHash';
import type {ReportFact} from './workReport';

// Older drafts retained a digest of only the visible excerpts.
function legacyStamp(f: ReportFact) {
  return hashText(JSON.stringify([f.date, f.title, f.detail, f.kind, f.projectName, f.subprojectName,
    f.taskTitle, f.version, f.output, f.delivery, f.discarded, f.goal, f.nextSteps, f.unresolved])).slice(0, 20);
}

// Include status, time, ownership, weekly before/after, etc. Ignore key insertion
// order and absent optional fields, which change on an ordinary JSON reload.
export function factStamp(row: ReportFact) {
  const fields = Object.entries(row).filter(([, value]) => value !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return 'v2:' + hashText(JSON.stringify(fields)).slice(0, 24);
}

function agrees(row: ReportFact, stamp: string) {
  return stamp.startsWith('v2:') ? factStamp(row) === stamp : legacyStamp(row) === stamp;
}

type Evidence = {
  ids: string[];
  stamps?: string[];
  omittedIds?: string[];
};

function indexOf(live: ReportFact[], support: ReportFact[]) {
  return new Map([...support, ...live].filter(row => !row.privateMemo).map(row => [row.id, row]));
}

export function reportChanges(ids: string[], stamps: string[] | undefined, live: ReportFact[], support: ReportFact[] = [], omittedIds: string[] = []) {
  const known = new Set([...ids, ...omittedIds]);
  const index = indexOf(live, support);
  const added = live.filter(row => !row.privateMemo && !known.has(row.id));
  const removed = ids.filter(id => !index.has(id)).length;
  const changed = ids.flatMap((id, i) => {
    const row = index.get(id), stamp = stamps?.[i];
    return row && stamp && !agrees(row, stamp) ? [row] : [];
  });
  return {added, changed, removed, total: added.length + changed.length + removed};
}

// Only the active finalized edition needs full source text. Historical versions
// keep IDs and stamps, never twenty copies of the underlying records.
export function freezeEvidence(rows: ReportFact[], selected: ReportFact[] = rows) {
  const snapshot = selected.filter(row => !row.privateMemo);
  const ids = snapshot.map(row => row.id), included = new Set(ids);
  const omittedIds = rows.filter(row => !row.privateMemo && !included.has(row.id)).map(row => row.id);
  return {snapshot: structuredClone(snapshot), evidence: {ids, stamps: snapshot.map(factStamp), omittedIds}};
}

export function sameReportSource(saved: ReportFact, current?: ReportFact) {
  return !!current && !saved.privateMemo && !current.privateMemo &&
    saved.id === current.id && saved.project === current.project && saved.subproject === current.subproject &&
    saved.task === current.task && saved.item === current.item && saved.note === current.note && saved.todoId === current.todoId &&
    (!saved.planId || saved.planId === current.planId);
}

// Check current access before consulting a snapshot. A revoked, moved, deleted
// or uncheckable source must never be replaced by a fresh excerpt under an old ID.
export function reportEdition(final: Evidence, snapshot: ReportFact[] | undefined, live: ReportFact[], support: ReportFact[] = []) {
  const {ids, stamps, omittedIds} = final;
  const index = indexOf(live, support);
  const delta = reportChanges(ids, stamps, live, support, omittedIds);
  let unverified = false;
  const rows: ReportFact[] = [];
  ids.forEach((id, i) => {
    const current = index.get(id), prior = snapshot?.[i], stamp = stamps?.[i];
    if (!current) return;
    if (prior && !sameReportSource(prior, current)) {
      delta.removed++;
      delta.changed = delta.changed.filter(row => row.id !== id);
      return;
    }
    // Signature-only versions (including storage quota fallback) can be
    // reconstructed only when every serialized field still matches.
    if (!stamp?.startsWith('v2:')) {
      unverified = true;
      // Legacy signatures only certify the excerpt. Keep matching text
      // readable, but never share it or restore unsigned weekly changes.
      if (stamp && agrees(current, stamp)) {
        const {date, title, detail, kind, projectName, taskTitle, manual, discarded, project, task, subproject, item, note, todoId} = current;
        rows.push({id, date, title, detail, kind, projectName, taskTitle, manual, discarded, project, task, subproject, item, note, todoId});
      }
      return;
    }
    if (!agrees(prior ?? current, stamp)) {
      unverified = true;
      return;
    }
    rows.push(prior ?? current);
  });
  delta.total = delta.added.length + delta.changed.length + delta.removed;
  return {rows, delta, unverified, blocked: unverified || delta.removed > 0};
}
