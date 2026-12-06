import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import './monitor-review.css';

export function ReviewDialogFrame({title,caption,close,large,children,className='',focusAnswer=false,busy=false}:{title:string;caption?:string;close:()=>void;large?:boolean;children:ReactNode;className?:string;focusAnswer?:boolean;busy?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{const el=ref.current,prev=document.activeElement;if(el&&!el.open)el.showModal();if(focusAnswer)el?.querySelector<HTMLElement>('input:not(:disabled),textarea:not(:disabled)')?.focus({preventScroll:true});return()=>{el?.close();if(prev instanceof HTMLElement&&prev.isConnected)prev.focus({preventScroll:true});};},[]);
  return createPortal(<dialog ref={ref} className={'qmr-dialog qmr-frame'+(large?' qmr-large':'')+' '+className} aria-label={title}
    onKeyDown={event=>{
      if(event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing)return;
      event.preventDefault();
      event.stopPropagation();
      if(!busy)close();
    }}
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy)close();}} onClick={e=>{
    if(busy || e.target!==ref.current)return;const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}}>
    <header className="qmr-heading"><div><h2>{title}</h2>{caption && <p>{caption}</p>}</div><button data-qd-dismiss autoFocus={!focusAnswer} disabled={busy} type="button" aria-label="关闭弹窗" onClick={close}><Icon name="close" size={18}/></button></header>{children}</dialog>,document.body);
}
