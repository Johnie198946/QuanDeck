import {useMemo,useRef,useState} from 'react';
import {locateNotePoint,noteActions,readingChange} from '../../../src/data/noteReading';
import type {NoteAction,NotePoint} from '../../../src/data/workNote';
import type {StudioTurn} from '../../../src/data/travelStudio';
import type {WorkInput} from '../../../src/data/workRequest';
import {I} from './common';
import type {Note} from './model';

type Choose=(action:NoteAction)=>void;
export function NoteActions({choose}:{choose:Choose}){
 return <div className="emptyActions noteActions">
  <button type="button" onClick={()=>choose('organize')}><I n="table" size={15}/>梳理本篇</button>
  <button type="button" onClick={()=>choose('questions')}><I n="message" size={15}/>找出疑问</button>
 </div>;
}
export function NoteReading({plan,project,choose,active,refs,quote,format,canChoose,tools,automatic}:{
 plan:()=>WorkInput;project?:string;choose:Choose;active?:NoteAction;refs:number;quote?:string;format:boolean;
 canChoose:boolean;tools:boolean;automatic:boolean;
}){
 const [expanded,toggle]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null);
 // Cache errors too. An oversized selection should not make each key retry
 // the entire reading plan before the next preview or document edit.
 const {reading,issue}=useMemo(()=>{
   try{return {reading:plan()}}
   catch(e){return {issue:e instanceof Error?e.message:'请核对正文和引用。'}}
 },[plan]);
 const range=reading?.selection.reading;
 if(!range?.total&&!quote&&!active&&!issue&&!format)return null;
 const label=format?'排版正文 · 发送前保存':issue?'核对本篇材料':!range?'本轮参考材料':
   (quote?'聚焦选段 · ':'')+(range.partial?'正文节选 · 共':'本篇')+' '+range.total+' 段';
 const detail=[project&&project+' 项目背景',refs&&refs+' 份摘录'].filter(Boolean).join(' · ');
 return <div className="noteReading" onKeyDown={e=>{if(expanded&&e.key==='Escape'){
   e.stopPropagation();toggle(false);trigger.current?.focus();
 }}}>
   <button type="button" ref={trigger} className="readingButton" data-short={!!issue||range?.partial||range?.quoteCut||undefined}
     aria-expanded={expanded} onClick={()=>toggle(!expanded)} title="查看本轮笔记范围">
    <I n="document" size={14}/><span>{label}</span>{detail&&<span className="readingProject">· {detail}</span>}
    <I n="chevron-down" size={12}/>
   </button>
   {range?.quoteCut&&<small>选段超过 3,500 字，本次选段仅带入前 3,500 字。</small>}
   {expanded&&<div className="readingDetails scroll">
    {issue?<p role="alert">{issue}</p>:<>
     <b>{active?noteActions[active]:automatic?'自动识别 · 笔记问答预计范围':'本轮笔记材料'}</b>
     <p>{format?'排版修改将在发送前保存。':range?.partial?'正文较长或所选材料较多，以下仅为节选。可选中遗漏的原句，点「对话」重点提问。':range?'发送时会先保存最新正文。':'可按照选定材料提问。'}
       {automatic&&'工作台查询和意图判断使用各自的材料范围。'}</p>
     {detail&&<p>可参考{detail}。{project&&'项目背景由桌面端按归属补充。'}</p>}
     {quote&&<p>选段是讨论重点，仍会参考正文背景。</p>}
     {reading?.excerpt&&!format&&<details><summary>查看预计带入的正文</summary><div>{reading.excerpt}</div></details>}
    </>}
    {tools&&canChoose&&<NoteActions choose={a=>{toggle(false);choose(a)}}/>}
   </div>}
 </div>;
}

export function ReadingResult({turn,n,go,prepare,refresh,busy}:{turn:StudioTurn;n:Note;go:(id:string)=>void;
 prepare:(p:NotePoint)=>void;refresh:()=>void;busy:boolean}){
 const work=turn.work,reading=work?.reading;
 const [pick,setPick]=useState(0);
 if(!work||!reading||turn.workspace||turn.interpret||turn.result?.clarification||!turn.result?.work)return null;
 const done=!!n.paper.adopted[turn.id];
 const stale=done?undefined:readingChange(work,n.stamp,n.info);
 const points=turn.result.work.notePoints||[];
 const point=points[pick]??points[0];
 const match=point&&locateNotePoint(n.paper,point.quote);
 const changedProject=work.owner!==n.owner;
 if(!work.noteAction&&!reading.partial&&!reading.quoteCut&&!stale)return null;
 return <div className="readingResult">
   {(reading.partial||reading.quoteCut)&&<small>本轮使用了{reading.partial?'正文节选':''}{reading.partial&&reading.quoteCut?'和':''}{reading.quoteCut?'部分选段':''}。</small>}
   {stale&&<div className="readingWarning" role="status">
     <span>{stale}，回答基于此前的内容。</span>
     <button type="button" disabled={busy} onClick={refresh}>按最新正文重问</button>
   </div>}
   {work.noteAction&&!changedProject&&<>
     {point&&<div className="readingPoints">
       {points.length>1&&<select aria-label="选择待核实的问题" value={pick} onChange={e=>setPick(Number(e.target.value))}>
         {points.map((v,i)=><option key={i} value={i}>{i+1}. {v.question}</option>)}
       </select>}
       <p>{point.question}</p>
       {match?<button type="button" className="readingLink" title={point.quote} onClick={()=>go(match.id)}>
         <I n="document" size={13}/>定位原文 · 第 {match.number} 段</button>:<small>原句已变化，无法唯一定位。</small>}
     </div>}
     <button type="button" className="readingTask" aria-haspopup="dialog" disabled={busy}
       onClick={()=>prepare(point?{...point,quote:match?point.quote:''}:{quote:'',question:'请核对《'+n.paper.title.slice(0,80)+'》中的待确认事项，给出结论和依据。'})}>
       <I n="check-square" size={14}/>准备核对任务</button>
   </>}
 </div>;
}
