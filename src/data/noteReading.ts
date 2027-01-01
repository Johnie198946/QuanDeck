import {hashText} from './contentHash';
import {readableDocument} from './documentText';
import {markdown,type Paper} from './workPaper';
import type {WorkBlock,WorkSelection,WorkInfo,WorkQuote,NoteAction,NotePoint} from './workNote';
import {scopeKey} from './workNote';

export const notePrompts:Record<NoteAction,string>={
 organize:'根据本篇正文，按主题整理成表格，区分原文、判断和待确认事项。没有依据的地方请标明。',
 questions:'这篇笔记中有哪些容易混淆、缺少依据或需要确认的地方？结合原句给出具体追问。',
};
export const noteActions:Record<NoteAction,string>={organize:'梳理本篇',questions:'找出疑问'};

const clean=(s:string)=>s.replace(/(?:attachment|file|blob|data):\S+/g,'').trim();
export const bodyLimit=8000;
export const noteQuoteLimit=3500;
const visible=(b:WorkBlock)=>b.type==='p'||b.type==='h'?!!b.text.trim():true;
export function readingBlocks(p:Paper){return p.blocks.filter(visible)}
// Keep only an identity in the saved turn. Reopening an unsaved plain-text note
// can assign new block IDs, so those must not be used as evidence of an edit.
export function readingStamp(p:Paper){
 return hashText(JSON.stringify([p.title,readingBlocks(p).map(b=>[b.type,b.text,b.level,b.cells,b.items,b.ticks,b.card,b.sources?.map(s=>s.url),b.images?.map(i=>[i.title,i.caption])])]));
}
export function readingChange(work:WorkSelection,stamp:string,info:WorkInfo){
 if(!work.reading)return;
 if(work.owner!==scopeKey(info.owner)||work.refs.length!==info.refs.length||work.refs.some((k,i)=>k!==info.refs[i].key))return '项目或引用已变化';
 if(work.reading.stamp!==stamp)return '正文已更新';
}

function blockText(b:WorkBlock){
 if(b.type==='p')return clean(b.text);
 return clean(readableDocument(markdown(b)));
}
function ends(text:string,limit:number){
 const gap='\n…\n';
 const room=limit-gap.length;
 if(room<4)return '';
 const n=Math.floor(room/2);
 return text.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')+gap+text.slice(-(room-n)).replace(/^[\uDC00-\uDFFF]/,'');
}

// Select from the whole paper before cutting it down. A long middle paragraph
// cannot displace the last line. The selected phrase is also sent separately.
export function readForTurn(paper:Paper,body:string,room:number,quote?:WorkQuote){
 const rows=readingBlocks(paper);
 const full=clean(readableDocument(body));
 const limit=Math.min(bodyLimit,Math.max(0,room));
 const partial=full.length>limit;
 const reading={total:rows.length,partial,quoteCut:!!quote&&quote.range.length>noteQuoteLimit,stamp:readingStamp(paper)};
 if(!partial)return {reading,text:full};
 const focus=quote?rows.findIndex(b=>b.id===quote.id):-1;
 const last=rows.length-1;
 const order=new Set([last,0,focus,focus>=0?focus-1:-1,focus>=0?focus+1:-1]);
 for(let i=1;i<=last/2;i++){order.add(last-i);order.add(i)}
 const parts=new Map<number,string>();
 let remaining=limit;
 for(const index of order){
   if(remaining<8)break;
   const block=rows[index];
   if(!block)continue;
   const line=blockText(block);
   if(!line)continue;
   // Reserve room for the opening when a single final paragraph is too large.
   const available=remaining-(parts.size?3:0);
   const budget=index===last&&last>0&&line.length>available*.75?Math.floor(available*.65):available;
   const value=line.length<=budget?line:block.type==='p'&&budget>=36?ends(line,budget):'';
   if(!value)continue;
   parts.set(index,value);
   remaining-=value.length+(parts.size>1?3:0);
 }
 let previous=-1,text='';
 for(const [index,value] of [...parts].sort(([a],[b])=>a-b)){
   text+=(text?index===previous+1?'\n\n':'\n…\n':'')+value;
   previous=index;
 }
 return {reading,text};
}

export function locateNotePoint(p:Paper,quote:string){
 if(!quote)return;
 let found:{id:string;number:number}|undefined;
 let number=0;
 for(const block of p.blocks){
   if(!visible(block))continue;
   number++;
   const at=block.text.indexOf(quote);
   if(at<0)continue;
   if(found||block.text.indexOf(quote,at+1)>=0)return;
   found={id:block.id,number};
 }
 return found;
}

// A model-supplied paragraph number is never a navigation target. Check both
// the actual excerpt sent and the original paper, then recheck on the live paper.
export function verifiedPoints(points:NotePoint[]|undefined,paper:Paper,excerpt:string,selected?:WorkQuote){
 const items:NotePoint[]=[];
 const seen=new Set<string>();
 for(const row of Array.isArray(points)?points.slice(0,6):[]){
   if(typeof row?.quote!=='string'||typeof row.question!=='string')continue;
   const quote=row.quote.trim(),question=row.question.trim();
   if(quote.length<2||quote.length>180||!question||question.length>300||seen.has(quote))continue;
   if(!(excerpt.includes(quote)||selected?.range.slice(0,noteQuoteLimit).includes(quote))||!locateNotePoint(paper,quote))continue;
   seen.add(quote);items.push({quote,question});
 }
 return items;
}
