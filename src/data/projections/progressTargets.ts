import {scheduleEntries,type AgendaEntry} from '../agendaSchedule';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {Snapshot,PlanItem} from '../types';
import {scheduleDate} from '../scheduleOccurrence';
import {timeInZone} from '../timeline';
import {taskKey} from '../workNote';
import {planRoots,taskScope} from './projectProgress';

/** The key identifies a calendar row, while the IDs below identify its SINGLE
 * writable record. In particular a note mirror writes to the plan, not both. */
export type ProgressSlot={
  key:string;at:number;dayEnd?:true;title:string;projectId?:string;subprojectId?:string;taskId?:string;
  planId?:string;noteId?:string;todoId?:string;
};
export type Occurrence={workItemId?:string;slot:ProgressSlot;entry:AgendaEntry;path:string;scopePath?:string;task:string;label:string};
export function whenLabel(entry:{at:number;dayEnd?:boolean},zone=Intl.DateTimeFormat().resolvedOptions().timeZone){
  const dayEnd=entry.dayEnd||undefined;
  return scheduleDate({at:entry.at,dayEnd},zone)+' '+(dayEnd?'全天':timeInZone(entry.at,zone));
}
export function slotLabel(slot:ProgressSlot,zone?:string){
  return whenLabel(slot,zone)+' · '+slot.title;
}
export function occurrenceLabel(o:Occurrence){
  return o.path+' · '+(o.task&&o.path.endsWith(' / '+o.slot.title)?whenLabel(o.slot):o.label);
}
/** The title is already shown next to the path. Never shorten a different task or an unavailable link. */
export function agendaPath({scopePath,path,slot,task}:Occurrence){
  return task&&scopePath&&path===scopePath+' / '+slot.title?scopePath:path;
}
export function sameSlot(a:ProgressSlot,b:ProgressSlot){
  return a.key===b.key&&a.at===b.at&&!!a.dayEnd===!!b.dayEnd&&a.title===b.title&&
    a.projectId===b.projectId&&a.subprojectId===b.subprojectId&&a.taskId===b.taskId&&
    a.noteId===b.noteId&&a.todoId===b.todoId&&a.planId===b.planId;
}
export function occurrenceResolver(projects:Snapshot[],zone=Intl.DateTimeFormat().resolvedOptions().timeZone){
  const index=new Map(projects.filter(s=>!s.project.deletedAt).map(s=>[s.project.id,s]));
  const roots=new Map<string,Map<string,PlanItem|undefined>>();
  return (entry:AgendaEntry):Occurrence=>{
    const projectId=entry.linkedTask?.project??entry.association?.projectId??('projectId' in entry?entry.projectId:undefined);
    const planId=entry.linkedTask?.plan??('planId' in entry?entry.planId:undefined);
    const snapshot=projectId?index.get(projectId):undefined;
    if(snapshot&&planId&&!roots.has(snapshot.project.id)){
      const root=planRoots(snapshot);
      roots.set(snapshot.project.id,new Map(snapshot.plans.map(p=>[p.id,root(p)])));
    }
    const plan=projectId&&planId?roots.get(projectId)?.get(planId):undefined;
    const taskId=entry.linkedTask?.task??entry.association?.taskId??plan?.taskId;
    const task=taskId?snapshot?.tasks[taskId]:undefined;
    const scope=snapshot&&task?taskScope(snapshot,task):undefined;
    const subprojectId=scope?.subproject??(!taskId?entry.association?.subprojectId:undefined);
    const sub=scope?.subprojectName??snapshot?.projectPlanning?.subprojects?.find(p=>p.id===subprojectId)?.name;
    const scopePath=snapshot&&[snapshot.project.name,sub].filter(Boolean).join(' / ');
    const path=entry.unavailable?'原关联已不可用':snapshot?[scopePath,scope?.taskTitle??'仅项目日程'].filter(Boolean).join(' / '):
      entry.splitStatus?'原待办 · 已拆分为多项任务':'个人日程';
    const slot:ProgressSlot={key:entry.key,at:entry.at,dayEnd:entry.dayEnd,title:entry.title,projectId,subprojectId,taskId,planId,
      ...('noteId' in entry&&{noteId:entry.noteId,todoId:entry.todoId})};
    return {slot,entry,path,scopePath,...(plan?.workItemId&&{workItemId:plan.workItemId}),task:projectId&&taskId?taskKey(projectId,taskId):'',label:slotLabel(slot,zone)};
  };
}
export function progressOccurrences(projects:Snapshot[],notes:KnowledgeNote[],now=Date.now(),zone?:string){
  const resolve=occurrenceResolver(projects,zone);
  return scheduleEntries(notes.filter(n=>!n.archivedAt),projects)
    .filter(e=>!e.cancelled&&!e.unavailable&&!e.splitStatus&&(e.timing!=='immediate'||e.timeSource))
    .map(resolve).sort((a,b)=>Number(a.entry.done)-Number(b.entry.done)||
      Math.abs(now-a.slot.at)-Math.abs(now-b.slot.at)||a.slot.key.localeCompare(b.slot.key));
}

/** An appointment and a deadline are different. Prefer the next real appointment,
 * then the most recent open one. Never substitute a task's creation time. */
export function taskAppointments(projects:Snapshot[],notes:KnowledgeNote[],now=Date.now()){
  return appointmentsByTask(progressOccurrences(projects,notes,now),now);
}
export function appointmentsByTask(occurrences:Occurrence[],now=Date.now()){
  const slots=new Map<string,Occurrence[]>();
  for(const row of occurrences){
    if(!row.task||row.workItemId||row.entry.done)continue;
    const list=slots.get(row.task)??[];
    list.push(row);
    slots.set(row.task,list);
  }
  for(const list of slots.values()){
    // progressOccurrences already orders by distance from now.
    list.sort((a,b)=>Number(a.slot.at<now)-Number(b.slot.at<now));
  }
  return slots;
}
