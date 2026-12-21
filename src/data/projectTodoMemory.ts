import {isDiscarded} from './taskClosure';
import {noteDueEndsDay,type NoteTodo} from './noteTodos';
import { ownerForTodo } from './projections/projectProgress';
import type { ProjectLibrary } from './projectStorage';
import type { KnowledgeNote } from './knowledgeNotes';
import {projectUpdates,type TodoUpdate} from './projectMemoryFacts';
import type { Snapshot } from './types';

function bindings(snapshot?:Snapshot) {
  if (!snapshot || snapshot.project.deletedAt) return '';
  const refs:string[][]=[];
  for(const task of Object.values(snapshot.tasks)){
    if(snapshot.deletedTasks?.[task.id]||snapshot.collaboration?.tasks[task.id]?.archived||isDiscarded(task.manualClosure))continue;
    // A project can also be referenced from an appointment with no task input.
    refs.push([task.id]);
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
    ...(todo.association&&{association:todo.association}),...schedule,
    ...(taskId?{taskId}:{title:todo.scheduleTitle??todo.text,done:!!todo.completedAt}),
  })));
}

/** Resolve globally before projecting. An ambiguous checkbox cannot grant two
 * projects access to its progress. Recompute on binding or note changes only. */
export function projectTodoUpdates(projects:Snapshot[], notes:KnowledgeNote[]) {
  const find=ownerForTodo(projects,undefined,notes);
  const updates=new Map<string,TodoUpdate[]>();
  for(const note of notes) {
    if(note.archivedAt)continue;
    for(const todo of note.todos??[]) {
      if(!todo.progress?.length)continue;
      const owner=find(note.id,todo.id);
      if(!owner)continue;
      const entries=updates.get(owner.project)??[];
      entries.push(...todoEvidence(note,todo,'task' in owner?owner.task:undefined));
      if(entries.length)updates.set(owner.project,entries);
    }
  }
  return updates;
}

export function projectTodoProgress(library:ProjectLibrary, notes:KnowledgeNote[]) {
  const projects=Object.values(library.projects);
  const updates=projectTodoUpdates(projects,notes);
  let changed=false;
  for(const snapshot of projects) {
    const project=snapshot.project;
    if(project.deletedAt)continue;
    const current=project.notebookMemory, entries=updates.get(project.id);
    if(JSON.stringify(current?.todoUpdates)===JSON.stringify(entries))continue;
    const memory:NonNullable<typeof current>={...(current??{quotes:[],discussions:[]})};
    if(entries)memory.todoUpdates=entries;
    else delete memory.todoUpdates;
    const copy={...project};
    if(Object.values(memory).some(value=>Array.isArray(value)?value.length:!!value))copy.notebookMemory=memory;
    else delete copy.notebookMemory;
    library.projects[project.id]={...snapshot,version:snapshot.version+1,project:copy};
    changed=true;
  }
  return changed;
}
