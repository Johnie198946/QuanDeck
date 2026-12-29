import type {Resize} from '../../../src/data/workStructures';
import {inlineLine,plainLine} from '../../../src/data/workInline';
import {PaperText} from './PaperText';
import {useObjectTools} from './ObjectTools';
import './object-tools.css';
import {cellKey} from '../../../src/data/workFields';
import type {SentenceReview} from '../../../src/components/knowledge/SentenceCard';
import React,{useState} from 'react';
import {BrandDots,Btn,Editable,I} from './common';
import {ChartEditor} from './ChartEditor';
import {Changes} from './Remarks';
import {Media} from './Media';
import {SavedSentence} from '../../../src/components/knowledge/SentenceMaker';
import {checkDestination,ProgressDestination} from '../ProgressDestination';
import {chartSeries} from '../../../src/data/workChart';
import {type WorkLink,type Block,type Note,type Offer} from './model';
import {markAt} from '../../../src/data/workPaper';
type Props={follow?:{disabled:boolean;start:()=>void};markdown?:boolean;review?:SentenceReview;data:Block;change:(b:Block,label?:string,resize?:Resize)=>void;source:(k:WorkLink[])=>void;preview?:boolean;log?:{scope:string;text:string;title:string};openLog?:()=>void};
function Value({raw,...props}:React.ComponentProps<typeof Editable>&{raw?:boolean}){
 if(!raw)return <Editable {...props}/>;
 const {text,name,keyboard,write,start}=props;
 const parsed=inlineLine(text),line=parsed&&!parsed.prefix?parsed:plainLine(text);
 return <PaperText b={{id:name,type:'p',text}} line={line} index={0} cell={name} keyboard={keyboard} write={write} start={start}/>;
}
function List({data:b,change,markdown}:Props){
 const items=b.items||[],flow=b.type==='flow';
 const {root,active,show,focus}=useObjectTools();
 function add(after=items.length-1){
   if(items.length>=14)return;
   const next=items.slice(),checks=items.map((_,j)=>!!b.ticks?.[j]);
   next.splice(after+1,0,flow?'新节点':'新待办');checks.splice(after+1,0,false);
   focus.current=node=>node.querySelectorAll<HTMLElement>('.step .editable')[after+1];
   change({...b,items:next,...!flow&&{ticks:checks}},flow?'新增节点':'新增待办',{axis:'row',at:after+1,remove:false});
 }
 const patch=(i:number,s:string)=>change({...b,items:items.map((p,j)=>i===j?s:p)});
 function move(i:number,delta:number){
  const a=items.slice(),k=i+delta;if(k<0||k>=a.length)return;
  [a[i],a[k]]=[a[k],a[i]];change({...b,items:a},'移动节点');
 }
 return <div className="listBlock" ref={root} data-active={active||undefined} onFocus={()=>show(true)}
   onPointerDown={()=>show(true)} onKeyDownCapture={e=>{
     if(e.nativeEvent.isComposing||e.keyCode===229||e.key!=='Enter'||e.shiftKey||e.metaKey||e.ctrlKey)return;
     const row=Array.from(root.current!.querySelectorAll('.step .editable')).indexOf(e.target as Element);
     if(row<0||items.length>=14)return;
     e.preventDefault();e.stopPropagation();add(row);
   }}><header>
 {!markdown&&<Editable name={flow?'流程图标题':'清单标题'} cls="miniTitle" text={b.text} write={v=>change({...b,text:v})} single/>}
 <span className="grow"/>{!flow&&<small>{b.ticks?.filter(Boolean).length||0} / {items.length}</small>}
 <button type="button" className="listAdd" disabled={items.length>=14} onClick={()=>add()}><I n="plus" size={14}/>{flow?'新增节点':'新增待办'}</button></header>
 <div className={flow?'process':'checklist'}>{items.map((s,i)=><React.Fragment key={i}>
 {i>0&&flow&&<I n="arrow-right" size={17}/>}<div className="step">
 {flow?<div className="stepGlyph"><I n={(['message','pencil','check-square','send','chart'] as const)[i%5]} size={18}/></div>:
 <button aria-label={s||'勾选任务'} className="check" aria-pressed={!!b.ticks?.[i]} onClick={()=>change({...b,ticks:items.map((_,j)=>i===j?!b.ticks?.[i]:!!b.ticks?.[j])},'勾选待办')}>{b.ticks?.[i]&&<I n="check" size={14}/>}</button>}
 <Value raw={markdown} text={s} placeholder={flow?'新节点':'新待办'} name={(flow?'节点':'待办')+(i+1)} write={v=>patch(i,v)} single/>
 <div className="nodeActions">{flow&&<><Btn i="chevron-left" size={13} run={()=>move(i,-1)} label={'前移'+s} disabled={!i}/><Btn i="chevron-right" size={13} run={()=>move(i,1)} label={'后移'+s} disabled={i===items.length-1}/></>}
 <Btn i="minus" size={14} label={'移除'+s} run={()=>change({...b,items:items.filter((_,j)=>i!==j),ticks:b.ticks?.filter((_,j)=>i!==j)},flow?'移除节点':'移除待办',{axis:'row',at:i,remove:true})} disabled={items.length===1}/></div>
 </div></React.Fragment>)}
 </div></div>
}
export function Result(props:Props){
 const {data:b,change,preview,source,log,openLog,review,markdown}=props;
 const following=props.follow;
 const update=(text:string)=>change({...b,text});
 const [extra,expand]=useState(false),[dataOpen,showData]=useState(()=>!!b.chart&&!chartSeries(b.cells||[],b.chart));
 const [row,pick]=useState(1),[full,expandAll]=useState(false);
 const [address,selectCell]=useState<{row:number;col:number}>();
 const {root,active,show,focus}=useObjectTools();
 React.useEffect(()=>{if(!active){expand(false);selectCell(undefined)}},[active]);
 if(b.type==='card'&&b.card)return <SavedSentence review={review} fields={b.card} change={card=>{if(typeof card==='object')change({...b,text:card.text,card});else if(typeof card==='string')change({id:b.id,type:'p',text:card});else change({id:b.id,type:'p',text:''})}}/>;
 if(b.type==='photo'||b.type==='illustration')return <Media data={b} change={change} preview={preview}/>;
 if(b.type==='flow'||b.type==='checklist')return <List {...props}/>;
 if(b.type==='matrix'){
 const grid=b.cells||[];
 const selRow=Math.min(row,grid.length-1);
 const setCell=(i:number,j:number,s:string)=>change({...b,cells:grid.map((r,k)=>k!==i?r:r.map((v,a)=>a===j?s:v))});
 const multi=grid[0].length;
 const editing=!b.chart||dataOpen||!!review;
 const operations=editing&&active&&!review;
 function chooseCell(i:number,j:number){
   selectCell({row:i,col:j});show(true);
 }
 function focusCell(i:number,j:number){
   chooseCell(i,j);if(i)pick(i);
   focus.current=node=>{
     const cell=node.querySelector('table')?.rows[i]?.cells[j]?.querySelector<HTMLElement>('.editable');
     return cell?.getClientRects().length?cell:node.querySelectorAll<HTMLElement>('.rowValues .editable')[j];
   };
 }
 function resize(axis:'row'|'col',remove=false){
   const rows=axis==='row',count=rows?grid.length:multi;
   if(remove?count<=2:count>=(rows?15:6))return;
   if(!rows&&b.chart)return;
   const at=Math.min(Math.max(rows?1:0,(address?.[axis]??count-1)+(remove?0:1)),count-(remove?1:0));
   const cells=grid.map(r=>r.slice());
   let sources=b.sources;
   if(rows){
     if(remove)cells.splice(at,1);else cells.splice(at,0,grid[0].map(()=>''));
     sources=b.sources?.filter(s=>!remove||s.row!==at).map(s=>s.row&&s.row>=at?{...s,row:s.row+(remove?-1:1)}:s);
   }else cells.forEach((r,i)=>{if(remove)r.splice(at,1);else r.splice(at,0,i?'':'新维度')});
   change({...b,cells,sources},(remove?'删除':'新增')+(rows?'表格行':'表格列'),{axis,at,remove});
   expand(false);
   focusCell(rows?Math.min(at,cells.length-1):address?.row??0,rows?address?.col??0:Math.min(at,cells[0].length-1));
 }
 function nextCell(e:React.KeyboardEvent<HTMLElement>){
   if(e.key!=='Tab'||e.metaKey||e.ctrlKey||e.altKey)return;
   const cells=Array.from(e.currentTarget.closest('table')!.querySelectorAll<HTMLElement>('.editable'));
   const next=cells[cells.indexOf(e.currentTarget)+(e.shiftKey?-1:1)];
   if(next){e.preventDefault();next.focus()}
 }
 const cell=(i:number,j:number,s:string)=>{
   const match=review?.key===cellKey(i,j);
   if(match&&!review.applied)return review.display;
   const editor=<Value raw={markdown} name={i?'第'+i+'行 '+grid[0][j]:'表头 '+(j+1)} text={s} write={v=>setCell(i,j,v)} single={!i}
     keyboard={nextCell} start={()=>chooseCell(i,j)} cls={match?'fieldValue':''}/>;
   return match?<div data-field-target="applied">{editor}</div>:editor;
 };
 return <div ref={root} data-active={active||undefined} onClick={e=>{
   const cell=(e.target as Element).closest('td,th') as HTMLTableCellElement|null;
   if(cell&&!review)chooseCell((cell.parentElement as HTMLTableRowElement).rowIndex,cell.cellIndex);
 }} className={'matrix cols'+multi+(full||b.chart||review?' showGrid':'')+(b.chart?' chartMatrix':'')}>
 <header>{!markdown&&<Editable text={b.text} write={update} name="表格标题" single cls="miniTitle"/>}<span className="grow"/>{review?.controls}{operations&&<div className="matrixTools" role="toolbar" aria-label="表格工具">
   <button type="button" aria-label="在下方插入行" disabled={grid.length>=15} onClick={()=>resize('row')}><I n="plus" size={14}/>行</button>
   {!b.chart&&<button type="button" aria-label="在右侧插入列" disabled={multi>=6} onClick={()=>resize('col')}><I n="plus" size={14}/>列</button>}
 </div>}{!markdown&&!review&&!b.chart&&multi===2&&<button type="button" className="smallSource" onClick={()=>{change({...b,chart:{kind:'bar',source:'',caption:'',unit:''}});showData(true)}}><I n="chart" size={14}/>转为图表</button>}
 {!review&&!b.chart&&<button className="switchTable"  onClick={()=>expandAll(!full)}><I n={full?'toc':'table'} size={14}/>{full?'逐行':'表格'}</button>}{!!b.sources?.length&&<button className="smallSource" onClick={()=>source(b.sources!)}><BrandDots links={b.sources}/>{b.sources.length} 条来源</button>}{editing&&!review&&<Btn label="调整行列" i="options" size={15} cls="xs matrixOptions" pressed={extra} run={()=>{show(true);expand(!extra)}}/>}</header>
 {b.chart&&<ChartEditor block={b} change={change} spec={b.chart} editing={dataOpen} toggle={showData}/>}
 {editing&&<><div className="matrixRow">
  <div className="pickCompany">{grid.length<6?grid.slice(1).map((r,j)=><button aria-label={'查看第'+(j+1)+'行 '+r[0]} key={j} aria-pressed={selRow===j+1} onClick={()=>pick(j+1)}>{r[0]||'第 '+(j+1)+' 行'}</button>):<>
    <Btn label="上一行" i="chevron-left" cls="xs" disabled={selRow===1} run={()=>pick(selRow-1)}/><b>{selRow} / {grid.length-1}</b><Btn label="下一行" i="chevron-right" cls="xs" disabled={selRow===grid.length-1} run={()=>pick(selRow+1)}/></>}
  </div>
  <div key={selRow} className="rowValues">{grid[selRow].map((v,j)=><div key={j}><span>{grid[0][j]||'第'+(j+1)+'列'}</span>
   <Value raw={markdown} text={v} placeholder="补充内容" name={'逐行修改 '+grid[0][j]} start={()=>chooseCell(selRow,j)} write={s=>setCell(selRow,j,s)}/></div>)}</div>
 </div>
 <div className="tableScroll"><table><thead><tr>{grid[0].map((s,j)=><th key={j}>{cell(0,j,s)}</th>)}</tr></thead>
 <tbody>{grid.slice(1).map((row,i)=><tr key={i}>{row.map((s,j)=><td key={j}>
 {cell(i+1,j,s)}{!j&&b.sources?.map((ref,k)=>ref.row===i+1&&<button key={ref.url} className="cite" title={ref.title} aria-label={s+'的出处 '+(k+1)} onClick={()=>source([ref])}>{k+1}</button>)}</td>)}</tr>)}</tbody></table></div>
 {b.origin&&<small className="originInfo">参考《{b.origin}》中的做法</small>}
 {operations&&extra&&<div className="editTable">
   <button disabled={grid.length<3||address?.row===0} onClick={()=>resize('row',true)}>{address?'删除当前行':'删除末行'}</button>
   {!b.chart&&<button disabled={multi<=2} onClick={()=>resize('col',true)}>{address?'删除当前列':'删除末列'}</button>}
   {!markdown&&!preview&&following&&<button disabled={following.disabled} onClick={()=>{expand(false);following.start()}}><I n="clock" size={14}/>跟进这张表</button>}<Btn label="收起行列操作" i="close" size={14} run={()=>expand(false)}/></div>}</>}
 </div>
 }
 return <div className={'excerpt '+b.type}>
 {b.type==='progress'&&<div className="line caption"><I n="clock" size={14}/>进展记录</div>}
 <Editable text={b.text} name={preview?'建议文字':'正文内容'} write={update} placeholder="输入正文…"/>{b.origin&&<small>摘自《{b.origin}》</small>}
 {log&&<button type="button" className="goLog" aria-label={log.scope} aria-describedby={'saved-'+b.id} title={log.title} onClick={openLog}>
   <I n="link" size={14}/><span id={'saved-'+b.id}>{log.text}</span><I n="arrow-right" size={13}/>
 </button>}</div>
}
function ProgressReview({offer:o,change,note}:{offer:Offer;change:(a:Offer)=>void;note:Note}){
 const body=o.fromBody?<span className="already"><I n="check" size={14}/>原句已在正文</span>:<label><input type="checkbox" aria-label="写入正文" checked={o.alsoBody!==false} onChange={e=>change({...o,alsoBody:e.target.checked})}/>写入正文</label>;
 if(o.owner!==note.owner||o.matched!==o.data.text)return <div className="progressCheck"><div className="choices">{body}<span className="grow"/>
   <button className="accentBtn" onClick={()=>change({...o,owner:note.owner,matched:o.data.text,sync:true,
     parts:[{key:crypto.randomUUID(),text:o.data.text,task:'',selected:true}]})} disabled={!o.data.text.trim()||!note.tasks.length&&!note.occurrences.length}>重新选择关联</button>
   </div><small>进展或所属项目有变，请重新选择任务或日程。</small></div>;
 const parts=o.parts||[],single=parts.length===1;
 const options=note.tasks;
 const selected=parts.filter(x=>x.selected);
 const patch=(i:number,field:Partial<typeof parts[number]>)=>{
   const updated=parts.map((x,j)=>i===j?{...x,...field}:x);
   change({...o,parts:updated,sync:updated.some(x=>x.selected)});
 };
 return <div className="progressCheck">
   <div className="choices">{body}<span className="grow"/>
   {single?<label><input type="checkbox" aria-label="同步项目任务" checked={!!o.sync} onChange={e=>patch(0,{selected:e.target.checked,state:undefined})}/>同步进展</label>:<small>已选 {selected.length} / {parts.length} 项同步</small>}</div>
   {parts.map((x,i)=>{
    const t=options.find(t=>t.key===x.task);
    return <section key={x.key}>
     {!single&&<label className="choiceLine"><input type="checkbox" aria-label={'同步 '+x.text} checked={x.selected} onChange={e=>patch(i,{selected:e.target.checked,state:undefined})}/>{x.text}</label>}
     {x.selected&&<ProgressDestination tasks={options} rows={note.occurrences} value={x} owner={note.project} noteId={note.id}
       prefix={single?'':'第'+(i+1)+'条'} change={v=>patch(i,v)} disabled={note.locked}/>}
     {x.selected&&t&&!x.schedule&&t.personal&&!t.done&&<div className="taskReview">
      <span>任务状态 · {t.status}</span>
      <div className="seg" role="group" aria-label={single?'更新状态':'第'+(i+1)+'条状态'}>
       {([['','只记进展'],['running','进行中'],['done','确认完成']] as const).map(([state,text])=>
         <button key={state} type="button" disabled={note.locked} aria-pressed={(x.state||'')===state}
           onClick={()=>patch(i,{state:state||undefined})}>{text}</button>)}
      </div>
     </div>}
     {x.reason&&t&&<small>{x.reason}</small>}
    </section>
   })}
   {!options.length&&!note.occurrences.length&&<small>当前没有可关联的任务或日程。可以先写进正文。</small>}
   {selected.length!==new Set(selected.map(x=>JSON.stringify([x.task,x.schedule?.key]))).size&&<small>同一目标的已选内容会合成一条进展。</small>}
 </div>
}
export function Preview({n,cursor,change,source,close,apply}:{n:Note;cursor:string;change:(o:Offer)=>void;source:(ids:WorkLink[])=>void;close:()=>void;apply:()=>void}){
 const value=n.pending!,o=value.data.type==='progress'&&(value.owner!==undefined&&value.owner!==n.owner||value.matched!==undefined&&value.matched!==value.data.text)?{...value,sync:false}:value;
 if(o.changes)return <Changes data={o.changes} update={changes=>change({...o,changes})} locked={n.locked} blocks={n.paper.blocks} apply={apply} close={close}
   source={()=>document.getElementById('b'+(o.changes?.find(c=>!c.skip)?.quote.id||o.to.after))?.scrollIntoView({block:'center'})}/>;
 const b=o.data,h=n.paper.blocks.filter(b=>b.type==='h');
 const previous=o.alternative||((o.to.existing||o.to.replace)?o.to:undefined);
 const targets=[...(previous?[previous]:[]),...(cursor?[markAt(n.paper,cursor)]:[]),...h.map(v=>markAt(n.paper,v.id,true)),markAt(n.paper)];
 if(!targets.some(t=>t.label===o.to.label&&t.after===o.to.after))targets.unshift(o.to);
 const index=targets.findIndex(t=>t.label===o.to.label&&t.after===o.to.after);
 const progress=b.type==='progress', label=o.edition?'采用整篇初稿':o.to.existing?'更新原表':o.to.replace?'替换选段':progress?o.sync?(o.alsoBody===false?'同步进展':'写入并同步'):o.alsoBody===false?'同步进展':'只写正文':o.additional?.length?'插入 '+(o.additional.length+1)+' 项内容':b.gallery?.length?'插入 '+b.gallery.length+' 张图':'插入正文';
 return <section id="pending" data-edition={o.edition?.kind} aria-label="原位预览" className={'draft'+(o.edition?' editionPreview':'')} key={o.id}>
 <header><span className="flag"><I n="ask-ai" size={15}/>{o.edition?o.to.label+' · '+[b,...o.additional||[]].filter(x=>x.type==='h').length+' 节':o.to.existing?'待更新':o.to.replace?'待替换':o.alsoBody===false?'待同步':'待插入'}</span>
 {!o.edition&&o.alsoBody!==false&&<label className="plainSelect" title="更改写入位置">{o.to.label}<I n="chevron-down" size={14}/>
 <select aria-label="写入位置" value={index} onChange={e=>change({...o,alternative:previous,to:targets[Number(e.target.value)]})}>{targets.map((t,i)=><option key={i} value={i}>{previous?.existing&&!t.existing?'另插一张 · ':''}{t.label}</option>)}</select></label>}
 <span className="grow"/><Btn i="close" label="收起预览，保留对话" run={close} size={15} cls="xs"/></header>
 <div className="draftBody">{o.edition&&<Editable tag="h2" single cls="editionTitle" name="初稿标题" text={o.edition.title} write={title=>change({...o,edition:{...o.edition!,title}})}/>}{o.to.replace&&<del>{o.to.replace.range}</del>}
 <Result preview data={b} source={source} change={data=>change({...o,data,sync:data.type==='progress'&&data.text!==o.matched?false:o.sync})}/>
 {o.additional?.map((a,i)=><section className="moreFlow" data-kind={a.type} key={a.id}><Result preview data={a} source={source} change={data=>change({...o,additional:o.additional?.map(el=>el.id===a.id?data:el)})}/><button className="flat" aria-label={'从初稿移除第 '+(i+2)+' 项'} title="从初稿移除这项" onClick={()=>change({...o,additional:o.additional?.filter((_,j)=>j!==i)})}><I n="minus" size={14}/>{!o.edition&&'移除这张'}</button></section>)}
 {progress&&<ProgressReview note={n} offer={o} change={change}/>}</div>
 <footer><small>{n.stalePending?n.stalePending+'，请按最新正文重问':o.edition?'将替换整篇，原文保存在版本记录':o.to.existing?'换个位置可另插一张':progress?o.fromBody?'保留原句，只同步到选中目标':o.sync?'按以上归属记录进展':'仅写入本篇笔记':b.type==='matrix'?'点单元格即可改字':b.type==='flow'?'节点可改名和调序':b.type==='photo'||b.type==='illustration'?(b.images?.length||0)<2?'可以先改图注再插入':(b.gallery?.length||0)>1?'按编号顺序插入，点右上角可加选':'点缩略图换图，点右上角可多选':'确认前不会改动原文'}</small><span className="grow"/>
 <button className="flat" onClick={close}>{o.alsoBody===false?'暂不同步':o.to.existing?'保留原表':'暂不插入'}</button><button className="primary" onClick={apply} disabled={!!n.stalePending||n.locked||!!b.gallery&&!b.gallery.length||progress&&(o.sync&&(!o.parts?.some(x=>x.selected)||o.parts.some(x=>x.selected&&!!checkDestination(x,n.tasks,n.occurrences)))||!o.sync&&o.alsoBody===false)||!b.text.trim()&&['p','progress','quote'].includes(b.type)}><I n="check" size={15}/>{n.locked?'正在保存…':label}</button></footer>
 </section>
}
