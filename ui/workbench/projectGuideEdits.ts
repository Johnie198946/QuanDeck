import type {OutcomeGuide} from '../../src/data/outcomeGuide';
import {applyProjectOutcome,guideOwner,guideChapterKey,guideSourceHash,outcomeSourceHash,sourceEdition} from '../../src/data/projectOutcome';
import type {GuideChapterEdit,GuideCrop,KnowledgeNote} from '../../src/data/knowledgeNotes';
import {mutateKnowledge,readKnowledge} from '../../src/data/knowledgeStore';
import type { Snapshot } from '../../src/data/types';
import type {ChatNote} from '../../src/data/projectChatRecords';
import {collectedFlight} from '../../src/data/receiptFlightCollection';
import {nextDate} from '../../src/data/timeline';
import { analysisNoteId } from './projectAnalysisNotes';

export type { GuideFigure, GuideCoverSettings, GuideCrop } from '../../src/data/knowledgeNotes';
export const centerCrop:GuideCrop={x:.5,y:.5,zoom:1};
export {guideChapterKey,guideSourceHash};
export const isGuidePhoto=(url?:string):url is string=>!!url && /^data:image\/(?:webp|jpeg|png);base64,/iu.test(url);
type Project=Pick<Snapshot['project'],'id'|'name'>;


type BriefingSettings = NonNullable<KnowledgeNote['projectBriefing']>;
export function saveBriefingSettings(project:Project,previous:string|undefined,patch:Partial<Omit<BriefingSettings,'revision'>>) {
  return mutateKnowledge(library=>{
    const note=guideOwner(library,project);
    if(note.projectBriefing?.revision!==previous)throw Error('汇报设置已更新，请重新打开后再试。');
    note.projectBriefing={...note.projectBriefing,...patch,revision:crypto.randomUUID()};
  },analysisNoteId(project.id));
}

export function restoreGuideChapter(project:Project,key:string,revision:string) {
  return mutateKnowledge(library=>{
    const edits=guideOwner(library,project).projectGuideEdits;
    if(edits?.[key]?.revision!==revision)throw Error('章节已在另一窗口更新。');
    delete edits[key];
  },analysisNoteId(project.id));
}

export async function saveProjectOutcome(snapshot:Snapshot,previous:string|undefined,guide:OutcomeGuide) {
  const ownerId=analysisNoteId(snapshot.project.id);
  // Current desktop hosts persist before returning, even when a window closes.
  const latest=await readKnowledge();
  if(latest.notes.some(row=>row.id===ownerId && row.projectOutcome?.id===guide.id && row.projectOutcome.sourceKey===guide.sourceKey))return latest;
  return mutateKnowledge(library=>{applyProjectOutcome(library,snapshot,previous,guide);},ownerId);
}

export function chapterView(note:KnowledgeNote|undefined,versionId:string|undefined,chapter:{id:string;title:string;text:string}) {
  const key=guideChapterKey(versionId,chapter.id);
  const figure=note?.projectGuideFigures?.[key];
  const edit=note?.projectGuideEdits?.[key];
  const current=edit?.sourceHash===guideSourceHash(chapter) ? edit : undefined;
  return {key,figure,edit:current,revision:edit?.revision,title:current?.title??chapter.title,
    text:current?.text??chapter.text,displayFigure:current?.figure===undefined?figure:current.figure??undefined};
}

/** Home and directory show the same saved text as the chapter reader. */
export function currentOutcomeText(note?:KnowledgeNote){
  const report=note?.projectOutcome??note?.projectOutcomeDraft;
  if(!report||!note||note.archivedAt)return;
  const view=chapterView(note,undefined,{id:'organized-outcome',title:report.title,text:report.body});
  return {title:view.title,text:view.text,at:view.edit?.sourceEdition?.at??report.at};
}

/** Save a single priced itinerary in the current outcome. Match the airport's local
 * departure date against the latest plan on every CAS retry. A quote never moves
 * the user's trip dates, reserves a calendar slot or changes a ground route. */
export function collectProjectFlight(project:Project,id:string,fields:Record<string,string>,travel:boolean) {
  return mutateKnowledge(library=>{
    const note:ChatNote=guideOwner(library,project);
    if(collectedFlight(note,id))return;
    const plan=travel && note.projectTripPlan;
    const start=plan && plan.schedule?.startDate;
    const day=plan && start && plan.days.find((_,i)=>nextDate(start,i)===fields.date);
    if(plan && day){
      day.items.push({id,title:fields.title || '航班方案',body:'',images:[],flight:fields});
      plan.revision++;
    }else{
      (note.projectFlights??=[]).push({id,revision:crypto.randomUUID(),fields});
    }
  },analysisNoteId(project.id));
}

