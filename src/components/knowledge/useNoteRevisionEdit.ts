import { readProjectById } from '../../data/projectUpdates';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {insertBlockText} from '../../data/documentText';
import { planNoteRevision, planNoteRangeEdit } from '../../data/noteRevision';
import { makeSelection, updateNote, type KnowledgeNote, type NoteSelection } from '../../data/knowledgeNotes';
import { mutateKnowledge } from '../../data/knowledgeStore';
import {planResultAppend,verifyResultExcerpts,type ResultExcerpt} from '../../data/noteResultExcerpts';
import {readWorkDocument} from '../../data/workDocument';
import {useWorkdeck} from '../../state/WorkdeckContext';
import { flushDraft, syncSavedNote, type DraftSession } from './noteDraft';

interface RevisionEdit { before:string; after:string; undone:boolean; action:'插入'|'替换'|'合并'; commentId?:string; adopted?:NoteSelection; writebacks?:string[] }
interface SaveRevision {
  commentId?:string;
  anchor?:NoteSelection;
  writebacks?:string[];
  remove?:boolean;
  verify?:(note:KnowledgeNote)=>void;
}

export function useNoteRevisionEdit(session:DraftSession, shell:RefObject<HTMLElement | null>,revealEditor?:()=>void) {
  const {api}=useWorkdeck();
  const [last,setLast]=useState<RevisionEdit>();
  const [issue,setIssue]=useState('');
  const lock=useRef(false);
  const save=useCallback(async (before:string,after:string,{commentId,anchor,writebacks,remove,verify}:SaveRevision)=>{
    const result=await mutateKnowledge(library=>{
      const index=library.notes.findIndex(note=>note.id===session.noteId);
      const note=library.notes[index];
      if(!note || note.archivedAt || session.discarded)throw Error('这篇笔记已关闭。');
      if(note.body!==before || session.view.body!==before || session.view.conflict)
        throw Error('笔记正文刚刚发生变化，请核对原选段后再试。');
      verify?.(note);
      const updated=updateNote(note,{title:note.title,body:after,editVisit:session.activeVisit},new Date().toISOString());
      if(writebacks?.length){
        const keys=new Set(updated.projectWritebacks);
        for(const key of writebacks)if(remove)keys.delete(key);else keys.add(key);
        updated.projectWritebacks=[...keys];
      }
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
  const appendReply=useCallback(async (before:string,text:string,check:(note:KnowledgeNote)=>void)=>{
    if(lock.current)throw Error('正在保存上一次修改。');
    lock.current=true;
    try{
      await flushDraft(session,true);
      const after=insertBlockText(before,{start:before.length,end:before.length},text.trim()).body.trimEnd();
      if(!text.trim()||after===before)throw Error('请先选择要写入的段落。');
      await save(before,after,{verify:check});
      setLast({before,after,undone:false,action:'插入'});
      setIssue('');revealEditor?.();
    }finally{lock.current=false}
  },[session,save,revealEditor]);
  const appendResult=useCallback(async (projectId:string,cuts:ResultExcerpt[],expectedBody:string,preview?:string)=>{
    if(lock.current)throw Error('正在保存上一次修改。');
    lock.current=true;
    try{
      const note=await flushDraft(session,true);
      if(!note||session.discarded||note.body!==expectedBody)throw Error('笔记已变化，请核对后重新选段。');
      const project=await readProjectById(api, projectId);
      const anchors=await verifyResultExcerpts(note,project,cuts,readWorkDocument);
      const {body,keys,added,changes}=planResultAppend(note,projectId,cuts,anchors);
      if(preview!==undefined&&body!==preview)throw Error('合并预览已变化，请重新选择。');
      await save(note.body,body,{writebacks:keys,verify:current=>{
        if(current.revision!==note.revision||session.view.dirty||
          cuts.some(({item})=>current.receiptEdits?.[item.sourceId]!==note.receiptEdits?.[item.sourceId]))
          throw Error('笔记或任务结果已变化，请重新选段。');
      }});
      setLast({before:note.body,after:body,writebacks:keys,adopted:added,undone:false,action:changes.length>1?'合并':changes[0].quote?'替换':'插入'});
      revealEditor?.();
      setIssue('');
    }finally{lock.current=false;}
  },[api,session,save,revealEditor]);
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
      await save(before,plan.body,{commentId,anchor:adopted});
      setLast({before,after:plan.body,undone:false,commentId,adopted,action:selection.quote?'替换':'插入'});setIssue('');
    } finally { lock.current=false; }
  },[session,save]);
  const expected=last && (last.undone ? last.before : last.after);
  const active=!!last && session.view.body===expected;
  const toggle=useCallback(async ()=>{
    if(!last || lock.current)return;
    lock.current=true;
    try {
      await flushDraft(session,true);
      await save(last.undone ? last.before : last.after,last.undone ? last.after : last.before,{
        commentId:last.commentId,anchor:last.undone?last.adopted:undefined,
        writebacks:last.writebacks,remove:!last.undone,
      });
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
  const added=last?.writebacks&&!last.undone?last.adopted:undefined;
  return {apply,appendReply,appendResult,added,active,commentId:last?.commentId,action:last?.action,undone:last?.undone,toggle,issue,close:()=>setLast(undefined)};
}
