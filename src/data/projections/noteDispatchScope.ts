import type {KnowledgeNote} from '../knowledgeNotes';
import {scheduleNoteDate} from '../noteTodos';
import type {NoteSourceRef} from '../noteTaskSource';
import type {Snapshot} from '../types';
import {scopeKey,type WorkScope} from '../workNote';
import {analysisNoteId,isAnalysisNoteId} from '../projectAnalysisIdentity';
import {associationScope} from './projectProgress';
import {connectionId,noteConnections} from './noteConnections';

type Source = Partial<NoteSourceRef> & {
  localDraft?:boolean;
  scopeTodoId?:string;
  preparation?:{project?:string;sub?:string};
  fromWork?:{projectId:string;taskIds?:string[]};
  continueFrom?:{projectId:string;artifactId:string};
};
export type DestinationHint = {
  scope?:WorkScope;
  via?:'笔记归属'|'项目文档'|'关联日程'|'关联任务'|'原任务'|'原回答'|'任务草稿';
  choose?:boolean;
  chooseSub?:boolean;
};

export function checkDispatchScope(before:DestinationHint,now:DestinationHint){
  if(scopeKey(before.scope)!==scopeKey(now.scope)||!!before.chooseSub!==!!now.chooseSub||!!before.choose!==!!now.choose)
    throw Error('关联项目已有变化，请重新选择项目或子项目。');
}

export function dispatchProjects(active:Snapshot,others:Snapshot[]){
  return [active,...others.filter(s=>s.project.id!==active.project.id)].filter(s=>s.project.id&&!s.project.deletedAt);
}

// Only a generated, still-intact one-item calendar page can stand for the
// request. Never pick the first line of a normal note or another day's item.
export function arrangementAppointment(note:KnowledgeNote){
  const todo=note.todos?.length===1?note.todos[0]:undefined;
  const date=scheduleNoteDate(note.id);
  if(!date||note.title!=='日程待办 · '+date||!todo?.scheduleLine||todo.completedAt||todo.follows||
    !todo.text.trim()||todo.text.length>160||!Number.isFinite(Date.parse(todo.dueAt))||
    note.body.split('\n')[todo.lineIndex]!==todo.scheduleLine)return;
  return todo;
}

export function noteOwner(note:KnowledgeNote,projects:Snapshot[]):WorkScope|undefined{
  if(note.specProjectId)return {project:note.specProjectId};
  if(isAnalysisNoteId(note.id)){
    const project=projects.find(s=>analysisNoteId(s.project.id)===note.id)?.project.id;
    return project?{project}:undefined;
  }
  return note.studio?.work?.owner;
}

// A pending batch or an explicitly reviewed destination takes precedence at
// the caller. No title, quoted text, reference material or last send changes
// the owner. Keep a missing ID so the picker can require a fresh selection.
export function noteDispatchScope(note:KnowledgeNote,projects:Snapshot[],notes:KnowledgeNote[],source:Source={}):DestinationHint{
  const owner=noteOwner(note,projects);
  const {preparation,fromWork,continueFrom,receiptSource,answerRef}=source;
  if(preparation?.project)return {scope:{project:preparation.project,sub:preparation.sub},via:'任务草稿'};
  const bound=fromWork?.projectId??continueFrom?.projectId??receiptSource?.projectId??answerRef?.projectId;
  if(bound){
    const ids=fromWork?.taskIds??(receiptSource?[receiptSource.taskId]:[]);
    if(ids.length){
      const rows=ids.map(taskId=>associationScope(projects,{projectId:bound,taskId}));
      if(rows.every(r=>r&&r.subproject===rows[0]?.subproject))
        return {scope:{project:bound,sub:rows[0]?.subproject},via:'原任务'};
      return {scope:{project:bound},via:'原任务',chooseSub:true};
    }
    return {scope:owner?.project===bound?owner:{project:bound},via:answerRef?'原回答':'原任务'};
  }
  // A linked appointment intentionally has no outgoing todoId. Its line may
  // select a destination but must never acquire a second completion link.
  const todoId=source.scopeTodoId??source.todoId;
  const todo=note.todos?.find(t=>todoId?t.id===todoId:
    !source.localDraft&&!source.selection?.quote.includes('\n')&&!source.prepared&&!source.ideaRun&&!source.answerRef&&!t.follows&&t.lineIndex===source.lineIndex);
  if(source.scopeTodoId&&!todo?.association)return {choose:true};
  if(todo?.association){
    const row=associationScope(projects,todo.association);
    return row?{scope:{project:row.project,sub:row.subproject},via:'关联日程'}:{choose:true};
  }
  if(owner)return {scope:owner,via:note.specProjectId||isAnalysisNoteId(note.id)?'项目文档':'笔记归属'};
  if(isAnalysisNoteId(note.id))return {choose:true};
  const appointment=todo??(source.lineIndex===undefined&&!source.localDraft?arrangementAppointment(note):undefined);
  if(appointment?.sourceNoteId&&!appointment.association){
    const parent=notes.find(n=>n.id===appointment.sourceNoteId&&!n.archivedAt);
    const scope=parent&&noteOwner(parent,projects);
    if(scope)return {scope,via:'关联日程'};
  }
  const links=new Set(note.relatedWork?.map(connectionId));
  let first:WorkScope|undefined,via:DestinationHint['via'],chooseSub=false;
  for(const row of noteConnections(note,projects,notes)){
    if(!row.scope||!row.intrinsic&&!links.has(row.id))continue;
    // A day page may hold unrelated appointments. Only an exact task input
    // or a deliberate note-level link can scope a standalone unbound item.
    if(todo?.scheduleLine&&!links.has(row.id)){
      const link=row.link;
      if(link.kind!=='task')continue;
      const task=projects.find(s=>s.project.id===link.project)?.tasks[link.task];
      if(!task?.inputs?.some(i=>i.noteSource?.noteId===note.id&&i.noteSource.todoId===todo.id))continue;
    }
    if(first&&row.scope.project!==first.project)return {choose:true};
    if(first&&row.scope.sub!==first.sub)chooseSub=true;
    first??=row.scope;
    via??=row.link.kind==='task'?'关联任务':'关联日程';
  }
  if(first)return chooseSub?{scope:{project:first.project},via,chooseSub:true}:{scope:first,via};
  return (links.size||note.todos?.some(t=>t.association)?{choose:true}:{});
}
