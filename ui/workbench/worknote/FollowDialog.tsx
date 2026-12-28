import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ModalDialog,DialogCloseButton} from '../../../src/components/ui/ModalDialog';
import {I} from './common';
import './note-follow.css';

export function FollowMark({size=19}:{size?:number}){
 return <svg className="qf-mark" aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
   <path d="M20.8 10A9 9 0 1 1 15 3.5M12 7v5l3 2"/>
   <path className="qf-tick" d="m16.5 5 2 2 4-4.5"/>
 </svg>;
}

type Props={title:string;kind:'setup'|'manage'|'review';busy:boolean;close:()=>void;children:ReactNode;foot:ReactNode;cancel?:boolean};
export function FollowDialog({title,kind,busy,close,children,foot,cancel}:Props){
 const [leaving,exit]=useState(false);
 const timer=useRef<number|undefined>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 function dismiss(){
   if(busy||timer.current!==undefined)return;
   if(matchMedia('(prefers-reduced-motion: reduce)').matches){close();return}
   exit(true);
   timer.current=window.setTimeout(close,145);
 }
 return <ModalDialog aria-label={title} className={'wide qf-window qf-'+kind+(leaving?' qf-leaving':'')}
   initialFocus="h2" onDismiss={dismiss} busy={busy||leaving} dismissOnBackdrop fallbackFocus=".qf-badge">
   <header>
    <span className="qf-emblem" key={kind}>{kind==='review'?<I n="check-square" size={21}/>:<FollowMark size={22}/>}</span>
    <h2 tabIndex={-1}>{title}</h2>
    <DialogCloseButton label="关闭" onClick={dismiss} disabled={busy} className="icon" />
   </header>
   <div className="modalBody" key={kind} inert={leaving}>{children}</div>
   <footer inert={leaving}>
    {cancel&&<button type="button" disabled={busy} onClick={dismiss}>取消</button>}
    {foot}
    {!cancel&&kind!=='review'&&<button type="button" className="primary" onClick={dismiss} disabled={busy}>完成</button>}
   </footer>
 </ModalDialog>;
}
