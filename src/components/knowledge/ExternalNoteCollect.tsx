import { useEffect, useRef, useState } from 'react';
import { isAnalysisNoteId } from '../../../ui/workbench/projectAnalysisNotes';
import { isProjectWorkingNote } from '../../../ui/workbench/projectWorkingNotes';
import type {ExternalCollectContent} from '../../integration/desktop';
import {saveOutputFile,removeOutputFile} from '../../data/outputFiles';
import { KNOWLEDGE_FILES, makeSelection, updateNote, type NoteSelection } from '../../data/knowledgeNotes';
import { mutateKnowledge, readKnowledge } from '../../data/knowledgeStore';
import { NoteGraphPicker } from './NoteGraphPicker';
import { askNoteQuestion, noteQuestionBusy } from './noteQuestion';
import { blankNote, flushDraft, noteDraftSession, syncSavedNote } from './noteDraft';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';

const eligible = (note: ReturnType<typeof blankNote>) =>
  !note.archivedAt && !isProjectWorkingNote(note) && !isAnalysisNoteId(note.id);

export function ExternalNoteCollect({content, onClose, onCollected}: {
  content: ExternalCollectContent;
  onClose: () => void;
  onCollected: (noteId: string, selection: NoteSelection) => void;
}) {
  const {library, ready, error: loadError} = useKnowledgeLibrary();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const text='text' in content ? content.text : '';
  const image='image' in content ? content.image : undefined;
  const [previewImage,setPreviewImage]=useState<string>();
  useEffect(()=>{
    if(!image)return;
    const url=URL.createObjectURL(new Blob([image],{type:'image/png'}));
    setPreviewImage(url);
    return ()=>URL.revokeObjectURL(url);
  },[image]);

  async function collect(id?: string) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    let file: Awaited<ReturnType<typeof saveOutputFile>> | undefined;
    let persisted=false;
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
      if(image)file=await saveOutputFile(KNOWLEDGE_FILES,new File([image],'收藏图片.png',{type:'image/png'}));
      const excerpt = file ? `![收藏图片](attachment:${file.id})` : text.replace(/[\\`*_~[\]<>#|+=!()-]/g, '\\$&')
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
        const title = id ? note.title : file ? '收藏图片' : text.split('\n')[0].trim().slice(0, 40);
        const updated = updateNote(note, {title, body}, new Date().toISOString());
        if(file)updated.attachments=[...updated.attachments,file];
        if (index < 0) current.notes.push(updated);
        else current.notes[index] = updated;
      }, seed.id);
      persisted=true;
      const note = saved.notes.find(item => item.id === seed.id)!;
      syncSavedNote(session, note);
      const selection = makeSelection(note.body, start, start + excerpt.length);
      if(!file)askNoteQuestion(session, selection, text,
        '分析收藏摘录', {}, undefined, undefined, undefined, 'external-collect');
      onCollected(note.id, selection);
    } catch (cause) {
      if(file&&!persisted)await removeOutputFile(KNOWLEDGE_FILES,file.id).catch(()=>{});
      setError(cause instanceof Error ? cause.message : '收藏未完成，请重试。');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <NoteGraphPicker title="收藏到笔记" disabled={busy} onClose={onClose}
    notes={library.notes.filter(eligible).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))}
    preview={previewImage ? <img src={previewImage} alt="待收藏的图片" style={{maxHeight:180,objectFit:'contain'}}/> : <p>{text.length > 240 ? text.slice(0,240) + '…' : text}</p>}
    error={error || loadError}
    onPick={id => void collect(id)} onCreate={ready ? () => void collect() : undefined}/>;
}
