import type {KnowledgeNote} from '../knowledgeNotes';
import {scheduleNoteDate} from '../noteTodos';
import {hashText} from '../contentHash';
import type {Snapshot} from '../types';
import type {Studio,StudioTurn} from '../travelStudio';
import {scopeKey,type WorkScope} from '../workNote';
import {ownerForTodo} from './projectProgress';

export type ScheduleBinding={scope:WorkScope;stamp:string;prior?:ReadonlySet<string>};

/** A calendar page groups entries by day, not by owner. Resolve each original
 * checkbox using the same global lookup as progress. An explicit note owner
 * always wins. A partial match can label related projects but grants no scope. */
export function scheduleNoteProjects(note:KnowledgeNote,projects:Snapshot[]){
  if(!scheduleNoteDate(note.id)||note.archivedAt||note.specProjectId||note.studio?.work?.owner||
    note.studio?.kind==='travel'||note.projectTripPlan||!note.todos?.length)return;
  const find=ownerForTodo(projects,undefined,[note]);
  const paths=new Map<string,string>();
  const ids=new Set<string>();
  let scope:WorkScope|undefined,unresolved=false;
  const sources:[string,string|undefined,number][]=[];
  for(const todo of note.todos){
    if(todo.follows)continue;
    const owner=find(note.id,todo.id);
    if(!owner||ids.has(todo.id)){unresolved=true;continue}
    ids.add(todo.id);
    const task='task' in owner?owner.task:undefined;
    const next={project:owner.project,...owner.subproject&&{sub:owner.subproject}};
    paths.set(scopeKey(next),[owner.projectName,owner.subprojectName].filter(Boolean).join(' / '));
    scope=next;
    sources.push([todo.id,task,todo.associationRevision??0]);
  }
  if(!scope)return;
  const names=[...paths.values()];
  const unique=!unresolved&&paths.size===1;
  // A prior opt-out, explicit work setup or pending transfer must not be
  // silently undone. Never turn a read-only calendar link into note membership.
  let binding:ScheduleBinding|undefined;
  if(unique&&!note.studio?.work&&!note.studio?.membershipRevision){
    // Appending another appointment in the same project preserves earlier
    // exchanges only while all of their original sources are still present.
    // A pending receipt must match the complete current set, never a prefix.
    const prior=new Set<string>();
    let stamp=hashText(JSON.stringify([note.id,scopeKey(scope)]));
    for(const source of sources){
      stamp=hashText(JSON.stringify([stamp,...source]));
      prior.add(stamp);
    }
    prior.delete(stamp);
    binding={scope,stamp,prior};
  }
  const label=unique?names[0]:names.length===1?'日程 · '+names[0]:names.length+' 个日程项目';
  const title='日程关联 · '+names.join('、')+(unresolved?'（另有未归属或失效的日程）':'');
  return {label,title,binding};
}

/** Never persist this view. It is only for assembling the current exchange.
 * Personal turns and earlier bindings stay in the note and out of this packet. */
export function scheduleConversation(studio:Studio,binding?:ScheduleBinding):Studio{
  if(!binding||studio.kind!=='note')return studio;
  const key=scopeKey(binding.scope);
  return {...studio,work:{owner:binding.scope,refs:[]},turns:studio.turns.filter(t=>
    t.memoryScope===key&&t.scheduleStamp&&(t.scheduleStamp===binding.stamp||binding.prior?.has(t.scheduleStamp)))};
}

export function checkScheduleBinding(note:KnowledgeNote|undefined,projects:Snapshot[],turn:Pick<StudioTurn,'scheduleStamp'|'memoryScope'>){
  const current=note&&scheduleNoteProjects(note,projects)?.binding;
  if(!current||current.stamp!==turn.scheduleStamp||scopeKey(current.scope)!==turn.memoryScope)
    throw Error('日程的关联项目已变化，请在当前笔记重新提问。');
  return current;
}
