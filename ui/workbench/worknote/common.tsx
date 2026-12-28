import { ModalDialog } from '../../../src/components/ui/ModalDialog';
import React,{useEffect,useLayoutEffect,useRef} from 'react';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
export {QuanDeckMark} from '../../../src/components/brand/QuanDeckLogo';
export {default as codex} from '../../../src/assets/agents/codex.png';
import art from '../../../src/assets/studio-covers.png';
export function Cover({cls}:{cls:string}){return <div className={cls} aria-hidden="true" style={{backgroundImage:'url("'+art+'")'}}/>}
type Key=IconName|'panel'|'undo2'|'redo'|'history'|'flow'|'options'|'globe'|'arrow'|'paragraph'|'bold'|'upload'|'toc'|'down'|'swap'|'minus'|'columns';
export function I({n,size=16}:{n:Key;size?:number}){
 const icons:Partial<Record<Key,React.ReactNode>>={
  panel:<><rect x="3" y="4" width="18" height="16" rx="2.2"/><path d="M10 4v16"/></>,columns:<><rect x="3" y="4" width="18" height="16" rx="2.2"/><path d="M12 4v16"/></>,
  redo:<path d="M16 4l5 5-5 5m5-5H9a5.5 5.5 0 0 0 0 11h4"/>,undo2:<path d="M8 4 3 9l5 5M3 9h12a5.5 5.5 0 0 1 0 11h-4"/>,
  history:<><path d="M3 11a9 9 0 1 1 1.6 6M3 5v6h6M12 7v5l3.5 2"/></>,
  flow:<><rect x="8" y="3" width="8" height="6" rx="1.5"/><rect x="2" y="15" width="7" height="6" rx="1.5"/><rect x="15" y="15" width="7" height="6" rx="1.5"/><path d="M12 9v3M5.5 15v-3h13v3"/></>,
  options:<g fill="currentColor" stroke="none"><circle cx="4.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/></g>,
  globe:<><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4" ry="9.5"/><path d="M2.5 12h19"/></>,
  arrow:<path d="M12 20V4M5 11l7-7 7 7" strokeWidth={2}/>,down:<path d="M12 4v16m-7-7 7 7 7-7"/>,
  paragraph:<path d="M19 4H9a5 5 0 0 0 0 10h2m0-10v16m5-16v16"/>,
  upload:<path d="M4 15v5h16v-5m-8 1V3m-5 5 5-5 5 5"/>,toc:<path d="M3 6h18M3 12h15M3 18h9"/>,
  swap:<path d="M5 8h15l-4-4M19 16H4l4 4"/>,minus:<path d="M5 12h14"/>,
 };
 return icons[n]?<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{icons[n]}</svg>:<Icon name={n as IconName} size={size}/>
}
export function Btn({i,label,run,cls='',disabled=false,pressed,size=17,children,ref}:{i:Key;label:string;run:()=>void;cls?:string;disabled?:boolean;pressed?:boolean;size?:number;children?:React.ReactNode;ref?:React.Ref<HTMLButtonElement>}){
 return <button ref={ref} className={(children?'':'icon ') +cls} type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={run}><I n={i} size={size}/>{children}</button>
}
export function Modal({title,onClose,wide,children,foot,lead}:{title:string;lead?:React.ReactNode;onClose:()=>void;wide?:boolean;children:React.ReactNode;foot?:React.ReactNode}){
 return <ModalDialog aria-label={title} className={wide?'wide':''} onDismiss={onClose} dismissOnBackdrop>
 <header>{lead}<h2>{title}</h2><Btn i="close" label="关闭" run={onClose}/></header><div className="modalBody">{children}</div>{foot&&<footer>{foot}</footer>}</ModalDialog>
}
export function Editable({text,tag='div',name,write,start,done,cls='',single=false,placeholder,keyboard,focusId}:{text:string;tag?:string;name:string;write:(s:string)=>void;start?:()=>void;done?:()=>void;cls?:string;single?:boolean;placeholder?:string;keyboard?:(e:React.KeyboardEvent<HTMLElement>)=>void;focusId?:string}){
 const ref=useRef<HTMLElement>(null);
 // Mount the text with the rest of the document, before the sidebar measures
 // its input. Keep this child stable so React won't reset the caret on edits.
 const [initialText]=React.useState(text);
 useLayoutEffect(()=>{
   const el=ref.current;
   if(!el)return;
   // Reading innerText after each sibling's write forces a layout per paragraph.
   // Only browser-inserted line breaks need a rendered-text comparison.
   if(!text&&el.innerHTML==='<br>'){el.replaceChildren();return}
   if(el.textContent===text||el.childElementCount&&el.innerText===text)return;
   el.textContent=text;
 },[text,tag]);
 return React.createElement(tag,{ref,'data-focus':focusId,className:'editable '+cls,contentEditable:'plaintext-only',suppressContentEditableWarning:true,'aria-label':name,'data-placeholder':placeholder,role:'textbox','aria-multiline':!single,spellCheck:false,
 onFocus:start,onBlur:done,onInput:(e:React.FormEvent<HTMLElement>)=>{
   const el=e.currentTarget;
   const value=el.childElementCount?el.innerText:el.textContent;
   write(value==='\n'?'':single?value.replace(/\n/g,' '):value);
 },
 onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{if(e.nativeEvent.isComposing||e.keyCode===229)return;if(single&&e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}else keyboard?.(e)}},initialText)
}
export function useCloseOutside(close:()=>void,on:boolean){
 useEffect(()=>{if(!on)return;const key=(e:KeyboardEvent)=>{
   if(e.key!=='Escape'||e.defaultPrevented||e.isComposing)return;
   e.preventDefault();close();
 };
  const click=(e:PointerEvent)=>{if(!(e.target as Element).closest('[data-pop]'))close()};
  window.addEventListener('keydown',key);window.addEventListener('pointerdown',click,true);
  return()=>{window.removeEventListener('keydown',key);window.removeEventListener('pointerdown',click,true)}
 },[on,close])
}

import type {WorkLink} from '../../../src/data/workNote';
export const hostOf=(url:string)=>{try{return new URL(url).hostname.replace(/^www\./,'')}catch{return ''}};
export function BrandDots({links}:{links:WorkLink[]}){return <span className="dots" aria-hidden>{[...new Set(links.map(x=>hostOf(x.url)))].slice(0,3).map((site,i)=><i key={site} data-site={i}>{site.charAt(0).toUpperCase()}</i>)}</span>}
export type DialogType='project'|'schedules'|'references'|'tasks'|'sources'|'history'|'export'|'cards'|'toc'|'more'|'attachment'|'confirm'|'suggest'|'resume';
