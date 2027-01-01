import {taskCloseouts,type CloseoutEntry} from '../taskCloseout';
import {taskDependencyReady} from '../collaboration';
import {receiptRepairReader,type ReceiptRepair} from '../automaticReceiptRepair';
import type {Snapshot} from '../types';
import type {OverviewNode} from '../overviewTree';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {NoteSourceRef} from '../noteTaskSource';
import {manualRestarts,progressIsCurrent} from './personalActivity';
import {progressByTask,taskForTodo} from './projectProgress';

/** The five task badges also name the board columns. Keep the exact reason
 * on the closeout for actions, diagnostics and the history of each reply. */
export const taskStages = {
  pending:'待开始', running:'进行中', blocked:'受阻', review:'待确认', done:'已完成',
} as const;
export type TaskStage = keyof typeof taskStages;

function taskStage(root:CloseoutEntry,hasProgress=false,repair?:ReceiptRepair):TaskStage {
  if (root.settled) return 'done';
  if (repair) return repair.state==='needs_help'?'blocked':'running';
  if (root.query || root.pending || root.needsUpdate || root.relay?.state==='reply_pending' ||
      root.label==='等我授权' || root.label==='等我回复') return 'review';
  if (root.returned || root.relay?.state==='parallel_blocked') return 'blocked';
  if (root.label==='待推进' || root.label==='草稿') return hasProgress?'running':'pending';
  if (root.label==='进行中' || root.label==='排队中' || root.label==='发送中' ||
      root.relay?.state==='running') return 'running';
  return 'blocked';
}

/** Per render/read, never cached across journal updates. Projects may have
 * identical task IDs. A calendar appointment may also have its own outcome. */
export function projectTaskStatuses(snapshot:Snapshot,options?:Parameters<typeof progressByTask>[1]) {
  const repairs = receiptRepairReader(snapshot);
  const closeouts=taskCloseouts(snapshot);
  const restarts=manualRestarts(snapshot);
  let progress:ReturnType<typeof progressByTask>|undefined;
  const updates=()=>progress??=progressByTask(snapshot,options);
  const get=(id:string,latestAt?:string)=>{
    const state=closeouts.get(id);
    if (!state) return;
    const {root}=state;
    const repair=root.artifactId && !root.accepted && !snapshot.tasks[id].manualClosure
      ? repairs.current(id) : undefined;
    const advanced=root.label==='待推进' && progressIsCurrent(latestAt??updates().get(id)?.[0]?.at,restarts.get(id));
    let stage=taskStage(root,advanced,repair);
    const row=snapshot.collaboration?.tasks[id];
    if (stage==='pending' && row?.dependencies.some(key=>!taskDependencyReady(snapshot,id,key))) stage='blocked';
    if (!state.done && state.children.length) {
      const children=state.children.filter(child=>child.label!=='已取消').map(child=>taskStage(child));
      if (children.includes('blocked')) stage='blocked';
      else if (children.includes('review')) stage='review';
      else if (stage==='done' || stage==='pending' && children.includes('running')) stage='running';
    }
    // Cancellation and discard are historical dispositions, never successful completions.
    const label=root.label==='已废止'||root.label==='已取消'?root.label:taskStages[stage];
    return {state,repair,stage,label};
  };
  return {get,updates,restarts};
}
export type ProjectTaskStatuses=ReturnType<typeof projectTaskStatuses>;

/** Older sessions and work items may have no collaboration entry yet. */
export function overviewTaskLabel(snapshot:Snapshot,node:OverviewNode,statuses:ProjectTaskStatuses) {
  const id=node.taskId!;
  const view=!node.itemId?statuses.get(id):undefined;
  if (view && view.stage!=='pending') return view.label;
  if (node.bucket==='cancelled') return '已取消';
  if (node.bucket==='done') return taskStages.done;
  if (node.automaticReview) return taskStages.running;
  const step=node.itemId?snapshot.orchestrations?.[id]?.items[node.itemId]?.status:undefined;
  if (node.awaitingReview || step==='review' || step==='waiting_reply' || step==='waiting_permission') return taskStages.review;
  if (node.bucket==='attention' || step==='blocked' || step==='paused') return taskStages.blocked;
  return node.bucket==='running'||step==='queued'?taskStages.running:taskStages.pending;
}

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
