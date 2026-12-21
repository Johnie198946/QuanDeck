import {isDiscarded} from './taskClosure';
import { taskForTodo } from './projections/projectProgress';
import type { ProjectLibrary } from './projectStorage';
import type { KnowledgeNote } from './knowledgeNotes';
import type { TodoUpdate } from './projectMemoryFacts';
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
  return refs.length ? JSON.stringify(refs) : '';
}

export function todoLinksChanged(before:ProjectLibrary,after:ProjectLibrary) {
  return Object.keys({...before.projects,...after.projects}).some(id=>{
    const a=before.projects[id],b=after.projects[id];
    return a!==b && bindings(a)!==bindings(b);
  });
}

/** Resolve globally before projecting. An ambiguous checkbox cannot grant two
 * projects access to its progress. Recompute on binding or note changes only. */
export function projectTodoProgress(library:ProjectLibrary, notes:KnowledgeNote[]) {
  const projects=Object.values(library.projects);
  const find=taskForTodo(projects,undefined,notes);
  const updates=new Map<string,TodoUpdate[]>();
  for(const note of notes) {
    if(note.archivedAt)continue;
    for(const todo of note.todos??[]) {
      if(!todo.progress?.length)continue;
      const owner=find(note.id,todo.id);
      if(!owner)continue;
      const entries=updates.get(owner.project)??[];
      for(const {id,at,text,correctsProgressId} of todo.progress)
        entries.push({id,at,text,correctsProgressId,origin:'todo',taskId:owner.task,todoId:todo.id,noteId:note.id});
      updates.set(owner.project,entries);
    }
  }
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
