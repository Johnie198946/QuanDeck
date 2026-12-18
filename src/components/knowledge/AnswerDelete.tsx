import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KnowledgeNote, NoteExpansion } from '../../data/knowledgeNotes';
import { moveNoteAnswer } from '../../data/noteAnswerTrash';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import './answer-delete.css';

export function AnswerDelete({noteId,answer,onDeleted}:{
  noteId:string; answer:NoteExpansion; onDeleted?:()=>void;
}) {
  const trigger=useRef<HTMLButtonElement>(null);
  const [visible,setVisible]=useState(false);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const label=answer.parentAnswerId?'追问':'回答';
  useEffect(()=>{
    // The work row already hides secondary controls behind a disclosure.
    if(trigger.current?.closest('.qn-work-secondary')){setVisible(true);return;}
    const turn=trigger.current?.closest<HTMLElement>('.qr-chat-turn,.qn-reader-answer,.qd-note-expansion');
    if(!turn)return;
    let timer:number;
    function enter() {
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>setVisible(true),500);
    }
    function leave() {
      window.clearTimeout(timer);
      setVisible(false);
    }
    if(turn.matches(':hover')) enter();
    turn.addEventListener('pointerenter',enter);
    turn.addEventListener('pointerleave',leave);
    return ()=>{
      window.clearTimeout(timer);
      turn.removeEventListener('pointerenter',enter);
      turn.removeEventListener('pointerleave',leave);
    };
  },[answer.id]);
  async function remove(){
    setBusy(true);
    setError('');
    try {
      await moveNoteAnswer(noteId,answer.id);
      setOpen(false);
      onDeleted?.();
    } catch { setError('删除失败，请重试。'); }
    finally { setBusy(false); }
  }
  const title='删除这条'+label;
  return <>
    <button type="button" ref={trigger} className="qn-comment-tool qn-answer-delete" data-visible={visible}
      title={title} aria-label={title} onClick={event=>{event.stopPropagation();setError('');setOpen(true);}}>
      <Icon name="trash" size={16}/>
    </button>
    {open && createPortal(<ConfirmDialog destructive title={title+'？'} subject={answer.question.slice(0,100)}
      text="保留原文、其他回答和收藏。可在工作栏的「已删除的回答」中恢复。"
      confirmLabel={'删除'+label} busy={busy} error={error}
      onConfirm={()=>void remove()} onClose={()=>setOpen(false)}/>,document.body)}
  </>;
}

export function RemovedAnswers({note,onRestore}:{note?:KnowledgeNote;onRestore?:(id:string)=>void}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  if(!note?.removedFollowUps?.length)return null;
  async function restore(noteId:string,id:string) {
    setBusy(true);
    setError('');
    try {
      await moveNoteAnswer(noteId,id,true);
      onRestore?.(id);
    } catch { setError('恢复失败，请重试。'); }
    finally { setBusy(false); }
  }
  return <details className="qn-removed-follow-ups">
    <summary>已删除的回答 · {note.removedFollowUps.length}</summary>
    {error && <p role="alert">{error}</p>}
    <ul>{note.removedFollowUps.slice().reverse().map(({answer})=><li key={answer.id}>
      <span>{answer.question.split('\n')[0].slice(0,100)}</span>
      <button type="button" disabled={busy} onClick={()=>void restore(note.id,answer.id)}>
        {answer.parentAnswerId?'恢复追问':'恢复回答'}
      </button>
    </li>)}</ul>
  </details>;
}
