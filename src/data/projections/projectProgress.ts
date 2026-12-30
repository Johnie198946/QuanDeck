import {progressPlanTitle,noteLinkedTaskTitle} from '../taskDisplayTitle';
import {taskScheduleAt} from '../agentScheduleTime';
import type {ScheduleAssociation} from '../noteTodos';
import {isBusinessTask} from '../projectWorkflow';
import {visibleWork} from './visibleWork';
import {isDiscarded} from '../taskClosure';
import {sourceReplies} from '../noteReceipts';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {PlanItem, Snapshot, Task, TaskProgressOrigin} from '../types';
import type {ScheduleProgress} from '../scheduleProgress';
import {agentScheduleProgress} from '../agentScheduleProgress';

export type ProgressPoint = ScheduleProgress & {
  occurrence?:{at:number;dayEnd?:boolean;title:string;planId?:string;noteId?:string;todoId?:string};
  origin:TaskProgressOrigin['kind']|'schedule'|'agent'|'todo'|'reply';
  noteId?:string;nextStep?:string;runId?:string;
};
export type TaskScope={
  project:string;projectName:string;task:string;taskTitle:string;subproject?:string;subprojectName?:string;
};

export function taskScope(snapshot:Snapshot,task:Task):TaskScope{
  const group=snapshot.projectPlanning?.subprojects?.find(row=>row.id===task.subprojectId);
  return {project:snapshot.project.id,projectName:snapshot.project.name,task:task.id,taskTitle:noteLinkedTaskTitle(task),
    ...(group&&{subproject:group.id,subprojectName:group.name})};
}
export function pathLabel(scope:TaskScope){
  return [scope.projectName,scope.subprojectName].filter(Boolean).join(' / ');
}

/** Children of a follow-up plan often have no taskId themselves. Never match a title. */
export function planRoots(snapshot:Snapshot){
  const plans=new Map(snapshot.plans.map(plan=>[plan.id,plan]));
  return (plan:PlanItem)=>{
    let root:PlanItem|undefined=plan;
    const seen=new Set<string>();
    while(root && !root.taskId && root.follows && !seen.has(root.id)){
      seen.add(root.id);
      root=plans.get(root.follows.parentId);
    }
    return root?.taskId && snapshot.tasks[root.taskId]?root:undefined;
  };
}

/** Keep independent appointments out of task ownership and its completion policy. */
export function associationScope(projects:Snapshot[],ref?:ScheduleAssociation){
  if(!ref)return;
  const snapshot=projects.find(p=>!p.project.deletedAt&&p.project.id===ref.projectId);
  if(!snapshot)return;
  if(ref.taskId){
    const task=snapshot.tasks[ref.taskId];
    if(!task||snapshot.deletedTasks?.[task.id]||!isBusinessTask(snapshot,task.id)||isDiscarded(task.manualClosure)||
      task.subprojectId&&!snapshot.projectPlanning?.subprojects?.some(g=>g.id===task.subprojectId))return;
    return taskScope(snapshot,task);
  }
  const group=snapshot.projectPlanning?.subprojects?.find(row=>row.id===ref.subprojectId);
  if(ref.subprojectId&&!group)return;
  return {project:snapshot.project.id,projectName:snapshot.project.name,subproject:group?.id,subprojectName:group?.name};
}

/** Never fan a single note checkbox out to every task in a breakdown. */
export function ownerForTodo(projects:Snapshot[],legacy?:ReadonlyMap<string,{noteId:string;todoId?:string}>,notes:KnowledgeNote[]=[]){
  const refs=new Map<string,NonNullable<ReturnType<typeof associationScope>>|null>();
  for(const project of projects){
    if(project.project.deletedAt)continue;
    for(const task of Object.values(project.tasks)){
      if(project.deletedTasks?.[task.id]||isDiscarded(task.manualClosure)||!task.inputs?.length)continue;
      for(const input of task.inputs??[]){
        const ref=input.noteSource??legacy?.get(input.id);
        if(!ref?.todoId||!isBusinessTask(project,task.id))continue;
        const key=JSON.stringify([ref.noteId,ref.todoId]);
        const previous=refs.get(key);
        if(task.subprojectId&&!project.projectPlanning?.subprojects?.some(g=>g.id===task.subprojectId))refs.set(key,null);
        else if(previous===undefined)refs.set(key,taskScope(project,task));
        else if(previous && (!('task' in previous)||previous.project!==project.project.id||previous.task!==task.id))refs.set(key,null);
      }
    }
  }
  for(const note of notes)for(const todo of note.todos??[]){
    if(!todo.association||note.archivedAt)continue;
    const key=JSON.stringify([note.id,todo.id]);
    const scope=associationScope(projects,todo.association);
    refs.set(key,!refs.has(key)&&scope?scope:null);
  }
  return (note:string,todo:string)=>refs.get(JSON.stringify([note,todo]))??undefined;
}

