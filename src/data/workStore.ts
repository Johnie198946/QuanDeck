import {editStudio} from './studioStore';
import {updateNote,type KnowledgeNote} from './knowledgeNotes';
import {scopeKey,type WorkInfo,type WorkOffer,type WorkUpdate} from './workNote';
import {paperText,stampPaper,type Paper} from './workPaper';
import {combineUpdates,writingDirectory,type WorkTarget} from './projections/workWriting';
import type {WorkdeckDataSource} from './repository';

type Source=Pick<WorkdeckDataSource,'listProjects'|'addTaskInput'|'collaborate'>;
export const syncItems=(o:WorkOffer,owner:string)=>{
 if(o.data.type!=='progress'||!o.sync)return [];
 if(owner!==o.owner||o.matched!==o.data.text)throw Error('进展或项目已经更改。请重新识别再同步。');
 const list=(o.parts||[]).filter(x=>x.selected);
 if(!list.length||list.some(x=>!x.task||!x.text.trim()||!o.data.text.includes(x.text)))throw Error('请核对原话并为进展选择对应的任务。');
 return combineUpdates(list,o.data.text);
};
const point=(t:WorkTarget,x:WorkUpdate)=>t.progress.find(p=>p.id==='task-progress:'+t.task+':'+x.key);
function inspect(tasks:WorkTarget[],updates:WorkUpdate[],noteId:string){
 return updates.map(x=>{
   const target=tasks.find(t=>t.key===x.task);
   if(!target)throw Error('任务已移动或归档，请重新选择。');
   const prior=point(target,x);
   if(prior&&(prior.text!==x.text.trim()||prior.noteId!==noteId))throw Error('任务已记录其他内容，请核对进展。');
   if(!prior&&target.version!==x.version)throw Error('「'+target.title+'」已有更新，请重新选择后再确认。');
   if(x.state&&(!target.personal||!['running','done'].includes(x.state)||(!prior&&target.done)))throw Error('请在任务中核对状态，或仅记录进展。');
   return {x,target,prior};
 });
}
export async function checkDelivery(api:Source,updates:WorkUpdate[],noteId:string){
 if(updates.length)inspect(writingDirectory(await api.listProjects(),[]).tasks,updates,noteId);
}
export const changeWork=(id:string,mutate:(w:WorkInfo)=>void)=>editStudio(id,(_,s)=>{
 if(!s.work)throw Error('这篇笔记已切换模式，请重新打开。');
 mutate(s.work);
});
export function saveWriting(note:KnowledgeNote,p:Paper,visit:string,offer?:WorkOffer){
 const body=paperText(p.blocks);
 return editStudio(note.id,(current,s)=>{
   if(current.revision!==note.revision||!s.work)throw Error('另一处已经修改了正文。本页保留了你的草稿，请复制后再重新打开。');
   const info=s.work;
   if(offer){
     if((offer.edition||offer.changes)&&offer.owner!==scopeKey(info.owner))throw Error('所属项目已经改变。请在当前项目中重新发起。');
     if(offer.edition){
       if(offer.edition.revision!==current.revision)throw Error('起草后你又修改过正文。请基于最新版本重新起草，或从预览中复制需要的内容。');
       if(!current.history.some(h=>h.revision===current.revision))current.history.push({revision:current.revision,title:current.title,body:current.body,at:current.updatedAt});
     }
     if(Object.prototype.hasOwnProperty.call(info.adopted||{},offer.id))throw Error('这条建议已经写入。');
     const updates=syncItems(offer,scopeKey(info.owner));
     if(!updates.length&&offer.alsoBody===false)throw Error('请选择写入正文或同步任务。');
     if(updates.length)(info.deliveries??={})[offer.id]={updates};
     const t=s.turns.find(t=>t.id===offer.id);
     if(t?.work)t.work.offer=offer;
     if(info.pending===offer.id)delete info.pending;
   }
   Object.assign(current,updateNote(current,{title:p.title,body,editVisit:visit},new Date().toISOString()));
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
 const tasks=writingDirectory(await api.listProjects(),[]).tasks;
 const ready=inspect(tasks,delivery.updates,noteId);
 for(const {x,target:t,prior} of ready){
   const p=t.owner.project;
   if(!prior){
     const r=await api.addTaskInput(p,t.task,x.text,x.key,[],{personal:true,progressOrigin:{kind:'note',noteId},expectedTaskVersion:x.version});
     if(!r.ok)throw Error(r.message||'任务进展未保存。');
   }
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
 if(!t||t.version!==x.version||!point(t,x))throw Error('原任务有变动，请在任务中核对。');
 const r=await api.addTaskInput(t.owner.project,t.task,x.text,x.key,[],{personal:true,progressOrigin:{kind:'note',noteId:note.id},
   withdrawNoteProgress:true,expectedTaskVersion:x.version});
 if(!r.ok)throw Error(r.message||'这条进展无法撤回。');
 return changeWork(note.id,w=>{const entry=w.deliveries?.[id];if(entry)entry.cancelled=true});
}
