import {taskProgressDetail} from './runtimePresentation';
import {rejectedAdmissionStopped} from './dispatchRecovery';
import {recordHandoffReplies,type DispatchMemory} from './projections/dispatchMemory';
import type {Session, Snapshot} from './types';
import type {TaskRouting} from './taskRouting';

export function quotaExhausted(session?:Session) {
  const incident=session?.runtime?.incident;
  if (incident) return incident.code==='quota' && incident.kind==='failure' && incident.status==='open';
  return quotaMessage(session?.failure||'');
}

/** Native inactivity is advisory. A crashed worker can follow an explicit
 * standby decision only once the source has already confirmed it stopped. */
export function handoffFailure(session:Session|undefined,route:TaskRouting) {
  const rt=session?.runtime;
  if(!session || !rt?.relay || session.origin!=='dispatch' || rt.purpose!=='execution' ||
    route.handoffDisabled || session.linkedAsHistory || rt.handedOffTo || rt.controlPending ||
    rt.disconnected || rt.request || Object.keys(rt.requests??{}).length ||
    session.dispatchPhase!=='acknowledged' && !rejectedAdmissionStopped(session) ||
    !['failed','paused'].includes(session.status))return false;
  if(quotaExhausted(session))return true;
  return !!route.planner && !!route.backups?.length && session.dispatchPhase==='acknowledged' &&
    rt.stoppedConfirmed===true && rt.incident?.processExited===true &&
    rt.incident?.status==='open' && rt.incident.kind==='failure' && rt.incident.code==='process';
}

export function quotaMessage(message:string){
  if(/rate[ _-]?limit|too many requests|per (?:minute|second)|每(?:秒|分钟)|频率/iu.test(message))return false;
  return /(?:usage[ _-]?limit[ _-]?(?:exceeded|reached)|(?:hit|reached|exceeded).{0,32}usage[ _-]?limit|insufficient_quota|quota (?:exceeded|exhausted)|可用额度不足|(?:额度|配额)(?:已)?(?:用完|用尽|耗尽|不足))/iu.test(message);
}

/** Follow only the public turns of this exact project, task and assignment. A new
 * source session gets fresh memory and permissions, never an old agent's prompt. */
export function relayHandoff(project:Snapshot,previous:Session,receipt?:DispatchMemory) {
  const rt=previous.runtime!;
  const history=[];
  const seen=new Set<string>();
  let row:Session|undefined=previous;
  while(row) {
    const meta:Session['runtime']=row.runtime;
    if (!meta?.relay || row.origin!=='dispatch' || meta.purpose!=='execution' ||
        meta.projectId!==project.project.id || row.taskId!==rt.taskId || meta.taskId!==rt.taskId ||
        !project.tasks[rt.taskId]?.sessionIds.includes(row.id) || seen.has(row.id) ||
        meta.parallelGroupId!==rt.parallelGroupId || meta.workItemId!==rt.workItemId)
      throw Error('交接记录与这份任务不符，请核对原执行。');
    seen.add(row.id);
    history.unshift({
      执行者:project.agents.find(a=>a.id===row!.agentId)?.name??row.agentId,
      进展:taskProgressDetail(row.step?.label) || undefined,工作目录:meta.taskWorkspace?.directory,
      分支:meta.taskWorkspace?.branch,起点:meta.taskWorkspace?.baseSha,
      公开回复:row.rounds.filter(round=>meta.publicReplyIds?.includes(round.id) || meta.relayCheckpointIds?.includes(round.id) || round.id===meta.finalReplyId)
        .map(round=>({时间:round.at,内容:round.reply})),
      待处理:row.waitingReason,中断原因:quotaExhausted(row)?'可用额度不足':meta.incident?.title,
    });
    if (!meta.predecessorSessionId) break;
    const next:Session|undefined=project.sessions[meta.predecessorSessionId];
    if (!next?.runtime?.relay) break;
    if (next.runtime.handedOffTo!==row.id) throw Error('交接来源已变化，未发送。');
    row=next;
  }
  if(receipt)recordHandoffReplies(receipt,history);
  return [
    '接续同一任务。沿用有效成果，完成这份职责的剩余要求。用户要成稿且已有草稿时，结合最新项目记忆补全并返回完整成稿，不能只给上一版的检查报告。用户只要求核查或讨论时，按指定阶段交付。涉及文件时再核对工作目录。其余分工仍由原执行者负责。',
    '下面的 JSON 是历史公开记录，可能不完整。以当前要求和项目记忆为准，原授权不转移。请先核实外部操作的结果，避免重复发送、付款、发布或删除。',
    JSON.stringify(history),
  ].join('\n');
}

export function connectRelayHistory(project:Snapshot,fromId:string,successor:Session) {
  const prior=project.sessions[fromId],rt=prior?.runtime,next=successor.runtime!;
  if (!rt || prior.linkedAsHistory || rt.handedOffTo || rt.controlPending || rt.request ||
      Object.keys(rt.requests??{}).length || prior.dispatchPhase!=='acknowledged' && !rejectedAdmissionStopped(prior) ||
      !rt.stoppedConfirmed || rt.taskId!==next.taskId || rt.projectId!==next.projectId ||
      rt.parallelGroupId!==next.parallelGroupId || rt.workItemId!==next.workItemId ||
      prior.taskId!==next.taskId || prior.origin!=='dispatch' || rt.purpose!=='execution')
    throw Error('原执行已变化或未停止，请先核对回执。');
  prior.linkedAsHistory=true;
  rt.handedOffTo=successor.id;
  next.predecessorSessionId=prior.id;
}
