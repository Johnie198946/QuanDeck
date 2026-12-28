import {hashText,stableContent} from './contentHash';
import {hasSecret,isLocalOnly} from './chat/privacy';
import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioRequest,StudioTurn} from './travelStudio';
import type {StudyLens,WorkSelection,WorkAnswer} from './workNote';

export type ResearchOutline={
 title:string;focus:string;
 sections:{title:string;point:string;evidence:string;visual?:string}[];
};
export type OutlineComment={section:number;text:string};
export type ResearchCommand={phase:'outline'|'revise'|'write';base?:string};
export type ResearchStep=ResearchCommand&{stamp:string;version:number;outlineStamp?:string;comments?:OutlineComment[]};
export type OutlineReview={id:string;outline:ResearchOutline;version:number;comments:OutlineComment[];lens?:StudyLens;stale:boolean};

const line=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.replace(/[\x00-\x1f]/g,' ').trim():'';
export function readResearchOutline(value:unknown):ResearchOutline|undefined{
 if(!value||typeof value!=='object')return;
 const v=value as Partial<ResearchOutline>,title=line(v.title,85),focus=line(v.focus,260);
 if(!title||!focus||!Array.isArray(v.sections)||v.sections.length<2||v.sections.length>8)return;
 const sections=v.sections.map(s=>({
   title:line(s?.title,72),point:line(s?.point,200),evidence:line(s?.evidence,160),visual:line(s?.visual,80)||undefined
 }));
 if(sections.some(s=>!s.title||!s.point||!s.evidence)||new Set(sections.map(s=>s.title)).size!==sections.length)return;
 return {title,focus,sections};
}

