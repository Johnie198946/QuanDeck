import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {Icon} from '../../src/components/ui/Icon';

export function CreateCollectionDialog({suggestedTitle,initialName,onClose,onCreate,onOpenTrip}:{
  suggestedTitle:string; initialName?:string; onOpenTrip?:(name:string)=>void; onClose:()=>void; onCreate:(name:string)=>Promise<void>
}){
  const ref=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const titleId=useId(), inputId=useId(), countId=useId();
  const [name,setName]=useState(initialName??'');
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
    try{await onCreate(name.trim());}
    catch {
      setError('收藏保存失败，请重试。');
      setBusy(false);
    }
  }
  return <dialog ref={ref} className="qpa-new-collection" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}
    onClick={event=>{
      if(busy || event.target!==event.currentTarget)return;
      const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
      if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom)onClose();
    }}>
    <header><h2 id={titleId}>创建收藏</h2>
      <button type="button" aria-label="关闭创建收藏" disabled={busy} onClick={onClose}><Icon name="close" size={18}/></button>
    </header>
    <form onSubmit={submit}>
      <label htmlFor={inputId}>收藏名称</label>
      <input ref={input} id={inputId} value={name} onChange={event=>setName(event.target.value)} maxLength={50}
        placeholder={suggestedTitle} aria-describedby={countId} required disabled={busy}/>
      <small id={countId}>{name.length} / 50</small>
      {error&&<p role="alert">{error}</p>}
      <footer>{onOpenTrip && <button className="qpa-collect-trip" type="button" disabled={busy}
        onClick={()=>onOpenTrip(name.trim())}><Icon name="pin" size={15}/>加入旅行攻略</button>}
        <button type="button" disabled={busy} onClick={onClose}>取消</button>
        <button type="submit" disabled={busy || !name.trim()}>{busy?'保存中…':initialName?'保存':'创建'}</button></footer>
    </form>
  </dialog>;
}
