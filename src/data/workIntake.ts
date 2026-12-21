import {checkedProductionBrief,productionRequirements,type ProductionBrief} from './workProduction';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {intakeInputId} from './noteTaskSource';
import {hashText} from './contentHash';
import {createProjectItem} from './subprojects';
import {optionalDate,setPlanningDeadline} from './projectPlanning';
import type {Snapshot,Task} from './types';
import type {EditionKind} from './workNote';
import type {KnowledgeNote} from './knowledgeNotes';
import {isBusinessTask} from './projectWorkflow';
import {isDiscarded} from './taskClosure';

export type WorkJob={title:string;agentId?:string;due?:{date:string;time:string}};
export type WorkBatch={
  project:string;sub?:string;newGroup?:string;jobs:WorkJob[];linked:string[];
  expectedRevision:number;request:string;title:string;brief?:ProductionBrief;
};
export type WorkIntakeEdit={kind:'work-intake';noteId:string;batch:WorkBatch;expectedRevision:number};
// This is an outbox, not another task list. Drop it after the project has
// acknowledged the write. Linked tasks are references, never additional inputs.
export type WorkArrangement={
  project:string;edition?:EditionKind;linked:string[];pending?:WorkBatch;unboundTurns?:string[];
  origin?:{at:string;scope:string;request?:string};
};
export const intakeFingerprint=(noteId:string,batch:WorkBatch)=>hashText(JSON.stringify(
  [noteId,batch.project,batch.sub,batch.newGroup,batch.request,batch.title,batch.linked,batch.brief?checkedProductionBrief(batch.brief):undefined,
    batch.jobs.map(j=>[j.title,j.agentId,j.due?.date,j.due?.time])]));
