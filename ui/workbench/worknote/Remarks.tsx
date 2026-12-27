import {useLayoutEffect} from 'react';
import {RewriteDiff} from '../../../src/components/ui/ai/RewriteDiff';
import type {WorkRemark,WorkBlock,WorkQuote,SuggestedChange} from '../../../src/data/workNote';
import {unchangedQuote} from '../../../src/data/workEditions';
import {I,Btn} from './common';
import './remarks.css';

// Preserve source offsets across rendered **emphasis**, links and repeated phrases.
// If the selection spans formatting punctuation, avoid guessing a replacement.
export function rangeOffset(raw:string,visible:string,selected:string,start:number){
 if(!selected||start<0)return -1;
 if(visible===raw)return raw.slice(start,start+selected.length)===selected?start:-1;
 const matches=(text:string)=>{
   const indexes:number[]=[];
   for(let i=text.indexOf(selected);i>=0;i=text.indexOf(selected,i+selected.length))indexes.push(i);
   return indexes;
 };
 const src=matches(raw),view=matches(visible);
 return src.length===view.length?src[view.indexOf(start)]??-1:-1;
}
function domRange(q:WorkQuote){
 const el=document.getElementById('b'+q.id)?.querySelector('[data-focus]');
 const text=el?.textContent;
 if(!el||!text)return;
 const offset=rangeOffset(text,q.before,q.range,q.start);
 if(offset<0)return;
 const it=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
 const range=document.createRange();
 let at=0,found=false;
 for(let node=it.nextNode();node;node=it.nextNode()){
   const end=at+(node.textContent?.length||0);
   if(!found&&offset>=at&&offset<end){range.setStart(node,offset-at);found=true}
   if(found&&offset+q.range.length<=end){range.setEnd(node,offset+q.range.length-at);return range}
   at=end;
 }
}
export function useRemarkMarks(blocks:WorkBlock[],marks:WorkRemark[],hidden:boolean){
 useLayoutEffect(()=>{
   if(hidden||!marks.length||typeof Highlight!=='function')return;
   const ranges=marks.flatMap(({quote})=>{
     if(!unchangedQuote(quote,blocks))return [];
     const r=domRange(quote);return r?[r]:[];
   });
   CSS.highlights.set('qd-feedback',new Highlight(...ranges));
   return ()=>{CSS.highlights.delete('qd-feedback')};
 },[blocks,marks,hidden]);
}
export function Comments({marks,go,write,blocks}:{marks:WorkRemark[];go:(id:string)=>void;write:(v:WorkRemark[])=>void;blocks:WorkBlock[]}){
 return <div className="qdw-comments" aria-label="给 Agent 的标记">
  {marks.map(({quote:q,comment},i)=><div key={q.id+'-'+q.start}>
    <div><button onClick={()=>go(q.id)} title={q.range} aria-label={'定位标记 '+(i+1)}><b>{i+1}</b><span>{q.range}</span></button>
      <Btn cls="xs" i="close" label={'移除标记 '+(i+1)} run={()=>write(marks.filter((_,j)=>i!==j))}/></div>
    {unchangedQuote(q,blocks)?<textarea rows={1} maxLength={600} id={'qd-remark-'+i} value={comment} aria-label={'标记 '+(i+1)+' 的意见'} placeholder="哪里要改？" onChange={e=>write(marks.map((m,j)=>j===i?{...m,comment:e.target.value}:m))}/>
      :<small role="alert">原段落已变，请移除后重新选词</small>}
  </div>)}
 </div>
}
export function Changes({data,update,blocks,source,apply,close,locked}:{data:SuggestedChange[];update:(v:SuggestedChange[])=>void;blocks:WorkBlock[];source:()=>void;apply:()=>void;close:()=>void;locked:boolean}){
 const picked=data.filter(c=>!c.skip),ok=picked.length>0&&picked.every(c=>c.text.trim()&&unchangedQuote(c.quote,blocks));
 const patch=(i:number,v:Partial<SuggestedChange>)=>update(data.map((c,k)=>k===i?{...c,...v}:c));
 return <section id="pending" className="draft qdw-changes" aria-label="修改建议">
  <header><span className="flag"><I n="pencil" size={14}/>核对修改 · {data.length}</span><span className="grow"/><Btn i="close" label="收起预览，保留对话" run={close} size={15} cls="xs"/></header>
  <div className="draftBody">{data.map((c,i)=><section key={i}>
   <label><input type="checkbox" checked={!c.skip} onChange={e=>patch(i,{skip:!e.target.checked})}/> {i+1}. {c.comment}</label>
   <RewriteDiff original={c.quote.range} suggestion={c.text}/>
   <textarea aria-label={'标记 '+(i+1)+' 的修订'} rows={2} maxLength={4000} value={c.text} onChange={e=>patch(i,{text:e.target.value.replace(/[\r\n]+/g,' ')})}/>
   {!unchangedQuote(c.quote,blocks)?<small role="alert">原段落已变，请取消勾选这项或重新标记。</small>:c.explanation&&<small>{c.explanation}</small>}
  </section>)}</div>
  <footer><button className="flat" onClick={source}>核对原文</button><span className="grow"/><button className="flat" onClick={close}>保留原文</button><button className="primary" disabled={locked||!ok} onClick={apply}>应用 {picked.length} 处修改</button></footer>
 </section>
}
