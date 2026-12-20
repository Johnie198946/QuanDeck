import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {hashText} from '../../src/data/contentHash';
import type {NoteSelection} from '../../src/data/knowledgeNotes';
import {mutateKnowledge} from '../../src/data/knowledgeStore';
import {locateRevisionQuote} from '../../src/data/noteRevision';
import type {WorkTurn} from '../../src/data/projections/noteWorkThreads';
import {useReadingDetail} from './ReadingDetailContext';

export function WorkAnnotation({selection,turnId,previous:initial,onDone}:{
  selection?:NoteSelection;turnId?:string;previous?:WorkTurn;onDone?:()=>void
}){
  const reading=useReadingDetail()!;
  const {work}=reading;
  const noteId=work.note.id;
  const previous=useRef(initial).current;
  const result=turnId?work.note.studio?.turns.find(turn=>turn.id===turnId)?.result:undefined;
  const seed=previous?.text??(result?.work?.answer||result?.shape.answer||'');
  const key='quandeck.annotation.'+hashText(JSON.stringify([noteId,selection,previous?.id,previous?.text,...(turnId?[turnId]:[])]));
  const [whole,detach]=useState(false);
  const anchor=whole?undefined:selection;
  const stale=anchor&&locateRevisionQuote(work.body,anchor)===undefined;
  const lock=useRef(false);
  const [text,write]=useState(()=>{
    try{return sessionStorage.getItem(key)??seed;}catch{return seed;}
  });
  const [removing,confirmRemove]=useState(false);
  const [busy,saving]=useState(false);
  const [error,fail]=useState('');
  function remember(value?:string){
    try{if(value!==undefined)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key);}catch{ /* In-memory editing still works. */ }
  }
  async function save(remove=false){
    if(lock.current||(remove?!previous:!text.trim()||text.length>6000))return;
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
          if(anchor&&locateRevisionQuote(note.body,anchor)===undefined)throw Error('原文有变化，请重新选择。');
          if(turnId){
            if(!note.studio?.turns.some(turn=>turn.id===turnId&&turn.result))throw Error('原对话已变化，请重新打开。');
            if(note.annotations?.some(entry=>entry.turnId===turnId))throw Error('该回答已存为批注，请查看已有批注。');
          }
          note.annotations=[...(note.annotations??[]),{id,at,text:text.trim(),selection:anchor,turnId}];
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
    {turnId&&<small>来自对话 · 可编辑后保存</small>}
    {anchor&&<blockquote>{anchor.quote}</blockquote>}
    {stale&&<p role="alert">原文已变化，请重新选段或
      <button type="button" onClick={()=>{detach(true);fail('')}}>改为整篇批注</button></p>}
    <textarea rows={2} autoFocus aria-label="批注内容" value={text} maxLength={6000} disabled={busy}
      onChange={e=>{write(e.target.value);remember(e.target.value);}}
      placeholder={anchor?'给这段文字留个批注…':'给这篇笔记留个批注…'}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.keyCode===229)return;
        if(e.key==='Escape'){e.preventDefault();cancel();}
        if(e.key==='Enter'&&!e.shiftKey&&!e.repeat){e.preventDefault();void save();}
      }}/>
    {text.length>6000&&<p role="alert">请将回答精简到 6000 字以内再保存。</p>}
    <footer>
      {previous?<button className="qn-work-remove" type="button" disabled={busy}
        onClick={()=>{fail('');confirmRemove(true);}}>删除批注</button>:<small>仅记在笔记里</small>}
      <button type="button" onClick={cancel} disabled={busy}>取消</button>
      <button type="submit" disabled={!text.trim()||text.length>6000||busy||stale}>保存批注</button></footer>
    {error&&!removing&&<p role="alert">{error}</p>}
    {previous&&removing&&createPortal(<ConfirmDialog destructive title="删除这条批注？"
      subject={previous.text.slice(0,100)} text="原文、任务和回答都会保留。删除后无法恢复这条批注。"
      confirmLabel="删除批注" error={error} busy={busy} onConfirm={()=>void save(true)}
      onClose={()=>{confirmRemove(false);fail('');}}/>,document.body)}
  </form>;
}