const fold=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const valid=(s:unknown,length:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=length&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(s);
export function intakeTasks(snapshot:Snapshot,noteId:string){
  return Object.values(snapshot.tasks).filter(task=>task.workIntake&&task.inputs?.some(i=>i.noteSource?.noteId===noteId))
    .sort((a,b)=>a.workIntake!.index-b.workIntake!.index);
}

// Personal tasks can subsequently be delegated. Check every new project
// input before creating a project, and again at the transaction boundary.
export function checkWorkContent(fields:string[]){
  if(fields.some(hasSecret))throw Error('请移除可能包含的凭据后再安排工作。');
  if(fields.some(isLocalOnly))throw Error('仅本机内容不写入项目，请另行填写可以用于分工的要求。');
}

export function checkBatch(snapshot:Snapshot,batch:WorkBatch){
  const {project,sub,newGroup,jobs,linked,request,title}=batch;
  if(batch.brief)checkedProductionBrief(batch.brief);
  if(project!==snapshot.project.id||snapshot.project.deletedAt||!valid(title,100)||!valid(request,6000)||
    !Array.isArray(jobs)||!Array.isArray(linked)||!jobs.length&&!linked.length||jobs.length+linked.length>16||
    linked.length!==new Set(linked).size)throw Error('请核对项目、原话和任务，每次最多安排 16 项。');
  if((snapshot.projectPlanning?.revision??0)!==batch.expectedRevision)throw Error('项目计划已变化，请重新核对分工。');
  const groups=snapshot.projectPlanning?.subprojects||[];
  const target=groups.find(g=>g.id===sub);
  if(sub!==undefined&&!target||newGroup!==undefined&&(!valid(newGroup,80)||!!sub||!jobs.length||!!linked.length))
    throw Error('请重新选择子项目或填写名称。');
  if(newGroup&&groups.some(g=>fold(g.name)===fold(newGroup)))throw Error('已有同名子项目，请直接选择。');
  const names=new Set<string>();
  for(const id of linked){
    const task=snapshot.tasks[id];
    if(!valid(id,200)||!task||!Object.prototype.hasOwnProperty.call(snapshot.tasks,id)||!isBusinessTask(snapshot,id)||
      isDiscarded(task.manualClosure)||sub&&task.subprojectId!==sub)throw Error('关联任务已变化，请重新选择。');
    names.add(fold(task.title));
  }
  for(const item of jobs){
    if(!valid(item?.title,160)||item.agentId!==undefined&&!valid(item.agentId,180))
      throw Error('请填写任务名称并核对执行者。');
    if(item.due&&(!optionalDate(item.due.date)||typeof item.due.time!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(item.due.time)))
      throw Error('请核对截止日期和时间。');
    const name=fold(item.title);
    if(names.has(name))throw Error('任务名称重复，请合并或更名。');
    names.add(name);
    if(!newGroup&&Object.values(snapshot.tasks).some(t=>t.subprojectId===sub&&fold(t.title)===name&&
       !t.completion&&!t.manualClosure&&isBusinessTask(snapshot,t.id)&&!['done','cancelled'].includes(snapshot.collaboration?.tasks[t.id]?.status||'')))
      throw Error('已有任务「'+item.title+'」，可改为关联已有任务。');
  }
  checkWorkContent([title,request,newGroup||'',...jobs.map(j=>j.title)]);
  return newGroup?.trim()||target?.name;
}

export function matchingBatch(snapshot:Snapshot,noteId:string,batch:WorkBatch){
  const tasks=intakeTasks(snapshot,noteId);
  if(!tasks.length)return;
  const key=intakeFingerprint(noteId,batch);
  if(tasks.length!==batch.jobs.length||tasks.some((t,i)=>t.workIntake?.fingerprint!==key||t.workIntake.index!==i||
    !isBusinessTask(snapshot,t.id)||isDiscarded(t.manualClosure)))throw Error('这篇笔记已有不同的分工，请先核对原任务。');
  return tasks;
}

/** Only called inside updateProjectPlanning's atomic project transaction. */
export function registerIntake(snapshot:Snapshot,edit:WorkIntakeEdit,readNotes?:()=>KnowledgeNote[]){
  const {noteId,batch}=edit;
  const group=checkBatch(snapshot,batch);
  if(!valid(noteId,240)||!batch.jobs.length||edit.expectedRevision!==batch.expectedRevision)
    throw Error('工作安排与原笔记不一致。');
  const fingerprint=intakeFingerprint(noteId,batch);
  if(readNotes){
    const note=readNotes().find(n=>n.id===noteId&&!n.archivedAt);
    const pending=note?.studio?.work?.intake?.pending;
    if(!pending||note?.studio?.work?.owner?.project!==batch.project||pending.expectedRevision!==edit.expectedRevision||
       intakeFingerprint(noteId,pending)!==fingerprint)throw Error('工作安排已变化，请在原笔记重新核对。');
  }
  if(matchingBatch(snapshot,noteId,batch))throw Error('这组任务已创建，请重新打开笔记核对。');
  batch.jobs.forEach(({title,agentId,due},index)=>{
    const key=intakeInputId({fingerprint,index});
    const task:Task=createProjectItem(snapshot,group,{owner:agentId?'agent':'me',title,goal:title},key);
    task.workIntake={fingerprint,index};
    if(agentId)task.plannedAgentId=agentId;
    task.inputs=[{id:key,at:task.createdAt,noteSource:{noteId,lineIndex:0},
      text:['本任务范围 · '+title,'来自笔记《'+batch.title+'》，以下整体需求供参考',batch.request,productionRequirements(batch.brief)].filter(Boolean).join('\n')}];
    if(!due)return;
    const planning=snapshot.projectPlanning!;
    planning.tasks[task.id]={...planning.tasks[task.id],end:due.date};
    setPlanningDeadline(snapshot,{kind:'task',taskId:task.id,expectedRevision:planning.revision,
      fields:planning.tasks[task.id],deadline:{expected:null,time:due.time}},due.date);
  });
  return '从笔记「'+batch.title+'」安排了 '+batch.jobs.length+' 项任务';
}
