import { createContext, useCallback, useContext, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { HtmlAnnotation } from './htmlAnnotation';
import type { NoteReceipt } from '../../data/noteReceipts';
import { Icon } from '../ui/Icon';
import './html-annotation-chips.css';

interface AnnotationDraft {
  readOnly?:boolean;
  source?:import('../../data/types').TaskAnnotationSource;
  marks: readonly HtmlAnnotation[];
  add: (mark:HtmlAnnotation)=>void;
  remove: (id:string)=>void;
}
export const HtmlAnnotationContext=createContext<AnnotationDraft|undefined>(undefined);
export const useHtmlAnnotations=()=>useContext(HtmlAnnotationContext);

export const answerAnnotationScope=(noteId:string,answerId:string)=>JSON.stringify([noteId,'answer',answerId]);
export const resultAnnotationScope=(project:string,task:string,item:string|undefined,result:string)=>JSON.stringify([project,task,item??null,result]);
export const receiptAnnotationScope=(row:NoteReceipt)=>resultAnnotationScope(row.projectId,row.taskId,row.itemId,
  row.replyTurn?.roundId ?? row.entry?.artifactId ?? row.entry?.record.id ?? row.id);

// The inline result and the thread in the side panel can mount independently.
const drafts=new Map<string, readonly HtmlAnnotation[]>();
const listeners=new Set<()=>void>();
const empty:readonly HtmlAnnotation[]=[];
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
const read=(scope:string)=>drafts.get(scope) ?? empty;
function write(scope:string,marks:readonly HtmlAnnotation[]) {
  if(marks.length)drafts.set(scope,marks);else drafts.delete(scope);
  for(const notify of listeners)notify();
}

export function HtmlAnnotationScope({scope,onAdd,source,children}:{scope?:string;source?:AnnotationDraft['source'];onAdd?:()=>void;children:ReactNode}) {
  const marks=useSyncExternalStore(subscribe,()=>scope ? read(scope) : empty,()=>empty);
  const add=useCallback((mark:HtmlAnnotation)=>{
    if(!scope)return;
    const previous=read(scope);
    write(scope,[...previous.filter(row=>row.id!==mark.id),mark]);
    onAdd?.();
  },[scope,onAdd]);
  const remove=useCallback((id:string)=>{if(scope)write(scope,read(scope).filter(mark=>mark.id!==id));},[scope]);
  const value=useMemo(()=>scope ? {marks,add,remove,source} : undefined,[scope,marks,add,remove,source]);
  return <HtmlAnnotationContext.Provider value={value}>{children}</HtmlAnnotationContext.Provider>;
}

export {htmlAnnotationFeedback} from './htmlAnnotation';

// Acceptance pins and reply drafts use the same disclosure while retaining their own actions.
export function AnnotationTray({count,children,panelRef,onOpenChange}:{
  count:number; children:ReactNode; panelRef?:RefObject<HTMLDivElement|null>; onOpenChange?:(open:boolean)=>void;
}) {
  const id=useId();
  const anchor='--qd-annotation-'+CSS.escape(id);
  const localRef=useRef<HTMLDivElement>(null);
  const panel=panelRef ?? localRef;
  const [open,setOpen]=useState(false);
  // A deliberate click keeps the list open when the pointer moves off the
  // counter. A hover preview still disappears on pointer leave.
  const pinned=useRef(false);
  return <div className="qd-annotation-tray"
    onPointerEnter={event=>{if(event.pointerType==='mouse')panel.current?.showPopover();}}
    onPointerLeave={event=>{
      if(event.pointerType==='mouse' && !pinned.current && !panel.current?.contains(document.activeElement))panel.current?.hidePopover();
    }}
    onBlur={event=>{
      if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))panel.current?.hidePopover();
    }}>
    <button type="button" className="qd-annotation-count" style={{anchorName:anchor}} aria-expanded={open} aria-controls={id}
      onFocus={event=>{if(event.currentTarget.matches(':focus-visible'))panel.current?.showPopover();}}
      onClick={()=>{
        if(pinned.current&&panel.current?.matches(':popover-open')){panel.current.hidePopover();return}
        pinned.current=true;
        panel.current?.showPopover();
      }}>
      <Icon name="message" size={14}/>{count} 条批注
    </button>
    <div id={id} ref={panel} popover="auto" className="qd-annotation-details" style={{positionAnchor:anchor}}
      onToggle={event=>{const visible=event.newState==='open';if(!visible)pinned.current=false;setOpen(visible);onOpenChange?.(visible);}}>
      {children}
    </div>
  </div>;
}

export function HtmlAnnotationChips({disabled=false}:{disabled?:boolean}) {
  const draft=useHtmlAnnotations();
  if(!draft?.marks.length)return null;
  return <AnnotationTray count={draft.marks.length}><ul className="qd-html-annotation-chips" aria-label="随回复发送的 HTML 批注">
    {draft.marks.map((mark,i)=><li key={mark.id}>
      <span><strong>批注 {i+1}</strong> {mark.section || mark.document.name}</span>
      <q title={mark.quote}>{mark.quote}</q>{mark.comment && <span>{mark.comment}</span>}
      <button type="button" disabled={disabled} aria-label={'移除批注 '+(i+1)} onClick={()=>draft.remove(mark.id)}><Icon name="close" size={12}/></button>
    </li>)}
  </ul></AnnotationTray>;
}
