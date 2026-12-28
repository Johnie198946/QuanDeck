import {useEffect,useRef,useState} from 'react';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {editStudio,studioJob} from '../../../src/data/studioStore';
import {studyModes} from '../../../src/data/workEditions';
import {checkedComments,updateOutlineComments,type OutlineReview,type OutlineComment,type ResearchCommand} from '../../../src/data/researchOutline';
import {I} from './common';
import {message} from './Projects';
import './research-outline.css';

type Props={
 note:KnowledgeNote;review:OutlineReview;busy:boolean;
 changed:(note:KnowledgeNote)=>void;request:(command:ResearchCommand)=>Promise<void>;
};

const rows=(fields:string[])=>fields.flatMap((text,section)=>text.trim()?[{text:text.trim(),section}]:[]);

export function ResearchOutline({note,review,busy,changed,request}:Props){
 const {outline,version,id,comments,stale}=review;
 const turn=note.studio!.turns.find(t=>t.id===id)!;
 const revision=turn.work!.research!;
 const previous=note.studio!.turns.find(t=>t.id===revision.base)?.result?.work?.outline;
 const [fields,setFields]=useState(()=>Array.from({length:outline.sections.length+1},(_,i)=>comments.find(c=>c.section===i)?.text||''));
 const [open,setOpen]=useState<Set<number>>(()=>new Set(comments.map(c=>c.section)));
 const [issue,warn]=useState(''),[sending,wait]=useState(false),[dirty,mark]=useState(false);
 const control=useRef<HTMLDivElement>(null),pending=useRef(fields),saved=useRef(comments);
 const queue=useRef(Promise.resolve()),sendingRef=useRef(false);
 const disabled=busy||sending;
 const count=rows(fields).length;
 // Keep unfinished comments in this note, outside the report manuscript and
 // outside Agent context until the author explicitly asks for a revision.
 function persist(values:string[]){
   const commit=async()=>{
     const next=checkedComments(rows(values),outline.sections.length);
     if(same(next,saved.current)){if(values===pending.current)mark(false);return}
     const written=await editStudio(note.id,current=>{
       if(studioJob(note.id))throw Error('请等本轮回复完成后再保存提纲批注。');
       updateOutlineComments(current,id,saved.current,next);
     });
     saved.current=next;changed(written);
     if(values===pending.current){mark(false);warn('')}
   };
   const task=queue.current.then(commit);
   queue.current=task.catch(error=>warn(message(error)));
   return task;
 }
 function same(a:OutlineComment[],b:OutlineComment[]){
   return a.length===b.length&&a.every((c,i)=>c.section===b[i].section&&c.text===b[i].text);
 }
 useEffect(()=>{
   if(!dirty||disabled||stale)return;
   const timer=setTimeout(()=>{void persist(fields).catch(()=>{})},350);
   return ()=>clearTimeout(timer);
 },[fields,dirty,disabled,stale]);
 useEffect(()=>()=>{
   if(!same(rows(pending.current),saved.current))void persist(pending.current).catch(()=>{});
 },[]);
 async function submit(){
   if(disabled||sendingRef.current)return;
   sendingRef.current=true;wait(true);warn('');
   try{
     if(!stale)await persist(pending.current);
     await request(stale?{phase:'outline'}:{phase:count?'revise':'write',base:id});
   }catch(error){warn(message(error))}
   finally{sendingRef.current=false;wait(false)}
 }
 function edit(i:number,value:string){
   const next=fields.map((s,k)=>k===i?value:s);
   pending.current=next;setFields(next);mark(true);
 }
 function toggle(i:number,show:boolean){
   const next=new Set(open);
   if(show)next.add(i);else next.delete(i);
   setOpen(next);
   requestAnimationFrame(()=>control.current?.querySelector<HTMLElement>((show?'textarea':'button')+'[data-comment="'+i+'"]')?.focus());
 }
 function comment(i:number){
   if(stale)return fields[i]?<p className="pastComment">{fields[i]}</p>:null;
   const name=i?'第 '+i+' 节':'全篇';
   return open.has(i)?<div className="outlineField">
     <textarea aria-label={name+'批注'} data-comment={i} rows={2} maxLength={500} placeholder={i?'这节要调整哪个观点或补哪份证据？':'对研究范围、读者或结构的建议…'}
       value={fields[i]} onChange={e=>edit(i,e.target.value)} disabled={disabled}
       onBlur={()=>{if(dirty)void persist(pending.current).catch(()=>{})}}/>
     <button type="button" disabled={disabled} onClick={()=>{edit(i,'');toggle(i,false)}}>{fields[i]?'移除批注':'取消'}</button>
   </div>:<button type="button" disabled={disabled} data-comment={i} className="commentLink" aria-label={'批注'+name} onClick={()=>toggle(i,true)}>
     <I n="message" size={14}/>{i?'批注':'全篇批注'}
   </button>;
 }
 return <div className="outlineView" ref={control}>
   <div className="outlineScroll scroll" tabIndex={0} aria-label="研究提纲">
     <article>
       <header>
         <div className="outlineLine"><strong>{studyModes[review.lens||'insight'].name}</strong><span>提纲 · 第 {version} 版</span></div>
         <h1>{outline.title}</h1>
         <p>{outline.focus}</p>
         {comment(0)}
       </header>
       {previous&&<details className="revisionSummary">
         <summary>对照上一版 · {revision.comments?.length||0} 处批注</summary>
         <p>{turn.result?.work?.answer}</p>
         {revision.comments?.map(c=><blockquote key={c.section}><strong>{c.section?previous.sections[c.section-1]?.title:'全篇'}</strong>{c.text}</blockquote>)}
         <h3>原提纲</h3>
         <p>{previous.title} · {previous.focus}</p>
         {previous.sections.map((s,i)=><p key={i}><b>{i+1}. {s.title}</b>　{s.point}　{s.evidence}{s.visual&&' · '+s.visual}</p>)}
       </details>}
       <ol>{outline.sections.map(({title,point,evidence,visual},i)=>{
         const before=previous?.sections.find(s=>s.title===title);
         return <li key={i}>
           <span aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
           <div>
             <h2>{title}{previous&&(!before||before.point!==point||before.evidence!==evidence||before.visual!==visual)&&<small>{before?'已修订':'新增或改题'}</small>}</h2>
             <p>{point}</p>
             <dl><div><dt>依据</dt><dd>{evidence}</dd></div>
               {visual&&<div><dt>图示</dt><dd>{visual}</dd></div>}
             </dl>
             {comment(i+1)}
           </div>
         </li>;
       })}</ol>
     </article>
   </div>
   <footer>
     <div>{issue?<p role="alert">{issue}</p>:<span role="status">{stale?'原稿或资料有变，请重新梳理提纲。':busy?'正在整理，原稿保持不变':count?count+' 处批注 · '+(dirty?'保存中':'已保存，改完再确认'):'可逐节批注，确认后才会开始写作'}</span>}</div>
     <button type="button" className="primary" disabled={disabled} onClick={()=>void submit()}>
       <I n={stale?'toc':count?'ask-ai':'check'} size={15}/>{stale?'重新生成提纲':count?'按批注修改提纲':'确认提纲并生成正文'}
     </button>
   </footer>
 </div>;
}
