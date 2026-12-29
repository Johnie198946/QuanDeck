import React,{useState} from 'react';
import {unchangedQuote} from '../../../src/data/workEditions';
import {inlineLine,portion,visibleSpan,type InlineLine,type Run} from '../../../src/data/workInline';
import {Editable,I} from './common';
import {rangeOffset} from './Remarks';
import type {Block,Note,Offer} from './model';
import {paperLine} from './PaperFormat';
import './paper-revision.css';

function typeset(runs:Run[]){
 return runs.map(({value,wraps},i)=>{
   let part:React.ReactNode=value;
   for(const w of wraps.slice().reverse()){
     if(w.kind==='escape')continue;
     part=React.createElement(w.kind,w.kind==='a'?{href:w.href,target:'_blank',rel:'noreferrer noopener'}:null,part);
   }
   return <React.Fragment key={i}>{part}</React.Fragment>;
 });
}
type Position={line:InlineLine;start:number;end:number};
export function revisionPosition(n:Note,offer:Offer,revision:number,dirty:boolean):Position|'expired'|undefined{
 const {replace:q,original}=offer.to;
 if(!q||offer.data.type!=='p'||offer.additional?.length||offer.changes||offer.edition)return;
 if(dirty||original&&(original.noteId!==n.id||original.revision!==revision||offer.owner!==n.owner)||
    !unchangedQuote(q,n.paper.blocks)||offer.to.after!==q.id)return 'expired';
 const b=n.paper.blocks.find(x=>x.id===q.id)!;
 const line=paperLine(b);
 if(!line||/[\r\n]/.test(offer.data.text))return;
 const span=visibleSpan(line,b.text,q.start,q.end);
 if(span)return {line,...span};
 // Historical work quotes predate the source/visible offset mapping.
 const selected=inlineLine(q.range)?.visible||q.range;
 const start=selected===q.range?rangeOffset(line.visible,q.before,q.range,q.start):
   q.start===line.prefix.length&&line.visible===selected?0:-1;
 if(start<0)return;
 return {line,start,end:start+selected.length};
}
type PreviewProps={
 b:Block;offer:Offer;pos:Position;locked:boolean;close:()=>void;approve:()=>void;change:(o:Offer)=>void;
};
// This is a view of the suggestion. Only the replacement is editable, and
// its value belongs to the offer until the existing save transaction succeeds.
export function PaperRevision({b,offer,pos,locked,close,approve,change}:PreviewProps){
 const {line,start,end}=pos;
 const [peek,show]=useState(false),[compare,hold]=useState(false);
 const before=peek||compare;
 const text=offer.data.text;
 const replace=(value:string)=>change({...offer,data:{...offer.data,text:value}});
 const matching=portion(line,start,end);
 const inherited=before?[]:matching[0]?.wraps.filter(w=>!['escape','a'].includes(w.kind)&&matching.every(r=>r.wraps.includes(w)))||[];
 let segment:React.ReactNode=<span data-field-target="pending" id="pending" className="suggestedText" data-original={before||undefined}>
   {before?typeset(matching):<Editable tag="span" text={text} name="建议文字" single write={replace} placeholder="写下建议…"/>}
 </span>;
 for(const w of inherited.slice().reverse())segment=React.createElement(w.kind,null,segment);
 const Tag=(b.type==='h'?'h'+(b.level||2):'p') as 'h2'|'p';
 const ready=!locked&&!!text.trim()&&text!==offer.to.replace?.range&&!/[\r\n]/.test(text);
 return <div className="paperRevision" aria-label="原位预览" role="region" onKeyDown={e=>{
    if(e.nativeEvent.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();close()}
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&ready){e.preventDefault();approve()}
 }}>
   <Tag className="paperText editable" data-line={line.prefix==='> '?'quote':line.prefix?'todo':undefined}>
     {typeset(portion(line,0,start))}{segment}{typeset(portion(line,end,line.visible.length))}
   </Tag>
   <div role="group" aria-label="润色建议" className="revisionTools">
     <span><I n="ask-ai" size={14}/>润色建议</span>
     <button type="button" className="compareOriginal" aria-label="对照原句" aria-pressed={compare}
       onPointerEnter={e=>{if(e.pointerType==='mouse')show(true)}} onPointerLeave={()=>show(false)}
       onClick={()=>{show(false);hold(!compare)}}>{compare?'看建议':'看原句'}</button>
     <button type="button" disabled={locked} onClick={close}>保留原文</button>
     <button type="button" className="primary" disabled={!ready} title="采用润色 · ⌘ / Ctrl + Enter" onClick={approve}><I n="check" size={14}/>采用</button>
   </div>
 </div>;
}

type Turn=Note['chat'][number];
export function paragraphThreads(n:Note){
 const groups=new Map<string,Turn[]>();
 for(const turn of n.chat){
   const offer=turn.work?.offer,q=offer?.to.replace;
   if(!q||!offer||!n.paper.adopted[turn.id]?.includes(q.id))continue;
   const list=groups.get(q.id)||[];list.push(turn);groups.set(q.id,list);
 }
 return groups;
}
export function ParagraphThread({turns,undo,locked}:{turns:Turn[];undo?:()=>void;locked:boolean}){
 const [open,toggle]=useState(false);
 return <>
  {undo&&<div className="adoptedRewrite">
    <span role="status"><I n="check" size={14}/>已采用</span>
    <button type="button" onClick={undo} disabled={locked}>撤销</button>
  </div>}
  <aside className="paragraphThread" data-open={open||undefined}>
    <button type="button" className="threadCount" title="这段的讨论" aria-expanded={open} aria-label={'这段的讨论 '+turns.length+' 条'} onClick={()=>toggle(!open)}>
      <I n="message" size={14}/>{turns.length}</button>
    {open&&<div className="threadPanel">{turns.map(turn=>{
      const offer=turn.work!.offer!,q=offer.to.replace!;
      const answer=turn.result?.work?.answer||turn.result?.shape.answer;
      return <section key={turn.id}>
        <header><I n="message" size={14}/>{turn.question}</header>
        <p><small>原文</small>{inlineLine(q.range)?.visible||q.range}</p>
        <p><small>采用</small>{offer.data.text}</p>
        {answer&&answer!==offer.data.text&&<p className="threadReason">{answer}</p>}
      </section>;
    })}</div>}
  </aside>
 </>;
}
