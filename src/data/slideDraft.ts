import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioTurn} from './travelStudio';
import type {SlideTarget} from './noteTaskSource';
import {sameNotebook} from './chat/handoff';
import {cleanAnswer,excludedFromContext,isLocalOnly} from './chat/privacy';
import {scopeKey} from './workNote';
import {legacyOutlinePages,type NotePage,type PageOrigin} from './notePages';
import {canRevise,planOutline,sameOrigin,outlineOwner} from './outlineRevision';
export {sameOrigin} from './outlineRevision';
import {pageBookEdit} from './notePageStore';
import {excerptMarkdown} from './noteResultExcerpts';
import {numberedPages} from './presentationOutline';
import {allowsSlideDraft,presentationInstruction} from './requestRouting';

export function slideTarget(note:KnowledgeNote):SlideTarget{
  return {revision:note.revision,membership:note.studio?.membershipRevision??0,
    book:note.pageBook?.version??0,owner:scopeKey(note.studio?.work?.owner)};
}
// A page-specific suggestion, review or comparison must not shrink the book.
// Partial answers are still available for selection in their original reply.
function fullRevision(goal:string){
  return !/(?:只|仅|单独)(?:要|需|用|修改|替换|重写|调整|改|做|写|看|更新|给|优化|出|动|\s){0,6}(?:第\s*[零一二两三四五六七八九十百\d]+|[Pp]\d|封面|封底|目录页|结束页|结尾页|这一?页|本页)|(?:先别|不要|不许|请勿|不用|不必|不)(?:自动|直接|再|\s)*(?:覆盖|替换|改动|更改)(?:现有|原有|原来|当前|上|旧|这|的|\s)*(?:稿|版本?|页|大纲|笔记)|(?:仅|只)(?:需|要|用|帮我|\s)*(?:审阅|点评|评价|检查|评审|比较|对比)/u.test(goal);
}

export function newSlideTarget(note:KnowledgeNote,goal:string){
  if(canRevise(note.pageBook)&&presentationInstruction(goal)&&allowsSlideDraft(goal)&&fullRevision(goal)&&!excludedFromContext(goal))
    return slideTarget(note);
}
export function currentSlideTarget(note:KnowledgeNote,target:SlideTarget){
  const current=slideTarget(note);
  return current.book===target.book&&current.owner===target.owner&&current.membership===target.membership&&current.revision===target.revision;
}
export function turnOutlineText(note:KnowledgeNote,id:string){
  const t=note.studio?.turns.find(row=>row.id===id);
  if(!t?.result||!note.studio||t.stopped||t.dismissed||t.error||t.direct||t.memoryOmitted||
    t.temporarySource||t.result.stats?.some(row=>row.interrupted)||
    t.feedback==='down'||t.result.clarification||t.result.requestId!==id||t.result.noteId!==note.id||
    !sameNotebook(note.studio,t)||excludedFromContext(t.question))return;
  return t.result.work?.answer||t.result.shape.answer;
}

// Keep the original reply unchanged. In the draft, collapse spacing inside
// credential-management nouns before applying the normal disclosure filter.
// A credential value or local-only line never becomes editable slide copy.
function outlineText(raw:string){
  if(raw.split(/[\r\n]| · /u).some(isLocalOnly))return '';
  return cleanAnswer(excerptMarkdown(raw).replace(/\b(API[ -]?key)\s+(?=管理[与和及、])/giu,'$1'));
}

// Reconstruct the former import only from its recorded source. A hand-made
// subset, a reordered series, or an unverified heading must not be "fixed".
function legacyPositions(items:NotePage[],text:string,from:PageOrigin){
  if(!items.length||items.some(p=>p.outlineNumber||p.slide||!sameOrigin(p.from,from)))return;
  const numbers:number[]=[];
  const prior=legacyOutlinePages(text,numbers);
  if(items.length!==prior.length||numbers.length!==items.length||
    numbers.some((n,i)=>!(n>0)||i>0&&numbers[i-1]>=n))return;
  const matches=items.map((p,i)=>prior[i].title.trim()===p.title&&prior[i].body===p.body);
  if(!matches.some(Boolean)||matches.some((match,i)=>!match&&items[i].version===1))return;
  return new Map(items.map((p,i)=>[numbers[i],p]));
}

