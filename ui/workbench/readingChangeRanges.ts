import type { KnowledgeNote, NoteChange } from '../../src/data/knowledgeNotes';
import { matchingNoteLines } from '../../src/data/noteTodos';

export type ChangedRange = { start: number; end: number; line: number };
type SurvivingText = { start: number; end: number; live: number };

// A stored delta may contain multiple substitutions separated by unchanged words.
function newTextRuns(before: string, after: string) {
  const old = Array.from(before), current = Array.from(after);
  const offsets = [0];
  for (const char of current) offsets.push(offsets[offsets.length - 1] + char.length);
  const runs: {start: number; end: number}[] = [];
  let from = 0;
  for (const [, equal] of [...matchingNoteLines(old, current), [old.length, current.length]]) {
    if (from < equal) runs.push({ start: offsets[from], end: offsets[equal] });
    from = equal + 1;
  }
  return runs;
}

// Follow only characters that still exist in the current body. After reversing a
// revision its old text has no live counterpart, and text on its right shifts.
function rewind(spans: SurvivingText[], start: number, oldSize: number, newSize: number) {
  const next: SurvivingText[] = [], end = start + newSize, shift = oldSize - newSize;
  for (const span of spans) {
    if (span.start < start) next.push({ ...span, end: Math.min(span.end, start) });
    if (span.end > end) {
      const right = Math.max(span.start, end);
      next.push({ start: right + shift, end: span.end + shift, live: span.live + right - span.start });
    }
  }
  return next;
}

function unchangedLines(snapshot: string, body: string) {
  const spans: SurvivingText[] = [];
  let start = 0;
  const liveBody = '\n' + body + '\n', previous = '\n' + snapshot + '\n';
  for (const line of snapshot.split('\n')) {
    const whole = '\n' + line + '\n', live = liveBody.indexOf(whole);
    if (line && live !== -1 && liveBody.indexOf(whole, live + 1) === -1 &&
        previous.indexOf(whole) === start && previous.indexOf(whole, start + 1) === -1) {
      spans.push({ start, end: start + line.length, live });
    }
    start += line.length + 1;
  }
  return spans;
}

export function readingChangeRanges(note: KnowledgeNote, body: string, changes: NoteChange[], shouldMark: (change: NoteChange) => boolean = () => true) {
  const result = new Map<number, ChangedRange[]>();
  if (body !== note.body) return result;
  let historical: string | undefined = body;
  let spans: SurvivingText[] = [{ start: 0, end: body.length, live: 0 }];
  for (let i = changes.length - 1; i >= 0; i--) {
    const change = changes[i];
    if (change.field !== '正文') continue;
    if (historical === undefined) {
      historical = note.history.find(version => version.at === change.at)?.body;
      if (historical === undefined) continue;
      spans = unchangedLines(historical, body);
    }
    const after = change.after;
    const pos: number = change.offset ?? (after ? historical.indexOf(after) : -1);
    if (pos < 0 || pos > historical.length || historical.slice(pos,pos+after.length) !== after ||
        (change.offset === undefined && historical.indexOf(after, pos + 1) !== -1)) {
      historical = undefined;
      continue;
    }
    const ranges: ChangedRange[] = [];
    for (const run of shouldMark(change) ? newTextRuns(change.before, after) : []) {
      const span = spans.find(s => s.start <= pos + run.start && pos + run.end <= s.end);
      if (!span) continue;
      const liveStart = span.live + pos + run.start - span.start;
      const added = after.slice(run.start, run.end);
      if (body.slice(liveStart, liveStart + added.length) !== added) continue;
      for (const match of added.matchAll(/[^\r\n]+/gu)) {
        const segment = match[0].trim();
        if (!segment) continue;
        const start = liveStart + match.index! + match[0].indexOf(segment);
        ranges.push({ start, end: start + segment.length, line: body.slice(0, start).split('\n').length - 1 });
      }
    }
    if (ranges.length) result.set(i, ranges);
    spans = rewind(spans, pos, change.before.length, after.length);
    historical = historical.slice(0, pos) + change.before + historical.slice(pos + after.length);
  }
  return result;
}
