import {materialBoundary} from './taskPreparation';
export {materialBoundary} from './taskPreparation';
import type {KnowledgeNote} from './knowledgeNotes';
import {intakeInputId} from './noteTaskSource';
import {isBusinessTask} from './projectWorkflow';
import type {Snapshot,Task} from './types';

export function explicitTasks(note:KnowledgeNote,project:string){
  const info=note.studio?.work;
  const prior=info?.intake;
  const keys=new Set((note.relatedWork??[]).flatMap(link=>link.kind==='task'&&link.project===project?[link.task]:[]));
  if(prior&&!prior.pending&&prior.project===project&&info?.owner?.project===project)
    for(const id of prior.linked)keys.add(id);
  return keys;
}

// Only the approved goal identifies a note assignment. Changes to its display
// title, execution team, selected evidence or deadlines never grant permission
// to send it again. A selected passage or todo has its own independent identity.

const boundary='\n\n'+materialBoundary+'\n\n';
export function preparedGoal(text:string,declared?:string){
  const goal=typeof declared==='string'?declared.trim():'';
  if(goal&&(text==='目标：'+goal||text.startsWith('目标：'+goal+boundary)))return goal;
  return text.startsWith('目标：')?text.slice(3).split(boundary,1)[0].trim():'';
}
export const foldName=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');

// undefined is the project root. A new, not-yet-created group cannot match it.
export function destinationGroup(s:Snapshot,name?:string){
  if(!name?.trim())return undefined;
  return s.projectPlanning?.subprojects?.find(g=>foldName(g.name)===foldName(name))?.id??null;
}

export function openBusinessTask(s:Snapshot,t:Task){
  const state=s.collaboration?.tasks[t.id];
  return !s.project.deletedAt&&!s.deletedTasks?.[t.id]&&!t.completion&&!t.manualClosure&&state?.status!=='done'&&
    state?.status!=='cancelled'&&isBusinessTask(s,t.id);
}
export function primaryAssignment(task:Task){
  const key=task.workIntake&&intakeInputId(task.workIntake);
  return task.inputs?.find(row=>key?row.id===key:
    row.noteSource?.prepared&&(!task.noteWork||task.noteWork.request===row.id));
}

function originalGoal(task:Task,noteId?:string){
  const input=primaryAssignment(task);
  if(!input?.noteSource||noteId!==undefined&&input.noteSource.noteId!==noteId)return;
  if(task.noteGoal)return task.noteGoal;
  // Old clients stored the approved goal only inside the primary input.
  if(task.workIntake)return /^本任务范围 · ([\s\S]+?)\n来自笔记《/u.exec(input.text)?.[1].trim();
  return preparedGoal(input.text.replace(/^来自笔记《[^\n]*》\n/u,''));
}

type Scope={sub?:string|null;noteId?:string;linked?:ReadonlySet<string>};
// A title match can only suggest an explicit link. Only a verified source
// (or an already confirmed link) may route a send back to an existing task.
export function taskMatches(s:Snapshot,goal:string,{sub,noteId,linked}:Scope,includeTitles=false){
  const exact=goal.trim();
  if(!exact||sub===null)return [];
  const name=foldName(exact);
  return Object.values(s.tasks).filter(t=>t.subprojectId===sub&&(
    (noteId||includeTitles)&&originalGoal(t,noteId)===exact||
    linked?.has(t.id)&&(t.title.trim()===exact||originalGoal(t)===exact)||
    includeTitles&&foldName(t.title)===name
  )&&openBusinessTask(s,t));
}

export function existingAssignment(s:Snapshot,goal:string,scope:Scope){
  const matches=taskMatches(s,goal,scope);
  if(matches.length>1)return {ok:false,message:'本篇有多项相同目标，请在「任务与日程」中核对原任务。'};
  if(matches.length)return {ok:true,taskId:matches[0].id,dispatchMode:'joined' as const,
    message:'已有这项任务。本次未发送材料或更改安排，请在原任务中继续。'};
}
