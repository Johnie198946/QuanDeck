import { sessionValues } from '../../integration/protectedStorage';
import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {hashText} from '../../data/contentHash';
import {Icon} from '../ui/Icon';
import { mutateKnowledge } from '../../data/knowledgeStore';

export function ReceiptTextEdit({noteId,receiptId,original,working,children}:{
  noteId:string;receiptId:string;original:string;working?:string;
  children?:(edit:ReactNode)=>ReactNode;
}) {
  const [draft,setDraft]=useState<{base?:string;text:string}>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  // Switching threads is common when comparing proposals. Drafts stay in
  // this window and are usable only against the same working copy.
  const key=useMemo(()=>children&&'quandeck.receipt-edit.'+hashText(JSON.stringify([noteId,receiptId,original,working])),
    [!!children,noteId,receiptId,original,working]);
  function pending(){
    if(key)try{return sessionValues.getItem(key)??undefined;}catch{ /* Keep live edits in memory. */ }
  }
  function remember(value?:string){
    if(key)try{
      if(value===undefined||value===(working??original))sessionStorage.removeItem(key);
      else sessionValues.setItem(key,value);
    }catch{ /* Editing and explicit save still work without web storage. */ }
  }
  useLayoutEffect(()=>{
    const editor=input.current;
    if(!editor)return;
    editor.focus({preventScroll:true});
    editor.setSelectionRange(0,0);
    editor.scrollTop=0;
    if(children)editor.closest('.qnr-text-edit')?.scrollIntoView({block:'nearest'});
  },[!!draft]);
  function close(){
    remember();
    setDraft(undefined);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  async function save() {
    if(!draft || busy || !draft.text.trim()) return;
    setBusy(true); setError('');
    try {
      await mutateKnowledge(library=>{
        const note=library.notes.find(item=>item.id===noteId && !item.archivedAt);
        if(!note || note.receiptEdits?.[receiptId]!==draft.base)
          throw Error('回执已有其他编辑，请取消后重新打开。');
        note.receiptEdits={...note.receiptEdits};
        if(draft.text===original) delete note.receiptEdits[receiptId];
        else note.receiptEdits[receiptId]=draft.text;
      },noteId);
      close();
    } catch(cause) {
      setError(cause instanceof Error ? cause.message : '编辑未保存。');
    } finally { setBusy(false); }
  }
  if(!draft){
    const restored=pending();
    const button=<button type="button" ref={trigger} className="qd-link qnr-edit-link" aria-label="编辑回执"
      title={restored!==undefined?'继续上次未保存的修改':'修改笔记中的副本，保留原文'} onClick={()=>{setDraft({base:working,text:restored??working??original});setError('');}}>
      {children?<><Icon name="pencil" size={15}/>{restored!==undefined?'继续修改':<span className="qn-edit-label">修改</span>}</>:'编辑回执'}
    </button>;
    return children?children(button):button;
  }
  return <div className="qnr-text-edit" onKeyDown={e=>{
      e.stopPropagation();
      if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void save();}
    }} onInput={e=>e.stopPropagation()} onPaste={e=>e.stopPropagation()} onCopy={e=>e.stopPropagation()}>
      <textarea ref={input} rows={8} aria-label="编辑这篇笔记中的回执" value={draft.text} disabled={busy}
        onChange={e=>{remember(e.currentTarget.value);setDraft({...draft,text:e.currentTarget.value});}}/>
      <footer>{children&&<small>仅修改笔记副本</small>}<button type="button" disabled={busy} onClick={close}>取消</button>
        <button type="button" aria-label="保存回执" disabled={busy || !draft.text.trim()} onClick={()=>void save()}>{children?'保存修改':'保存回执'}</button></footer>
      {error && <p role="alert">{error}</p>}
    </div>;
}
