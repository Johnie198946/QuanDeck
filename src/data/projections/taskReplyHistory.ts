import { taskKey } from '../collaboration';
import { hashText } from '../contentHash';
import { taskExecutionTurns } from '../ledgerMappings';
import { currentRelayReply, matchesRelayReply, replyIncludesNoteInput } from '../relayReply';
import { cleanAnswer } from '../chat/privacy';
import { taskDisplayTitle } from '../taskDisplayTitle';
import type { PreparedMaterials } from '../taskPreparation';
import type { Snapshot } from '../types';
import { deletedWork } from './visibleWork';

export type TaskFollowUp = {
  projectId: string;
  taskId: string;
  itemId?: string;
  reply?: { id: string; hash: string };
};
export type TaskReplyEdition = {
  id: string;
  activityId: string;
  sessionId: string;
  runId: string;
  roundId: string;
  agentId: string;
  tool?:string;
  at: string;
  text: string;
  request?: string;
  number: number;
  current: boolean;
  confirmed: boolean;
};

// The ledger identifies *public* answers, including turns of a reused session.
// A running preview, an Agent's question or a member's intermediate work is
// never promoted to a result, even if it is the most recent text on screen.
export function taskReplyHistory(snapshot:Snapshot, taskId:string, itemId?:string): TaskReplyEdition[] {
  const key=taskKey(taskId,itemId);
  const task=snapshot.tasks[taskId];
  const item=itemId ? snapshot.orchestrations?.[taskId]?.items[itemId] : undefined;
  if (!task || snapshot.project.deletedAt || deletedWork(snapshot,taskId,itemId) ||
      (itemId && item?.rootTaskId!==taskId)) return [];
  const current=currentRelayReply(snapshot,taskId,itemId);
  const inputs=(item ?? task).inputs ?? [];
  const answers=new Map<string,TaskReplyEdition>();
  for (const {session,rt,runId,replies} of taskExecutionTurns(snapshot,key)) {
    for (const {id,round,confirmed} of replies) {
      const request=inputs.filter(i=>i.id.startsWith('qps-send-') && !i.annotationSource &&
        Date.parse(i.at)<=Date.parse(round.at) && replyIncludesNoteInput(rt,i.id,round.at)).at(-1);
      const identity={sessionId:session.id,runId,roundId:round.id};
      answers.set(id,{...identity,id,activityId:'reply:'+JSON.stringify([session.id,round.id]),
        text:round.reply,at:round.at,agentId:session.agentId,...rt?.connection?.tool&&{tool:rt.connection.tool},
        current:!!current && matchesRelayReply(current,identity),confirmed,number:0,request:request?.text});
    }
  }
  const rows=[...answers.values()];
  // The source order of replies breaks ties when the host batches events.
  rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at) || (a.sessionId===b.sessionId ?
    snapshot.sessions[a.sessionId].rounds.findIndex(r=>r.id===a.roundId)-snapshot.sessions[b.sessionId].rounds.findIndex(r=>r.id===b.roundId) : 0));
  return rows.map((row,index)=>({...row,number:index+1}));
}

export function replyMaterial(reply:TaskReplyEdition) {
  return {key:hashText(JSON.stringify([reply.id,reply.text])),kind:'data' as const,
    source:'前置任务 · 第 '+reply.number+' 轮回复（仅供参考）',text:cleanAnswer(reply.text)};
}

export function taskFollowUp(projectId:string,taskId:string,itemId?:string,reply?:TaskReplyEdition):TaskFollowUp {
  return {projectId,taskId,...(itemId && {itemId}),...(reply && {reply:{id:reply.id,hash:replyMaterial(reply).key}})};
}

// Re-read the selected identity and the exact quote at the write boundary.
// Neither the latest round nor a similarly titled task can replace the source.
export function checkedFollowUp(snapshot:Snapshot, ref:TaskFollowUp, materials?:PreparedMaterials):TaskFollowUp {
  const task=ref && snapshot.tasks[ref.taskId];
  const item=ref?.itemId ? snapshot.orchestrations?.[ref.taskId]?.items[ref.itemId] : undefined;
  const invalid=()=>{throw Error('前置任务或所选回复已变化，请重新选择。')};
  if (!ref || ref.projectId!==snapshot.project.id || snapshot.project.deletedAt ||
      !task || typeof ref.taskId!=='string' || task.id!==ref.taskId ||
      (ref.itemId!==undefined && (typeof ref.itemId!=='string' || !ref.itemId || item?.rootTaskId!==task.id)) ||
      deletedWork(snapshot,task.id,ref.itemId) || snapshot.collaboration?.tasks[taskKey(task.id,ref.itemId)]?.archived) return invalid();
  if (ref.reply===undefined) return taskFollowUp(ref.projectId,ref.taskId,ref.itemId);
  const row=taskReplyHistory(snapshot,ref.taskId,ref.itemId).find(r=>r.id===ref.reply?.id);
  if (!row) return invalid();
  const quote=replyMaterial(row);
  if (ref.reply?.hash!==quote.key || !materials?.excerpts.some(e=>
      e.key===quote.key && e.text===quote.text && e.source===quote.source && e.kind===quote.kind && !e.project && !e.note)) return invalid();
  return taskFollowUp(ref.projectId,ref.taskId,ref.itemId,row);
}

export function taskSourceTitle(snapshot:Snapshot,taskId:string,itemId?:string) {
  if (deletedWork(snapshot,taskId,itemId) || snapshot.collaboration?.tasks[taskKey(taskId,itemId)]?.archived) return;
  const task=snapshot.tasks[taskId];
  if (!task) return;
  if (!itemId) return taskDisplayTitle(task,[]);
  const item=snapshot.orchestrations?.[taskId]?.items[itemId];
  return item?.rootTaskId===taskId ? item.title : undefined;
}
