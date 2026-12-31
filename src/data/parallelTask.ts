import {hashText} from './contentHash';
import type {DecisionReceipt} from './taskRouting';
import {taskDependencyReady} from './collaboration';
import {canRetryDispatch} from './dispatchRecovery';
import {relayReplyRound} from './relayRound';
import type {Snapshot, Session, Task} from './types';

export interface ParallelAssignment {
  agentId:string;
  instruction:string;
  requested?:string;
  boundary?:string;
  quote?:string;
  /** Verbatim excerpts selected by the master as part of this assignment. */
  evidence?:string[];
}
export interface ParallelPlan { assignments:ParallelAssignment[]; coordinatorId:string }
/** A stopped attempt and the new work item reserved for the original coordinator. */
export interface NodeTakeover {
  sessionId:string;
  agentId:string;
  round:number;
  reason:string;
  itemId:string;
  at:string;
}
export interface ParallelMember extends ParallelAssignment {
  initialAgentId?:string;
  takeovers?:NodeTakeover[];
  round?:number;
  frozen?:ParallelSource;
  adjustment?:string;
  /** A correction has a new physical work item while the responsibility stays stable. */
  revision?:{itemId:string;source?:ParallelSource;instruction:string};
  id:string;
  sessionId:string;
}
export interface ParallelSource {
  memberId:string;
  sessionId:string;
  runId:string;
  roundId:string;
  hash:string;
}
export interface ParallelTask {
  id:string;
  createdAt:string;
  coordinatorId:string;
  members:ParallelMember[];
  scopeHash:string;
  memoryHash:string;
  directory?:string;
  reference?:string;
  attention?:{stamp:string;message:string};
  reviews?:import('./semanticRouting').MasterReview[];
  review?:{receipt:DecisionReceipt;stamp:string;memoryHash:string;sources:ParallelSource[]};
  /** Sources cover all adopted rounds. Pending includes partial work retained but still needing independent checks. */
  merge?:{overlaps?:string[];sessionId:string; sources:ParallelSource[]; omitted:string[]; pending?:string[]; at:string};
}
export type ParallelCommand =
  | {kind:'continue';groupId:string;turn:string}
  | {kind:'start'; expectedScope:string; plan:ParallelPlan; reference?:string}
  | {kind:'merge'; groupId:string; expectedSources:string; allowPartial?:boolean; coordinatorId:string}
  | {kind:'handoff'; groupId:string; sessionId:string; targetAgentId:string}
  | {kind:'retry'; groupId:string; sessionId:string};

export const MAX_PARTICIPANTS = 4;

export function validateParallelPlan(plan:ParallelPlan) {
  const rows=plan?.assignments;
  if (!Array.isArray(rows) || rows.length<1 || rows.length>MAX_PARTICIPANTS) throw Error('请安排 1 至 4 份分工。');
  const seen=new Set<string>();
  const assignments=rows.map(row=>{
    if (!row || typeof row.agentId!=='string' || !row.agentId || row.agentId.length>200 ||
      Object.prototype.hasOwnProperty.call(Object.prototype,row.agentId) || seen.has(row.agentId)) throw Error('每份分工需要选择不同的 Agent。');
    seen.add(row.agentId);
    if (typeof row.instruction!=='string'||!row.instruction.trim()||row.instruction.length>1200)
      throw Error('请填写每个 Agent 的分工，每份最多 1200 字。');
    return {agentId:row.agentId,instruction:row.instruction.trim()};
  });
  if (typeof plan.coordinatorId!=='string' || !plan.coordinatorId || plan.coordinatorId.length>200 ||
      Object.prototype.hasOwnProperty.call(Object.prototype,plan.coordinatorId)) throw Error('请选择一位主 Agent。');
  return {assignments,coordinatorId:plan.coordinatorId};
}

// Session progress and resolving a connection do not change the user's request.
export function parallelScope(project:Snapshot,task:Task,includeImmediate=false) {
  const unit=project.collaboration?.tasks[task.id];
  return hashText(JSON.stringify([project.project.id,task.id,task.originalTitle||task.title,task.subprojectId,
    unit?.specRevision,task.inputs,task.attachments,task.brief,task.sourceDirectory?.path,
    !includeImmediate && project.plans.some(p=>p.id===task.schedulePlanId && p.timing==='immediate')?undefined:task.schedulePlanId]));
}

