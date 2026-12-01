import { writerLines } from '../../src/components/knowledge/noteEditorLines';
import type { SelectedPassage } from '../../src/components/knowledge/noteSelectionRange';

/** The stored task belongs to a logical source line. Intersecting live ranges
 * distinguishes repeated paragraphs, reverse selections, wraps and Markdown
 * syntax that contributes source characters without showing text. */
export function selectedTodoLine(passage: SelectedPassage, body: string) {
  const {range, selection} = passage;
  if (body.slice(selection.offset, selection.offset + selection.quote.length) !== selection.quote) return;
  const root = range.commonAncestorContainer;
  const editor = (root instanceof Element ? root : root.parentElement)?.closest<HTMLElement>('.qd-writer-content');
  const source = editor?.closest('.qd-note-edit')?.querySelector<HTMLElement>('[data-note-source]');
  if (!editor || !source || !editor.isConnected) return;
  return writerLines(editor, source, body).find(line =>
    range.compareBoundaryPoints(Range.END_TO_START, line.range) < 0 &&
    range.compareBoundaryPoints(Range.START_TO_END, line.range) > 0
  );
}
