import {outlineReview} from './researchOutline';
import {intentText} from './requestRouting';
import {studyLens} from './requestMethods';
import type {HtmlAnnotation} from './htmlAnnotationFeedback';
import type {KnowledgeNote} from './knowledgeNotes';
import type {OutputAttachment,Snapshot} from './types';
import {scopeKey,type WorkScope,type EditionKind,type StudyLens,type WorkBlock,type WorkInfo,type WorkRemark} from './workNote';
import {hasSecret} from './chat/privacy';
import {intakeSource} from './noteTaskSource';
import {hashText} from './contentHash';

export type ProductionBrief={
  edition:EditionKind;lens?:StudyLens;format:'html'|'md';audience:string;goal:string;requirements:string;
};
export type CopyApproval={
  id:string;at:string;scope:string;revision:number;briefVersion:number;fingerprint:string;
  project?:string;marks:HtmlAnnotation[];
};
export type ArchivedCopy={
  id:string;at:string;scope:string;revision:number;title:string;format:ProductionBrief['format'];
  file:OutputAttachment;tasks:string[];approvalId:string;briefVersion:number;
};
export type WorkProduction={
  version:number;brief:ProductionBrief;scope:string;baseRevision:number;
  approval?:CopyApproval;editions?:ArchivedCopy[];
  feedback?:{approvalId:string;revision:number;at:string;marks:HtmlAnnotation[]}[];
};
export function suggestBriefing(request:string,edition:EditionKind):ProductionBrief{
  const text=intentText(request);
  const audience=text.match(/(?:给|向|面向|写给|供)(公司高层|部门领导|直属领导|技术领导|技术负责人|公司领导|高层|领导|管理层|客户|团队|同事|投资人|董事会|老板|总经理|决策者|合作伙伴|内部员工)/u)?.[1]||'';
  const goal=text.match(/(?:目的是|希望(?:大家|对方|领导)?|目标是|重点是|需要(?:领导|对方))([^，。；\n]{2,70})/u)?.[1]||
    (edition==='briefing'&&/进度|进展/u.test(text)?'说明当前进展和下一步安排':'');
  return {edition,...edition==='study'&&{lens:studyLens(request)},format:/markdown|\.md\b/iu.test(text)?'md':'html',audience,goal,requirements:''};
}
export function checkedProductionBrief(brief:ProductionBrief):ProductionBrief{
  if(!brief||!['study','management','briefing'].includes(brief.edition)||!['md','html'].includes(brief.format)||
    brief.lens!==undefined&&!['insight','benchmark','scenario','decision'].includes(brief.lens)||
    typeof brief.audience!=='string'||brief.audience.length>120||typeof brief.goal!=='string'||brief.goal.length>360||
    typeof brief.requirements!=='string'||brief.requirements.length>1400)
    throw Error('请核对材料类型、读者、目标和要求。');
  if([brief.goal,brief.audience,brief.requirements].some(hasSecret))throw Error('请先移除材料要求中可能包含的凭据。');
  return {...brief,audience:brief.audience.trim(),goal:brief.goal.trim(),requirements:brief.requirements.trim()};
}
export function productionRequirements(brief?:ProductionBrief){
  if(!brief)return '';
  return ['已确认的材料需求',brief.audience&&'读者 · '+brief.audience,brief.goal&&'目标 · '+brief.goal,
    brief.requirements&&'要求与素材 · '+brief.requirements].filter(Boolean).join('\n');
}
// An intake owns the preparation of one contribution. An existing task that
// the author merely linked keeps its own deliverable and execution contract.
export function preparationContext(snapshot:Snapshot,taskId:string,itemId?:string){
  const task=snapshot.tasks[taskId];
  if(itemId||!task?.workIntake)return '';
  const source=intakeSource(task);
  const brief=source&&snapshot.project.notebookMemory?.deliverables?.find(b=>b.noteId===source.noteId&&
    (!b.sub||b.sub===task.subprojectId)&&b.tasks.includes(taskId));
  if(!brief)return '';
  return [
    '本轮交付 · 只准备「'+task.title+'」这一项的素材，供作者合稿。',
    '请在最终回复中直接给出一段可并入正文的短文案，再单列已有依据和待核实问题。缺少事实就标待确认，分工不代表已经联系了相关人员。',
    '原话中的整份材料是背景。整稿由作者单独发起，文案确认后由 QuanDeck 排版、预览和归档'+
      (brief.format==='md'?' Markdown':' HTML')+'。本轮无需制作文件、网页或另行验版。'
  ].join('\n');
}
export function productionContext(brief?:ProductionBrief){
  if(!brief)return '';
  return [productionRequirements(brief),
    '本轮为文案协作，'+(brief.format==='html'?'HTML':'Markdown')+' 由客户端在作者确认文案后排版并保存。'].filter(Boolean).join('\n');
}
export const currentProduction=(work?:WorkInfo)=>work?.production?.scope===scopeKey(work?.owner)?work?.production:undefined;
// Keep each project's work references and local files with their original
// owner. Relinking restores the matching record, never another project's proof.
export function switchWorkBinding(work:WorkInfo,next?:WorkScope){
  const from=scopeKey(work.owner),to=scopeKey(next);
  if(from===to)return;
  const {intake,production}=work;
  const prior=work.priorBindings||[];
  const restore=prior.find(row=>row.scope===to);
  const keep=prior.filter(row=>row.scope!==to&&row.scope!==from);
  if(intake||production)keep.push({scope:from,intake,production});
  if(keep.length)work.priorBindings=keep;
  else delete work.priorBindings;
  delete work.intake;delete work.production;delete work.pending;
  if(restore?.intake)work.intake=restore.intake;
  if(restore?.production)work.production=restore.production;
  else if(!from&&to&&production&&!intake&&!restore){
    // A personal brief becomes useful immediately. A file or proof created
    // before linking stays personal and requires a fresh sign-off here.
    work.production={scope:to,brief:{...production.brief},version:production.version+1,baseRevision:production.baseRevision};
  }
}
export const copyFingerprint=(note:KnowledgeNote)=>hashText(JSON.stringify([note.revision,note.title,note.body,note.studio?.work?.edition]));
export function currentApproval(note:KnowledgeNote){
  const info=note.studio?.work,plan=currentProduction(info),approval=plan?.approval;
  if(!approval||!plan||info?.pending||approval.scope!==plan.scope||approval.briefVersion!==plan.version||
    approval.revision!==note.revision||approval.fingerprint!==copyFingerprint(note))return;
  return approval;
}
// The project owns task state. The note owns the copy and its approved versions.
// Never infer confirmation from an Agent statement or from a downloaded file.
export function productionStep(note:KnowledgeNote){
  const info=note.studio?.work,plan=currentProduction(info);
  if(!plan)return;
  if(info?.intake?.pending)return 'sync';
  if(info?.pending)return 'review';
  if(plan.brief.edition==='study'&&outlineReview(note))return 'outline';
  const accepted=currentApproval(note);
  if(accepted)return plan.editions?.some(a=>a.approvalId===accepted.id)?'archived':'preview';
  if(plan.approval?.marks.length)return 'stale';
  if(plan.brief.edition==='study'&&info?.edition?.kind!=='study')return 'prepare';
  // A progress log or an adopted subsection is not the complete deliverable.
  return info?.edition||!info?.intake&&note.revision>plan.baseRevision?'edit':'prepare';
}
export const productionLabels={outline:'核对提纲',sync:'待同步',stale:'原稿有改动',prepare:'准备材料',review:'核对建议',edit:'修改文案',preview:'成品校对',archived:'已归档'};

// A preview mark may point to a chart, a repeated phrase or several blocks.
// An in-place replacement is allowed only at an unambiguous verified location.
export function feedbackRemarks(marks:HtmlAnnotation[],blocks:WorkBlock[]):WorkRemark[]|undefined{
  const result:WorkRemark[]=[];
  for(const mark of marks){
    const range=mark.quote,comment=mark.comment.trim();
    if(!range||!comment||range.length>2000||comment.length>600)return;
    const matches=blocks.filter(b=>(b.type==='p'||b.type==='h')&&!b.code&&b.text.includes(range));
    if(matches.length!==1)return;
    const block=matches[0],start=block.text.indexOf(range),end=start+range.length;
    if(block.text.lastIndexOf(range)!==start||result.some(r=>r.quote.id===block.id&&start<r.quote.end&&end>r.quote.start))return;
    result.push({comment,quote:{range,id:block.id,start,end,before:block.text}});
  }
  return result;
}