// The version lives with its receipt. A relink, an edited manuscript or a
// changed reference cannot silently reuse a sign-off from another context.
function materialStamp(note:KnowledgeNote){
 const s=note.studio,w=s?.work;
 return hashText(stableContent([note.id,note.revision,note.title,w?.owner,s?.membershipRevision,w?.refs,
   s?.clips,w?.production?.version,w?.production?.brief]));
}
function latestOutline(note:KnowledgeNote){
 const s=note.studio;
 if(!s?.work)return;
 const active=s.work.edition?.turn;
 for(let i=s.turns.length-1;i>=0;i--){
   const t=s.turns[i];
   if(t.id===active)return;
   if(t.stopped||t.dismissed||t.error||!t.work?.research||t.work.research.phase==='write')continue;
   if(!t.result?.work?.outline)continue;
   const owner=s.work.owner;
   if(t.work.owner!==(owner?JSON.stringify([owner.project,owner.sub||'']):''))return;
   return t;
 }
}
export function outlineReview(note:KnowledgeNote):OutlineReview|undefined{
 const turn=latestOutline(note),step=turn?.work?.research;
 const outline=readResearchOutline(turn?.result?.work?.outline);
 if(!turn||!step||!outline)return;
 return {id:turn.id,outline,lens:turn.work?.lens,version:step.version,comments:turn.work?.outlineComments??[],
   stale:step.stamp!==materialStamp(note)};
}
export function checkedComments(rows:OutlineComment[],count:number){
 if(rows.length>count+1||new Set(rows.map(r=>r.section)).size!==rows.length||
   rows.some(r=>!Number.isInteger(r.section)||r.section<0||r.section>count||
     !r.text.trim()||r.text.length>500||hasSecret(r.text)||isLocalOnly(r.text)))
   throw Error('请核对批注位置和内容，每处限 500 字，请移除凭据或仅限本机的文字。');
 return rows.map(r=>({...r,text:r.text.trim()})).sort((a,b)=>a.section-b.section);
}
export function updateOutlineComments(note:KnowledgeNote,base:string,previous:OutlineComment[],comments:OutlineComment[]){
 const turn=latestOutline(note),review=outlineReview(note);
 if(!turn?.work||note.studio?.work?.pending||!review||review.id!==base||review.stale||stableContent(previous)!==stableContent(review.comments))
   throw Error('提纲或批注已更新，请查看最新版本。');
 turn.work.outlineComments=checkedComments(comments,review.outline.sections.length);
}
export function researchStep(note:KnowledgeNote,command:ResearchCommand={phase:'outline'}):ResearchStep{
 const stamp=materialStamp(note);
 if(command.phase==='outline')return {phase:'outline',version:1,stamp};
 const review=outlineReview(note);
 if(!review||review.stale||command.base!==review.id||note.studio?.work?.pending)
   throw Error('提纲、正文或参考资料已变化，请先核对最新提纲。');
 const comments=checkedComments(review.comments,review.outline.sections.length);
 const outlineStamp=hashText(stableContent([review.id,review.outline,review.lens]));
 if(command.phase==='revise'){
   if(!comments.length)throw Error('请先在提纲上添加批注。');
   return {phase:'revise',base:review.id,version:review.version+1,stamp,outlineStamp,comments};
 }
 if(command.phase!=='write'||comments.length)throw Error('请先按批注修改提纲，核对后再生成正文。');
 return {phase:'write',base:review.id,version:review.version,stamp,outlineStamp};
}
export function researchContext(note:KnowledgeNote,step:ResearchStep){
 if(step.phase==='outline')return '当前只拟研究提纲，先列章节、论证方向、证据需求和图示设想，等作者批注。';
 const review=outlineReview(note)!;
 const original=note.studio!.turns.find(t=>t.id===review.id)!;
 const source=[];
 let room=1700;
 for(const {title,url} of original.result?.work?.links??[]){
   const size=JSON.stringify([title,url]).length+1;
   if(size>room)continue;
   source.push([title,url]);room-=size;
 }
 return [
   (step.phase==='write'?'作者已确认的研究提纲':'待修订的研究提纲')+'（第 '+review.version+' 版） '+JSON.stringify(review.outline),
   step.comments&&'作者批注（section 从 1 开始，0 为全篇） '+JSON.stringify(step.comments),
   !!source.length&&'上版参考资料，使用前重新核对并按本轮顺序编号 '+JSON.stringify(source),
 ].filter(Boolean).join('\n');
}
export function checkResearchStep(note:KnowledgeNote,selection:WorkSelection){
 if(selection.action!=='study')return;
 const step=selection.research;
 if(!step||stableContent(step)!==stableContent(researchStep(note,step))||
    step.base&&selection.lens!==outlineReview(note)?.lens)
   throw Error('提纲或分析方法已更新，请重新核对。');
}
// Headings are compared without editorial numbering. Lower-level subdivisions
// remain free for the author and the writing assistant to organise.
export const chapterLabel=(title:string)=>title.replace(/^(?:[一二三四五六七八九十百]+、|(?:第[一二三四五六七八九十百0-9]+[章节])\s*|[0-9]{1,2}(?:、\s*|\.\s+))/u,'')||title;
export function matchesResearchDraft(outline:ResearchOutline,answer?:WorkAnswer){
 const label=(s:string)=>chapterLabel(s).replace(/[\s*]/gu,'');
 let section=0,filled=false,paragraph=false;
 for(const b of answer?.blocks??[]){
   if(b.type==='h'&&(b.level||2)<=2){
     const expected=outline.sections[section];
     if(!expected||section&&!filled||label(b.text)!==label(expected.title))return false;
     section++;filled=false;
   }else if(b.type!=='h'&&b.text.trim()){
     if(b.type==='p')paragraph=true;
     if(section)filled=true;
   }
 }
 return paragraph&&filled&&section===outline.sections.length;
}
export function checkResearchRequest(note:KnowledgeNote|undefined,turn:StudioTurn|undefined,input:StudioRequest){
 if(input.interpret&&!input.work||input.work?.action!=='study'&&turn?.work?.action!=='study')return;
 if(!note||!turn?.work?.research||turn.work.action!=='study'||input.work?.action!=='study'||
    note.id!==input.noteId||turn.id!==input.requestId||turn.mode!==input.mode||
    turn.methodPlan?.stage!==(turn.work.research.phase==='write'?'draft':'outline')||
    input.work.studyPhase!==turn.work.research.phase||input.mode!=='note'||turn.question!==input.question||
    turn.stopped||turn.dismissed||turn.error||turn.result||note.revision!==input.revision)
   throw Error('研究提纲与当前请求不符，请重新打开笔记。');
 checkResearchStep(note,turn.work);
 if(!input.context?.includes(researchContext(note,turn.work.research)))throw Error('缺少本轮提纲，请重新核对。');
 if(turn.work.research.phase==='write'){
   const {outline}=outlineReview(note)!;
   return (answer:WorkAnswer)=>matchesResearchDraft(outline,answer);
 }
}
export function checkResearchAdoption(note:KnowledgeNote,turn?:StudioTurn){
 const step=turn?.work?.research;
 if(!turn?.work||turn.work.action!=='study'||turn.stopped||turn.error||turn.dismissed||!turn.result)
   throw Error('这份初稿的整理记录已变化，请重新生成。');
 if(!step)return; // Earlier manuscripts did not have an outline receipt.
 const review=outlineReview(note);
 if(step.phase!=='write'||!review||step.base!==review.id||review.stale||review.comments.length||
    step.stamp!==materialStamp(note)||step.outlineStamp!==hashText(stableContent([review.id,review.outline,review.lens]))||
    turn.work?.lens!==review.lens)
   throw Error('提纲或资料已更新，请核对最新提纲后重新生成。');
}
