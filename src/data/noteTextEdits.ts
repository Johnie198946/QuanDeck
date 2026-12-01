import type { NoteChange } from './knowledgeNotes';
import { matchingNoteLines } from './noteTodos';

type TextSplice = { before: string; after: string; offset: number };

// Offsets are UTF-16 positions in the saved text, as used by editor ranges.
// Preserve line terminators so insertion/deletion of a whole line is reversible.
function differingBlocks(left: string[], right: string[], start: number): TextSplice[] {
  const result: TextSplice[] = [];
  let a = 0, b = 0, offset = start;
  for (const [i, j] of [...matchingNoteLines(left, right), [left.length, right.length]]) {
    if (i > a || j > b) {
      const before = left.slice(a, i).join(''), after = right.slice(b, j).join('');
      result.push({ before, after, offset });
      offset += after.length;
    }
    offset += right[j]?.length ?? 0;
    a = i + 1;
    b = j + 1;
  }
  return result;
}

function characters(before: string, after: string, offset: number): TextSplice[] {
  if (!before || !after) return [{ before, after, offset }];
  return differingBlocks(Array.from(before), Array.from(after), offset).flatMap(edit => {
    if (!edit.before || !edit.after.includes('\n')) return [edit];
    // An old paragraph can be overwritten and another pasted in one save.
    // Keep the extra paragraphs outside the replacement range and its checkmark.
    let separator = -1;
    for (const _ of edit.before.split('\n')) {
      separator = edit.after.indexOf('\n', separator + 1);
      if (separator < 0) return [edit];
    }
    return [
      { ...edit, after: edit.after.slice(0, separator) },
      { offset: edit.offset + separator, before: '', after: edit.after.slice(separator) },
    ];
  });
}

export function noteTextSplices(before: string, after: string): TextSplice[] {
  if (before === after) return [];
  const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  return differingBlocks(lines(before), lines(after), 0).flatMap(block =>
    characters(block.before, block.after, block.offset));
}

type SavedSplice = TextSplice & { at: string };

// The accumulated splices transform the text at entry into the latest save.
// Compose only edits touching the new save's range. This retains independent
// additions (even next to a replaced word) and timestamps of earlier edits.
function composeSave(edits: SavedSplice[], change: SavedSplice): SavedSplice[] {
  const start = change.offset;
  const end = start + change.before.length;
  const shift = change.after.length - change.before.length;
  let first = 0;
  while (first < edits.length) {
    const item = edits[first];
    const itemEnd = item.offset + item.after.length;
    if (itemEnd > start || (itemEnd === start && !item.after)) break;
    first++;
  }
  let last = first;
  while (last < edits.length) {
    const item = edits[last];
    // Replacing a selection can be saved as a deletion followed by typing.
    if (item.offset >= end && !(item.offset === start && !item.after)) break;
    last++;
  }
  const touched = edits.slice(first, last);
  const left = touched[0], right = touched[touched.length - 1];
  const offset = left ? Math.min(left.offset, start) : start;
  const prefix = left && left.offset < start ? left.after.slice(0, start - left.offset) : '';
  const suffix = right && right.offset + right.after.length > end ? right.after.slice(end - right.offset) : '';
  let original = prefix + change.before + suffix;
  for (let i = touched.length - 1; i >= 0; i--) {
    const item = touched[i], p = item.offset - offset;
    original = original.slice(0, p) + item.before + original.slice(p + item.after.length);
  }
  const replacement = prefix + change.after + suffix;
  const composed = noteTextSplices(original, replacement).map(item => ({
    ...item, offset: offset + item.offset, at: change.at,
  }));
  return [...edits.slice(0, first), ...composed,
    ...edits.slice(last).map(item => shift ? { ...item, offset: item.offset + shift } : item)];
}

export function readingTextChanges(changes: NoteChange[]): NoteChange[] {
  const result: NoteChange[] = [];
  for (let i = 0; i < changes.length;) {
    const first = changes[i];
    if (!first.editVisit) {
      result.push(first);
      i++;
      continue;
    }
    let body: SavedSplice[] = [];
    let title: NoteChange | undefined;
    do {
      const item = changes[i++];
      if (item.field === '标题') {
        title = { ...item, before: title?.before ?? item.before };
      } else if (item.field === '正文' && item.offset !== undefined) {
        body = composeSave(body, { ...item, offset: item.offset });
      }
    } while (i < changes.length && changes[i].editVisit === first.editVisit);
    result.push(...body.map(edit => ({ ...edit, field: '正文' as const })));
    if (title && title.before !== title.after) result.push(title);
  }
  return result;
}

export function isReadingTextEdit(c: NoteChange) {
  if (c.field === '附件' || !c.before.trim() || (c.field === '标题' && c.before === '未命名')) return false;
  // Older writers saved a whole title or a coarse block for several insertions.
  // An unchanged previous string in sequence is evidence for additions only.
  let j = 0;
  for (let i = 0; i < c.after.length && j < c.before.length; i++) if (c.before[j] === c.after[i]) j++;
  return j !== c.before.length;
}
