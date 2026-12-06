import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { planNoteRevision, planNoteRangeEdit } from '../../data/noteRevision';
import { makeSelection, updateNote, type NoteSelection } from '../../data/knowledgeNotes';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { flushDraft, syncSavedNote, type DraftSession } from './noteDraft';

interface RevisionEdit { before:string; after:string; undone:boolean; insertion:boolean; commentId?:string; adopted?:NoteSelection }

export function useNoteRevisionEdit(session:DraftSession, shell:RefObject<HTMLElement | null>) {
  const [last,setLast]=useState<RevisionEdit>();
  const [issue,setIssue]=useState('');
  const lock=useRef(false);
  const save=useCallback(async (before:string,after:string,commentId?:string,anchor?:NoteSelection)=>{
    const result=await mutateKnowledge(library=>{
      const index=library.notes.findIndex(note=>note.id===session.noteId);
      const note=library.notes[index];
      if(!note || session.discarded)throw Error('这篇笔记已关闭。');
      if(note.body!==before || session.view.body!==before || session.view.conflict)
        throw Error('笔记正文刚刚发生变化，请核对原选段后再试。');
      const updated=updateNote(note,{title:note.title,body:after,editVisit:session.activeVisit},new Date().toISOString());
      if(commentId){
        updated.commentEdits={...updated.commentEdits};
        if(anchor)updated.commentEdits[commentId]=anchor;
        else delete updated.commentEdits[commentId];
      }
      library.notes[index]=updated;
    },session.noteId);
    const note=result.notes.find(n=>n.id===session.noteId);
    if(note)syncSavedNote(session,note);
  },[session]);
  const apply=useCallback(async (selection:NoteSelection, replacement:string, options?:{expectedBody?:string;commentId?:string})=>{
    if(lock.current)throw Error('正在保存上一次替换。');
    lock.current=true;
    try {
      await flushDraft(session,true);
      const before=session.view.body;
      const {expectedBody,commentId}=options ?? {};
      if(expectedBody !== undefined && expectedBody !== before)throw Error('拖动期间正文有更新，请重新选择落点。');
      const plan=expectedBody !== undefined ? planNoteRangeEdit(before,selection.offset,selection.offset+selection.quote.length,replacement)
        : planNoteRevision(before, selection, replacement);
      if(!plan.ok)throw Error(plan.message);
      if(plan.body===before)throw Error('选段已经是这段内容。');
      const adopted=commentId ? makeSelection(plan.body,plan.start,plan.end) : undefined;
      await save(before,plan.body,commentId,adopted);
      setLast({before,after:plan.body,undone:false,commentId,adopted,insertion:!selection.quote});setIssue('');
    } finally { lock.current=false; }
  },[session,save]);
  const expected=last && (last.undone ? last.before : last.after);
  const active=!!last && session.view.body===expected;
  const toggle=useCallback(async ()=>{
    if(!last || lock.current)return;
    lock.current=true;
    try {
      await flushDraft(session,true);
      await save(last.undone ? last.before : last.after,last.undone ? last.after : last.before,last.commentId,last.undone ? last.adopted : undefined);
      setLast({...last,undone:!last.undone});setIssue('');
    } catch(e) { setIssue(e instanceof Error ? e.message : '暂时无法撤销，请重试。'); }
    finally {lock.current=false;}
  },[session,last,save]);
  useEffect(()=>{
    if(!active)return;
    function handle(event:KeyboardEvent) {
      if(event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey ||
        event.key.toLowerCase()!=='z' || event.shiftKey!==last!.undone)return;
      if(!(event.target instanceof Element) || !shell.current?.contains(event.target) ||
         !event.target.closest('.qd-writer-content,.qn-revision-feedback'))return;
      event.preventDefault();
      void toggle();
    }
    document.addEventListener('keydown',handle,true);
    return ()=>document.removeEventListener('keydown',handle,true);
  },[shell,active,last,toggle]);
  return {apply,active,commentId:last?.commentId,insertion:last?.insertion,undone:last?.undone,toggle,issue,close:()=>setLast(undefined)};
}
