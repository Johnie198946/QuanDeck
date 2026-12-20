import {useRef,useState} from 'react';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {deleteKnowledgeNote} from '../../data/knowledgeStore';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {discardNoteDraft,noteDraftFiles,unsavedEditTime} from './noteDraft';

export function DeleteNoteDialog({note,reviewedRevision,close,deleted}:{
  note:KnowledgeNote;reviewedRevision?:number;close:()=>void;deleted:()=>void;
}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false);
  async function confirm(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      if(reviewedRevision!==undefined&&(reviewedRevision!==note.revision||unsavedEditTime(note.id)))
        throw Error('笔记已有改动，请先在笔记库核对。');
      await deleteKnowledgeNote(note.id,noteDraftFiles(note.id),reviewedRevision===undefined?undefined:note);
      discardNoteDraft(note.id);
      deleted();
    }catch(e){setError(e instanceof Error?e.message:'删除失败，请重试。')}
    finally{lock.current=false;setBusy(false)}
  }
  return <ConfirmDialog destructive title={'删除「'+note.title+'」？'}
    text="这篇笔记、待办提醒、关联的灵感与笔记附件将一起删除。已发到项目的独立任务和其他笔记共用的附件会保留。"
    confirmLabel="删除笔记" onConfirm={()=>void confirm()} onClose={()=>{if(!lock.current)close()}} busy={busy} error={error}/>;
}
