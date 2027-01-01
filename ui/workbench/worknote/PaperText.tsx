import React,{useLayoutEffect,useRef,useState} from 'react';
import {openEditableLink} from '../../../src/components/knowledge/openEditableLink';
import type {WorkBlock} from '../../../src/data/workNote';
import {inlineLine,plainLine,rewriteLine,type InlineLine} from '../../../src/data/workInline';

export function textRange(el:HTMLElement,r=getSelection()?.rangeCount?getSelection()!.getRangeAt(0):undefined){
 if(!r||!el.contains(r.commonAncestorContainer))return;
 const prefix=r.cloneRange();
 prefix.selectNodeContents(el);prefix.setEnd(r.startContainer,r.startOffset);
 const start=prefix.toString().length;
 return {start,end:start+r.toString().length};
}
export function selectText(el:HTMLElement,start:number,end=start){
 const it=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),r=new Range();
 r.selectNodeContents(el);r.collapse(false);
 let pos=0;
 for(let node=it.nextNode();node;node=it.nextNode()){
   const next=pos+(node.textContent?.length||0);
   if(pos<=start&&start<=next)r.setStart(node,start-pos);
   if(pos<=end&&end<=next){r.setEnd(node,end-pos);break}
   pos=next;
 }
 const selection=getSelection();
 selection?.removeAllRanges();selection?.addRange(r);
}
function draw(el:HTMLElement,line:InlineLine){
 const fragment=document.createDocumentFragment();
 for(const run of line.runs){
   let node:Node=document.createTextNode(run.value);
   for(const wrap of run.wraps.slice().reverse()){
     if(wrap.kind==='escape')continue;
     const parent=document.createElement(wrap.kind);
     if(parent instanceof HTMLAnchorElement&&wrap.href){
       parent.href=wrap.href;parent.rel='noopener noreferrer';parent.target='_blank';
       parent.title='按住 ⌘ 或 Ctrl 点击，或在链接内按 ⌘ / Ctrl + Enter 打开原文';parent.draggable=false;
     }
     parent.append(node);node=parent;
   }
   fragment.append(node);
 }
 el.replaceChildren(fragment);
}
type TextProps={
 b:WorkBlock;line:InlineLine;index:number;cell?:string;
 write?:(text:string,action?:string)=>void;
 start?:()=>void;done?:()=>void;keyboard?:(e:React.KeyboardEvent<HTMLElement>)=>void;
};
export function PaperText({b,line,index,cell,write,start,done,keyboard}:TextProps){
 const ref=useRef<HTMLElement>(null);
 const [linkError,setLinkError]=useState(false);
 function openLink(node:Node|null){
   setLinkError(false);
   return openEditableLink(ref.current,node,()=>setLinkError(true));
 }
 const composing=useRef(false),range=useRef<ReturnType<typeof textRange>>(undefined);
 const live=useRef<{node:HTMLElement;source:string;line:InlineLine}>(undefined);
 const tag=cell?'div':b.type==='h'?'h'+(b.level||2):'p';
 // Leave browser-owned text nodes and the IME range alone on a normal edit.
 useLayoutEffect(()=>{
   const el=ref.current!,old=live.current;
   if(composing.current||old?.node===el&&old.source===b.text)return;
   const cursor=document.activeElement===el?textRange(el):undefined;
   draw(el,line);live.current={node:el,source:b.text,line};
   if(cursor)selectText(el,cursor.start,cursor.end);
 },[b.text,tag,line]);
 function input(el:HTMLElement){
   const current=live.current;
   if(!current||composing.current||!write)return;
   const text=el.querySelector('br,div')?el.innerText:el.textContent||'';
   const value=text==='\n'?'':cell?text.replace(/[\r\n]+/g,' '):text;
   const next=rewriteLine(current.line,value,range.current);
   range.current=undefined;
   if(next===current.source)return;
   const rich=!!current.line.prefix||current.line.runs.some(r=>r.wraps.length);
   // Keep raw, newly typed Markdown stable until the user leaves the line.
   const updated=rich&&inlineLine(next)||plainLine(value);
   if(!value||rich&&updated.visible===value){
     const cursor=textRange(el);
     const copy=document.createElement('div');draw(copy,updated);
     if(el.innerHTML!==copy.innerHTML){
       el.replaceChildren(...Array.from(copy.childNodes));
       if(cursor)selectText(el,cursor.start,cursor.end);
     }
   }
   live.current={node:el,source:next,line:updated};
   write(next);
 }
 const checked=/\[[xX]\]/.test(line.prefix),todo=line.prefix.includes('[');
 const cls='editable paperText';
 const attrs={
   ref,className:cls,'data-line':todo?'todo':line.prefix?'quote':undefined,
   'data-checked':checked||undefined,'data-level':b.type==='h'?b.level||2:undefined,
 };
 const body=React.createElement(tag,{
   ...attrs,role:'textbox',contentEditable:'plaintext-only',suppressContentEditableWarning:true,
   'data-focus':cell?undefined:b.id,'data-placeholder':cell?'':b.type==='h'?'新标题':'在这里写…',
   'aria-label':cell||(b.type==='h'?'小节标题 '+line.visible:'正文段落 '+(index+1)),'aria-multiline':!cell,spellCheck:false,
   onFocus:(e:React.FocusEvent<HTMLElement>)=>{
     live.current??={node:e.currentTarget,source:b.text,line};
     start?.();
   },onBlur:(e:React.FocusEvent<HTMLElement>)=>{
     if(composing.current){composing.current=false;input(e.currentTarget)}
     if(live.current?.line.visible!==line.visible)live.current=undefined;
     done?.();
   },
   onClick:(e:React.MouseEvent)=>{
     if(!(e.target instanceof Element) || !e.target.closest('a'))return;
     e.preventDefault();
     if(!composing.current && e.button===0 && (e.metaKey||e.ctrlKey) && !e.altKey && !e.shiftKey && openLink(e.target))
       e.stopPropagation();
   },
   onCompositionStart:(e:React.CompositionEvent<HTMLElement>)=>{range.current=textRange(e.currentTarget);composing.current=true},
   onCompositionEnd:(e:React.CompositionEvent<HTMLElement>)=>{composing.current=false;input(e.currentTarget)},
   onBeforeInput:(e:React.FormEvent<HTMLElement>)=>{if(!composing.current)range.current=textRange(e.currentTarget)},
   onInput:(e:React.FormEvent<HTMLElement>)=>input(e.currentTarget),
   onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
     if(composing.current||e.nativeEvent.isComposing||e.keyCode===229)return;
     if(e.key==='Enter' && (e.metaKey||e.ctrlKey) && !e.altKey && !e.shiftKey && !e.repeat){
       const selection=getSelection();
       if(selection?.isCollapsed && openLink(selection.anchorNode)){
         e.preventDefault();e.stopPropagation();return;
       }
     }
     if(cell&&e.key==='Enter'){e.preventDefault();e.currentTarget.blur();return}
     keyboard?.(e);
   },
 });
 return <>{!cell&&todo&&<input className="paperTodo" type="checkbox" checked={checked} aria-label={'勾选待办 '+line.visible}
   onChange={()=>write?.(b.text.replace(/\[[ xX]\]/,checked?'[ ]':'[x]'),checked?'取消勾选':'勾选待办')}/>}{body}
   {linkError&&<span role="alert">暂时打不开原文，请稍后重试。</span>}</>;
}
