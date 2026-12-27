import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { desktopHost, type ExternalCollectContent } from '../../integration/desktop';
import { collectionDestination, externalShare, saveExternalCollection, tripDestination } from '../../data/externalCollection';
import { type KnowledgeNote, type NoteSelection } from '../../data/knowledgeNotes';
import { readKnowledge } from '../../data/knowledgeStore';
import { studioJob } from '../../data/studioStore';
import { materialNotes } from '../../data/taskExcerpts';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { NoteGraphPicker } from './NoteGraphPicker';
import { blankNote, flushCollectionDraft, noteDraftSession, syncSavedNote } from './noteDraft';
import { activeNoteQuestion } from './noteQuestion';
import { useKnowledgeLibrary } from './useKnowledgeLibrary';

type Picked = (noteId: string, selection?: NoteSelection) => void;
type Pending = {id:number;content:ExternalCollectContent};
type Queue = {items:Pending[];warning?:string};

// Closing a nested native dialog can focus a draft without restoring its
// insertion point. Keep just the range and never take focus from a new target.
function rememberSelection() {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement &&
    ['text','search','url','tel'].includes(field.type)) || field.closest('.qd-note-picker')) return;
  const {type,selectionStart:start,selectionEnd:end,selectionDirection:direction} = field;
  if (start===null || end===null) return;
  const length = field.value.length;
  return () => {
    if (field.isConnected && document.activeElement===field && !field.disabled && field.type===type && field.value.length===length)
      field.setSelectionRange(start,end,direction ?? 'none');
  };
}

// Keep originals only in memory. Never replace the excerpt someone is already
// reviewing, even if another capture arrives mid-save or during app startup.
export function ExternalNoteCollect({projects,onCollected}:{projects:Snapshot[];onCollected:Picked}) {
  const {toast} = useWorkdeck();
  const [queue,setQueue] = useState<Queue>({items:[]});
  const sequence = useRef(0);
  const restoreSelection = useRef<ReturnType<typeof rememberSelection>>(undefined);
  useEffect(()=>desktopHost()?.onExternalCollect?.(content=>{
    if ('error' in content) {
      toast(content.error,'error');
      setQueue(current=>current.items.length ? {...current,warning:content.error} : current);
      return;
    }
    restoreSelection.current ??= rememberSelection();
    const item = {id:++sequence.current,content};
    setQueue(current=>{
      const items = [...current.items,item];
      const bytes = items.reduce((sum,row)=>sum+('image' in row.content ? row.content.image.byteLength : 0),0);
      if (items.length>8 || bytes>32*1024*1024)
        return {...current,warning:'待收藏内容较多，本次新选段未加入。请处理后重新收藏。'};
      return {...current,items};
    });
  }),[toast]);
  const first = queue.items[0];
  useLayoutEffect(()=>{
    if (first) return;
    restoreSelection.current?.();
    restoreSelection.current = undefined;
  },[first]);
  if (!first) return null;
  const close = () => setQueue(current=>({items:current.items.filter(item=>item.id!==first.id)}));
  return <CollectPicker key={first.id} content={first.content} projects={projects}
    remaining={queue.items.length-1} warning={queue.warning} onClose={close}
    onCollected={(id,selection)=>{close();onCollected(id,selection);}}/>;
}

function destinationLabel(note:KnowledgeNote, projects:Map<string,Snapshot>) {
  const owner = note.studio?.work?.owner;
  const project = owner && projects.get(owner.project);
  const sub = owner?.sub && project?.projectPlanning?.subprojects?.find(group=>group.id===owner.sub);
  const path = owner && [project?.project.name||'原项目',owner.sub && (sub ? sub.name : '原子项目')].filter(Boolean).join(' / ');
  const target = tripDestination(note) ? '旅行 · 素材收集站' : note.studio?.work ? '工作笔记 · 正文' : '笔记正文';
  return [path,target].filter(Boolean).join(' · ');
}

function CollectPicker({content, projects, remaining, warning, onClose, onCollected}: {
  content: ExternalCollectContent;
  projects: Snapshot[];
  remaining: number;
  warning?: string;
  onClose: () => void;
  onCollected: Picked;
}) {
  const {library, ready, error: loadError} = useKnowledgeLibrary();
  const {toast} = useWorkdeck();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const text = 'text' in content ? content.text : '';
  const image = 'image' in content ? content.image : undefined;
  const [previewImage,setPreviewImage] = useState<string>();
  const [card,setCard] = useState(false);
  const share = useMemo(()=>externalShare(text),[text]);
  const notes = useMemo(()=>materialNotes(library),[library]);
  const labels = useMemo(()=>{
    const index = new Map(projects.map(s=>[s.project.id,s]));
    return new Map(notes.map(n=>[n.id,destinationLabel(n,index)]));
  },[notes,projects]);
  useEffect(()=>{
    if (!image) return;
    const url = URL.createObjectURL(new Blob([image],{type:'image/png'}));
    setPreviewImage(url);
    return ()=>URL.revokeObjectURL(url);
  },[image]);

  async function collect(id?:string) {
    if (saving.current || !ready) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const selected = notes.find(n=>n.id===id);
      if (id && !selected) throw Error('目标笔记已移除或归档，请重新选择。');
      const existing = selected && collectionDestination(await readKnowledge(),selected);
      const seed = selected ?? blankNote();
      const session = noteDraftSession(existing || seed,!!existing);
      if (existing) {
        syncSavedNote(session,existing);
        await flushCollectionDraft(session);
      }
      const file = image ? new File([image],'收藏图片.png',{type:'image/png'}) : undefined;
      const {note,selection} = await saveExternalCollection(seed,!id,{text,file,preview:card});
      syncSavedNote(session,note);
      // Keep a pending confirmation, task draft or live answer in place.
      if (remaining || document.querySelectorAll('dialog[open]').length>1 || studioJob(note.id) || activeNoteQuestion(session)) {
        toast('已收藏到「'+note.title+'」','info');
        onClose();
      } else onCollected(note.id,selection);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '收藏未完成，请重试。');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <NoteGraphPicker title="收藏到笔记" disabled={busy} onClose={onClose}
    notes={notes} details={labels} caption={remaining ? '还有 '+remaining+' 条待确认' : undefined}
    preview={<>
      {image ? previewImage && <img src={previewImage} alt="待收藏的图片"/> : <p>{text}</p>}
      {share && <label><input type="checkbox" checked={card} disabled={busy} onChange={event=>setCard(event.target.checked)}/>
        保存到正文时显示网页预览，读取公开页面信息</label>}
    </>}
    error={error || loadError || warning}
    onPick={id=>void collect(id)} onCreate={ready && !loadError ? ()=>void collect() : undefined}/>;
}