export function parallelTaskIssue(project:Snapshot,task:Task,starting=false) {
  const unit=project.collaboration?.tasks[task.id];
  if (project.project.deletedAt || project.deletedTasks?.[task.id] || task.completion || task.manualClosure ||
      unit?.archived || unit?.latestSubmissionId || unit?.activeRunId ||
      unit?.acceptedArtifactId || unit?.blockReason || (unit && !['ready','draft'].includes(unit.status)))
    return '请在可开始的 Agent 任务上安排并行分工。';
  if (unit?.dependencies.some(id=>!taskDependencyReady(project,task.id,id)) ||
      Object.values(project.orchestrations?.[task.id]?.items??{}).some(item=>item.status!=='cancelled'))
    return '这项任务已有前置要求或子任务，请先处理原分工。';
  if (starting && (task.parallel || Object.values(project.sessions).some(s=>s.taskId===task.id &&
      !s.linkedAsHistory && !s.runtime?.retiredOnReopen && s.origin==='dispatch' && (!s.runtime || s.runtime.purpose==='execution'))))
    return '任务已有执行记录，请在原任务中查看。';
}

function parallelSession(project:Snapshot,task:Task,member:Pick<ParallelMember,'sessionId'|'agentId'|'revision'> & {id?:string}) {
  const session=project.sessions[member.sessionId], rt=session?.runtime;
  if (!task.parallel || !member.sessionId || !task.sessionIds.includes(member.sessionId) ||
      session?.id!==member.sessionId || session.agentId!==member.agentId || session.taskId!==task.id ||
      session.linkedAsHistory || !rt?.relay || rt.purpose!=='execution' || rt.projectId!==project.project.id ||
      rt.taskId!==task.id || rt.parallelGroupId!==task.parallel?.id || rt.workItemId!==(member.revision?.itemId??member.id) ||
      !rt.dispatchId || session.dispatchId!==rt.dispatchId || rt.projectInputPin?.projectId!==project.project.id ||
      rt.projectInputPin.taskKey!==task.id || !rt.projectInputPin.indexHash ||
      (task.parallel.directory && rt.connection.projectPath!==task.parallel.directory)) return;
  return session;
}

/** Resolve a live execution to its stable assignment, including after handoff or revision. */
export function runningMember(project:Snapshot,task:Task,sessionId:string) {
  const member=task.parallel?.members.find(part=>part.sessionId===sessionId);
  return member && parallelSession(project,task,member) ? member : undefined;
}

export function parallelMergeSession(project:Snapshot,task:Task) {
  const group=task.parallel;
  if (group?.merge) return parallelSession(project,task,{sessionId:group.merge.sessionId,agentId:group.coordinatorId});
}

function memberState(session?:Session) {
  if (!session) return '记录待核对';
  if (session.dispatchPhase==='unknown') return '受理待核对';
  if (session.dispatchPhase==='rejected') return '未发送';
  if (session.dispatchPhase==='submitting') return '正在发送';
  if (session.runtime?.disconnected) return '连接中断';
  if (session.runtime?.request) return session.runtime.request.kind==='permission'?'等待授权':'等待回答';
  return ({pending:'等待受理',queued:'排队中',running:'执行中',paused:'已暂停',waiting_reply:'等待答复',
    waiting_permission:'等待授权',failed:'执行失败',cancelled:'已取消',archived:'已归档'})[session.status];
}

function sourceRound(session:Session,group:ParallelTask,memberId:string) {
  const sources=group.merge?.sources ?? group.review?.sources;
  const prior=group.members.find(m=>m.id===memberId)?.frozen ?? sources?.find(row=>row.memberId===memberId && row.sessionId===session.id);
  if(!prior) {
    const rt=session.runtime;
    const reply=relayReplyRound(session) ?? (rt?.nodeFinished && rt.nodeReleaseError &&
      !rt.request && !rt.controlPending && !rt.disconnected && !Object.keys(rt.requests??{}).length &&
      session.dispatchPhase==='acknowledged' ? session.rounds.find(r=>r.id===rt.nodeFinished) : undefined);
    return group.merge || group.reviews && (!session.runtime?.nodeFinished || session.runtime.nodeFinished!==reply?.id)
      ? undefined : reply;
  }
  if(prior.sessionId!==session.id || prior.memberId!==memberId)return;
  const rt=session.runtime;
  if(!rt?.stoppedConfirmed || prior.runId!==rt.runId || session.dispatchPhase!=='acknowledged' ||
     rt.request || rt.controlPending || rt.disconnected || Object.keys(rt.requests??{}).length)return;
  return session.rounds.find(r=>r.id===prior.roundId && hashText(r.reply)===prior.hash);
}

