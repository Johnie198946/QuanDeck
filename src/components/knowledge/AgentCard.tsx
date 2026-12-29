import {partKey} from '../../data/workFields';
import {type ReactNode} from 'react';
import {AirlineLogos} from '../../../ui/workbench/AirlineLogo';
import {type CardDesign,type CardPart} from '../../data/agentCard';
import {Icon} from '../ui/Icon';

export function Carrier({airline='',number}:{airline?:string;number:string}){
 return <span className="qac-carrier"><AirlineLogos segments={[{airline,number}]}/>{airline}</span>;
}
type Render=(value:string,name:string,patch:(value:string)=>CardDesign,max?:number)=>ReactNode;
export type PartReview={key:string;display:ReactNode};
export function AgentFace({card,checks,toggle,change,review}:{
  review?:PartReview;
  card:CardDesign;checks:string;toggle?:(i:number)=>void;change?:(design:CardDesign)=>void;
}){
 const field:Render=(v,label,patch,max=500)=>change?
   <textarea className="qac-field" rows={1} maxLength={max} aria-label={label} value={v} placeholder={label} onChange={e=>change({...patch(e.target.value),modified:true})}/>:v;
 let cursor=0;
 function section(part:CardPart,index:number) {
   const {rows,columns,kind}=part;
   const patch=(value:Partial<CardPart>)=>({...card,parts:card.parts.map((p,i)=>i===index?{...part,...value}:p)});
   const name=part.title||'第 '+(index+1)+' 组';
   const cell=(i:number,j:number)=>review?.key===partKey(index,i,j)?review.display:field(rows[i][j]??'',name+' · 第 '+(i+1)+' 行 · '+(columns[j]||'第 '+(j+1)+' 列'),s=>{
      const row=[...rows[i]];while(row.length<=j)row.push('');
      row[j]=s;
      return patch({rows:rows.map((r,k)=>k===i?row:r)});
   });
   const col=(j:number)=>review?.key===partKey(index,-1,j)?review.display:field(columns[j]||'',name+' · 列名 '+(j+1),s=>patch({columns:columns.map((x,i)=>i===j?s:x)}),70);
   const width=Math.max(columns.length,...rows.map(r=>r.length));
   const keys=Array.from({length:width},(_,i)=>i);
   const tail=(i:number,start:number)=>rows[i].slice(start).map((v,n)=>(change||v)?<span key={n}>{cell(i,n+start)}</span>:null);
   let content:ReactNode;
   if(kind==='matrix'){
     content=<div className="qac-scroll"><table style={{minWidth:width*102}}>
       {!!columns.length&&<thead><tr>{keys.map(j=><th scope="col" key={j}>{j<columns.length&&col(j)}</th>)}</tr></thead>}
       <tbody>{rows.map((_,i)=><tr key={i}>{keys.map(j=>j===0?<th scope="row" key={j}>{cell(i,j)}</th>:<td key={j}>{cell(i,j)}</td>)}</tr>)}</tbody>
     </table></div>
   }else if(kind==='flight'){
     content=rows.map(([number,airline],i)=><div key={i} className="qac-ticket">
       <div className="qac-air"><Carrier number={number} airline={change||review?.key===partKey(index,i,1)?'':airline}/>{(change||review?.key===partKey(index,i,1))&&cell(i,1)}<b>{cell(i,0)}</b></div>
       <div className="qsentence-pass">
         <div><b>{cell(i,4)}</b>{cell(i,2)}</div>
         <div><span><Icon name="airplane" size={17}/></span></div>
         <div><b>{cell(i,5)}</b>{cell(i,3)}</div>
       </div>
     </div>);
   }else if(kind==='checklist'){
     content=<div className="qsentence-tasks">{rows.map((row,i)=>{
       const n=cursor++,done=checks[n]==='1';
       return change?<div className="qac-task" key={i}>{tail(i,0)}</div>:
         <button type="button" key={i} aria-pressed={done} disabled={!toggle} onClick={()=>toggle?.(n)}>
           <i>{done&&<Icon name="check" size={12}/>}</i><span>{review?row.map((v,j)=>v&&<span key={j}>{j>0&&' · '}{cell(i,j)}</span>):row.filter(Boolean).join(' · ')}</span>
         </button>
     })}</div>
   }else if(kind==='columns'||kind==='numbers'){
     content=<div className={'qac-boxes qac-'+kind}>{rows.map((row,i)=><div key={i}>
       <strong>{cell(i,0)}</strong>{row.length>1&&<b>{cell(i,1)}</b>}{tail(i,2)}</div>)}</div>;
   }else if(kind==='timeline'||kind==='route'){
     content=<ol className="qac-rail">{rows.map((row,i)=><li key={i}>
       <div className="qac-position">{cell(i,0)}</div>
       <div>{row.length>1&&<strong>{cell(i,1)}</strong>}{tail(i,2)}</div>
     </li>)}</ol>;
   }else{
     content=rows.map((_,i)=><div className={'qac-'+kind} key={i}>{tail(i,0)}</div>)
   }
   return <div className="qac-part" key={index}>
      {(part.title||change)&&<div className="qac-section">{field(part.title,'小标题 '+(index+1),s=>patch({title:s}),80)}</div>}
      {content}
   </div>
 }
 return <>
   <div className="qsentence-title">{field(card.title,'卡片标题',title=>({...card,title}),100)}</div>
   {(change||card.summary)&&<div className="qac-intro">{field(card.summary,'卡片摘要',summary=>({...card,summary}),460)}</div>}
   {card.parts.map(section)}
   {!!card.references.length&&<details className="qac-references"><summary>参考来源 · {card.references.length}</summary>
      {card.references.map((r,i)=><a key={r.url} href={r.url} target="_blank" rel="noreferrer">{i+1}. {r.title} <Icon name="external" size={12}/></a>)}
   </details>}
 </>;
}
