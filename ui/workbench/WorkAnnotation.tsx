import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {hashText} from '../../src/data/contentHash';
import type {NoteSelection} from '../../src/data/knowledgeNotes';
import {mutateKnowledge} from '../../src/data/knowledgeStore';
import {locateRevisionQuote} from '../../src/data/noteRevision';
import type {WorkTurn} from '../../src/data/projections/noteWorkThreads';
import {useReadingDetail} from './ReadingDetailContext';

export function WorkAnnotation({selection,previous:initial,onDone}:{
  selection?:NoteSelection;previous?:WorkTurn;onDone?:()=>void
}){
  const reading=useReadingDetail()!;
  const {work}=reading;
  const noteId=work.note.id;
  const previous=useRef(initial).current;
  const key='quandeck.annotation.'+hashText(JSON.stringify([noteId,selection,previous?.id,previous?.text]));
  const lock=useRef(false);
  const [text,write]=useState(()=>{
    try{return sessionStorage.getItem(key)??previous?.text??'';}catch{return previous?.text??'';}
  });
  const [removing,confirmRemove]=useState(false);
  const [busy,saving]=useState(false);
  const [error,fail]=useState('');
  function remember(value?:string){
    try{if(value!==undefined)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key);}catch{ /* In-memory editing still works. */ }
  }
  async function save(remove=false){
    if(lock.current||(remove?!previous:!text.trim()))return;
    lock.current=true;saving(true);fail('');
    const id=previous?.id.slice('manual:'.length)??crypto.randomUUID();
    const at=new Date().toISOString();
    try{
      if(!await work.prepare())throw Error('请先保存笔记。');
      await mutateKnowledge(library=>{
        const note=library.notes.find(n=>n.id===noteId&&!n.archivedAt);
        if(!note)throw Error('这篇笔记已经移除。');
        if(previous){
          const item=note.annotations?.find(entry=>entry.id===id);
          if(!item||item.text!==previous.text||item.at!==previous.at)throw Error('批注有更新，请重新打开。');
          if(remove)note.annotations=note.annotations!.filter(entry=>entry.id!==id);
          else {item.text=text.trim();item.at=at;}
        }else{
          if(selection&&locateRevisionQuote(note.body,selection)===undefined)throw Error('原文有变化，请重新选择。');
          note.annotations=[...(note.annotations??[]),{id,at,text:text.trim(),selection}];
        }
      },noteId);
      remember();
      onDone?.();
      if(remove)work.collapse();else reading.open({kind:'work',id:'manual:'+id});
    }catch(cause){fail(cause instanceof Error?cause.message:'没有保存，请重试。');}
    finally{lock.current=false;saving(false);}
  }
  function cancel(){
    if(lock.current)return;
    remember();
    if(onDone)onDone();else work.collapse();
  }
  return <form className="qn-work-annotation" aria-label="我的批注" onSubmit={e=>{e.preventDefault();void save();}}>
    {selection&&<blockquote>{selection.quote}</blockquote>}
    <textarea rows={2} autoFocus aria-label="批注内容" value={text} maxLength={6000} disabled={busy}
      onChange={e=>{write(e.target.value);remember(e.target.value);}}
      placeholder={selection?'给这段文字留个批注…':'给这篇笔记留个批注…'}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.keyCode===229)return;
        if(e.key==='Escape'){e.preventDefault();cancel();}
        if(e.key==='Enter'&&!e.shiftKey&&!e.repeat){e.preventDefault();void save();}
      }}/>
    <footer>
      {previous?<button className="qn-work-remove" type="button" disabled={busy}
        onClick={()=>{fail('');confirmRemove(true);}}>删除批注</button>:<small>仅记在笔记里</small>}
      <button type="button" onClick={cancel} disabled={busy}>取消</button>
      <button type="submit" disabled={!text.trim()||busy}>保存批注</button></footer>
    {error&&!removing&&<p role="alert">{error}</p>}
    {previous&&removing&&createPortal(<ConfirmDialog destructive title="删除这条批注？"
      subject={previous.text.slice(0,100)} text="原文、任务和回答都会保留。删除后无法恢复这条批注。"
      confirmLabel="删除批注" error={error} busy={busy} onConfirm={()=>void save(true)}
      onClose={()=>{confirmRemove(false);fail('');}}/>,document.body)}
  </form>;
}
