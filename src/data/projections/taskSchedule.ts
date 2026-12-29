import {agendaStatus,type AgendaEntry} from '../agendaSchedule';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {Snapshot} from '../types';
import {progressOccurrences,whenLabel} from './progressTargets';
import {projectTaskStatuses} from './taskStatus';
import {taskSourceTitle} from './taskReplyHistory';

/** Resolve by identity, never by title, date, or project membership. A
 * follow-up points back to the source, without taking over its reminder. */
export function taskSchedules(projects:Snapshot[],notes:KnowledgeNote[],projectId:string,taskId:string,itemId?:string){
  const project=projects.find(p=>p.project.id===projectId&&!p.project.deletedAt);
  const task=project?.tasks[taskId];
  if(!project||!task||!taskSourceTitle(project,taskId,itemId))return [];
  const source=!itemId?task.followUp:undefined;
  const parent=source&&source.projectId===projectId&&source.taskId!==taskId&&
    taskSourceTitle(project,source.taskId,source.itemId)?source:undefined;
  return progressOccurrences(projects,notes).flatMap(({slot,entry,workItemId})=>{
    if(slot.projectId!==projectId)return [];
    const direct=slot.taskId===taskId&&workItemId===itemId;
    const inherited=!direct&&!!parent&&slot.taskId===parent.taskId&&workItemId===parent.itemId&&!!entry.linkedTask;
    if(!direct&&!inherited)return [];
    const note=slot.noteId&&notes.find(n=>n.id===slot.noteId&&!n.archivedAt);
    return [{slot,primary:!!entry.linkedTask,when:whenLabel(slot),status:agendaStatus(entry),inherited,note:note?note.title:undefined}];
  }).sort((a,b)=>Number(a.inherited)-Number(b.inherited));
}
export type TaskSchedule=ReturnType<typeof taskSchedules>[number];

export function scheduleFollowUps(project:Snapshot|undefined,entry:AgendaEntry){
  const owner=entry.linkedTask;
  if(!owner||!project||project.project.id!==owner.project||entry.unavailable||entry.cancelled||
    !taskSourceTitle(project,owner.task))return [];
  const rows=Object.values(project.tasks).filter(({id,followUp:ref})=>ref?.projectId===owner.project&&
    ref.taskId===owner.task&&!ref.itemId&&id!==owner.task&&!project.collaboration?.tasks[id]?.archived);
  if(!rows.length)return [];
  const statuses=projectTaskStatuses(project);
  return rows.flatMap(({id})=>{
    const title=taskSourceTitle(project,id);
    return title?[{id,title,status:statuses.get(id)?.label}]:[];
  });
}
