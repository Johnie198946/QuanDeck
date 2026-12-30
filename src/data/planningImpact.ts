import {taskKey,type CollaborationTask} from './collaboration';
import {dateDay,dayText,planningTask,taskConfirmationHoldsSchedule,type PlannedTask} from './projectPlanning';
import {isBusinessTask} from './projectWorkflow';
import {deletedWork} from './projections/visibleWork';
import {isDiscarded} from './taskClosure';
import type {Snapshot} from './types';

export type DependencyMove={key:string;title:string;taskId:string;sub:boolean;before:PlannedTask;start:string;end:string;version:number;calendar?:boolean};
export type ScheduleImpact={moves:DependencyMove[];warnings:string[];stamp:string};

// Planning links add calendar constraints without changing the execution graph,
// agent context or the conditions for starting a task.
export function planningParents(s:Snapshot,t:CollaborationTask,after:string|null|undefined=s.projectPlanning?.scheduleAfter?.[t.key]){
  return after&&!t.dependencies.includes(after)?[...t.dependencies,after]:t.dependencies;
}

// A manual finish stops the execution (cancelled in the ledger) but the
// completed business task remains available as a calendar reference.
export function scheduleSourceAvailable(s:Snapshot,taskId:string,itemId?:string){
  const root=s.tasks[taskId],key=taskKey(taskId,itemId),row=s.collaboration?.tasks[key];
  if(s.project.deletedAt||!root||root.id!==taskId||deletedWork(s,taskId,itemId)||
    row&&(row.archived||row.key!==key||row.taskId!==taskId||row.workItemId!==itemId))return false;
  if(root.manualClosure)return !itemId&&!isDiscarded(root.manualClosure);
  if(row?.status==='cancelled')return false;
  if(!itemId)return true;
  const item=s.orchestrations?.[taskId]?.items[itemId];
  return item?.rootTaskId===taskId&&item.id===itemId&&item.status!=='cancelled';
}

// Traverse once for the whole picker, including completed tasks and mixed
// execution/calendar chains. The write boundary recomputes from live data.
function scheduleGraph(s:Snapshot,key:string,move?:{upstream?:string|null}){
  const children=new Map<string,string[]>();
  for(const task of Object.values(s.collaboration?.tasks??{})){
    if(task.archived)continue;
    if(move&&(task.status==='cancelled'||task.status==='done'||s.tasks[task.taskId]?.manualClosure))continue;
    for(const parent of planningParents(s,task,task.key===key?move?.upstream:undefined)){
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent)!.push(task.key);
    }
  }
  const related=new Set([key]);
  for(const id of related)for(const child of children.get(id)??[])related.add(child);
  return {related,children};
}
export function scheduleDescendants(s:Snapshot,key:string){
  return scheduleGraph(s,key).related;
}

export function checkScheduleLink(s:Snapshot,key:string,after:string|null){
  const tasks=s.collaboration?.tasks??{};
  if(after===null)return;
  const prior=typeof after==='string'&&Object.prototype.hasOwnProperty.call(tasks,after)?tasks[after]:undefined;
  if(!prior||prior.key!==after||!scheduleSourceAvailable(s,prior.taskId,prior.workItemId)||!isBusinessTask(s,prior.taskId))
    throw Error('前置任务已不可用，请重新选择。');
  if(scheduleDescendants(s,key).has(after))throw Error('排期存在循环，请选择其他前置任务。');
}

