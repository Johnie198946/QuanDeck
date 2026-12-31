import { taskKey } from '../collaboration';
import { hashText } from '../contentHash';
import { taskExecutionTurns } from '../ledgerMappings';
import { parallelView } from '../parallelTask';
import { reviewedSource } from '../parallelMemory';
import { NODE_ROUNDS } from '../semanticRouting';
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

/** A member is a source of one specific merged answer, never a reply edition.
 * A later follow-up in the same session must not inherit its sources. */
export function parallelReply(snapshot:Snapshot,taskId:string,replies:TaskReplyEdition[]) {
  const task=snapshot.tasks[taskId];
  if(!task?.parallel?.merge || !replies.length)return;
  const view=parallelView(snapshot,task);
  const master=task.routing?.master;
  if(!view?.merge || new Set(view.rows.map(row=>row.member.id)).size!==view.rows.length ||
    master && (master.groupId!==view.group.id || master.sessionId!==view.merge.id ||
      master.agentId!==view.group.coordinatorId || !master.delivered))return;
  const merge=view.merge;
  const reply=replies.find(r=>r.sessionId===merge.id && r.agentId===merge.agentId && r.runId===merge.runtime?.runId &&
    (master?r.roundId===master.delivered:r.current) && merge.rounds.some(turn=>turn.id===r.roundId && turn.reply===r.text));
  if(reply)return {reply,view};
}
export type ParallelReply=NonNullable<ReturnType<typeof parallelReply>>;

/** Read-only evidence for one assignment. A live or late session message is
 * never a substitute for a missing receipt, even when both agents are the master. */
export function memberReading(snapshot:Snapshot,taskId:string,row:ParallelReply['view']['rows'][number],prior?:number) {
  const group=snapshot.tasks[taskId]?.parallel;
  const {member}=row;
  const latest=member.round && Number.isSafeInteger(member.round) && member.round>0 && member.round<=NODE_ROUNDS ? member.round : 1;
  const round=prior??latest;
  const review=group?.reviews?.flatMap(r=>r.assessments).find(a=>a.source.memberId===member.id && a.round===round);
  const receipt=member.takeovers?.find(t=>t.round===round) ??
    group?.reviews?.flatMap(r=>r.missing??[]).find(r=>r.memberId===member.id && r.round===round);
  const agentId=review?.agentId??receipt?.agentId??member.agentId;
  const takeover=member.takeovers?.find(t=>t.round===round-1);
  function original(){
    if(!group?.merge || !group.members.includes(member) || receipt || round<1 || round>latest)return;
    if(review){
      try{
        const {session,reply}=reviewedSource(snapshot,taskId,group,review);
        if(round===latest && (!row.source || member.sessionId!==session.id || row.source.hash!==review.source.hash ||
          row.source.roundId!==reply.id) || round<latest && !session.linkedAsHistory)return;
        return {reply,runId:review.source.runId,tool:session.runtime?.connection.tool};
      }catch{return;}
    }
    // Pre-master versions have only the single frozen source.
    if(!group.reviews && round===latest && row.round && row.source && row.session)
      return {reply:row.round,runId:row.source.runId,tool:row.session.runtime?.connection.tool};
  }
  const source=original();
  return {source,latest,round,agentId,takeover,receipt,review:source?review:undefined};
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
