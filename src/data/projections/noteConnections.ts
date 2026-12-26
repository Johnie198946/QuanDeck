import type {KnowledgeNote} from '../knowledgeNotes';
import type {Snapshot,Task} from '../types';
import {scopeKey,taskKey,type WorkScope} from '../workNote';
import {progressOccurrences,whenLabel,type Occurrence} from './progressTargets';
import {subprojectOverview} from './subprojects';
import {visibleWork} from './visibleWork';

// Only explicit shortcuts live on the note. A source, an appointment and a
// project membership have different owners and must not be copied into it.
export type NoteConnection=
  | {kind:'task';project:string;task:string}
  | {kind:'schedule';key:string;project?:string;task?:string};

export function connectionId(link:NoteConnection){
  return link.kind==='task'?taskKey(link.project,link.task):JSON.stringify(['schedule',link.key,link.project,link.task]);
}

export function scheduleConnection({slot}:Occurrence):NoteConnection{
  return {kind:'schedule',key:slot.key,...slot.projectId&&{project:slot.projectId},...slot.taskId&&{task:slot.taskId}};
}

export function scheduleNotes(notes:KnowledgeNote[],row:Occurrence){
  if(row.entry.cancelled||row.entry.unavailable)return [];
  const key=connectionId(scheduleConnection(row));
  return notes.filter(n=>!n.archivedAt&&n.id!==row.slot.noteId&&n.id!==row.entry.sourceNoteId&&
    n.relatedWork?.some(link=>link.kind==='schedule'&&connectionId(link)===key));
}

export function explicitTasks(note:KnowledgeNote,project:string){
  const info=note.studio?.work;
  const prior=info?.intake;
  const keys=new Set((note.relatedWork??[]).flatMap(link=>link.kind==='task'&&link.project===project?[link.task]:[]));
  if(prior&&!prior.pending&&prior.project===project&&info?.owner?.project===project)
    for(const id of prior.linked)keys.add(id);
  return keys;
}

export function taskNotes(notes:KnowledgeNote[],project:string,task:Task){
  const sources=new Set(task.inputs?.map(input=>input.noteSource?.noteId));
  return notes.filter(n=>!n.archivedAt&&(sources.has(n.id)||n.relatedWork?.some(r=>r.kind==='task'&&r.project===project&&r.task===task.id)||
    (explicitTasks(n,project).has(task.id)&&(!n.studio?.work?.owner?.sub||task.subprojectId===n.studio.work.owner.sub))));
}

export type NoteDestination=
  | {page:'projects';id:string;taskId:string}
  | {page:'projects';id:string;documents:true}
  | {page:'home';key:string;at:number;detail:true};
export type ConnectionChoice={
  id:string;link:NoteConnection;title:string;path:string;status:string;done:boolean;intrinsic:boolean;
  target:NoteDestination;assignee?:string;changeReason?:string;scope?:WorkScope;when?:string;parentTask?:string;stamp:string;
};

export function noteConnections(note:KnowledgeNote,projects:Snapshot[],notes:KnowledgeNote[]){
  const choices:ConnectionChoice[]=[];
  const intake=note.studio?.work?.intake;
  const owner=note.studio?.work?.owner;
  const directTasks=new Set<string>();
  const available=projects.filter(s=>s.project.id&&!s.project.deletedAt).map(visibleWork);
  for(const snapshot of available){
    const project=snapshot.project.id;
    const {groups,loose}=subprojectOverview(snapshot);
    for(const group of [{id:'',name:'',tasks:loose},...groups])for(const {task,state,label,done,assignee,changeReason} of group.tasks){
      if(state?.archived||state?.status==='cancelled'&&!task.manualClosure)continue;
      const id=taskKey(project,task.id);
      const intrinsic=!!task.inputs?.some(i=>i.noteSource?.noteId===note.id)||
        !!(intake&&!intake.pending&&intake.project===project&&owner?.project===project&&(!owner.sub||owner.sub===task.subprojectId)&&intake.linked.includes(task.id));
      if(intrinsic)directTasks.add(id);
      const scope={project,sub:group.id||undefined};
      const path=[snapshot.project.name,group.name].filter(Boolean).join(' / ');
      choices.push({id,title:task.title,path,status:label,done,intrinsic,scope,assignee,changeReason,
        link:{kind:'task',project,task:task.id},target:{page:'projects',id:project,taskId:task.id},
        stamp:JSON.stringify([scopeKey(scope),task.title,state?.version,label,path,assignee])});
    }
  }
  for(const row of progressOccurrences(available,notes)){
    const {slot,entry,path}=row;
    const project=slot.projectId;
    const link=scheduleConnection(row);
    const intrinsic=slot.noteId===note.id||entry.sourceNoteId===note.id||!!row.task&&directTasks.has(row.task);
    const scope=project?{project,sub:slot.subprojectId}:undefined;
    choices.push({id:connectionId(link),link,scope,title:slot.title,path:row.task&&path.endsWith(' / '+slot.title)?path.slice(0,-slot.title.length-3):path,
      status:entry.done?'已完成':'待办',done:entry.done,when:whenLabel(slot),intrinsic,parentTask:row.task||undefined,
      target:{page:'home',key:slot.key,at:slot.at,detail:true},stamp:JSON.stringify([slot,entry.done,path])});
  }
  return choices;
}

export type ConnectionEdit={before:NoteConnection[];after:NoteConnection[];choices:ConnectionChoice[];projects:Snapshot[]};
export function applyConnections(note:KnowledgeNote,notes:KnowledgeNote[],edit:ConnectionEdit){
  const {before,after,choices,projects}=edit;
  const same=(a:NoteConnection[],b:NoteConnection[])=>JSON.stringify(a.map(connectionId))===JSON.stringify(b.map(connectionId));
  const current=note.relatedWork??[];
  if(same(current,after))return;
  if(!same(current,before))throw Error('这篇笔记的关联已变化，请重新打开核对。');
  const old=new Set(current.map(connectionId));
  const checked=new Map(choices.map(row=>[row.id,row]));
  const live=new Map(noteConnections(note,projects,notes).map(row=>[row.id,row]));
  const unique=new Map<string,NoteConnection>();
  for(const link of after){
    const key=connectionId(link);
    if(old.has(key)){unique.set(key,link);continue}
    const row=live.get(key);
    if(!row||row.stamp!==checked.get(key)?.stamp||row.intrinsic)
      throw Error('任务或日程已有变化，请重新打开后核对。');
    unique.set(key,row.link);
  }
  if(unique.size)note.relatedWork=[...unique.values()];
  else delete note.relatedWork;
}
