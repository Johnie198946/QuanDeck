import {checkResearchAdoption} from './researchOutline';
import {createStudio,editStudio} from './studioStore';
import type {Studio} from './travelStudio';
import type {OutputAttachment} from './types';
import {checkOccurrence,recordProgress} from './progressCommands';
import {readKnowledge} from './knowledgeStore';
import type {ProgressSlot} from './projections/progressTargets';
import {updateNote,type KnowledgeNote} from './knowledgeNotes';
import {newBlock,scopeKey,type WorkInfo,type WorkOffer,type WorkQuote,type WorkScope,type WorkUpdate} from './workNote';
import {adopt,readPaper,paperText,stampPaper,type Paper} from './workPaper';
import {combineUpdates,writingDirectory,type WorkTarget} from './projections/workWriting';
import type {WorkdeckDataSource} from './repository';

type Source=Pick<WorkdeckDataSource,'listProjects'|'addTaskInput'|'addPlanProgress'|'collaborate'>;
export type AppointmentTarget={task?:WorkTarget;slot:ProgressSlot};
export type ProgressEntry={text:string;targets:WorkTarget[];appointments?:AppointmentTarget[];alsoBody?:boolean};

/** A direct append has one destination and no new document. Multiple
 * destinations use the existing durable note and its delivery log. */
export async function appendSelectedProgress(api:Source,entry:ProgressEntry,id:string,noteId?:string){
 const {text,targets,appointments=[]}=entry;
 if(entry.alsoBody!==false||targets.length+appointments.length!==1)throw Error('请核对进展的写入位置。');
 const origin=noteId?{kind:'note' as const,noteId}:{kind:'home' as const};
 const slot=appointments[0]?.slot;
 if(slot){
   await recordProgress(api,{id,text,origin,slot,requireOpen:true});
   return {title:slot.title,slot};
 }
 const t=targets[0];
 await recordProgress(api,{id,text,origin,projectId:t.owner.project,taskId:t.task,version:t.version});
 return {title:t.title};
}

/** A manual entry has no Agent turn. Preserve the chosen identities, their
 * versions and the author's exact paragraph through the existing delivery log. */
export function manualProgress({text,targets,appointments=[],alsoBody=true}:ProgressEntry,owner?:WorkScope,quote?:WorkQuote):WorkOffer{
 text=text.trim();
 if(!text||text.length>2000)throw Error('进展限 1 到 2000 字。');
 if(quote&&quote.range.trim()!==text)throw Error('原句已变化，请重新选择。');
 const parts:WorkUpdate[]=[...targets.map(t=>({text,task:t.key,version:t.version,selected:true,key:crypto.randomUUID()})),
   ...appointments.map(({task,slot})=>({text,task:task?.key??'',schedule:slot,version:task?.version,selected:true,key:crypto.randomUUID()}))];
 if((quote||!alsoBody)&&!parts.length)throw Error('请选择要同步的任务或具体日程。');
 return {id:crypto.randomUUID(),data:newBlock('progress',text),owner:scopeKey(owner),matched:text,
   to:{label:'文末',after:''},parts,sync:!!parts.length,alsoBody:!quote&&alsoBody,fromBody:quote};
}

/** Persist the source and all selected targets together before the first project
 * write. A restart or partial failure resumes from this note, never a new one. */
