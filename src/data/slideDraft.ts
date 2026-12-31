import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioTurn} from './travelStudio';
import type {SlideTarget} from './noteTaskSource';
import {sameNotebook} from './chat/handoff';
import {cleanAnswer,excludedFromContext,isLocalOnly} from './chat/privacy';
import {scopeKey} from './workNote';
import {legacyOutlinePages,type NotePage,type PageOrigin} from './notePages';
import {pageBookEdit} from './notePageStore';
import {excerptMarkdown} from './noteResultExcerpts';
import {numberedPages} from './presentationOutline';
import {allowsSlideDraft,presentationInstruction} from './requestRouting';

export function slideTarget(note:KnowledgeNote):SlideTarget{
  return {revision:note.revision,membership:note.studio?.membershipRevision??0,
    book:note.pageBook?.version??0,owner:scopeKey(note.studio?.work?.owner)};
}
export function newSlideTarget(note:KnowledgeNote,goal:string){
  if(!note.pageBook?.items.length&&presentationInstruction(goal)&&allowsSlideDraft(goal)&&!excludedFromContext(goal))
    return slideTarget(note);
}
export function currentSlideTarget(note:KnowledgeNote,target:SlideTarget){
  const current=slideTarget(note);
  return current.book===target.book&&current.owner===target.owner&&current.membership===target.membership&&current.revision===target.revision;
}
export function sameOrigin(a:PageOrigin|undefined,b:PageOrigin){
  return !!a&&('turnId' in b?'turnId' in a&&a.turnId===b.turnId:
    'receiptId' in a&&a.receiptId===b.receiptId&&a.projectId===b.projectId&&a.taskId===b.taskId);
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

export function draftOutline(note:KnowledgeNote,raw:string,from:PageOrigin,mode:'create'|'repair'|'revise'){
  if(note.archivedAt||note.specProjectId||note.studio?.kind!=='note'||!raw)return;
  const items=note.pageBook?.items??[];
  if(mode==='create'&&items.length||mode!=='create'&&!items.length)return;
  const text=excerptMarkdown(raw);
  const pages=numberedPages(outlineText(raw));
  const single=pages.length===1&&/^结论\s*[:：]/mu.test(pages[0].body)&&/^画面\s*[:：]/mu.test(pages[0].body)&&/^素材\s*[:：]/mu.test(pages[0].body);
  if(!pages.length||pages.length===1&&!single||pages.some((p,i)=>p.number!==i+1||!p.title.trim()||p.body.length>100000||
    p.title.length>180||/[\r\n]/.test(p.title))||pages.reduce((n,p)=>n+p.body.length,0)>1_000_000)return;
  const existing=mode==='repair'?legacyPositions(items,text,from):new Map(items.map(p=>[p.outlineNumber,p]));
  if(!existing||items.length>pages.length||[...existing.keys()].some(k=>!k||k>pages.length))return;
  if(mode==='repair'&&items.length===pages.length&&!pages.some((p,i)=>
    p.title!==items[i].title&&!!p.body&&!items[i].body&&items[i].version===1))return;
  const entries=pages.map(({title,body,number})=>{
    const old=existing.get(number);
    const preserve=mode==='repair'&&old&&(old.version!==1||old.hidden||old.graphics?.length);
    return {id:old?.id??crypto.randomUUID(),outlineNumber:number,
      title:preserve?old.title:title,body:preserve?old.body:body||'本页内容待补充。'};
  });
  return {kind:'outline' as const,entries,from};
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
  if(items.length){
    const prior=studio.turns.at(-2);
    if(!prior||prior.page||prior.methodPlan?.stage!=='presentation-outline'||
      items.some((p,i)=>p.outlineNumber!==i+1||p.hidden||p.graphics?.length||!sameOrigin(p.from,{turnId:prior.id})))return;
    const original=turnOutlineText(note,prior.id);
    const before=original&&numberedPages(outlineText(original));
    if(!before||before.length!==items.length||items.some((p,i)=>p.title!==before[i].title||p.body!==(before[i].body||'本页内容待补充。')))return;
  }
  const op=draftOutline(note,text,{turnId:turn.id},items.length?'revise':'create');
  if(op)note.pageBook=pageBookEdit(note,base,op,turn.result.at);
}
