import {chartSeries,evidenceChart,readWorkChart,type WorkChart} from './workChart';
import {readResearchOutline,type ResearchOutline,type ResearchStep,type OutlineComment} from './researchOutline';
import type {SentenceFields} from './sentenceCards';
import type {CardPicture} from './agentCard';
import {publicImageLink} from './publicImageLink';

// A note has one owner. References are immutable excerpts explicitly chosen
// by the author. They are not projects to which the agent can write.
export type WorkScope={project:string;sub?:string};
export type WorkReference={key:string;title:string;label:string;text:string;stamp:string;project:string};
export type EditionKind='study'|'briefing'|'management';
export type StudyLens='insight'|'benchmark'|'scenario'|'decision';
export type Edition={kind:EditionKind;lens?:StudyLens;turn:string};
export type WorkAction=EditionKind|'review'|'talk'|'research'|'photo'|'illustration'|'flow'|'progress'|'table'|'rewrite'|'draft'|'list';
export type WorkLink={title:string;url:string;detail?:string;row?:number;checkedAt?:string};
export type Stroke=[path:string,fill:string,stroke:string,width:number];
export type Drawing={background:string;paths:Stroke[];labels?:string[]};
export type PhotoFrame='natural'|'wide'|'square';
export type WorkImage={frame?:PhotoFrame;title:string;caption:string;photo?:CardPicture;drawing?:Drawing};
export type WorkKind='p'|'h'|'matrix'|'photo'|'illustration'|'flow'|'progress'|'quote'|'checklist'|'card';
export type WorkBlock={
 id:string;type:WorkKind;text:string;chart?:WorkChart;level?:number;cells?:string[][];items?:string[];ticks?:boolean[];
 sources?:WorkLink[];origin?:string;images?:WorkImage[];gallery?:number[];card?:SentenceFields;
 gap?:string;prefix?:string;code?:boolean;provider?:string;turn?:string;
};
export type WorkQuote={id:string;range:string;start:number;end:number;before:string};
export type WorkRemark={quote:WorkQuote;comment:string};
export type SuggestedChange=WorkRemark&{text:string;explanation?:string;skip?:boolean};
// An inline proposal names one field of the saved block. Never accept a path
// supplied by the model. The client enumerates and rechecks the field on save.
export type WorkField={key:string;before:string;value:string;label:string;revision:number;noteId:string};
export type WorkPlace={after:string;label:string;replace?:WorkQuote;original?:{noteId:string;revision:number};existing?:WorkBlock;field?:WorkField};
export type WorkUpdate={schedule?:import('./projections/progressTargets').ProgressSlot;text:string;task:string;selected:boolean;state?:string;version?:number;reason?:string;key:string};
export type WorkOffer={id:string;data:WorkBlock;additional?:WorkBlock[];to:WorkPlace;alternative?:WorkPlace;
 changes?:SuggestedChange[];edition?:Edition&{title:string;revision:number};fromBody?:WorkQuote;parts?:WorkUpdate[];owner?:string;matched?:string;alsoBody?:boolean;sync?:boolean;retryOnly?:boolean};
export type NoteAction='organize'|'questions';
export type NotePoint={quote:string;question:string};
export type WorkSelection={research?:ResearchStep;outlineComments?:OutlineComment[];action:WorkAction;noteAction?:NoteAction;reading?:{total:number;partial:boolean;quoteCut:boolean;stamp:string};
 assignmentStamp?:Record<string,string>;guided?:boolean;feedback?:string;remarks?:WorkRemark[];lens?:StudyLens;revision?:number;cursor?:string;quote?:WorkQuote;anchor?:import('./knowledgeNotes').NoteSelection;owner?:string;refs:string[];base?:WorkBlock;offer?:WorkOffer};
