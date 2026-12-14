import { useRef, useState } from 'react';
import { isAnalysisNoteId } from '../../../ui/workbench/projectAnalysisNotes';
import { isProjectWorkingNote } from '../../../ui/workbench/projectWorkingNotes';
import { makeSelection, updateNote, type NoteSelection } from '../../data/knowledgeNotes';
import { mutateKnowledge, readKnowledge } from '../../data/knowledgeStore';
import { NoteGraphPicker } from './NoteGraphPicker';
import { askNoteQuestion, noteQuestionBusy } from './noteQuestion';
import { blankNote, flushDraft, noteDraftSession, syncSavedNote } from './noteDraft';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';

const eligible = (note: ReturnType<typeof blankNote>) =>
  !note.archivedAt && !isProjectWorkingNote(note) && !isAnalysisNoteId(note.id);

export function ExternalNoteCollect({text, onClose, onCollected}: {
  text: string;
  onClose: () => void;
  onCollected: (noteId: string, selection: NoteSelection) => void;
}) {
  const {library, ready, error: loadError} = useKnowledgeLibrary();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function collect(id?: string) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const existing = id ? (await readKnowledge()).notes.find(note => note.id === id && eligible(note)) : undefined;
      if (id && !existing) throw new Error('目标笔记已移除或归档，请重新选择。');
      const seed = existing ?? blankNote();
      const session = noteDraftSession(seed, !!existing);
      if (noteQuestionBusy(session)) throw new Error('这篇笔记正在等待 Agent 回答，请稍后再收藏。');
      if (existing) {
        syncSavedNote(session, existing);
        await flushDraft(session, true);
      }
      // Clipboard text is literal source material. Escape syntax before storing
      // it in the Markdown body, and send the original text to the Agent.
      const excerpt = text.replace(/[\\`*_~[\]<>#|+=!()-]/g, '\\$&')
        .replace(/^(\s*\d+)([.)])(?=\s)/gm, '$1\\$2');
      let start = 0;
      const saved = await mutateKnowledge(current => {
        const index = current.notes.findIndex(note => note.id === seed.id && eligible(note));
        if (existing && index < 0) throw new Error('目标笔记已移除或归档，请重新选择。');
        const note = current.notes[index] ?? seed;
        const prefix = note.body ? note.body + '\n\n' : '';
        const body = prefix + excerpt;
        if (body.length > 49_000) throw new Error('这篇笔记的正文已接近长度上限，请选择其他笔记。');
        start = prefix.length;
        const title = id ? note.title : text.split('\n')[0].trim().slice(0, 40);
        const updated = updateNote(note, {title, body}, new Date().toISOString());
        if (index < 0) current.notes.push(updated);
        else current.notes[index] = updated;
      }, seed.id);
      const note = saved.notes.find(item => item.id === seed.id)!;
      syncSavedNote(session, note);
      const selection = makeSelection(note.body, start, start + excerpt.length);
      askNoteQuestion(session, selection, text,
        '分析收藏摘录', {}, undefined, undefined, undefined, 'external-collect');
      onCollected(note.id, selection);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '收藏未完成，请重试。');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <NoteGraphPicker title="收藏到笔记" disabled={busy} onClose={onClose}
    notes={library.notes.filter(eligible).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))}
    preview={<p>{text.length > 240 ? text.slice(0,240) + '…' : text}</p>}
    error={error || loadError}
    onPick={id => void collect(id)} onCreate={ready ? () => void collect() : undefined}/>;
}