export async function captureProgress(api:Source,blank:KnowledgeNote,entry:ProgressEntry,title:string,
 membership:Pick<WorkInfo,'owner'|'refs'>,clips:Studio['clips']){
 const offer=manualProgress(entry,membership.owner);
 const updates=syncItems(offer,scopeKey(membership.owner));
 const info:WorkInfo={owner:membership.owner,refs:membership.refs};
 if(updates.length){
   await checkDelivery(api,updates,blank.id);
   info.deliveries={[offer.id]:{updates}};
   info.adopted={[offer.id]:[offer.data.id]};
 }
 const single=updates.length===1?(updates[0].schedule?.title||entry.targets[0]?.title):undefined;
 const progressTitle=title|| (single?single.slice(0,52)+' · 进展':
   new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric'}).format(new Date(blank.createdAt))+'工作进展');
 const note=await createStudio(blank,offer.data.text,false,{progressTitle,block:{...offer.data,turn:offer.id}},undefined,clips,undefined,info);
 return {note,delivery:updates.length?offer.id:undefined};
}
export const syncItems=(o:WorkOffer,owner:string)=>{
 if(o.data.type!=='progress'||!o.sync)return [];
 if(owner!==o.owner||o.matched!==o.data.text)throw Error('进展或项目已经更改。请重新识别再同步。');
 const list=(o.parts||[]).filter(x=>x.selected);
 if(!list.length||list.some(x=>(!x.task&&!x.schedule)||!x.text.trim()||x.text.trim().length>2000||!o.data.text.includes(x.text)))throw Error('请核对进展内容，并选择任务或具体日程。');
 return combineUpdates(list,o.data.text);
};
const point=(t:WorkTarget,x:WorkUpdate)=>t.progress.find(p=>p.id==='task-progress:'+t.task+':'+x.key);
const intent=(x:WorkUpdate,noteId:string)=>({id:x.key,text:x.text,origin:{kind:'note' as const,noteId},version:x.version});
async function inspect(api:Source,updates:WorkUpdate[],noteId:string){
 const [projects,library]=await Promise.all([api.listProjects(),updates.some(x=>x.schedule)?readKnowledge():undefined]);
 const tasks=writingDirectory(projects,[]).tasks;
 return updates.map(x=>{
   const target=tasks.find(t=>t.key===x.task);
   if(x.schedule){
     const {current,prior}=checkOccurrence(projects,library!.notes,x.schedule,{slot:x.schedule,...intent(x,noteId)});
     if(current.task!==x.task||x.state||current.entry.splitStatus||x.task&&!target)throw Error('日程关联已变化，请重新选择。');
     if(!prior&&target&&target.version!==x.version)throw Error('关联任务已有更新，请核对后再确认。');
     return {x,slot:x.schedule,prior};
   }
   if(!target)throw Error('任务已移动或归档，请重新选择。');
   const prior=point(target,x);
   if(prior&&(prior.text!==x.text.trim()||prior.noteId!==noteId))throw Error('任务已记录其他内容，请核对进展。');
   if(!prior&&target.version!==x.version)throw Error('「'+target.title+'」已有更新，请重新选择后再确认。');
   if(x.state&&(!target.personal||!['running','done'].includes(x.state)||(!prior&&target.done)))throw Error('请在任务中核对状态，或仅记录进展。');
   return {x,target,prior};
 });
}
export async function checkDelivery(api:Source,updates:WorkUpdate[],noteId:string){
 if(updates.length)await inspect(api,updates,noteId);
}
export const changeWork=(id:string,mutate:(w:WorkInfo)=>void)=>editStudio(id,(_,s)=>{
 if(!s.work)throw Error('这篇笔记已切换模式，请重新打开。');
 mutate(s.work);
});
export function saveWriting(note:KnowledgeNote,p:Paper,visit:string,offer?:WorkOffer,files?:OutputAttachment[],verify?:(current:KnowledgeNote)=>void){
 const body=paperText(p.blocks);
 return editStudio(note.id,(current,s)=>{
   if(s.kind!==note.studio?.kind||s.kind==='travel'&&(offer?.to.field||offer?.to.original))
     throw Error('笔记类型已变化，请重新打开。旅行行程未修改。');
   if(current.revision!==note.revision||!s.work)throw Error('另一处已经修改了正文。本页保留了你的草稿，请复制后再重新打开。');
   verify?.(current);
   const info=s.work;
   if(offer){
     const field=offer.to.field;
     const source=offer.to.replace&&offer.to.original;
     if(source&&(source.noteId!==current.id||source.revision!==current.revision||offer.owner!==scopeKey(info.owner)))
       throw Error('选段或所属项目已变化，请重新选择原文。');
     if(field||source){
       if(field&&(field.noteId!==current.id||field.revision!==current.revision||offer.owner!==scopeKey(info.owner)))
         throw Error('笔记、正文或所属项目已变化，请按最新正文重新生成建议。');
       const expected=adopt(readPaper(current),offer);
       if(expected.title!==p.title||paperText(expected.blocks)!==body)throw Error('原位置已经变化，未写入这次改动。');
     }
     if((offer.edition||offer.changes)&&offer.owner!==scopeKey(info.owner))throw Error('所属项目已经改变。请在当前项目中重新发起。');
     if(offer.edition){
       if(offer.edition.kind==='study')checkResearchAdoption(current,s.turns.find(t=>t.id===offer.id));
       if(offer.edition.revision!==current.revision)throw Error('起草后你又修改过正文。请基于最新版本重新起草，或从预览中复制需要的内容。');
       if(!current.history.some(h=>h.revision===current.revision))current.history.push({revision:current.revision,title:current.title,body:current.body,at:current.updatedAt});
     }
     if(Object.prototype.hasOwnProperty.call(info.adopted||{},offer.id))throw Error('这条建议已经写入。');
     const updates=syncItems(offer,scopeKey(info.owner));
     if(!updates.length&&offer.alsoBody===false)throw Error('请选择写入正文或同步任务。');
     if(updates.length)(info.deliveries??={})[offer.id]={updates,...(offer.fromBody&&{quote:offer.fromBody})};
     const t=s.turns.find(t=>t.id===offer.id);
     if(t?.work)t.work.offer=offer;
     if(info.pending===offer.id)delete info.pending;
   }
   const attachments=files?.length?[...current.attachments,...files.map(file=>({...file,inline:true}))]:undefined;
   Object.assign(current,updateNote(current,{title:p.title,body,editVisit:visit,attachments},new Date().toISOString()));
   stampPaper(info,p,current.revision);
   s.manual=true;
 });
}

// The durable intent and the note share a revision. If the app closes before the
// second write, resuming uses the SAME progress IDs and state command IDs.
export async function deliverWriting(api:Source,noteId:string,id:string){
 const current=await changeWork(noteId,w=>{
   if(!w.deliveries?.[id]||w.deliveries[id].cancelled)throw Error('这次同步已取消。');
 });
 const delivery=current.studio!.work!.deliveries![id];
 if(delivery.done)return current;
 const ready=await inspect(api,delivery.updates,noteId);
 for(const {x,target:t,slot,prior} of ready){
   if(slot){
     if(!prior)await recordProgress(api,{...intent(x,noteId),slot});
     continue;
   }
   const p=t.owner.project;
   if(!prior)await recordProgress(api,{...intent(x,noteId),projectId:p,taskId:t.task});
   if(x.state){
     const r=await api.collaborate({type:'set_task_state',taskId:t.task,projectId:p,expectedVersion:x.version,
       idempotencyKey:x.key+'-status',payload:{status:x.state}});
     if(!r.ok)throw Error('已记录进展，状态未更新。'+(r.message||'请在任务里核对。'));
   }
 }
 return changeWork(noteId,w=>{const entry=w.deliveries?.[id];if(entry)entry.done=true});
}
export async function withdrawWriting(api:Source,note:KnowledgeNote,id:string){
 const d=note.studio?.work?.deliveries?.[id];
 if(!d||d.cancelled||!d.done||d.updates.length!==1||d.updates[0].state)throw Error('请在项目任务中核对这次同步。');
 const x=d.updates[0],t=writingDirectory(await api.listProjects(),[]).tasks.find(t=>t.key===x.task);
 if(x.schedule)await recordProgress(api,{...intent(x,note.id),slot:x.schedule,withdraw:true});
 else{
   if(!t||t.version!==x.version||!point(t,x))throw Error('原任务有变动，请在任务中核对。');
   await recordProgress(api,{...intent(x,note.id),projectId:t.owner.project,taskId:t.task,withdraw:true});
 }
 return changeWork(note.id,w=>{const entry=w.deliveries?.[id];if(entry)entry.cancelled=true});
}
