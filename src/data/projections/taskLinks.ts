import {todoReminder} from '../linkedTodoSchedule';
import type {NoteTodo} from '../noteTodos';
import type {Snapshot,Task} from '../types';
import {closureLabel,isDiscarded} from '../taskClosure';
import {projectTaskStatuses,type ProjectTaskStatuses} from './taskStatus';
import {writtenProgress} from './projectProgress';

export type LinkedTask={snapshot:Snapshot;task:Task;done:boolean;completedAt?:string;archived:boolean;status:string;artifactId?:string};
export function canReopenTask(snapshot:Snapshot,task:Task) {
  const row=snapshot.collaboration?.tasks[task.id];
  return !row?.archived && !isDiscarded(task.manualClosure) && (!!task.manualClosure ||
    ((task.personalChecklist || task.completion?.reason==='reply') && row?.status==='done' && !row.acceptedArtifactId && !row.latestSubmissionId));
}

/** A note holds its original wording. State belongs to the linked ledger entries.
 * Multiple tasks from the same sentence remain independent, even after one is archived. */
export function linkedTasks(projects:Snapshot[],legacy?:ReadonlyMap<string,{noteId:string;todoId?:string}>,
  statuses:(snapshot:Snapshot)=>ProjectTaskStatuses=projectTaskStatuses){
  const links=new Map<string,LinkedTask[]>();
  const index=new Map<string,LinkedTask>();
  const slots=new Map<string,Snapshot['plans'][number]>();
  const key=(a:string,b:string)=>JSON.stringify([a,b]);
  for(const snapshot of projects){
    if(snapshot.project.deletedAt)continue;
    const plans=new Map(snapshot.plans.map(plan=>[plan.id,plan]));
    let view:ProjectTaskStatuses|undefined;
    for(const task of Object.values(snapshot.tasks)){
      if(task.id.startsWith('planning:'))continue;
      const refs=new Set<string>();
      for(const input of task.inputs??[]){
        const ref=input.noteSource??legacy?.get(input.id);
        if(ref?.todoId)refs.add(key(ref.noteId,ref.todoId));
      }
      if(!refs.size)continue;
      const row=snapshot.collaboration?.tasks[task.id];
      if(!row&&!task.completion&&!task.manualClosure)continue;
      const archived=!!row?.archived||isDiscarded(task.manualClosure);
      view??=statuses(snapshot);
      const {state,label}=view.get(task.id)!;
      const done=!archived&&state.done;
      const completedAt=done?(task.manualClosure?.at||state.root.query?.confirmedAt||task.completion?.at):undefined;
      const status=archived?'已废止':task.manualClosure?closureLabel(task.manualClosure):done?'已完成':label;
      const linked={snapshot,task,done,archived,status,completedAt,artifactId:state.root.pending?state.root.artifactId:undefined};
      const identity=key(snapshot.project.id,task.id);
      index.set(identity,linked);
      const plan=task.schedulePlanId?plans.get(task.schedulePlanId):undefined;
      const appointment=todoReminder(task,plan);
      if(appointment)slots.set(identity,appointment);
      for(const id of refs){
        const list=links.get(id)??[];
        list.push(linked);
        links.set(id,list);
      }
    }
  }
  const resolve=(note:string,todo:string)=>{
    const all=links.get(key(note,todo));
    if(!all?.length)return;
    const active=all.filter(link=>!link.archived);
    const done=active.filter(link=>link.done);
    const closed=done.length===active.length;
    const single=active.length===1?active[0]:undefined;
    const plan=single&&slots.get(key(single.snapshot.project.id,single.task.id));
    const appointment=plan&&(!plan.reminder?.sourceKey||plan.reminder.sourceKey==='note:'+note+':'+todo)?plan:undefined;
    return {all,active,single,appointment,archived:!active.length,
      done:closed&&!!active.length,completedAt:closed?done.map(r=>r.completedAt).filter((at):at is string=>!!at).sort().at(-1):undefined,
      status:!active.length?'已废止':active.length===1?active[0].status:done.length+' / '+active.length+' 已完成'};
  };
  function todos(note:string,values:NoteTodo[]):NoteTodo[]{
    if(!links.size)return values;
    return values.flatMap(todo=>{
      const link=!todo.follows?resolve(note,todo.id):undefined;
      if(!link)return [todo];
      if(link.archived)return [];
      const completedAt=link.done?(link.completedAt||todo.completedAt||todo.createdAt):undefined;
      const plan=link.appointment;
      const moved=plan?.reminder?.source==='manual'?plan.reminder.at:undefined;
      return [{...todo,completedAt,...(moved&&{dueAt:moved,dayEnd:Date.parse(plan?.scheduleDayEndAt??'')===Date.parse(moved)}),
        ...(link.single&&{scheduleTitle:plan?.scheduleTitle??(plan?link.single.task.title:todo.scheduleTitle??link.single.task.title)})}];
    });
  }
  function progress(note:string,todo:string){
    const link=resolve(note,todo);
    return link?.single?writtenProgress(link.single.task):[];
  }
  return {resolve,todos,progress,forTask:(projectId:string,taskId:string)=>index.get(key(projectId,taskId))};
}
