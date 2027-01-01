import {isDiscarded} from './taskClosure';
import {businessTaskFilter} from './projectWorkflow';
import {noteDueEndsDay,sameAssociation,type NoteTodo} from './noteTodos';
import {associationScope,ownerForTodo} from './projections/projectProgress';
import type { ProjectLibrary } from './projectStorage';
import type { KnowledgeNote } from './knowledgeNotes';
import {projectUpdates,writingExcerpt,type TodoUpdate} from './projectMemoryFacts';
import type { Snapshot } from './types';

function bindings(snapshot?:Snapshot) {
  if (!snapshot || snapshot.project.deletedAt) return '';
  const refs:string[][]=[];
  const include=businessTaskFilter(snapshot);
  for(const task of Object.values(snapshot.tasks)){
    if(snapshot.deletedTasks?.[task.id]||isDiscarded(task.manualClosure)||!include(task.id))continue;
    // A project can also be referenced from an appointment with no task input.
    refs.push([task.id,task.subprojectId??'']);
    for(const input of task.inputs??[]){
      const ref=input.noteSource;
      if(ref?.todoId)refs.push([task.id,ref.noteId,ref.todoId]);
    }
  }
  // A project and its groups can own appointments before they own tasks.
  return JSON.stringify([snapshot.projectPlanning?.subprojects?.map(g=>g.id),refs]);
}

export function todoLinksChanged(before:ProjectLibrary,after:ProjectLibrary) {
  return Object.keys({...before.projects,...after.projects}).some(id=>{
    const a=before.projects[id],b=after.projects[id];
    return a!==b && bindings(a)!==bindings(b);
  });
}

/** Only copy the chosen appointment, never the containing note or its other todos. */
export function todoEvidence(note:KnowledgeNote,todo:NoteTodo,taskId?:string):TodoUpdate[]{
  const due=Date.parse(todo.dueAt);
  const schedule=Number.isFinite(due)?{scheduledAt:new Date(due).toISOString(),dayEnd:noteDueEndsDay(todo,note.updatedAt)||undefined}:{};
  return projectUpdates<TodoUpdate>((todo.progress??[]).map(({id,at,text,nextStep,correctsProgressId})=>({
    id,at,text,nextStep:todo.completedAt?undefined:nextStep,correctsProgressId,origin:'todo',todoId:todo.id,noteId:note.id,
    ...(todo.association&&{association:todo.association}),associationRevision:todo.associationRevision,...schedule,
    ...(taskId?{taskId}:{title:todo.scheduleTitle??todo.text,done:!!todo.completedAt}),
  })));
}

/** The appointment exists before the first progress report. A checkbox
 * converted to a task already has a ledger schedule and is not copied here. */
function appointment(note:KnowledgeNote,todo:NoteTodo,sub?:string){
  const association=todo.association;
  if(!association||note.archivedAt||todo.follows||!Number.isFinite(Date.parse(todo.dueAt)))return;
  const title=writingExcerpt(todo.scheduleTitle??todo.text,160);
  if(!title)return;
  return {noteId:note.id,todoId:todo.id,association,associationRevision:todo.associationRevision,
    title,sub,scheduledAt:todo.dueAt,dayEnd:noteDueEndsDay(todo,note.updatedAt)||undefined,
    reservedMinutes:todo.reservedMinutes,done:!!todo.completedAt};
}
export type Appointment=NonNullable<ReturnType<typeof appointment>>;
type TodoRecords={appointments?:Appointment[];todoUpdates?:TodoUpdate[]};

/** The saved index establishes uniqueness across projects. Read only those
 * identities back from the live note. A changed binding revokes the old one. */
export function currentAppointments(snapshot:Snapshot,live?:Map<string,KnowledgeNote>,entries=snapshot.project.notebookMemory?.appointments){
  return (entries??[]).flatMap(item=>{
    const owner=associationScope([snapshot],item.association);
    if(!owner)return [];
    if(!live)return [{...item,sub:owner.subproject}];
    const note=live.get(item.noteId),todo=note?.todos?.find(t=>t.id===item.todoId);
    if(!note||!todo||!sameAssociation(todo.association,item.association)||
      todo.associationRevision!==item.associationRevision)return [];
    const row=appointment(note,todo,owner.subproject);
    return row?[row]:[];
  });
}

/** Resolve globally before projecting. An ambiguous checkbox cannot grant two
 * projects access to its progress. Recompute on binding or note changes only. */
export function projectTodoRecords(projects:Snapshot[], notes:KnowledgeNote[]) {
  const find=ownerForTodo(projects,undefined,notes);
  const records=new Map<string,TodoRecords>();
  for(const note of notes) {
    if(note.archivedAt)continue;
    for(const todo of note.todos??[]) {
      if(!todo.progress?.length&&!todo.association)continue;
      const owner=find(note.id,todo.id);
      if(!owner)continue;
      const group=records.get(owner.project)??{};
      const row=appointment(note,todo,owner.subproject);
      if(row)(group.appointments??=[]).push(row);
      const updates=todoEvidence(note,todo,'task' in owner?owner.task:undefined);
      if(updates.length)(group.todoUpdates??=[]).push(...updates);
      if(row||updates.length)records.set(owner.project,group);
    }
  }
  return records;
}

export function projectTodoProgress(library:ProjectLibrary, notes:KnowledgeNote[]) {
  const projects=Object.values(library.projects);
  const records=projectTodoRecords(projects,notes);
  let changed=false;
  for(const snapshot of projects) {
    const project=snapshot.project;
    if(project.deletedAt)continue;
    const current=project.notebookMemory,{todoUpdates,appointments}=records.get(project.id)??{};
    if(JSON.stringify(current?.todoUpdates)===JSON.stringify(todoUpdates)&&
       JSON.stringify(current?.appointments)===JSON.stringify(appointments))continue;
    const memory:NonNullable<typeof current>={...(current??{quotes:[],discussions:[]})};
    if(appointments)memory.appointments=appointments;
    else delete memory.appointments;
    if(todoUpdates)memory.todoUpdates=todoUpdates;
    else delete memory.todoUpdates;
    const copy={...project};
    if(Object.values(memory).some(value=>Array.isArray(value)?value.length:!!value))copy.notebookMemory=memory;
    else delete copy.notebookMemory;
    library.projects[project.id]={...snapshot,version:snapshot.version+1,project:copy};
    changed=true;
  }
  return changed;
}
