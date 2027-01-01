import {useState} from 'react';
import {locateNotePoint,readingChange} from '../../../src/data/noteReading';
import type {NotePoint} from '../../../src/data/workNote';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {I} from './common';
import type {Note} from './model';

export function ReadingResult({turn,n,go,prepare,refresh,busy}:{turn:StudioTurn;n:Note;go:(id:string)=>void;
 prepare:(p:NotePoint)=>void;refresh:()=>void;busy:boolean}){
 const work=turn.work,reading=work?.reading;
 const [pick,setPick]=useState(0);
 if(!work||!reading||turn.workspace||turn.interpret||turn.result?.clarification||!turn.result?.work)return null;
 const done=!!n.paper.adopted[turn.id];
 const stale=done?undefined:readingChange(work,n.stamp(),n.info);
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