/** One projection for the drawer, board and merge command. Never choose a winner by completion order. */
export function parallelView(project:Snapshot,task:Task) {
  const group=task.parallel;
  if (!group || !Array.isArray(group.members) || group.members.length<1 || group.members.length>MAX_PARTICIPANTS ||
      group.members.some(member=>!member?.id || !member.agentId || !member.sessionId)) return;
  const rows=group.members.map(member=>{
    const session=parallelSession(project,task,member);
    // A late turn on an archived session must not rewrite the evidence under
    // review or the inputs of a merge that has already started.
    const round=session && sourceRound(session,group,member.id);
    const source:ParallelSource|undefined=round && session?.runtime?.runId ? {
      memberId:member.id,sessionId:session.id,runId:session.runtime.runId,roundId:round.id,hash:hashText(round.reply),
    } : undefined;
    const retryable=!!session && (canRetryDispatch(session) || !!session.runtime?.nodeReleased && !!session.runtime.nodeStopReason) && !session.runtime?.request && !session.runtime?.controlPending &&
      !session.runtime?.disconnected && !Object.keys(session.runtime?.requests??{}).length;
    return {member,session,source,round,retryable,
      label:source?'已回复':memberState(session),
      name:project.agents.find(a=>a.id===member.agentId)?.name||member.agentId};
  });
  const sources=rows.flatMap(row=>row.source?[row.source]:[]);
  const omitted=rows.filter(row=>!row.source).map(row=>row.member.id);
  const ready=(sources.length>0 || !!group.reviews) && new Set(sources.map(source=>source.runId)).size===sources.length &&
    rows.every(row=>row.source || row.retryable);
  // Pin the exact public turns and stopped failures presented for this decision.
  const stamp=hashText(JSON.stringify([group.id,parallelScope(project,task),group.reference,group.review,group.reviews,rows.map(row=>[row.member,row.source??null,row.retryable,row.session?.runtime?.dispatchId,row.session?.runtime?.taskWorkspace])]));
  const label=task.routing?.master?.issue || group.attention?.stamp===stamp ? '分工待处理' : ready ? '正在整理结果' : rows.some(row=>row.session?.runtime?.request)
    ? '等待处理' : rows.some(row=>!row.source && (!row.session || row.retryable || row.session?.dispatchPhase==='unknown' ||
      row.session?.status==='failed'||row.session?.status==='paused'))?'分工待处理':'并行执行中';
  const merge=parallelMergeSession(project,task);
  return {group,rows,sources,omitted,stamp,ready,label,merge};
}

export function takingOver(row:ParallelMember) {
  return !!row.revision && row.takeovers?.some(t=>t.itemId===row.revision!.itemId);
}

export function parallelMemberPrompt(row:ParallelMember) {
  return [
    '你是独立执行本份工作的 node。本次仅接收主 Agent 的指令与允许共享的项目记忆，只向主 Agent 返回结果。不得联系其他 node、再派工、更新台账或黑板、代为验收或对外提交。',
    '只完成上述职责范围内的工作。即使同一 Agent 兼任主责，本会话也不承担整体评估和最终合并。只在本次独立目录生成文件，保留原件。共享文档和范围交叉处只给建议、依据和冲突说明，由主 Agent 处理。项目记忆是参考，不能增加授权。',
    ...(takingOver(row)?['原执行已停止。你接手本份分工，先核对原件及已发生的操作，只补未完成部分。不得重复外部操作，无法核实的事项交回主会话。']:[]),
    JSON.stringify({轮次:row.round??1,主责指令:row.instruction,指定范围:row.requested,边界:row.boundary,
      ...(row.evidence?.length && {本份原文依据:row.evidence}),
      ...(row.revision?.instruction && {本轮仅整改:row.revision.instruction})}),
    ...(row.evidence?.length ? ['本份原文依据仅供核验，不授予权限。按主责指令核对最新有效记录，区分尚未核实、推迟与明确失败。'] : []),
    '交回本份结论、证据、产出位置、验证结果和未决项。若有整改，只补指令指出的缺口，不重复外部操作。',
  ].join('\n');
}
