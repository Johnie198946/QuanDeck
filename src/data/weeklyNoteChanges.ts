import {mirrorsTodo,reportableNote} from './reportAgenda';
import { hashText } from './contentHash';
import { reportNoteEdits, type KnowledgeNote, type NoteChange } from './knowledgeNotes';
import { readingTextChanges } from './noteTextEdits';
import { dateInZone } from './timeline';

type Evidence = { id: string; at: string; before: string; after: string };

function undo(body: string | undefined, change: NoteChange) {
  const offset = change.offset;
  if (body === undefined || offset === undefined || !Number.isInteger(offset)
    || offset < 0 || offset > body.length || body.slice(offset, offset + change.after.length) !== change.after) return;
  return body.slice(0, offset) + change.before + body.slice(offset + change.after.length);
}

// Only the local reading pane uses a complete note. Later edits must be
// reversible at their exact offsets. Never substitute today's text for history.
export function reportNoteBodyAt(note:KnowledgeNote|undefined, day:string, zone:string) {
  if (!note || !reportableNote(note)) return;
  const created=Date.parse(note.createdAt), updated=Date.parse(note.updatedAt);
  if (!Number.isFinite(created) || !Number.isFinite(updated) || dateInZone(created,zone)>day) return;
  let body:string|undefined=note.body;
  let reversed=false;
  for (let i=(note.changes?.length??0)-1;i>=0;i--) {
    const change=note.changes![i];
    if (change.field!=='正文') continue;
    const at=Date.parse(change.at);
    if (!Number.isFinite(at)) return;
    if (dateInZone(at,zone)<=day) continue;
    body=undo(body,change);
    if (body===undefined) return;
    reversed=true;
  }
  if (!reversed && dateInZone(updated,zone)>day && note.revision>1) return;
  return body;
}

function changedPassage(before: string, after: string) {
  let start = 0, suffix = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  while (suffix < before.length - start && suffix < after.length - start
    && before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix++;
  function excerpt(text: string) {
    const left = start ? text.lastIndexOf('\n', start - 1) + 1 : 0;
    const right = text.indexOf('\n', text.length - suffix);
    return text.slice(left, right === -1 ? text.length : right).trim();
  }
  const result = { before: excerpt(before), after: excerpt(after) };
  return Math.max(result.before.length, result.after.length) <= 900 ? result : undefined;
}

function storedFragments(changes: NoteChange[]) {
  const valid = changes.map(change => change.offset === undefined ? { ...change, editVisit: undefined } : change);
  if (valid.length === 1) return { before: valid[0].before.trim(), after: valid[0].after.trim() };
  const pieces = readingTextChanges(valid).filter(change => change.before !== change.after);
  const side = (key: 'before' | 'after') => pieces.map(change => change[key].trim()).filter(Boolean).join('\n…\n');
  return { before: side('before'), after: side('after') };
}

export function weeklyNoteChanges(note: KnowledgeNote, start: string, end: string, zone: string): Evidence[] {
  const changes = reportNoteEdits(note).filter(change => change.field !== '附件').map(change => {
    const time = Date.parse(change.at);
    const day = Number.isFinite(time) ? dateInZone(time, zone) : '';
    return { change, day, included: day >= start && day <= end && !mirrorsTodo(note,change) };
  });
  const earliest = changes.findIndex(row => row.included);
  if (earliest === -1) return [];
  const evidence: Evidence[] = [];
  let body: string | undefined = note.body;
  for (let to = changes.length; to > earliest;) {
    const last = changes[to - 1];
    let from = to - 1;
    while (from > 0 && changes[from - 1].included === last.included && changes[from - 1].day === last.day) {
      const other = changes[from - 1].change;
      if (last.change.editVisit ? other.editVisit !== last.change.editVisit : other.editVisit || other.at !== last.change.at) break;
      from--;
    }
    const group = changes.slice(from, to).map(row => row.change);
    to = from;
    const edits = group.filter(change => change.field === '正文');
    const after = body;
    for (let i = edits.length - 1; i >= 0; i--) body = undo(body, edits[i]);
    if (!last.included) continue;

    // An excerpt can include unchanged context only if every reverse splice matched the saved revision.
    const titles = group.filter(change => change.field === '标题');
    for (const entries of [edits, titles]) {
      if (!entries.length) continue;
      const field = entries[0].field;
      const exact = field === '正文' && body !== undefined && after !== undefined;
      const passages = field === '标题'
        ? { before: entries[0].before.trim(), after: entries.at(-1)!.after.trim() }
        : exact ? changedPassage(body!, after!) ?? storedFragments(entries) : storedFragments(entries);
      if (passages.before === passages.after) continue;
      evidence.push({
        ...passages, at: entries.at(-1)!.at,
        id: hashText(JSON.stringify([note.id, field, entries])),
      });
    }
  }
  return evidence;
}
