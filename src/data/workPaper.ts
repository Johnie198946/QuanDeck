import {cutLine,inlineLine,insertInline} from './workInline';
import {replaceField} from './workFields';
import {chartNames,readWorkChart} from './workChart';
import {makeSelection,type KnowledgeNote} from './knowledgeNotes';
import {documentSpans,insertBlockText} from './documentText';
import {sentenceBlock,cardMarkdown,composedFields,readSentence,readableCard,type SentenceFields} from './sentenceCards';
import type {CardPart,CardDesign} from './agentCard';
import {reviseBlocks,unchangedQuote as unchanged} from './workEditions';
import {newBlock,nameOf,type WorkBlock,type Edition,type WorkInfo,type WorkPlace,type WorkOffer,type WorkQuote} from './workNote';

export type Paper={edition?:Edition;title:string;blocks:WorkBlock[];adopted:Record<string,string[]>};
export function readWorkBlock(id:string,f:SentenceFields):WorkBlock{
 const w=f.work,card=f.design,part=card?.parts[0];
 if(!w||!card||!part)return newBlock('card',readableCard(f),{card:f,id});
 const {origin,turn}=w,photo=f.media?.pictures[0],drawing=w.drawing;
 const sources=card.references.map((s,i)=>({...s,row:w.rows?.[i]||undefined}));
 const data:WorkBlock=newBlock(w.type,card.title,{id,turn,origin,provider:card.provider});
 if(w.type==='matrix'){
  if(!part.columns.length||!part.rows.length)return newBlock('card',readableCard(f),{id,card:f});
  data.cells=[part.columns,...part.rows];data.sources=sources;
  if(w.chart)data.chart=w.chart;
 }else if(w.type==='photo'||w.type==='illustration'){
  data.images=[{title:card.title,caption:part.rows[0]?.[0]??'',photo,drawing,...w.frame&&{frame:w.frame}}];
 }else if(w.type==='checklist'||w.type==='flow'){
  data.items=part.rows.map(row=>row[0]);
  if(w.type==='checklist')data.ticks=data.items.map((_,i)=>f.checks[i]==='1');
 }else data.text=part.rows[0]?.[0]||f.text;
 return data;
}
function fields(b:WorkBlock):SentenceFields{
 const {type,items=[],text,images=[],sources=[]}=b;
 if(type==='card'&&b.card)return b.card;
 if(type==='p'||type==='h'||type==='card')throw Error('这段文字还没有组成卡片。');
 const image=images[0];
 const chart=type==='matrix'?readWorkChart(b.chart):undefined;
 const label=chart?chartNames[chart.kind]:nameOf[type];
 const name=(type==='progress'||type==='quote'?label:text.trim()||label);
 const part:CardPart={kind:'paragraph',title:'',columns:[],rows:[[text]]};
 if(type==='matrix'){
  if(!b.cells||b.cells.length<2||b.cells.length>15||b.cells[0].length<2||b.cells[0].length>6||
     b.cells.some(r=>r.length!==b.cells![0].length||r.some(c=>c.length>500))||b.cells[0].some(x=>x.length>70))
    throw Error('请使用 2 至 6 列，最多 14 行数据，每格不超过 500 字，表头不超过 70 字。');
  part.kind='matrix';part.columns=b.cells[0];part.rows=b.cells.slice(1);
 }else if(type==='flow'||type==='checklist'){
  part.kind=type==='flow'?'timeline':'checklist';part.rows=items.map(t=>[t]);
 }else if(image)part.rows=[[image.caption]];
 else if(type==='quote')part.kind='quote';
 if(name.length>100||part.rows.length>14||part.rows.flat().some(v=>v.length>2400))throw Error('卡片内容过长，请分成两张卡片。');
 const summary=chart?[chart.caption,chart.unit&&'单位 · '+chart.unit,chart.source&&'来源 · '+chart.source].filter(Boolean).join('　'):'';
 const design:CardDesign={v:1,label,title:name,summary,parts:[part],
  references:sources.map(({title,url})=>({title,url})),provider:b.provider||''};
 const value=composedFields(text.slice(0,2400)||name,design,image?.photo?{pictures:[image.photo]}:undefined);
 value.work={type,...image?.frame&&{frame:image.frame},...chart&&{chart},origin:b.origin,turn:b.turn,drawing:image?.drawing,rows:sources.map(l=>l.row||0)};
 if(type==='checklist')value.checks=items.map((_,i)=>b.ticks?.[i]?'1':'0').join('');
 return value;
}
export function markdown(b:WorkBlock){
 if(b.type==='p')return b.text;
 if(b.type==='h')return (b.prefix||'#'.repeat(b.level||2)+' ')+b.text;
 const value=fields(b);
 const fence=cardMarkdown(sentenceBlock(value,b.id));
 if(!readSentence(fence.split('\n')[1]))throw Error('这张卡片还不完整或过长，请调整后再存。');
 return fence;
}
// Retain a validated, unchanged card's source verbatim. Opening a historic
// card may normalize the order of photo metadata and other defaults. Undo
// restores the same block instance, without saving a second draft in the note.
// Never use the source cache to compare offers received over the wire.
const cardSource=new WeakMap<WorkBlock,{source:string;value:string}>();
function sourceFor(b:WorkBlock){
 const saved=cardSource.get(b);
 if(saved&&JSON.stringify(b)===saved.value)return saved.source;
 return markdown(b);
}
// An inserted card is its own paragraph. Keep the original paragraph id
// with the retained text so selections in other blocks stay addressable.
export type PaperInsertion=Pick<WorkQuote,'id'|'before'|'start'|'end'>&{visible?:boolean};
export function splitParagraph(old:WorkBlock,start:number,end:number,visible=true){
 const line=visible&&formattedBlock(old)&&inlineLine(old.text);
 if(line&&end<=line.visible.length)return cutLine(line,start,end);
 return {left:old.text.slice(0,start),right:old.text.slice(end)};
}
export function insertPaperMedia(paper:Paper,at:PaperInsertion,parts:string[]){
 const blocks=paper.blocks.slice(),index=blocks.findIndex(b=>b.id===at.id);
 const old=blocks[index];
 if(!old||old.code||old.type!=='p'&&old.type!=='h'||old.text!==at.before||
    !parts.length||at.start<0||at.start>at.end||at.end>old.text.length)
   throw Error('粘贴位置已变化，请重新选择。');
 const {left,right}=splitParagraph(old,at.start,at.end,!!at.visible);
 const tail=left?newBlock('p',right):{...old,text:right,gap:undefined};
 const inserted=parts.map(text=>newBlock('p',text));
 if(left)inserted.unshift({...old,text:left});
 else inserted[0].gap=old.gap;
 blocks.splice(index,1,...inserted,tail);
 return {next:{...paper,blocks},focus:tail.id};
}
export function paperText(blocks:WorkBlock[]){
 const body=blocks.map((b,i)=>(i?b.gap||'\n\n':'')+sourceFor(b)).join('');
 if(body.length>50000)throw Error('正文已超过 5 万字，缩短后可重试。');
 return body;
}
/** Keep multi-line Markdown intact when switching between the layout toolbar
 * and block editing. Whitespace is part of the saved source. */