export function draftOutline(note:KnowledgeNote,raw:string,from:PageOrigin,mode:'create'|'repair'|'revise',goal?:string){
  if(note.archivedAt||note.specProjectId||note.studio?.kind!=='note'||!raw)return;
  const items=note.pageBook?.items??[];
  if(mode==='create'&&items.length||mode!=='create'&&!items.length)return;
  const text=excerptMarkdown(raw);
  const pages=numberedPages(outlineText(raw));
  const single=pages.length===1&&/^结论\s*[:：]/mu.test(pages[0].body)&&/^画面\s*[:：]/mu.test(pages[0].body)&&/^素材\s*[:：]/mu.test(pages[0].body);
  if(!pages.length||pages.length===1&&!single||pages.some((p,i)=>p.number!==i+1||!p.title.trim()||p.body.length>100000||
    p.title.length>180||/[\r\n]/.test(p.title))||pages.reduce((n,p)=>n+p.body.length,0)>1_000_000)return;
  if(mode==='revise'&&goal!==undefined){
    if(!fullRevision(goal))return;
    if(single&&items.filter(p=>!p.hidden).length>1&&!/(?:合并|压缩|缩减|精简|收敛|整合|浓缩|改|做|整理)(?:为|到|成|至|一份|一张|\s){0,4}[一1]\s*(?:张|页)/u.test(goal))return;
  }
  if(mode!=='repair'){
    if(mode==='revise'&&(!canRevise(note.pageBook)||sameOrigin(outlineOwner(note.pageBook),from)))return;
    return planOutline(note,pages.map(p=>({title:p.title,body:p.body||'本页内容待补充。'})),from);
  }
  const existing=legacyPositions(items,text,from);
  if(!existing||items.length>pages.length||[...existing.keys()].some(k=>!k||k>pages.length))return;
  if(items.length===pages.length&&!pages.some((p,i)=>
    p.title!==items[i].title&&!!p.body&&!items[i].body&&items[i].version===1))return;
  const entries=pages.map(({title,body,number})=>{
    const old=existing.get(number);
    const preserve=old&&(old.version!==1||old.hidden||old.graphics?.length);
    return {id:old?.id??crypto.randomUUID(),outlineNumber:number,
      title:preserve?old.title:title,body:preserve?old.body:body||'本页内容待补充。'};
  });
  return {kind:'outline' as const,entries,from,version:note.pageBook!.version,repair:true};
}

// Only a completely identified one-page revision can use the one-click
// action. Partial suggestions always go through the existing excerpt picker.
export function proposedPage(note:KnowledgeNote,turn:StudioTurn){
  const ref=turn.page;
  if(!ref||!turn.result||!allowsSlideDraft(turn.question)||!note.pageBook?.items.some(p=>!p.hidden&&(p.slide||p.outlineNumber)))return;
  const current=note.pageBook.items.filter(p=>!p.hidden)[ref.number-1];
  if(!current||current.id!==ref.id||current.version!==ref.version)return;
  const text=turnOutlineText(note,turn.id);
  if(!text)return;
  const pages=numberedPages(outlineText(text));
  if(pages.length!==1||pages[0].number!==ref.number)return;
  const {title,body}=pages[0];
  if(!/^结论\s*[:：]/mu.test(body)||!/^画面\s*[:：]/mu.test(body)||!/^素材\s*[:：]/mu.test(body)||
    title===current.title&&body===current.body)return;
  return {title,body};
}

// Called in the existing reply transaction, even if the author has navigated
// away. A reply can never overwrite an edit made while the Agent was working.
export function applySlideAnswer(note:KnowledgeNote,base:KnowledgeNote,turn:StudioTurn){
  const studio=note.studio;
  if(studio?.kind!=='note'||studio.turns.at(-1)!==turn||turn.page||!turn.result||
      turn.methodPlan?.stage!=='presentation-outline'||!allowsSlideDraft(turn.question)||
      turn.result.revision!==base.revision||!currentSlideTarget(note,slideTarget(base)))return;
  const text=turnOutlineText(note,turn.id);
  if(!text)return;
  const items=note.pageBook?.items??[];
  const prior=outlineOwner(note.pageBook);
  if(prior&&'turnId' in prior&&!turnOutlineText(note,prior.turnId))return;
  const op=draftOutline(note,text,{turnId:turn.id},items.length?'revise':'create',turn.question);
  if(op)note.pageBook=pageBookEdit(note,base,op,turn.result.at);
}
