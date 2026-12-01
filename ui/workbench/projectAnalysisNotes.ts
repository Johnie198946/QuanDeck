import { blankNote, flushDraft, syncSavedNote, type DraftSession } from '../../src/components/knowledge/noteDraft';
import { hashText } from '../../src/data/contentHash';
import { attachAnalysisRecord, type GenerationEvidence } from './analysisRecord';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { updateNote, type KnowledgeNote } from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';

export const analysisNoteId = (projectId: string) => 'project-analysis-' + hashText(projectId);
export const isAnalysisNoteId = (noteId: string) => /^project-analysis-[a-f0-9]{64}$/.test(noteId);

export function analysisTaskIds(s: Snapshot): string[] {
  const id = analysisNoteId(s.project.id);
  return Object.values(s.tasks).filter(task => !s.collaboration?.tasks[task.id]?.archived &&
    task.inputs?.some(input => input.noteSource?.noteId === id)).map(task => task.id);
}

export async function ensureAnalysisNote(projectId: string, projectName: string) {
  const id = analysisNoteId(projectId);
  await mutateKnowledge(library => {
    if (library.deletedNoteIds?.includes(id)) throw Error('这篇项目分析笔记已删除。');
    if (library.notes.some(note => note.id === id)) return;
    library.notes.push({ ...blankNote(id), title: projectName + ' · 项目分析' });
  });
}

export interface AnalysisCapture {
  projectId: string;
  noteId: string;
  revision: number;
  body: string;
  /** A pending save of this exact draft may advance the saved revision by one. */
  dirty: boolean;
}

export function captureAnalysis(projectId: string, session: DraftSession): AnalysisCapture | undefined {
  const view = session.view;
  if (!view.saved || session.discarded || view.conflict) return;
  return { projectId, noteId: session.noteId, revision: view.baseRevision ?? view.saved.revision, body: view.body, dirty: view.dirty || view.saving };
}

export async function applyAnalysisGeneration(session: DraftSession, captured: AnalysisCapture, markdown: string, stillCurrent: () => boolean, evidence?: GenerationEvidence) {
  const changed = '项目或笔记已变化，生成内容还未写入。';
  if (!markdown.trim()) return { ok: false, error: '没有可写入的生成内容。' };
  if (markdown.length > 50000) return { ok: false, error: '生成内容超过笔记的 50000 字符上限。' };
  const matches = () => stillCurrent() && captured.noteId === session.noteId &&
    analysisNoteId(captured.projectId) === session.noteId && !session.discarded && !session.view.conflict && session.view.body === captured.body;
  if (!matches()) return { ok: false, error: changed };
  try {
    const previous = await flushDraft(session, true);
    if (!previous || !matches() || previous.body !== captured.body ||
        (captured.revision !== previous.revision && !(captured.dirty && previous.revision === captured.revision + 1))) throw Error(changed);
    let committed: KnowledgeNote | undefined;
    await mutateKnowledge(library => {
      if (!matches() || session.view.dirty) throw Error(changed);
      const index = library.notes.findIndex(note => note.id === captured.noteId);
      const saved = library.notes[index];
      if (!saved || saved.archivedAt || saved.body !== previous.body || saved.revision !== previous.revision) throw Error(changed);
      const at = new Date().toISOString();
      committed = updateNote(saved, { title: saved.title, body: markdown }, at);
      if (evidence) committed = attachAnalysisRecord(committed, evidence, at);
      library.notes[index] = committed;
    });
    if (committed) syncSavedNote(session, committed);
    return { ok: true };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : changed };
  }
}
