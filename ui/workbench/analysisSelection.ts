import { writerLines } from '../../src/components/knowledge/noteEditorLines';
import { notePassage } from '../../src/components/knowledge/noteSelectionRange';
import { todoLineText } from '../../src/data/noteTodos';
import { makeSelection } from '../../src/data/knowledgeNotes';
import { noteSelectionTaskKey, noteTaskKey, type NoteSourceRef } from '../../src/data/noteTaskSource';
import type { WorkdeckDataSource } from '../../src/data/repository';

interface TaskExcerpt { text: string; source: NoteSourceRef; key: string }
export interface AnalysisSelection { body: string; tasks: TaskExcerpt[]; range: Range; x: number; y: number }

export function isNextTasksHeading(node: Element) {
  return node.matches('h1,h2,h3') && node.textContent?.trim().replace(/[：:]$/, '') === '接下来的任务';
}

/** Resolve a chat suggestion against the exact saved Markdown line. The source
 * key is also used by the writer, so sending the same line there is idempotent. */
export function savedAnalysisTask(noteId: string, body: string, index: number, text: string): TaskExcerpt {
  const lines = body.split('\n');
  const raw = lines[index];
  if (!Number.isInteger(index) || raw === undefined || !text.trim() || todoLineText(raw) !== text) {
    throw Error('任务所在的段落已变化，请重新选择。');
  }
  const offset = lines.slice(0,index).reduce((sum, line) => sum + line.length + 1, 0);
  const match = raw.indexOf(text);
  const from = offset + Math.max(match,0);
  const source = {noteId, lineIndex:index, selection:makeSelection(body, from, match < 0 ? offset + raw.length : from + text.length)};
  return {text, source, key:noteTaskKey(noteId,index,text)};
}

/** Resolve the heading against live editor lines so unsaved edits and repeated titles
 * get the same source keys as a manual selection would use. */
export function tasksUnderHeading(root: HTMLElement, heading: HTMLElement, noteId: string, body: string): AnalysisSelection | undefined {
  const editor = root.querySelector<HTMLElement>('.qd-writer-content');
  const seed = root.querySelector<HTMLElement>('[data-note-source]');
  if (!editor?.contains(heading) || !seed || !isNextTasksHeading(heading)) return;
  const lines = body.split('\n'), offsets: number[] = [];
  let offset = 0;
  for (const line of lines) { offsets.push(offset); offset += line.length + 1; }
  const nextHeading = Array.from(editor.querySelectorAll('h1,h2,h3')).find(el =>
    el !== heading && Number(el.tagName[1]) <= Number(heading.tagName[1]) &&
    (heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
  const tasks: TaskExcerpt[] = [];
  const range = document.createRange();
  range.selectNodeContents(heading);
  for (const row of writerLines(editor, seed, body)) {
    const parent = row.range.startContainer.parentElement;
    if (!parent || !parent.closest('li,p,div') || parent.closest('h1,h2,h3,h4,h5,h6,table,pre') ||
        !(heading.compareDocumentPosition(parent) & Node.DOCUMENT_POSITION_FOLLOWING) ||
        (nextHeading && !(nextHeading.compareDocumentPosition(parent) & Node.DOCUMENT_POSITION_PRECEDING))) continue;
    const start = offsets[row.lineIndex];
    const raw = lines[row.lineIndex];
    if (raw == null || start == null) continue;
    const textAt = raw.indexOf(row.text);
    const from = start + Math.max(0, textAt);
    const source = {noteId, lineIndex:row.lineIndex, selection:makeSelection(body, from, textAt < 0 ? start + raw.length : from + row.text.length)};
    tasks.push({text:row.text, source, key:noteTaskKey(noteId, row.lineIndex, row.text)});
  }
  if (!tasks.length) return;
  const rect = heading.getBoundingClientRect();
  return {body, tasks, range, x:rect.right, y:rect.bottom};
}

export function readTaskSelection(root: HTMLElement, noteId: string, body: string): AnalysisSelection | undefined {
  const editor = root.querySelector<HTMLElement>('.qd-writer-content'), seed = root.querySelector<HTMLElement>('[data-note-source]');
  const selection = window.getSelection();
  if (!editor || !seed || !selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return;
  const passage = notePassage(editor, seed, body, range);
  if (!passage) return;
  const start = passage.selection.offset, end = start + passage.selection.quote.length;
  const starts = [0];
  for (const newline of body.matchAll(/\n/g)) starts.push(newline.index! + 1);
  const tasks: TaskExcerpt[] = [];
  for (const line of writerLines(editor, seed, body)) {
    if (range.compareBoundaryPoints(Range.END_TO_START, line.range) >= 0 || range.compareBoundaryPoints(Range.START_TO_END, line.range) <= 0) continue;
    const heading = line.range.startContainer.parentElement?.closest('h1,h2,h3');
    if (heading && isNextTasksHeading(heading)) continue;
    const excerpt = line.range.cloneRange();
    if (range.compareBoundaryPoints(Range.START_TO_START, line.range) > 0) excerpt.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, line.range) < 0) excerpt.setEnd(range.endContainer, range.endOffset);
    const text = excerpt.toString().replace(/\u200b/g, '').trim();
    if (!text) continue;
    const from = Math.max(starts[line.lineIndex], start), to = Math.min(end, (starts[line.lineIndex + 1] ?? body.length + 1) - 1);
    if (to <= from) continue;
    const source: NoteSourceRef = { noteId, lineIndex: line.lineIndex, selection: makeSelection(body, from, to) };
    // Selecting a whole row alone or inside a larger range yields one task,
    // including when the surrounding Markdown list markers differ.
    const key = text === line.text ? noteTaskKey(noteId, line.lineIndex, text) : noteSelectionTaskKey(source, text);
    tasks.push({ text, source, key });
  }
  if (!tasks.length) return;
  const last = Array.from(range.getClientRects()).filter(rect => rect.width && rect.bottom > 0 && rect.top < innerHeight).pop() ?? range.getBoundingClientRect();
  return { body, tasks, range: range.cloneRange(), x: last.right, y: last.bottom };
}

export async function persistAnalysisTasks(api: Pick<WorkdeckDataSource,'createTaskWithAttachments'>, projectId: string, title: string, tasks: TaskExcerpt[], current: () => boolean, onPersisted?: (id: string) => void) {
  const ids: string[] = [];
  try {
    for (const row of tasks) {
      if (!current()) throw Error('项目或笔记已变化，请重新选择要发送的任务。');
      const result = await api.createTaskWithAttachments(row.text, [], projectId, { key: row.key, noteSource: row.source, title });
      if (!result.ok || !result.taskId) throw Error(result.message || '任务未能写入项目。');
      ids.push(result.taskId);
      onPersisted?.(result.taskId);
    }
    return { ids };
  } catch (error) {
    return { ids, error: error instanceof Error ? error.message : '任务未能写入项目，请重试。' };
  }
}
