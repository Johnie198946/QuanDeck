import questionLimits from '../../desktop/app/question-limits.json';
import {ExperienceSaveAction} from '../../src/components/knowledge/ExperienceSaveAction';
import { useEffect,useRef,useState,type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { quoteSourceLabel,type ChatQuoteSource,type ProjectChatQuote } from './projectChatQuote';
import './chat-passage-ask.css';

type Picked={quote:ProjectChatQuote;x:number;y:number};
const elementFor=(n:Node)=>n instanceof Element?n:n.parentElement;
const reading='[data-qpc-passage]';
function nearParagraph(node:Node,root:Element){
  const block=elementFor(node)?.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th');
  return block && root.contains(block)?block:root;
}
function pickedRange(thread:HTMLElement):Picked|undefined {
  const selection=window.getSelection();
  if(!selection || selection.rangeCount!==1 || selection.isCollapsed)return;
  const range=selection.getRangeAt(0), start=elementFor(range.startContainer), end=elementFor(range.endContainer);
  const root=start?.closest<HTMLElement>(reading), owner=root?.closest<HTMLElement>('[data-quote-id]');
  if(!root || !owner || !thread.contains(root) || root!==end?.closest(reading))return;
  // Links keep their native behaviour. Exclude controls and UI content, including
  // the separately rendered revision pins. Task titles are also readable text.
  if(start?.closest('button:not(.qpc-task),input,textarea,summary,details:not([open])') || end?.closest('button:not(.qpc-task),input,textarea,summary,details:not([open])'))return;
  if(Array.from(root.querySelectorAll('button:not(.qpc-task),input,textarea,summary')).some(el=>range.intersectsNode(el)))return;
  const text=selection.toString();
  if(!text.trim())return;
  const before=range.cloneRange(), after=range.cloneRange(), offset=range.cloneRange();
  before.selectNodeContents(nearParagraph(range.startContainer,root));before.setEnd(range.startContainer,range.startOffset);
  after.selectNodeContents(nearParagraph(range.endContainer,root));after.setStart(range.endContainer,range.endOffset);
  offset.selectNodeContents(root);offset.setEnd(range.startContainer,range.startOffset);
  const source=owner.dataset.quoteSource as ChatQuoteSource,sourceId=owner.dataset.quoteId;
  if(!sourceId || !source)return;
  const quote={text,source,sourceId,offset:offset.toString().length,before:before.toString().slice(-350),after:after.toString().slice(0,350),
    ...(owner.dataset.quoteRevision && {revision:Number(owner.dataset.quoteRevision)})};
  const bounds=thread.getBoundingClientRect();
  const rects=Array.from(range.getClientRects()).filter(r=>r.height && r.width && r.bottom>bounds.top && r.top<bounds.bottom);
  if(!rects.length)return;
  const first=rects[0],left=Math.max(5,bounds.left+5),right=Math.min(innerWidth-5,bounds.right-5);
  return {quote,x:Math.max(left+41,Math.min(right-41,first.left+first.width/2)),
    y:first.top-bounds.top>38 ? first.top-36 : Math.min(first.bottom+5,bounds.bottom-32)};
}

export function ChatPassageAsk({thread,disabled,onAsk,onSave,onIssue}:{thread:RefObject<HTMLDivElement|null>;disabled:boolean;onAsk:(q:ProjectChatQuote)=>void;onSave:(q:ProjectChatQuote)=>void;onIssue:(message:string)=>void}){
  const [picked,setPicked]=useState<Picked>();
  const pick=useRef<Picked|undefined>(undefined),button=useRef<HTMLButtonElement>(null);
  const toolbar=useRef<HTMLDivElement>(null);
  const lastHidden=useRef<Range|undefined>(undefined);
  useEffect(()=>{
    if(disabled){setPicked(undefined);pick.current=undefined;return;}
    let frame=0;
    function update(){
      const selection=window.getSelection(),range=selection?.rangeCount?selection.getRangeAt(0):undefined;
      if(toolbar.current?.contains(document.activeElement) && pick.current)return;
      const hidden=lastHidden.current;
      if(hidden && range && hidden.startContainer===range.startContainer && hidden.startOffset===range.startOffset &&
        hidden.endContainer===range.endContainer && hidden.endOffset===range.endOffset)return;
      lastHidden.current=undefined;
      const next=thread.current?pickedRange(thread.current):undefined;
      pick.current=next;setPicked(next);
    }
    const queue=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(update);};
    function clear(){
      const s=window.getSelection();lastHidden.current=s?.rangeCount?s.getRangeAt(0).cloneRange():undefined;
      pick.current=undefined;setPicked(undefined);
    }
    function outside(event:PointerEvent){
      const target=event.target;
      if(pick.current && target instanceof Node && !toolbar.current?.contains(target))clear();
    }
    function key(e:KeyboardEvent){
      if(!pick.current)return;
      if(e.key==='Escape'){
        e.preventDefault();
        if(toolbar.current?.contains(document.activeElement))thread.current?.focus({preventScroll:true});
        clear();return;
      }
      if((e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey||e.key==='Tab'&&!e.shiftKey) && !toolbar.current?.contains(document.activeElement)){
        e.preventDefault();button.current?.focus({preventScroll:true});
      }
    }
    document.addEventListener('pointerdown',outside);
    document.addEventListener('selectionchange',queue);
    document.addEventListener('scroll',queue,true);
    window.addEventListener('resize',queue);
    window.visualViewport?.addEventListener('resize',queue);
    document.addEventListener('keydown',key);
    return()=>{cancelAnimationFrame(frame);document.removeEventListener('pointerdown',outside);document.removeEventListener('selectionchange',queue);document.removeEventListener('scroll',queue,true);
      window.removeEventListener('resize',queue);window.visualViewport?.removeEventListener('resize',queue);document.removeEventListener('keydown',key);};
  },[thread,disabled]);
  if(!picked || disabled)return null;
  function apply(action:(quote:ProjectChatQuote)=>void){
    if(!picked)return;
    if(picked.quote.text.length>questionLimits.quoteChars){onIssue(`选区最多 ${questionLimits.quoteChars} 字，请缩短后重试。`);return;}
    action(picked.quote);window.getSelection()?.removeAllRanges();pick.current=undefined;setPicked(undefined);
  }
  return createPortal(<div ref={toolbar} role="group" aria-label="选中文字操作" className="qpc-ask-selection qpc-experience-selection"
    style={{left:Math.min(innerWidth-53,Math.max(53,picked.x)),top:picked.y}} onBlur={event=>{
      if(event.currentTarget.contains(event.relatedTarget))return;
      const selection=window.getSelection();
      lastHidden.current=selection?.rangeCount?selection.getRangeAt(0).cloneRange():undefined;
      pick.current=undefined;setPicked(undefined);
    }}>
    <button ref={button} type="button" aria-label="引用所选文字提问" onPointerDown={e=>e.preventDefault()} onClick={()=>apply(onAsk)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none">
        <path d="M10 2.25a7.75 7.75 0 1 1 .03 15.5H2.25l1.22-3.65A7.75 7.75 0 0 1 10 2.25Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
      </svg>提问</button>
    <ExperienceSaveAction onClick={()=>apply(onSave)}/>
  </div>,document.body);
}

export function ChatQuoteBlock({quote,onRemove}:{quote:Pick<ProjectChatQuote,'source'|'text'>;onRemove?:()=>void}){
  return <blockquote className={onRemove?'qpc-composer-quote':'qpc-sent-quote'} aria-label={'引用'+quoteSourceLabel[quote.source]}>
    <span>{quote.text}</span>{onRemove && <button type="button" aria-label="移除引用" title="移除引用" onClick={onRemove}><Icon name="close" size={13}/></button>}
  </blockquote>;
}
