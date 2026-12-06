import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {projectCollectionIndex} from './projectSpaceCollectionData';
import {CollectionTextPreview} from './CollectionTextPreview';
import {Icon} from '../../src/components/ui/Icon';

export function CreateCollectionDialog({projectId,sourceText,suggestedTitle,initialName,onClose,onCreate,onOpenTrip}:{
  projectId:string;sourceText:string;suggestedTitle:string; initialName?:string; onOpenTrip?:(name:string)=>void; onClose:()=>void; onCreate:(name:string,folderId?:string)=>Promise<void>
}){
  const ref=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const titleId=useId(), inputId=useId(), countId=useId();
  const {library}=useKnowledgeLibrary();
  const folders=projectCollectionIndex(library,projectId).folders;
  const [folder,setFolder]=useState('');
  const [name,setName]=useState((initialName||suggestedTitle).slice(0,50));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const dialog=ref.current;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    dialog?.showModal();
    input.current?.focus();
    return ()=>{dialog?.close();previous?.focus({preventScroll:true});};
  },[]);
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy || !name.trim())return;
    setBusy(true);
    setError('');
    try{await onCreate(name.trim(),folder || undefined);}
    catch(cause) {
      setError(cause instanceof Error?cause.message:'收藏保存失败，请重试。');
      setBusy(false);
    }
  }
  return <dialog ref={ref} className="qpa-new-collection qcl-chat-save" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}
    onClick={event=>{
      if(busy || event.target!==event.currentTarget)return;
      const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
      if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom)onClose();
    }}>
    <header><h2 id={titleId}>收藏到项目</h2>
      <button data-qd-dismiss type="button" aria-label="关闭创建收藏" disabled={busy} onClick={onClose}><Icon name="close" size={18}/></button>
    </header>
    <form onSubmit={submit}>
      <label htmlFor={inputId}>收藏名称</label>
      <input ref={input} id={inputId} value={name} onChange={event=>setName(event.target.value)} maxLength={50}
        placeholder={suggestedTitle} aria-describedby={countId} required disabled={busy}/>
      <small id={countId}>{name.length} / 50</small>
      {sourceText && <div className="qcl-chat-excerpt"><CollectionTextPreview title={suggestedTitle} text={sourceText} sample/></div>}
      <label>收藏夹<select aria-label="收藏夹" value={folder} disabled={busy} onChange={e=>setFolder(e.target.value)}><option value="">全部资料</option>{folders.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></label>
      {error&&<p role="alert">{error}</p>}
      <footer>{onOpenTrip && <button className="qpa-collect-trip" type="button" disabled={busy}
        onClick={()=>onOpenTrip(name.trim())}><Icon name="pin" size={15}/>加入旅行攻略</button>}
        <button type="button" disabled={busy} onClick={onClose}>取消</button>
        <button type="submit" disabled={busy || !name.trim()}>{busy?'保存中…':initialName?'保存':'收藏'}</button></footer>
    </form>
  </dialog>;
}