// Evaluate only declared dependencies. Preserve durations and consume the gap
// before moving later work. Day-level tasks can share a boundary if they did
// before this edit. A project can have multiple parents and joins.
export function planningImpact(s:Snapshot,taskId:string,itemId:string|undefined,fields:PlannedTask,after?:string|null):ScheduleImpact{
  const tasks=s.collaboration?.tasks??{},root=taskKey(taskId,itemId);
  const previous=planningTask(s,taskId,itemId);
  const oldEnd=dateDay(previous.end),newEnd=dateDay(fields.end),first=dateDay(fields.start);
  const barrier=dateDay(s.project.deadline?.slice(0,10));
  const moves:DependencyMove[]=[],warnings:string[]=[];
  const result=()=>({moves,warnings,stamp:JSON.stringify([root,fields.start,fields.end,
    moves.map(m=>[m.key,m.version,m.before.start,m.before.end,m.start,m.end,!!m.calendar]),warnings])});
  if(!tasks[root])return result();
  const upstream=after===undefined?s.projectPlanning?.scheduleAfter?.[root]:after;
  const relink=(s.projectPlanning?.scheduleAfter?.[root]??null)!==(upstream??null);
  if(!relink&&fields.end===previous.end&&fields.start===previous.start)return result();
  const info=(t:CollaborationTask)=>planningTask(s,t.taskId,t.workItemId);
  const byEnd=(t:CollaborationTask)=>dateDay(info(t).end);
  if(first!==undefined){
    for(const id of planningParents(s,tasks[root],upstream)){
      const prior=tasks[id],last=prior&&!prior.archived?byEnd(prior):undefined;
      if(last!==undefined&&(last>first||last===first&&id===upstream))warnings.push('「'+prior.title+'」到 '+dayText(last)+' 才结束，请核对前置安排。');
    }
  }
  if(newEnd!=null&&barrier!=null&&newEnd>barrier)warnings.push('本次排期超出项目截止日 '+dayText(barrier)+'。');
  if(newEnd===undefined||oldEnd!==undefined&&newEnd<=oldEnd)return result();
  const {children,related}=scheduleGraph(s,root,{upstream});
  const parents=new Map<string,number>();
  const order:string[]=[];
  for(const id of related){
    const count=planningParents(s,tasks[id],id===root?upstream:undefined).filter(p=>related.has(p)).length;
    parents.set(id,count);
    if(!count)order.push(id);
  }
  for(const id of order)for(const child of children.get(id)??[]){
    const remaining=parents.get(child)!-1;parents.set(child,remaining);
    if(!remaining)order.push(child);
  }
  if(order.length!==related.size){
    warnings.push('后续任务有循环依赖，请先梳理依赖关系。');
    return result();
  }
  const changed=new Map([[root,newEnd]]);
  for(const id of order){
    if(id===root)continue;
    const task=tasks[id],before=info(task);
    const a=dateDay(before.start),b=dateDay(before.end);
    const parentsOfTask=planningParents(s,task);
    const affected=parentsOfTask.filter(p=>changed.has(p));
    if(!affected.length)continue;
    const label='「'+task.title+'」';
    if(a===undefined||b===undefined||b<a){
      warnings.push(label+' 缺少完整起止日期，需单独排期。');continue;
    }
    let from=a;
    for(const p of parentsOfTask){
      const dep=tasks[p];
      if(!dep||dep.archived)continue;
      const original=byEnd(dep),end=changed.get(p)??original;
      if(end!==undefined)from=Math.max(from,end+(s.projectPlanning?.scheduleAfter?.[id]===p||original!=null&&a>original?1:0));
    }
    if(from<=a)continue;
    const parent=s.tasks[task.taskId];
    // Immediate zero-duration entries are records of when work started.
    // They do not reserve a calendar slot. Never move a real reservation,
    // an execution trigger, a reminder or a deadline in this transaction.
    const slot=parent?.schedulePlanId?s.plans?.find(p=>p.id===parent.schedulePlanId):undefined;
    // A derived deadline reminder is the calendar projection of this very
    // date. A manual/note reminder, or an independent task due, owns its clock.
    const pinned=slot?.reminder&&slot.reminder.source!=='deadline'&&slot.reminder.source!=='default';
    const reserved=parent?.schedulePlanId&&(!slot||slot.timing!=='immediate'||!!slot.minutes||
      !!pinned||!!slot.reservedMinutes||!!slot.calendarEvent||!!slot.follows);
    const lock=before.milestone?'是里程碑':task.activeRunId||!['draft','ready','blocked'].includes(task.status)?'正在执行或已提交':
      !task.workItemId&&(reserved||parent?.due||taskConfirmationHoldsSchedule(s,task.taskId))?'有提醒、截止或待确认的排期':'';
    if(lock){warnings.push(label+lock+'，保留原日期。请核对能否在 '+dayText(from)+' 开始。');continue}
    const until=from+(b-a);
    if(barrier!==undefined&&until>barrier){warnings.push(label+' 顺延会超出项目截止日 '+dayText(barrier)+'，保留原日期。');continue}
    changed.set(id,until);
    moves.push({key:id,taskId:task.taskId,sub:!!task.workItemId,title:task.title,version:task.version,
      before,calendar:!task.workItemId&&!!slot,start:dayText(from),end:dayText(until)});
  }
  return result();
}
