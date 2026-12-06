import { locateSelection, type NoteSelection } from './knowledgeNotes';

export function locateRevisionQuote(body: string, selection: NoteSelection): number | undefined {
  const index = locateSelection(body, selection);
  if (index === undefined) return;
  const { before = '', after = '', quote } = selection;
  // Older notes sometimes have only an offset. Never move such a destructive edit
  // to a surviving copy elsewhere just because its words are now unique.
  if (!before && !after) return index === selection.offset ? index : undefined;
  const left = body.slice(Math.max(0, index - before.length), index);
  const right = body.slice(index + quote.length, index + quote.length + after.length);
  if ((before && left === before) || (after && right === after)) return index;
  if (selection.repeated || body.indexOf(quote) !== body.lastIndexOf(quote)) return;
  // Edits to the previous and next paragraph don't change this line. Keep
  // its complete local context even when neither old 28-character window fits.
  const lineStart = body.lastIndexOf('\n', index - 1) + 1;
  const lineEnd = body.indexOf('\n', index + quote.length);
  const prefix = body.slice(lineStart, index);
  const suffix = body.slice(index + quote.length, lineEnd < 0 ? body.length : lineEnd);
  if (prefix === before.split('\n').pop() && suffix === after.split('\n')[0]) return index;
}

type Revision = { ok: true; body: string; start: number; end: number } | { ok: false; message: string };

const cellDivider = /(?<!\\)(?:\\\\)*\|/g;
const separator = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;
function tableLine(lines: string[], index: number) {
  if (!lines[index].includes('|')) return false;
  let first = index;
  while (first > 0 && lines[first - 1].includes('|')) first--;
  for (let line = first; line <= index + 1 && line < lines.length; line++) {
    if (line > 0 && lines[line - 1].includes('|') && separator.test(lines[line])) return true;
  }
  return false;
}

export function planNoteRevision(body: string, selection: NoteSelection, replacement: string): Revision {
  const start = locateRevisionQuote(body, selection);
  if (start === undefined) return {ok:false, message:'原选段已改动，无法确认要替换的位置。请重新选择原文。'};
  return planNoteRangeEdit(body, start, start + selection.quote.length, replacement);
}

export function planNoteRangeEdit(body:string, start:number, end:number, replacement:string): Revision {
  const quote = body.slice(start,end);
  let content = replacement.replace(/\r\n?/g, '\n').trim();
  if (!content) return {ok:false, message:'请先选中要采纳的答案文字。'};
  const left = body.slice(0, start), right = body.slice(end);
  const lines = body.split('\n'), lineIndex = left.split('\n').length - 1;
  const lineStart = left.lastIndexOf('\n') + 1;
  const linePrefix = left.slice(lineStart);
  const suffix = right.split('\n', 1)[0];
  if (tableLine(lines, lineIndex) && (linePrefix.trim() || suffix.trim())) {
    // Keep neighbouring cells intact. GFM cells support formatted inline text
    // but a physical newline or an unescaped pipe would create another row/column.
    if (quote.includes('\n') || quote.search(cellDivider) >= 0)
      return {ok:false, message:'选区跨过了表格边界。请选中一个单元格内的文字，或选中完整表格。'};
    content = content.replace(cellDivider, token => '\\' + token).replace(/[^\S\n]*\n+[^\S\n]*/g, '\u2028');
  } else if (content.includes('\n')) {
    const list = /^(\s*)(?:[-+*]|\d+[.)])\s+/.exec(linePrefix);
    if (list && !quote.includes('\n')) {
      content = content.split('\n').map((line,i)=>i && line ? ' '.repeat(list[0].length) + line : line).join('\n');
    } else {
      if (linePrefix.trim()) content = '\n\n' + content;
      if (suffix.trim()) content += '\n\n';
    }
  }
  return {ok:true, body:left + content + right, start, end:start + content.length};
}
