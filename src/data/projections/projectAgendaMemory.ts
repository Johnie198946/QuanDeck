import type {KnowledgeNote} from '../knowledgeNotes';
import {sameAssociation} from '../noteTodos';
import {newestProgress} from './projectProgress';
import {calendarInstant} from '../agentScheduleTime';
import {progressIdentity,projectUpdates,supersededProgress,type MemoryProgress,type TodoUpdate} from '../projectMemoryFacts';
import {todoEvidence,type Appointment} from '../projectTodoMemory';
import {planFinished} from '../timeline';
import {whenLabel} from './progressTargets';
import {previousContext,progressStreams} from './projectProgressRecall';
import type {Snapshot} from '../types';

/** The library already resolved ownership across all projects. A live note
 * can invalidate that link, but cannot grant a new one at read time. */
export function currentTodoUpdates(updates:TodoUpdate[],live:Map<string,KnowledgeNote>){
  const owners=new Map<string,Map<string,TodoUpdate>>();
  for(const item of updates){
    if(!item.noteId)continue;
    const rows=owners.get(item.noteId)??new Map<string,TodoUpdate>();
    rows.set(item.todoId,item);
    owners.set(item.noteId,rows);
  }
  const visible:TodoUpdate[]=[];
  for(const [id,rows] of owners){
    const note=live.get(id);
    if(!note||note.archivedAt)continue;
    for(const todo of note.todos??[]){
      const item=rows.get(todo.id);
      if(item&&sameAssociation(todo.association,item.association)&&todo.associationRevision===item.associationRevision)
        visible.push(...todoEvidence(note,todo,item.taskId));
    }
  }
  return visible;
}

type AgendaPoint=MemoryProgress&{title:string;sub?:string;done:boolean};

/** A shared calendar entry is valid evidence even in a project without
 * tasks. Do not promote an orphaned task appointment into project context. */
export function projectAgendaProgress(snapshot:Snapshot,updates:TodoUpdate[]=[]){
  if(snapshot.project.deletedAt)return [];
  const points=new Map<string,AgendaPoint>();
  function add(point:AgendaPoint){
    if(point.text.trim()&&Number.isFinite(Date.parse(point.at)))points.set(progressIdentity(point),point);
  }
  for(const item of updates){
    const {association,associationRevision:_,taskId,title,done,...point}=item;
    if(taskId||!title||association?.projectId!==snapshot.project.id||association.taskId)continue;
    const sub=association.subprojectId;
    if(sub&&!snapshot.projectPlanning?.subprojects?.some(s=>s.id===sub))continue;
    add({...point,title,sub,done});
  }
  const plans=new Map(snapshot.plans.map(p=>[p.id,p]));
  for(const plan of snapshot.plans){
    if(!plan.progress?.length||plan.cancelled||plan.taskId||plan.workItemId)continue;
    const seen=new Set<string>();
    let root:typeof plan|undefined=plan;
    while(root?.follows&&!root.taskId&&!root.cancelled&&!seen.has(root.id)){
      seen.add(root.id);
      root=plans.get(root.follows.parentId);
    }
    if(!root||root.follows||root.cancelled||root.taskId||root.workItemId)continue;
    const schedule=calendarInstant(snapshot,plan);
    const done=planFinished(plan,snapshot);
    for(const {id,at,text,nextStep,correctsProgressId} of plan.progress)
      add({id,at,text,nextStep,correctsProgressId,origin:'schedule',planId:plan.id,
        title:plan.scheduleTitle??plan.title,done,...schedule});
  }
  const ordered=newestProgress(projectUpdates([...points.values()]));
  const replaced=supersededProgress(ordered);
  const seen=new Set<string>();
  return ordered.filter(p=>!replaced(p)).map(point=>{
    const key=progressIdentity(point,'');
    const current=!point.done&&!seen.has(key);
    seen.add(key);
    return current?point:{...point,nextStep:undefined};
  });
}

// One recent entry per appointment. The original progress and corrections
// remain on the calendar. No synthetic task is added to the project counts.
export function agendaBrief(snapshot:Snapshot){
  const points=projectAgendaProgress(snapshot,snapshot.project.notebookMemory?.todoUpdates);
  return agendaRows(points,snapshot.projectPlanning?.subprojects,snapshot.project.timeZone);
}

export function agendaRows(points:AgendaPoint[],groups?:{id:string;name:string}[],zone?:string){
  return progressStreams(points).slice(0,8).map(({key,point,prior})=>{
    const group=point.sub&&groups?.find(g=>g.id===point.sub)?.name;
    const schedule=point.scheduledAt&&whenLabel({at:Date.parse(point.scheduledAt),dayEnd:point.dayEnd},zone);
    return {key,noteId:point.noteId,todoId:point.todoId,at:point.at,schedule,title:point.title,group,done:point.done,text:point.text,nextStep:point.nextStep,
      prior:previousContext(point,prior,zone)};
  });
}

/** Keep the calendar's time separate from the time someone reported progress.
 * A project-only appointment already shown with its update needs no second row. */
export function appointmentRows(rows:Appointment[],progress:ReturnType<typeof agendaRows>,groups?:{id:string;name:string}[],zone?:string){
  return rows.filter(r=>!progress.some(p=>p.noteId===r.noteId&&p.todoId===r.todoId))
    .sort((a,b)=>Number(a.done)-Number(b.done)||a.scheduledAt.localeCompare(b.scheduledAt))
    .map(r=>({key:JSON.stringify([r.noteId,r.todoId]),title:r.title,done:r.done,
      group:r.sub&&groups?.find(g=>g.id===r.sub)?.name,
      schedule:whenLabel({at:Date.parse(r.scheduledAt),dayEnd:r.dayEnd},zone)}));
}

export function appointmentSections(rows:ReturnType<typeof appointmentRows>){
  return rows.length?['## 关联日程',...rows.map(r=>
    [r.group,r.title,r.schedule,r.done?'日程已完成':'待办'].filter(Boolean).join(' · '))]:[];
}

export function agendaSections(rows:ReturnType<typeof agendaRows>){
  if(!rows.length)return [];
  return ['## 日程进展',...rows.map(p=>
    [p.group,p.title,p.schedule,p.done?'日程已完成':'待办'].filter(Boolean).join(' · ')+'\n'+p.text+
    (p.nextStep?'\n下一步 '+p.nextStep:'')+'\n记录于 '+p.at+(p.prior?'\n此前 '+p.prior.text:''))];
}
