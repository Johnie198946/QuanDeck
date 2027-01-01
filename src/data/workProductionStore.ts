import { readProjectById } from './projectUpdates';
import {KNOWLEDGE_FILES,type KnowledgeNote} from './knowledgeNotes';
import {readKnowledge} from './knowledgeStore';
import {usedKnowledgeFiles} from './deleteKnowledgeNote';
import {saveOutputFile,removeOutputFile} from './outputFiles';
import {editStudio,studioJob} from './studioStore';
import {scopeKey} from './workNote';
import {checkedProductionBrief,copyFingerprint,currentApproval,currentProduction,productionStep,
  type ProductionBrief,type WorkProduction} from './workProduction';
import type {HtmlAnnotation} from './htmlAnnotationFeedback';
import {arrangedTasks,writingDirectory} from './projections/workWriting';
import type {WorkdeckDataSource} from './repository';

function checked(current:KnowledgeNote,shown:KnowledgeNote){
  const a=current.studio?.work,b=shown.studio?.work;
  if(!a||!b||scopeKey(a.owner)!==scopeKey(b.owner)||current.revision!==shown.revision||
    a.production?.version!==b.production?.version||a.production?.approval?.id!==b.production?.approval?.id||
    a.intake?.pending||studioJob(current.id))throw Error('文案、项目或整理进度有变化，请在最新版本上继续。');
  return a;
}
export function saveProductionBrief(note:KnowledgeNote,brief:ProductionBrief){
  const accepted=checkedProductionBrief(brief);
  return editStudio(note.id,current=>{
    const info=checked(current,note),plan=currentProduction(info);
    if(info.pending)throw Error('请先处理当前文案建议。');
    if(plan&&JSON.stringify(plan.brief)===JSON.stringify(accepted))return;
    if(plan?.approval?.marks.length)throw Error('请先处理成品上的批注。');
    info.production={version:(info.production?.version??0)+1,brief:accepted,scope:scopeKey(info.owner),
      baseRevision:plan?.baseRevision??current.revision,editions:info.production?.editions,feedback:plan?.feedback};
  });
}
export function approveCopy(note:KnowledgeNote,project?:string){
  return editStudio(note.id,current=>{
    const info=checked(current,note),plan=currentProduction(info);
    if(!plan||productionStep(current)!=='edit'||!current.body.trim()||!current.title.trim())
      throw Error('请先完成并采用文案，再确认这一版。');
    if(plan.approval?.marks.length)throw Error('上一版仍有未处理的批注，请先回到文案。');
    plan.approval={id:crypto.randomUUID(),at:new Date().toISOString(),scope:plan.scope,
      revision:current.revision,briefVersion:plan.version,project,fingerprint:copyFingerprint(current),marks:[]};
  });
}
function proofFor(plan:WorkProduction,note:KnowledgeNote){
  const proof=currentApproval(note);
  if(!proof||plan.editions?.some(e=>e.approvalId===proof.id))throw Error('该版已变更或归档，请从当前文案重新预览。');
  return proof;
}
export function updateProofMark(note:KnowledgeNote,mark:HtmlAnnotation|string){
  return editStudio(note.id,current=>{
    const plan=currentProduction(checked(current,note));
    if(!plan)throw Error('当前文案已不属于该项目。');
    const proof=proofFor(plan,current);
    if(typeof mark==='string'){proof.marks=proof.marks.filter(m=>m.id!==mark);return}
    if(proof.marks.some(m=>m.id===mark.id))return;
    if(proof.marks.length>=8||!mark.quote.trim()||mark.quote.length>2000||mark.comment.length>600)
      throw Error('每轮最多 8 处批注，单次选段限 2000 字，意见限 600 字。');
    if(mark.document.artifactId!==proof.id||!mark.document.version||
      proof.marks.some(m=>m.document.version!==mark.document.version))throw Error('成品版本有变化，请从当前版本重新批注。');
    proof.marks.push(mark);
  });
}

// A marked proof returns to copy review. Store the original positions for
// retries and history, never rewrite the document on annotation or Agent reply.
export function reopenCopy(note:KnowledgeNote){
  return editStudio(note.id,current=>{
    const plan=currentProduction(checked(current,note));
    if(!plan?.approval)throw Error('这一版已经退回文案。');
    const {id,revision,marks}=plan.approval;
    if(marks.length)(plan.feedback??=[]).push({approvalId:id,revision,marks,at:new Date().toISOString()});
    delete plan.approval;
  });
}

export async function archiveCopy(api:Pick<WorkdeckDataSource,'listProjects'>,note:KnowledgeNote,contents:string,
  created?:(file:import('./types').OutputAttachment)=>void){
  const info=note.studio?.work,plan=currentProduction(info),proof=currentApproval(note);
  if(!plan||!info||!proof||proof.marks.length||!contents.trim())throw Error('请处理批注并确认成品后归档。');
  if(plan.editions?.some(e=>e.approvalId===proof.id))return note;
  const project=info.owner?.project;
  const snapshot=project&&await readProjectById(api, project);
  if(project&&!snapshot)throw Error('所属项目已移除，请先核对归属。');
  if(snapshot&&info.owner?.sub&&!snapshot.projectPlanning?.subprojects?.some(g=>g.id===info.owner?.sub))
    throw Error('所属子项目已移除，请先核对归属。');
  const tasks=snapshot?arrangedTasks(info,note.id,writingDirectory([snapshot],[]).tasks).map(t=>t.task):[];
  const format=plan.brief.format;
  const title=note.title.replace(/[\\/:*?"<>|]/gu,'_').slice(0,96);
  const name=title+'-v'+((plan.editions?.length??0)+1)+'.'+format;
  // Allocate a distinct file per archive attempt. A failed competing writer
  // can only release its own file, never a shared content-addressed attachment.
  const file=await saveOutputFile(KNOWLEDGE_FILES,new File([contents],name,{type:format==='html'?'text/html':'text/markdown'}));
  async function release(){
    const library=await readKnowledge().catch(()=>undefined);
    if(library&&!usedKnowledgeFiles(library).has(file.id))await removeOutputFile(KNOWLEDGE_FILES,file.id).catch(()=>undefined);
  }
  try{
    const saved=await editStudio(note.id,current=>{
      const active=currentProduction(checked(current,note));
      if(!active)throw Error('项目或材料要求已更新，请重新核对。');
      if(active.editions?.some(e=>e.approvalId===proof.id))return;
      const latest=proofFor(active,current);
      if(latest.marks.length)throw Error('预览上有新批注，请先核对。');
      (active.editions??=[]).push({id:file.id,at:new Date().toISOString(),scope:active.scope,revision:current.revision,
        title:current.title,format,file,tasks,approvalId:latest.id,briefVersion:latest.briefVersion});
    });
    // Only the writer that won the archive transaction may export its copy.
    if(!saved.studio?.work?.production?.editions?.some(e=>e.id===file.id))await release();
    else created?.(file);
    return saved;
  }catch(error){
    await release();
    throw error;
  }
}