export function paperParagraphs(raw:string){
 const parts=raw.split(/((?:\r?\n)+)/),out:string[]=[];
 const list=/^\s*(?:[-+*]|\d+[.)])\s+/, quote=/^\s*>/;
 for(let i=0;i<parts.length;i++){
   let line=parts[i];
   const table=line.includes('|')&&/^\s*\|?\s*:?-+:?\s*\|/.test(parts[i+2]||'');
   const group=table?/\|/:list.test(line)?list:quote.test(line)?quote:undefined;
   if(group)while(/^\r?\n$/.test(parts[i+1])&&group.test(parts[i+2]||'')){
     line+=parts[i+1]+parts[i+2];i+=2;
   }
   out.push(line);
 }
 return out;
}
export function formattedBlock(b:WorkBlock){
 // The plain editor would expose literal Markdown escapes and turn a saved
 // web address back into inert text when the work note is reopened.
 if(b.type==='p'&&/(?:https?:\/\/[^\s<>]+|\\[\\*~[\]<>|_&#+=.)-])/i.test(b.text))return true;
 return (b.type==='p'||b.type==='h')&&(b.code||/(?:\*\*|__|~~|==[^=\n]+==|[`]|\*[^*\n]+\*|(?:^|\s)_[^_\n]+_|\[[^\n\]]*\]\(|^\s*(?:>|[-+*]\s|\d+[.)]\s|---+\s*$)|\|.*\n.*\|)/m.test(b.text));
}
export function blockLine(blocks:WorkBlock[],at:number){
 let n=0;
 for(let i=0;i<at;i++){
   n+=(sourceFor(blocks[i])+(blocks[i+1]?.gap||'\n\n')).split('\n').length-1;
 }
 return n;
}
// Inverse of blockLine, using zero-based source lines even for multi-line blocks.
export function blockAtLine(blocks:WorkBlock[],line:number){
 let start=0;
 for(const [i,block] of blocks.entries()){
   if(start>line)return;
   const end=start+sourceFor(block).split('\n').length-1;
   if(end>=line)return block;
   const next=blocks[i+1];
   start=end+(next?.gap||'\n\n').split('\n').length-1;
 }
}
// Resolve this particular block, even when another paragraph says the same thing.
export function workQuoteSelection(blocks:WorkBlock[],quote:WorkQuote,body=paperText(blocks)){
 const i=blocks.findIndex(block=>block.id===quote.id);
 const block=blocks[i];
 if(!block||!['h','p'].includes(block.type)||block.text!==quote.before||
    quote.start<0||quote.end>block.text.length||!quote.range||block.text.slice(quote.start,quote.end)!==quote.range)return;
 const line=blockLine(blocks,i),text=markdown(block);
 const offset=body.split('\n',line).reduce((n,row)=>n+row.length+1,0);
 if(!body.startsWith(text,offset))return;
 const start=offset+text.length-block.text.length+quote.start;
 return makeSelection(body,start,start+quote.range.length);
}
export function readPaper(note:KnowledgeNote):Paper{
 const {body}=note,info=note.studio?.work;
 const ids=info&&info.bodyRevision===note.revision?info.ids:undefined;
 return {title:note.title,edition:info?.edition,blocks:readBlocks(body,note,ids),adopted:info?.adopted||{}};
}
function readBlocks(body:string,note?:KnowledgeNote,ids?:string[]){
 const blocks:WorkBlock[]=[];
 let gap='';
 const unique=new Set<string>();
 const append=(b:WorkBlock)=>{
   const stored=ids?.[blocks.length];
   if(b.turn&&b.sources?.length){
     // Rehydrate the citation from this turn, without duplicating its description in Markdown.
     const links=note?.studio?.turns.find(t=>t.id===b.turn)?.result?.work?.links;
     if(links)b.sources=b.sources.map(s=>({...links.find(l=>l.url===s.url),...s}));
   }
   if(!b.card&&!b.turn&&stored&&/^[\w-]{1,128}$/.test(stored))b.id=stored;
   if(unique.has(b.id)||!/^[\w-]{1,128}$/.test(b.id))b.id=crypto.randomUUID();
   unique.add(b.id);blocks.push({...b,gap:gap||undefined});gap='';
 };
 for(const span of documentSpans(body)){
   const raw=body.slice(span.start,span.end);
   if(span.card){
     append(readWorkBlock(span.card.id,span.card.fields));
     const block=blocks.at(-1)!;
     if(block.id===span.card.id)cardSource.set(block,{source:raw,value:JSON.stringify(block)});
   }
   else if(span.code)append(newBlock('p',raw,{code:true}));
   else for(const line of paperParagraphs(raw)){
     if(!line)continue;
     if(/^[\r\n]+$/.test(line)){gap+=line;continue}
     if(!blocks.length&&gap){const keep=gap;gap='';append(newBlock('p',''));gap=keep}
     const m=line.match(/^(#{1,6})([ \t]+)(.*)$/);
     append(m?newBlock('h',m[3],{level:m[1].length,prefix:m[1]+m[2]}):newBlock('p',line));
   }
 }
 if(gap||!blocks.length)append(newBlock('p',''));
 return blocks;
}
export function stampPaper(info:WorkInfo,p:Paper,revision:number){
 info.ids=p.blocks.map(b=>b.id);
 info.bodyRevision=revision;
 info.adopted=p.adopted;info.edition=p.edition;
}
export function markAt(p:Paper,id?:string,section=false):WorkPlace{
 const {blocks}=p;
 const i=blocks.findIndex(x=>x.id===id);
 if(i<0)return {after:'',label:'文末'};
 let end=i;
 if(section)while(blocks[end+1]&&(blocks[end+1].type!=='h'||(blocks[end+1].level||2)>(blocks[i].level||2)))end++;
 const head=blocks.slice(0,i+1).reverse().find(b=>b.type==='h');
 return {after:blocks[end].id,label:section?(blocks[i].text||'未命名小节'):(head?.text||'正文')+' · 当前段后'};
}
const hints:Partial<Record<WorkBlock['type'],RegExp>>={
 matrix:/竞品|对标|比较|市场分析|竞争分析|行业参考|同行做法|参考方案|参考案例|竞对分析/,photo:/现场|活动形式|体验|配图/,illustration:/现场|体验|配图/,flow:/流程|路径|环节|议程/,progress:/进展|进度|跟进|最新动态/,checklist:/准备|待办|下一步|跟进/,quote:/背景|借鉴|启发|复盘/
};
export function recommend(p:Paper,b:WorkBlock,request:string,cursor?:string,q?:WorkQuote,section?:string){
 const headings=p.blocks.filter(x=>x.type==='h'&&x.text.trim());
 if(/文末|最后面|文章末尾/.test(request))return markAt(p);
 const named=headings.find(x=>request.includes(x.text.trim())&&/下方|放入|插入|加在|放在|写到|一节|这一段|写入/.test(request));
 if(named)return markAt(p,named.id,true);
 if(q)return markAt(p,q.id);
 if(/光标|当前段|这一段/.test(request))return markAt(p,cursor);
 const target=headings.find(x=>x.text.trim()===section)||headings.find(x=>hints[b.type]?.test(x.text));
 return target?markAt(p,target.id,true):markAt(p,cursor);
}

// For field-level previews the block snapshot is only an identity check.
// Rebuild from the current typed block so an answer cannot replace its metadata.
export function fieldReplacement(p:Paper,o:WorkOffer){
 const {field,existing,after}=o.to;
 if(!field||!existing||existing.id!==after||o.to.replace||o.edition||o.changes||o.additional?.length||o.parts||o.sync||o.alsoBody===false)return;
 const current=p.blocks.find(b=>b.id===after);
 if(!current||current.type!==existing.type||markdown(current)!==markdown(existing))return;
 return replaceField(current,field);
}
export function adopt(p:Paper,o:WorkOffer):Paper{
 if(Object.prototype.hasOwnProperty.call(p.adopted,o.id))throw Error('这份内容已经写入，可以在正文里继续修改。');
 if(o.to.field){
   const next=fieldReplacement(p,o);
   if(!next)throw Error('原表或卡片已经改动，请按最新正文重新生成建议。');
   const blocks=p.blocks.map(b=>b.id===next.id?next:b);
   paperText(blocks);
   return {...p,blocks,adopted:{...p.adopted,[o.id]:[next.id]}};
 }
 if(o.changes){
   const {blocks,ids}=reviseBlocks(p.blocks,o.changes);
   paperText(blocks);
   return {...p,blocks,adopted:{...p.adopted,[o.id]:ids}};
 }
 if(o.edition){
   const {title,turn,kind,lens}=o.edition;
   if(!title.trim())throw Error('请补充标题。');
   const blocks=[o.data,...o.additional||[]].map(b=>({...b,turn}));
   if(!blocks.some(b=>b.type==='p'&&b.text.trim()))throw Error('初稿需要保留正文。');
   paperText(blocks);
   return {title,blocks,edition:{kind,turn,lens},adopted:{...p.adopted,[o.id]:blocks.map(b=>b.id)}};
 }
 const blocks=p.blocks.slice();
 if(o.fromBody&&(!unchanged(o.fromBody,blocks)||o.alsoBody!==false))throw Error('原句已更改，请重新选择要同步的进展。');
 const ids:string[]=[];
 if(o.alsoBody!==false){
   const {after,existing,replace}=o.to;
   const i=after?blocks.findIndex(x=>x.id===after):blocks.length-1;
   if(after&&i<0)throw Error('原位置已变化，请重新选择写入位置。');
   if(existing){
     if(blocks[i]?.id!==existing.id||markdown(blocks[i])!==markdown(existing))throw Error('原表已经改动。请重新生成建议，或选择其他位置另插一张。');
     blocks[i]={...o.data,id:existing.id,gap:existing.gap,turn:o.id};ids.push(existing.id);
   }else if(replace){
     if(blocks[i]?.id!==replace.id||blocks[i].code||!['h','p'].includes(blocks[i].type)||
       o.data.type!=='p'||!o.data.text.trim()||!unchanged(replace,blocks))throw Error('选段已经改动，请重新选择。');
     blocks[i]={...blocks[i],text:replace.before.slice(0,replace.start)+o.data.text+replace.before.slice(replace.end)};
     ids.push(replace.id);
   }else{
     const additions=[o.data,...o.additional||[]].map(b=>({...b,turn:o.id}));
     const image=o.data.images;
     if(image?.length&&o.data.gallery?.length===0)throw Error('请先选择要插入的图片。');
     const add=image?.length&&!o.additional?.length?(o.data.gallery?.length?[...new Set(o.data.gallery)]:[0]).map((k,j)=>{
       if(!image[k])throw Error('配图已更新，请重新选择。');
       return {...additions[0],id:j?crypto.randomUUID():o.data.id,text:image[k].title,gallery:undefined,images:[image[k]]};
     }):additions;
     for(const a of add){
       if(blocks.some(b=>b.id===a.id))a.id=crypto.randomUUID();
       ids.push(a.id);
     }
     // The blank editor has one caret host. A first progress entry occupies
     // that space, without prepending a phantom empty paragraph.
     if(o.data.type==='progress'&&blocks.length===1&&blocks[0].type==='p'&&!blocks[0].text)blocks.splice(0,1,...add);
     else blocks.splice(i+1,0,...add);
   }
 }else if(o.fromBody)ids.push(o.fromBody.id);
 paperText(blocks);
 return {...p,blocks,adopted:{...p.adopted,[o.id]:ids}};
}

// Import only the new fragment. Re-parsing the whole page would give existing
// paragraphs new IDs and detach their comments, citations and follow-ups.
function importedBlocks(text:string){
 if(!text.trim())throw Error('没有可以写入的文字。');
 const spans=documentSpans(text);
 if(spans.some(span=>span.card||span.unclosed)||/^ {0,3}(?:\x60{3,}|~{3,})quandeck\b/im.test(text))
   throw Error('请在代码块闭合后粘贴，笔记组件请用「插入」。');
 return readBlocks(text);
}
export function appendPaperText(paper:Paper,text:string){
 const body=paperText(paper.blocks);
 const after=insertBlockText(body,{start:body.length,end:body.length},text.trim()).body.trimEnd();
 const added=importedBlocks(text.trim());
 const blocks=paper.blocks.slice();
 const blank=blocks.at(-1);
 if(blank?.type==='p'&&!blank.text)blocks.pop();
 const gap=after.slice(paperText(blocks).length,after.length-text.trim().length);
 added[0].gap=gap||undefined;
 const next={...paper,blocks:blocks.concat(added)};
 if(paperText(next.blocks)!==after)throw Error('请先保存正文，再重新选段。');
 return {next,focus:added[0].id};
}

export function pastePaperText(paper:Paper,at:PaperInsertion,value:string,standalone:boolean){
 const index=paper.blocks.findIndex(b=>b.id===at.id);
 const old=paper.blocks[index],blocks=paper.blocks.slice();
 if(!old||old.text!==at.before||old.code||old.type!=='p'&&old.type!=='h'||at.start<0||at.start>at.end)
   throw Error('粘贴位置已变化，请重新选择。');
 const line=formattedBlock(old)?inlineLine(old.text):undefined;
 if(at.end>(line?.visible.length??old.text.length))throw Error('请重新选择粘贴位置。');
 let focus:string,caret:number|undefined,tail:string|undefined;
 if(!standalone&&!value.includes('\n')){
   const text=line?insertInline(line,value,at.start,at.end):old.text.slice(0,at.start)+value+old.text.slice(at.end);
   blocks[index]={...old,text};
   focus=old.id;
   caret=at.start+(inlineLine(value)?.visible.length??value.length);
 }else{
   const {left,right}=splitParagraph(old,at.start,at.end,true);
   const added=importedBlocks(value.replace(/^\n+|\n+$/g,''));
   const first=added[0],last=added.at(-1)!;
   if(left)added.unshift({...old,text:left});
   else{
     first.gap=old.gap;
     if(!right)first.id=old.id;
   }
   if(right){
     const rest=left?newBlock('p',right):{...old,text:right,gap:undefined};
     added.push(rest);
     tail=rest.id;
   }
   focus=last.id;
   blocks.splice(index,1,...added);
 }
 paperText(blocks);
 return {next:{...paper,blocks},focus,caret,tail};
}
