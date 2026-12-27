import {taskCloseouts,type CloseoutEntry} from '../taskCloseout';
import {currentReceiptRepair,type ReceiptRepair} from '../automaticReceiptRepair';
import type {Snapshot} from '../types';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {NoteSourceRef} from '../noteTaskSource';
import {manualRestarts,progressIsCurrent} from './personalActivity';
import {progressByTask,taskForTodo} from './projectProgress';

/** A business badge is independent of the board column, next action and
 * responsible person. Never use it as an authorization or completion flag. */
export function taskStatus(root:CloseoutEntry,hasProgress=false,repair?:ReceiptRepair) {
  if (root.query) return root.query.label;
  if (root.accepted) return '已完成';
  if (repair) return repair.state==='needs_help'?'受阻':'补齐中';
  if (root.label==='待修改') return '待返工';
  if (root.label==='等待条件') return '受阻';
  if (root.label==='待推进') return hasProgress?'进行中':'待开始';
  return root.label;
}

/** Per render/read, never cached across journal updates. Projects may have
 * identical task IDs. A calendar appointment may also have its own outcome. */
export function projectTaskStatuses(snapshot:Snapshot,options?:Parameters<typeof progressByTask>[1]) {
  const closeouts=taskCloseouts(snapshot);
  const restarts=manualRestarts(snapshot);
  let progress:ReturnType<typeof progressByTask>|undefined;
  const updates=()=>progress??=progressByTask(snapshot,options);
  const get=(id:string,latestAt?:string)=>{
    const state=closeouts.get(id);
    if (!state) return;
    const {root}=state;
    const repair=root.artifactId && !root.accepted && !snapshot.tasks[id].manualClosure
      ? currentReceiptRepair(snapshot,id) : undefined;
    const advanced=root.label==='待推进' && progressIsCurrent(latestAt??updates().get(id)?.[0]?.at,restarts.get(id));
    return {state,repair,label:taskStatus(root,advanced,repair)};
  };
  return {get,updates,restarts};
}
export type ProjectTaskStatuses=ReturnType<typeof projectTaskStatuses>;

export function statusLookup(projects:Snapshot[],notes:KnowledgeNote[],legacy?:ReadonlyMap<string,NoteSourceRef>) {
  const ownerOf=taskForTodo(projects,legacy,notes);
  const cache=new Map<Snapshot,ProjectTaskStatuses>();
  const statuses=(snapshot:Snapshot)=>{
    let view=cache.get(snapshot);
    if (!view) {
      view=projectTaskStatuses(snapshot,{notes,lookup:ownerOf});
      cache.set(snapshot,view);
    }
    return view;
  };
  return {ownerOf,statuses};
}
