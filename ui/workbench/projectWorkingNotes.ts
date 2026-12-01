import { blankNote } from '../../src/components/knowledge/noteDraft';
import type { KnowledgeNote } from '../../src/data/knowledgeNotes';

type WorkingNote = KnowledgeNote & { specProjectId: string };

export function isProjectWorkingNote(note: KnowledgeNote): note is WorkingNote {
  return 'specProjectId' in note && typeof note.specProjectId === 'string';
}

export function workingNote(projectId: string, title: string, body = ''): WorkingNote {
  return { ...blankNote(), specProjectId: projectId, title, body };
}

export async function importWorkingNote(projectId: string, file: File) {
  if (!/\.(?:md|txt)$/i.test(file.name)) throw Error('请选择 Markdown 或纯文本文件。');
  if (file.size > 200000) throw Error('文件过长，请分段导入。');
  const body = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  if (body.includes('\u0000')) throw Error('文件不是可编辑的文本。');
  if (body.length > 49000) throw Error('正文超过 49000 字符，请分段导入。');
  return workingNote(projectId, file.name.replace(/\.[^.]+$/, '') || '未命名规范', body.replace(/\r\n?/g, '\n'));
}