export function updateProjectFlight(project:Project,id:string,revision:string|undefined,fields?:Record<string,string>) {
  return mutateKnowledge(library=>{
    const note=guideOwner(library,project);
    const flights=note.projectFlights??[];
    const previous=flights.find(item=>item.id===id);
    if(previous?.revision!==revision)throw Error('航班已在另一窗口更新，请重新打开。');
    if(!fields){note.projectFlights=flights.filter(item=>item.id!==id);return;}
    const next={id,revision:crypto.randomUUID(),fields};
    note.projectFlights=previous ? flights.map(item=>item.id===id?next:item) : [...flights,next];
  },analysisNoteId(project.id));
}

export function saveGuideChapter(project:Project,key:string,previous:string|undefined,edit:Omit<GuideChapterEdit,'revision'|'sourceEdition'>,editionId?:string,initialTemplate?:'management'|'notebook') {
  if (!edit.title.trim()) throw Error('请填写章节标题。');
  const revision=crypto.randomUUID();
  return mutateKnowledge(library=>{
    const note=guideOwner(library,project);
    const current=note.projectOutcome??note.projectOutcomeDraft;
    if(initialTemplate){
      if(current||key!==guideChapterKey(undefined,'organized-outcome'))throw Error('这份笔记已更新，请保留修改并核对新版。');
      if(!edit.text.trim())throw Error('请填写笔记正文。');
      note.projectOutcomeDraft={id:revision,template:initialTemplate,manual:true,title:edit.title.trim(),body:edit.text,
        at:new Date().toISOString(),sources:[]};
      if(edit.figure)(note.projectGuideFigures??={})[key]=edit.figure;
      return;
    }
    if(key===guideChapterKey(undefined,'organized-outcome') && (!current || outcomeSourceHash(current)!==edit.sourceHash || (editionId&&current.id!==editionId)))
      throw Error('章节原件有更新，请保留修改，重新打开编辑。');
    const edits=note.projectGuideEdits??={};
    if (edits[key]?.revision!==previous) throw Error('这章已在其他窗口保存。请保留修改，重新打开编辑。');
    const pin=key===guideChapterKey(undefined,'organized-outcome') && current && edit.text!==current.body
      ? edits[key]?.sourceEdition??sourceEdition(current) : undefined;
    edits[key]={...edit,title:edit.title.trim(),revision,...(pin&&{sourceEdition:pin})};
  },analysisNoteId(project.id));
}

export function saveGuideCover(project:Project,previous:string|undefined,source:{albumId?:string;originalUrl?:string},crop:GuideCrop,url:string) {
  const id='local-'+crypto.randomUUID();
  return mutateKnowledge(library=>{
    const note=guideOwner(library,project);
    if (note.coverId!==previous) throw Error('封面已在其他窗口更换，请重新选择。');
    const photos=library.coverImages??={};
    photos[id]=url;
    note.coverId=id;
    note.projectGuideCover={...source,coverId:id,crop};
    if (previous?.startsWith('local-') && !library.notes.some(row=>row.coverId===previous)) delete photos[previous];
  },analysisNoteId(project.id));
}

export const coverAspect=2.4;
export function cropRect(width:number,height:number,crop:GuideCrop) {
  const w=Math.min(width,height*coverAspect)/Math.max(1,Math.min(3,crop.zoom)),h=w/coverAspect;
  return {x:(width-w)*Math.max(0,Math.min(1,crop.x)),y:(height-h)*Math.max(0,Math.min(1,crop.y)),w,h};
}

export function canvasWebp(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve,reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('无法处理这张图片。')), 'image/webp', quality);
  });
}

export function coverDataUrl(blob: Blob) {
  return new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('无法处理这张图片。'));
    reader.readAsDataURL(blob);
  });
}

export function validateGuidePhoto(file: File) {
  if (file.size>25*1024*1024 || !/^image\/(?:jpeg|png|webp|gif|avif)$/i.test(file.type)) throw Error('请选择 25 MB 以内的 JPG、PNG、WebP、GIF 或 AVIF 图片。');
}

export async function readGuidePhoto(file:File) {
  validateGuidePhoto(file);
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error('无法读取这张图片，请选择其他文件。');});
  try {
    const ratio=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
    const ctx=canvas.getContext('2d');
    if (!ctx) throw Error('无法读取图片。');
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return coverDataUrl(await canvasWebp(canvas,.81));
  } finally {bitmap.close();}
}

export function editCollectionEntry(project:Project,id:string,previous:string|undefined,memo:string,adopted:boolean){
  return mutateKnowledge(library=>{
    const note=guideOwner(library,project);
    const entries=note.collectionEdits??={};
    if(entries[id]?.revision!==previous)throw Error('这条资料已更新，请重新打开后再试。');
    entries[id]={memo,adopted,revision:crypto.randomUUID()};
  },analysisNoteId(project.id));
}