export type WorkBinding={
 production?:import('./workProduction').WorkProduction;
 intake?:import('./workIntake').WorkArrangement;
};
export type WorkInfo=WorkBinding&{
 priorBindings?:(WorkBinding&{scope:string})[];
 sourceNote?:{id:string;revision:number;title:string;links?:WorkLink[]};edition?:Edition;owner?:WorkScope;refs:WorkReference[];pin?:string;
 ids?:string[];bodyRevision?:number;adopted?:Record<string,string[]>;pending?:string;travelQuestion?:string;
 deliveries?:Record<string,{updates:WorkUpdate[];quote?:WorkQuote;done?:boolean;cancelled?:boolean}>;
};
export type WorkAnswer={
 notePoints?:NotePoint[];
 outline?:ResearchOutline;
 verifiedImages?:number;
 title?:string;changes?:{index:number;text:string;explanation?:string}[];answer:string;section?:string;target?:string;links:WorkLink[];blocks:WorkBlock[];used:string[];
 updates:{text:string;match:string;reason?:string;state?:string;certain:boolean}[];
 issue?:string;
};
export type WorkRequest={action:WorkAction;studyPhase?:ResearchStep['phase'];adviceOnly?:boolean;noteAction?:NoteAction};
export const newBlock=(type:WorkKind,text:string,fields:Partial<WorkBlock>={}):WorkBlock=>({id:crypto.randomUUID(),type,text,...fields});
export const scopeKey=(s?:WorkScope)=>s?JSON.stringify([s.project,s.sub||'']):'';
export const taskKey=(project:string,task:string)=>JSON.stringify([project,task]);
export const nameOf:Record<WorkKind,string>={p:'段落',h:'小节',matrix:'对比表',photo:'参考照片',illustration:'插画',flow:'流程图',progress:'项目进展',checklist:'待办清单',quote:'引用',card:'卡片'};
export type WorkDetail={frame?:PhotoFrame;chart?:WorkChart;type:Exclude<WorkKind,'p'|'h'|'card'>;drawing?:Drawing;origin?:string;turn?:string;rows?:number[]};
export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const clean=(v:unknown,n:number)=>typeof v==='string'?v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim().slice(0,n):'';
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const color=(s:unknown)=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s)?s:undefined;
export function readDrawing(v:unknown):Drawing|undefined {
 if(!record(v))return;
 const background=color(v.background)||'#ffffff';
 const paths:Stroke[]=[];
 let size=0;
 for(const p of arr(v.paths).slice(0,96)){
   if(!Array.isArray(p)||typeof p[0]!=='string'||p[0].length>2600||
    !/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9\s.,+-]+$/.test(p[0]))continue;
   const fill=color(p[1])||'none',stroke=color(p[2])||'none';
   if(fill==='none'&&stroke==='none'||!p[0].match(/\d/))continue;
   size+=p[0].length;if(size>18000)return;
   paths.push([p[0],fill,stroke,typeof p[3]==='number'&&isFinite(p[3])?Math.max(0,Math.min(20,p[3])):2]);
 }
 // Captions are editable, plain text. Never let the model trace Chinese
 // characters as paths or place arbitrary text on top of the illustration.
 const labels=arr(v.labels).slice(0,4).map(s=>clean(s,9));
 return paths.length>=3?{background,paths,...labels.some(Boolean)&&{labels}}:undefined;
}
export function readDetail(v:unknown):WorkDetail|undefined{
 if(!record(v)||!['photo','illustration','progress','flow','matrix','quote','checklist'].includes(String(v.type)))return;
 const drawing=readDrawing(v.drawing);
 if(v.type==='illustration'&&!drawing)return;
 const rows=arr(v.rows).slice(0,10).map(i=>typeof i==='number'&&Number.isInteger(i)&&i>0&&i<=14?i:0);
 const frame=v.type==='photo'&&(v.frame==='natural'||v.frame==='wide'||v.frame==='square')?v.frame:undefined;
 return {type:v.type as WorkDetail['type'],...frame&&{frame},...v.type==='matrix'&&{chart:readWorkChart(v.chart)},drawing,rows:rows.length?rows:undefined,origin:clean(v.origin,120)||undefined,turn:clean(v.turn,80)||undefined};
}
export function workLinks(raw:unknown):WorkLink[]{
 const seen=new Set<string>(),links:WorkLink[]=[];
 for(const a of arr(raw).slice(0,20)){
   if(!record(a)||typeof a.url!=='string')continue;
   const url=publicImageLink(a.url);
   if(!url||seen.has(url))continue;
   seen.add(url);
   const row=Number(a.row);
   links.push({url,title:clean(a.title,110)||new URL(url).hostname,detail:clean(a.detail,190)||undefined,
    row:Number.isInteger(row)&&row>0&&row<=14?row:undefined});
   if(links.length===10)break;
 }
 return links;
}
export function parseWorkAnswer(v:unknown,provider:string,options?:{study:boolean}):WorkAnswer|undefined{
 if(!record(v))return;
 const answer=clean(v.answer,9000),links=workLinks(v.sources);
 const out:WorkAnswer={answer,links,section:clean(v.section,100),target:clean(v.target,100),used:arr(v.used).map(x=>clean(x,16)).filter(Boolean).slice(0,8),blocks:[],updates:[]};
 const title=clean(v.title,85);
 if(title)out.title=title;
 if(Array.isArray(v.notePoints)){
   const points:NotePoint[]=[];
   for(const row of v.notePoints.slice(0,6)){
     if(record(row)&&typeof row.quote==='string'&&row.quote.length<=180&&typeof row.question==='string'&&row.question.length<=300)
       points.push({quote:row.quote.trim(),question:row.question.trim()});
   }
   if(points.length)out.notePoints=points;
 }
 const outline=readResearchOutline(v.outline);
 if(outline)out.outline=outline;
 if(Array.isArray(v.changes)){
   const rows=arr(v.changes).map(x=>record(x)?x:{});
   if(rows.length<=8&&rows.every(x=>Number.isInteger(x.index)&&Number(x.index)>0&&Number(x.index)<=8&&
    typeof x.text==='string'&&x.text.trim().length>0&&x.text.length<=4000&&!/[\r\n]/.test(x.text))){
      out.changes=rows.map(x=>({index:Number(x.index),text:clean(x.text,4000),explanation:clean(x.explanation,250)}));
   }
 }
 for(const item of arr(v.blocks).slice(0,28)){
   if(!record(item))continue;
   const title=clean(item.title,100),text=clean(item.text,4800);
   const add=(type:WorkKind,name:string,options:Partial<WorkBlock>={})=>{out.blocks.push(newBlock(type,name,{provider,...options}))};
   if(item.type==='matrix'||item.type==='chart'){
     if(item.type==='chart'&&(arr(item.cells).length>15||arr(item.cells).some(r=>arr(r).length>6)))continue;
     const cells=arr(item.cells).slice(0,15).map(row=>arr(row).slice(0,6).map(c=>clean(typeof c==='number'?String(c):c,500)));
     if(cells.length<2||cells[0].length<2||cells.some(r=>r.length!==cells[0].length||!r.some(Boolean))||JSON.stringify(cells).length>14500)continue;
     const chart=readWorkChart(item.type==='chart'?item:item.chart??item)??
       (options?.study&&item.type==='matrix'?evidenceChart(cells,item):undefined);
     const valid=chart&&chart.source&&chartSeries(cells,chart)&&
       !Array.from(chart.source.matchAll(/\[s?(\d+)\]/gi)).some(m=>!links[Number(m[1])-1]);
     // A rejected plot can still be read as a table. Keep the metric's unit
     // when it lives outside the numeric cells.
     if(!valid&&chart?.unit&&cells[0].length===2&&cells.slice(1).every(row=>/^[+.,\d-]+$/.test(row[1]))&&
       cells[0][1].length+chart.unit.length<=68&&!cells[0][1].includes(chart.unit))
       cells[0][1]+='（'+chart.unit+'）';
     add('matrix',title||'对比表',{cells,sources:links,...valid&&{chart}});
   }else if(item.type==='flow'||item.type==='checklist'){
     const items=arr(item.items).slice(0,14).map(i=>clean(i,180)).filter(Boolean);
     if(items.length>=(item.type==='flow'?2:1))add(item.type,title||nameOf[item.type],{items});
   }else if(item.type==='illustration'){
     const drawing=readDrawing(item);
     if(drawing)add('illustration',title||'插画',{images:[{title:title||'插画',caption:text.slice(0,140)||title||'插画',drawing}]});
   }else if(item.type==='h'&&(title||text)){
     add('h',title||text.slice(0,150),{level:Math.min(6,Math.max(1,Math.trunc(Number(item.level))||2))});
    }else if(item.type==='p'&&text){
     for(const paragraph of text.split(/\r?\n+/).filter(v=>v.trim()).slice(0,12))add('p',paragraph.trim());
   }else if(item.type==='quote'&&text)add('quote',text.slice(0,2400));
 }
 for(const a of arr(v.updates).slice(0,8)){
   if(!record(a))continue;
   const text=clean(a.text,1400);
   if(text)out.updates.push({text,match:clean(a.match,18),state:clean(a.state,20),certain:a.certain===true,reason:clean(a.reason,120)});
 }
 return answer||outline||out.blocks.length||out.updates.length||out.changes?.length?out:undefined;
}
