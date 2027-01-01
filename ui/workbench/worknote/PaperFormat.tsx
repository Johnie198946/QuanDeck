import React,{useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import type {WorkBlock as Block,WorkQuote as Quote} from '../../../src/data/workNote';
import {blockLine,formattedBlock} from '../../../src/data/workPaper';
import {clearBlockStyle,inlineLine,plainLine,portion,sourceSpan,styledBlock,styleOn,type PaperStyle,type InlineLine} from '../../../src/data/workInline';
import {selectText,textRange} from './PaperText';
import {rangeOffset} from './Remarks';
import {I} from './common';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {ClearFormatGlyph} from '../../../src/components/knowledge/NoteFormatChoice';
import './paper-format.css';

export function flashFormat(id:string){
 const row=document.getElementById('b'+id);
 if(!effectsReduced()&&row)row.animate([{backgroundColor:'var(--qd-violet-soft)'},{backgroundColor:'transparent'}],{duration:620,easing:'ease-out'});
}

const names={strong:'加粗',em:'斜体',mark:'高亮',heading:'小标题',quote:'引用',todo:'待办'};
const glyphs={
 strong:<b>B</b>,em:<i>I</i>,
 mark:<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
  <path d="m13 2-9 9 5 5 9-9M5 12l-3 5 5-3"/><path d="M11 17h7" stroke="var(--qd-violet)" strokeWidth="2"/>
 </svg>,
 heading:<b>H₂</b>,quote:<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round">
   <path d="M2 4h4v6l-2 2M2 4v4h4M10 4h4v6l-2 2M10 4v4h4"/>
 </svg>,todo:<I n="check-square" size={15}/>
};
type Picked={id:string;before:string;start:number;end:number;quote?:Quote;top:number;left:number};
// The selection gets a single inert copy. Hover only updates attributes
// on existing runs. Replacing a subtree on every pointer move invalidates
// every document highlight, which is particularly costly in a long paper.
function Mirror({line,active,next,style,enabled}:{line:InlineLine;active:Picked;next?:Block;style?:PaperStyle;enabled:boolean}){
 const {start,end}=active,selected=line.visible.slice(start,end);
 const a=start+selected.length-selected.trimStart().length;
 const b=Math.max(a,end-selected.length+selected.trimEnd().length);
 const prefix=next&&paperLine(next)?.prefix||'';
 const layer=next?'paperText editable paperTrial':'paperMirror';
 const runs=(from:number,to:number,picked:boolean)=>portion(line,from,to).map((run,i)=>{
   const ink=run.wraps.map(w=>w.kind);
   if(picked&&style&&(style==='em'||style==='mark'||style==='strong')){
     const at=ink.indexOf(style);
     if(enabled&&at>=0)ink.splice(at,1);
     if(!enabled&&at<0)ink.push(style);
   }
   return <span key={i} data-ink={ink.join(' ')}>{run.value}</span>;
 });
 return <div aria-hidden="true" inert className={layer}
   data-line={prefix==='> '?'quote':prefix?'todo':undefined} data-checked={/\[[xX]\]/.test(prefix)||undefined}
   data-level={next?.type==='h'?next.level||2:undefined}>
   {runs(0,a,false)}{runs(a,b,true)}{runs(b,line.visible.length,false)}
 </div>;
}
type Options={
 blocks:Block[];cursor:string;scroller:RefObject<HTMLDivElement|null>;locked:boolean;
 edit:(b:Block,label?:string)=>void;advanced:(line?:number)=>void;message:(s:string)=>void;
};
export function paperLine(b:Block){
 if(b.code||b.type!=='p'&&b.type!=='h')return;
 return formattedBlock(b)?inlineLine(b.text):plainLine(b.text);
}
export function usePaperFormat({blocks,cursor,scroller,locked,edit,advanced,message}:Options){
 const [selected,pick]=useState<Picked>(),[trial,tryStyle]=useState<PaperStyle>();
 const dock=useRef<HTMLDivElement>(null);
 const [pinned,pin]=useState(false),[extras,expand]=useState(false);
 const [drag,move]=useState<{x:number;y:number;over:boolean}>();
 const height=useRef(0);
 useLayoutEffect(()=>{
   const el=scroller.current;
   if(!el||!dock.current)return;
   const next=pinned?dock.current.offsetHeight:0;
   if(el.scrollTop>0)el.scrollTop+=next-height.current;
   height.current=next;
 },[pinned,extras]);
 const grip=useRef<{x:number;y:number;id:number}>(undefined);
 const current=selected&&blocks.find(b=>b.id===selected.id&&b.text===selected.before);
 const caret=pinned&&!current?blocks.find(b=>b.id===cursor):undefined;
 const line=caret&&paperLine(caret);
 const active=current&&selected||caret&&line&&{id:caret.id,before:caret.text,start:0,end:line.visible.length,top:0,left:0,quote:undefined};
 const clear=()=>{pick(undefined);tryStyle(undefined);move(undefined);expand(false)};
 const dismiss=()=>{clear();pin(false);grip.current=undefined};
 function togglePin(){
   if(pinned){dismiss();return}
   pin(true);move(undefined);tryStyle(undefined);
 }
 function begin(e:React.PointerEvent<HTMLButtonElement>){
   if(e.button!==0||pinned)return;
   e.preventDefault();
   e.currentTarget.setPointerCapture(e.pointerId);
   grip.current={id:e.pointerId,x:e.clientX,y:e.clientY};
 }
 function dragTo(e:React.PointerEvent<HTMLButtonElement>){
   const start=grip.current,view=scroller.current?.getBoundingClientRect();
   if(!start||e.pointerId!==start.id||!view)return;
   const distance=e.clientY-start.y,dx=e.clientX-start.x;
   if(!drag&&Math.hypot(dx,distance)<4)return;
   const bounds=e.currentTarget.parentElement!.getBoundingClientRect();
   const x=Math.max(view.left-bounds.left+(drag?.x||0),Math.min(dx,view.right-bounds.right+(drag?.x||0)));
   move({x,y:distance,over:e.clientY<=view.top+72});
 }
 function finishDrag(e:React.PointerEvent<HTMLButtonElement>){
   const start=grip.current;
   if(!start||e.pointerId!==start.id)return;
   grip.current=undefined;
   const view=scroller.current!.getBoundingClientRect();
   if(e.type==='pointerup'&&(!drag||e.clientY<=view.top+72))togglePin();
   move(undefined);
 }
 useEffect(()=>{
   if(!active&&!pinned)return;
   const close=(event:PointerEvent)=>{
     if(!grip.current&&!(event.target as Element).closest('.paperArea .selectionActions,.paperArea [data-format-paper],.paperArea .insertMenu,.paperArea .paperCleanup'))clear();
   };
   const escape=(event:KeyboardEvent)=>{
     if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||document.querySelector('dialog[open]'))return;
     const target=event.target instanceof Element?event.target:undefined;
     if(!target?.closest('.paperArea')&&target?.matches('input,textarea,[contenteditable],.assistant *'))return;
     event.preventDefault();
     if(active&&target?.closest('.selectionActions')){
       const field=element(active.id);
       if(field){field.focus({preventScroll:true});selectText(field,active.start,active.end)}
     }
     dismiss();
   };
   document.addEventListener('keydown',escape);
   document.addEventListener('pointerdown',close,true);
   return ()=>{document.removeEventListener('keydown',escape);document.removeEventListener('pointerdown',close,true)};
 },[active,pinned]);
 function element(id:string){
   return scroller.current?.querySelector<HTMLElement>('[data-focus="'+CSS.escape(id)+'"]');
 }
 function position(field:HTMLElement,r?:Range){
   const rect=(field.closest('.paragraph')||field).getBoundingClientRect();
   // A collapsed caret in a new, empty paragraph gives a zero rect.
   const selection=r?.getBoundingClientRect();
   const pos=selection?.height?selection:field.getBoundingClientRect();
   const view=scroller.current!.getBoundingClientRect();
   const top=Math.max(view.top+3,Math.min(view.bottom-50,pos.top>view.top+56?pos.top-54:pos.bottom+7));
   const center=pos.left+Math.min(pos.width,170)/2-rect.left;
   return {top:top-rect.top,left:Math.max(0,Math.min(center-175,rect.width-(r?638:468)))};
 }
 function selection(){
   const s=getSelection();
   if(!s?.rangeCount||s.isCollapsed||!s.toString().trim())return clear();
   const r=s.getRangeAt(0),node=r.startContainer;
   const field=(node instanceof HTMLElement?node:node.parentElement)?.closest<HTMLElement>('[data-focus]');
   const b=field&&blocks.find(x=>x.id===field.dataset.focus);
   if(!field||!b||b.code||!['p','h'].includes(b.type)||!scroller.current?.contains(field))return clear();
   const span=textRange(field,r);if(!span)return clear();
   const range=s.toString(),visible=field.textContent||'',line=paperLine(b);
   const exact=line&&line.visible===visible?sourceSpan(line,b.text,span.start,span.end):undefined;
   const offset=line?-1:rangeOffset(b.text,visible,range,span.start);
   const quote=exact?{id:b.id,before:b.text,...exact}:
     offset>=0?{id:b.id,before:b.text,range,start:offset,end:offset+range.length}:undefined;
   if(!quote&&!line)return clear();
   const next={id:b.id,before:b.text,...span,...position(field,r),quote};
   pick(next);tryStyle(undefined);
   return next;
 }
 function open(b?:Block,keyboard=false){
   if((active||pinned)&&!keyboard)return dismiss();
   const focused=b&&element(b.id);
   const node=b&&focused&&document.activeElement===focused&&paperLine(b)?b:blocks.find(x=>{
     const el=element(x.id),view=scroller.current?.getBoundingClientRect();
     if(!el||!view||!paperLine(x))return false;
     const rect=el.getBoundingClientRect();
     return rect.top>=view.top&&rect.top<view.bottom;
   })||blocks.find(x=>paperLine(x));
   if(!node)return advanced();
   const field=element(node.id),line=paperLine(node);
   if(!field||!line)return advanced(blockLine(blocks,blocks.indexOf(node)));
   const span=textRange(field);
   if(span&&span.start!==span.end)selection();
   else{
     field.scrollIntoView({block:'nearest',inline:'nearest'});
     const range=span&&getSelection()?.getRangeAt(0);
     const pos=position(field,range||undefined);
     pick({id:node.id,before:node.text,start:0,end:line.visible.length,...pos});tryStyle(undefined);
   }
   if(keyboard)requestAnimationFrame(()=>(pinned?dock:scroller).current?.querySelector<HTMLElement>('.selectionActions button:not(:disabled)')?.focus({preventScroll:true}));
 }
 function candidate(b:Block,key:PaperStyle,span=active){
   const line=paperLine(b);
   if(locked||!line||!span||span.id!==b.id||span.before!==b.text)return;
   return styledBlock(b,line,key,span.start,span.end);
 }
 function apply(b:Block,key:PaperStyle,span=active){
   const next=candidate(b,key,span);
   if(!next||!span){message('请在同一段内选择完整文字。复杂格式可在更多排版中调整。');return}
   commit(b,next,span,'调整'+names[key]);
 }
 function commit(b:Block,next:Block,span:Picked,label:string){
   const caret=element(b.id),range=caret&&textRange(caret);
   clear();edit(next,label);
   if(pinned&&range&&range.start!==range.end)pick({...span,before:next.text,quote:undefined});
   requestAnimationFrame(()=>{
     const el=element(b.id);
     if(el){el.focus({preventScroll:true});selectText(el,range?.start??span.end,range?.end??span.end)}
     if(label==='清除格式')flashFormat(b.id);
   });
 }
 function keyboard(e:React.KeyboardEvent<HTMLElement>,b:Block){
   if(e.altKey&&e.key==='F10'){e.preventDefault();open(b,true);return}
   if(!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey)return;
   const key=e.key.toLowerCase();
   if(key==='\\'||e.code==='Backslash'){
     e.preventDefault();
     const line=paperLine(b),range=textRange(e.currentTarget);
     if(locked||!line||!range||line.visible!==e.currentTarget.textContent)return;
     const {start,end}=range.start===range.end?{start:0,end:line.visible.length}:range;
     const next=clearBlockStyle(b,line,start,end);
     if(next)commit(b,next,{id:b.id,before:b.text,start,end,top:0,left:0},'清除格式');
     else message('这段文字没有可清除的格式。');
     return;
   }
   if(key!=='b'&&key!=='i')return;
   e.preventDefault();
   const span=selection();
   if(span)apply(b,key==='b'?'strong':'em',span);
   else open(b,true);
 }
 function preview(b:Block){
   if(b.id!==active?.id||locked)return;
   const line=paperLine(b);if(!line)return;
   const next=trial&&candidate(b,trial);
   return {visible:!!next,element:<Mirror line={line} active={active} next={next} style={trial}
     enabled={!!trial&&styleOn(b,line,trial,active.start,active.end)}/>};
 }
 function toolbar(b:Block,extra?:React.ReactNode,more?:React.ReactNode){
   if(!active||active.id!==b.id)return;
   const {start,end,top,left}=active,line=paperLine(b);
   const reset=line&&clearBlockStyle(b,line,start,end);
   const advancedButton=<button type="button" aria-label="更多排版" title="更多排版、链接与附件" onClick={()=>{
     dismiss();advanced(blockLine(blocks,blocks.indexOf(b)));
   }}>{more?'更多排版':'•••'}</button>;
   const content=<div className="selectionActions paperFormat" role="toolbar" aria-label="正文排版与选段操作"
      data-clean={!!reset||undefined} data-pinned={pinned||undefined} data-more={extras||undefined} data-dragging={!!drag||undefined}
      style={pinned?undefined:{top,left,transform:drag?'translate('+drag.x+'px,'+drag.y+'px)':undefined}}
      onMouseDown={e=>e.preventDefault()} onPointerLeave={()=>tryStyle(undefined)}>
     <button type="button" className="formatHandle" title={pinned?'收起排版栏 · Esc':'向上拖动或点击，固定到正文顶部'}
       aria-label={pinned?'收起固定排版栏':'固定排版栏'} onPointerDown={begin} onPointerMove={dragTo} onPointerUp={finishDrag} onPointerCancel={finishDrag}
       onClick={e=>{if(!e.detail||pinned)togglePin()}}
       aria-pressed={pinned}><I n={pinned?'close':'grip'} size={15}/></button>
     {!extras&&reset&&<button type="button" disabled={locked} className="clearStyle" aria-label="清除格式"
       title={'清除格式 · ⌘ / Ctrl + \\'} onClick={()=>commit(b,reset,active,'清除格式')}>
       <ClearFormatGlyph/><span>清格式</span>
     </button>}
     {!extras&&line&&(Object.keys(names) as PaperStyle[]).map(key=>{
       const label=names[key],on=styleOn(b,line,key,start,end);
       const structural=key==='heading'||key==='quote'||key==='todo';
       return <button type="button" key={key} aria-label={label} data-style={key} aria-pressed={on}
         disabled={locked||!structural&&!line.visible.slice(start,end).trim()} title={(on?'取消':'')+label+(structural?' · 整段':'')}
         onPointerEnter={e=>{if(e.pointerType==='mouse')tryStyle(key)}} onPointerLeave={()=>tryStyle(undefined)}
         onClick={()=>apply(b,key)}>{glyphs[key]}{structural&&<span>{label}</span>}</button>;
     })}
     {!extras&&extra&&<div className="paperSelection">{extra}</div>}
     {more&&extras&&<><div className="compactSelection">{extra}</div>{more}{advancedButton}</>}
     {more?<button type="button" aria-label={extras?'返回排版':'更多选段操作'} title={extras?'返回排版':'批注、对话、派发与更多排版'}
        onClick={()=>expand(!extras)}>{extras?'返回':'•••'}</button>:advancedButton}
   </div>;
   return pinned&&dock.current?createPortal(content,dock.current):content;
 }
 const rail=<div className="paperDock" data-more={extras||undefined} data-fixed={pinned||undefined} ref={dock} data-drag={drag?drag.over?'ready':'start':undefined}>
   {drag&&<span>{drag.over?'松开固定排版栏':'拖到这里固定排版栏'}</span>}
   {pinned&&!active&&<button type="button" onClick={dismiss}>点选正文继续排版　×</button>}
 </div>;
 return {active,sel:active?.quote,pinned,rail,clear,dismiss,selection,open,keyboard,preview,toolbar};
}