export function taskForTodo(projects:Snapshot[],legacy?:ReadonlyMap<string,{noteId:string;todoId?:string}>,notes:KnowledgeNote[]=[]){
  const find=ownerForTodo(projects,legacy,notes);
  return (note:string,todo:string)=>{
    const scope=find(note,todo);
    return scope&&'task' in scope?scope:undefined;
  };
}

export function writtenProgress(task:Task):ProgressPoint[]{
  // Progress comes from a composer or an explicitly confirmed task reply.
  // Ordinary personal memos stay private.
  return (task.personalRecords??[]).flatMap(record=>record.progressOrigin?[{
    id:'task-progress:'+task.id+':'+record.id, at:record.at, text:record.text,
    origin:record.progressOrigin.kind,noteId:record.progressOrigin.noteId,nextStep:record.nextStep,
  }]:[]);
}

// Identical public rounds may be linked to several note selections. Keep
// the exact same visibility boundary and receipt ID across all three reports.
export function replyProgress(snapshot:Snapshot,legacy?:{has:(id:string)=>boolean},from=-Infinity,until=Infinity){
  const seen=new Set<string>(),points:(ProgressPoint & {task:string})[]=[];
  const confirmations=new Map<string,Set<string>>();
  for(const event of snapshot.collaboration?.events??[]){
    if(event.type!=='relay_reply_confirmed' || !event.taskKey)continue;
    const ids=confirmations.get(event.taskKey)??new Set<string>();
    ids.add(event.detail);
    confirmations.set(event.taskKey,ids);
  }
  for(const task of Object.values(snapshot.tasks)){
    if(task.id.startsWith('planning:') || !task.sessionIds?.length)continue;
    const inputs=task.inputs?.filter(input=>input.noteSource || legacy?.has(input.id));
    if(!inputs?.length)continue;
    const recorded=new Set((task.personalRecords??[]).flatMap(record=>{
      const origin=record.progressOrigin,at=Date.parse(record.at);
      return origin?.kind==='reply' && at>=from && at<until
        ? [JSON.stringify([origin.sessionId,origin.runId,origin.roundId])] : [];
    }));
    for(const id of task.sessionIds){
      const session=snapshot.sessions[id];
      if(!session || session.taskId!==task.id || session.linkedAsHistory ||
        !session.rounds.some(round=>{const at=Date.parse(round.at);return at>=from && at<until;}))continue;
      for(const input of inputs)for(const reply of sourceReplies(snapshot,session,task.id,input.id,confirmations.get(task.id))){
        const at=Date.parse(reply.at);
        if(seen.has(reply.id) || !(at>=from && at<until))continue;
        const ref=reply.replyTurn;
        if(ref && recorded.has(JSON.stringify([ref.sessionId,ref.runId,ref.roundId])))continue;
        seen.add(reply.id);
        points.push({task:task.id,id:reply.id,at:reply.at,text:reply.text,origin:'agent',
          noteId:input.noteSource?.noteId,runId:reply.replyTurn?.runId});
      }
    }
  }
  return points;
}

type ProgressKey = Pick<ProgressPoint,'id'|'origin'|'noteId'|'correctsProgressId'|'occurrence'> & {planId?:string;todoId?:string};
// A progress id belongs to one schedule entry or note checkbox. Keep both
// occurrences even if a legacy import reused that id elsewhere.
export function progressIdentity(point:ProgressKey,id=point.id) {
  const at=point.occurrence;
  return JSON.stringify([point.origin,at?.planId??point.planId,at?.noteId??point.noteId,at?.todoId??point.todoId,id]);
}
export function supersededProgress(points:ProgressKey[]) {
  const keys=new Set(points.flatMap(p=>p.correctsProgressId?[progressIdentity(p,p.correctsProgressId)]:[]));
  return (point:ProgressKey)=>keys.has(progressIdentity(point));
}

// Entries are appended. If two writes share a clock tick, the last one
// still wins. UUIDs do not encode the order of user edits.
export function newestProgress<T extends {at:string}>(appended:readonly T[]){
  return [...appended].reverse().sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}

/** The index is newest first. Writing reads the last still-current author update.
 * Agent replies have a separate confirmation and acceptance lifecycle. */
export function writingProgress(points:ProgressPoint[]=[]){
  const entries=points.filter(p=>p.origin!=='agent'&&Number.isFinite(Date.parse(p.at))&&p.text.trim());
  const replaced=supersededProgress(entries);
  return entries.filter(p=>!replaced(p)).reverse();
}

// A meeting update advances the work, but does not replace the task's next
// action. Only the latest task-level entry may supply that separate action.
export function progressSummary(points?:ProgressPoint[]){
  const history=writingProgress(points);
  const progress=history.at(-1);
  const next=progress?.occurrence&&!progress.nextStep?history.reverse().find(p=>!p.occurrence):undefined;
  return {progress,taskNext:next?.nextStep?next:undefined};
}

/** One projection, no generated copies in notes, scheduled rows or reports. */
export function progressByTask(snapshot:Snapshot,options?:{
  includeAgent?:boolean;notes?:KnowledgeNote[];lookup?:(note:string,todo:string)=>TaskScope|undefined;
}){
  snapshot = visibleWork(snapshot);
  const index=new Map<string,ProgressPoint[]>();
  const add=(taskId:string,point:ProgressPoint)=>{
    const list=index.get(taskId);
    if(list)list.push(point);
    else index.set(taskId,[point]);
  };
  const root=planRoots(snapshot);
  for(const plan of snapshot.plans){
    if(!plan.progress?.length)continue;
    const taskId=root(plan)?.taskId;
    if(!taskId)continue;
    let occurrence:ProgressPoint['occurrence'];
    try{
      const at=taskScheduleAt(snapshot,plan);
      occurrence={planId:plan.id,at,dayEnd:Date.parse(plan.scheduleDayEndAt??'')===at,title:progressPlanTitle(plan,snapshot.tasks[taskId])};
    }catch{/* Keep history readable even when an old clock is invalid. */}
    for(const point of plan.progress)add(taskId,{...point,origin:'schedule',noteId:point.progressOrigin?.noteId,occurrence});
  }
  for(const task of Object.values(snapshot.tasks)) {
    for(const point of writtenProgress(task))add(task.id,point);
  }
  if(options?.includeAgent)for(const {task,...point} of replyProgress(snapshot))add(task,point);
  if(options?.includeAgent)for(const [id,points] of agentScheduleProgress(snapshot.collaboration)){
    const taskId=snapshot.collaboration?.tasks[id]?.taskId??id;
    if(snapshot.tasks[taskId])for(const point of points)add(taskId,{id:point.id,text:point.text,at:point.at,origin:'agent'});
  }
  if(options?.lookup)for(const note of options.notes??[]){
    if(note.archivedAt)continue;
    for(const todo of note.todos??[]){
      const scope=options.lookup(note.id,todo.id);
      if(scope?.project!==snapshot.project.id)continue;
      for(const point of todo.progress??[])add(scope.task,{...point,origin:'todo',noteId:point.progressOrigin?.noteId??(point.progressOrigin?undefined:note.id),
        occurrence:{noteId:note.id,todoId:todo.id,at:Date.parse(todo.dueAt),dayEnd:todo.dayEnd,title:todo.scheduleTitle??todo.text}});
    }
  }
  for(const [id,points] of index){
    const unique=new Map(points.map(point=>[progressIdentity(point),point]));
    index.set(id,newestProgress([...unique.values()]));
  }
  return index;
}
