import {verdictLabels} from '../semanticRouting';
import {hashText} from '../contentHash';
import {relayReplyRound} from '../relayRound';
import type {Snapshot,Task} from '../types';

export const masterPhases={planning:'理解任务与拆分',nodes:'执行分工',reviewing:'评估结果',delivery:'合并与交付'};

/** This is a projection, never a second, independently editable task log. */
export function masterRecord(project:Snapshot,task?:Task) {
  const control=task?.routing?.master;
  if(!task||!control)return;
  const owner=project.sessions[control.sessionId],rt=owner?.runtime;
  if(!rt || rt.projectId!==project.project.id || rt.taskId!==task.id || rt.parallelGroupId!==control.groupId ||
     rt.workItemId || owner.agentId!==control.agentId || owner.taskId!==task.id || !task.sessionIds.includes(owner.id))return;
  const group=task.parallel?.id===control.groupId?task.parallel:undefined;
  const attempts=task.sessionIds.flatMap(id=>{
    const s=project.sessions[id],run=s?.runtime;
    if(!run?.workItemId || run.parallelGroupId!==control.groupId || run.projectId!==project.project.id ||
       run.taskId!==task.id || s.taskId!==task.id)return [];
    return [{member:run.node?.memberId,round:run.node?.round,agent:s.agentId,sessionId:id,
      runId:run.runId,dispatchId:run.dispatchId,admission:s.dispatchPhase,startedAt:run.acceptedAt,
      state:s.status,stopped:run.stoppedConfirmed,disposed:run.nodeReleased&&!run.nodeReleaseError,
      problem:run.nodeReleaseError||run.nodeStopReason,memory:run.projectInputPin?.indexHash}];
  });
  // The first public merge unlocks follow-ups. Select the newest settled public
  // version on this same run, never an in-flight draft or a private decision.
  const first=control.phase==='delivery' && control.delivered ? owner.rounds.findIndex(r=>r.id===control.delivered) : -1;
  const publicIds=new Set([control.delivered,rt.confirmedReplyId,relayReplyRound(owner)?.id,...(rt.publicReplyIds??[])]);
  const final=first<0 ? undefined : owner.rounds.slice(first).reverse().find(r=>publicIds.has(r.id));
  const confirmed=!!final && rt.confirmedReplyId===final.id;
  const issue=control.issue || (owner.dispatchPhase==='rejected' ? owner.failure||'主 Agent 尚未受理，可重试。':
    owner.dispatchPhase==='unknown'?'主 Agent 的受理状态待核对，未重复发送。':undefined);
  const phase=task.completion||task.manualClosure?'已结束':control.stopped?'已停止':issue?'待核对':
    confirmed?'已确认回复':final?'已交付，待确认':masterPhases[control.phase];
  const nodes=group?.members.map(m=>({id:m.id,agentId:m.agentId,round:m.round??1,
    instruction:m.instruction,boundary:m.boundary,requested:m.requested,quote:m.quote,evidence:m.evidence,overlap:m.adjustment,
    state:project.sessions[m.sessionId]?.status,correction:m.revision?.instruction||undefined,takeovers:m.takeovers}));
  const reviews=group?.reviews?.map(r=>({turn:r.turn,at:r.receipt.finishedAt,memory:r.memoryHash,overall:r.overall,
    overlaps:r.overlaps,assessments:r.assessments,missing:r.missing}));
  const board={agentId:control.agentId,phase,issue,turn:control.turn,
    nodes:nodes?.map(m=>{
      const assessment=reviews?.flatMap(r=>r.assessments).find(a=>a.source.memberId===m.id && a.round===m.round);
      const last=m.takeovers?.at(-1);
      return {id:m.id,agentId:m.agentId,round:m.round,state:m.state,verdict:assessment?.verdict,
        ...(last && {takeover:{from:last.agentId,round:last.round+1,reason:last.reason}})};
    }),
    gaps:group?.merge ? group.members.flatMap(m=>{
      const assessment=reviews?.flatMap(r=>r.assessments).find(a=>a.source.sessionId===m.sessionId);
      if(assessment?.verdict==='full')return [];
      return [assessment?.correction||m.instruction+' · 未取得有效结果'];
    }):undefined};
  return {board,groupId:control.groupId,scope:control.scopeHash,sessionId:owner.id,runId:rt.runId,
    startedAt:rt.acceptedAt,memory:task.routing?.memoryHash,requirements:rt.taskInputIds,
    admission:owner.dispatchPhase,rejections:control.rejections,original:task.originalTitle||task.title,mode:task.routing?.mode,
    planner:task.routing?.planner,stopped:rt.stoppedConfirmed,
    plan:control.plan,criteria:task.routing?.criteria,nodes,attempts,reviews,
    merge:group?.merge,final:final?{id:final.id,hash:hashText(final.reply),at:final.at,confirmed}:undefined};
}

export type CoordinationRecord=NonNullable<ReturnType<typeof masterRecord>>;

export function masterSummary(snapshot:Snapshot,record?:CoordinationRecord){
  if(!record)return;
  const {agentId,phase,nodes,gaps}=record.board;
  const name=snapshot.agents.find(a=>a.id===agentId)?.name||agentId;
  return ['主 Agent · '+name,phase,nodes?.length && nodes.length+' 份分工',
    record.reviews?.length && record.reviews.length+' 次评估',
    gaps?.length && '接手 '+gaps.length+' 项缺口'].filter(Boolean).join(' · ');
}

/** Readable handoff and local export. Keep rejected material behind its source version. */
export function coordinationLines(snapshot:Snapshot,record:CoordinationRecord) {
  const {plan,nodes,reviews,board,merge,final}=record;
  const name=(id:string)=>snapshot.agents.find(a=>a.id===id)?.name||id;
  const lines=[masterSummary(snapshot,record)!];
  if(board.issue)lines.push(board.issue);
  if(record.rejections?.length)lines.push('主会话首次受理前，已有 '+record.rejections.length+' 次未发送记录。');
  if(plan){
    lines.push('目标　'+plan.objective,'工作　'+plan.actions,'方法　'+plan.method);
    record.criteria?.forEach((text,i)=>lines.push('验收 '+(i+1)+'　'+text));
    lines.push('交叉核对　'+plan.overlap);
  }
  nodes?.forEach((node,i)=>{
    lines.push('分工 '+(i+1)+' · '+name(node.agentId)+'　'+node.instruction);
    if(node.boundary)lines.push('边界　'+node.boundary);
    const attempts=record.attempts.filter(a=>a.member===node.id);
    for(const run of attempts){
      const outcome=run.disposed?'会话已释放':run.admission==='unknown'?'受理待核对':run.stopped?'已停止':'已登记';
      lines.push('第 '+run.round+' 轮 · '+name(run.agent)+' · '+outcome);
      const step=node.takeovers?.find(t=>t.sessionId===run.sessionId);
      if(step)lines.push(step.reason+'，第 '+(step.round+1)+' 轮安排主 Agent '+name(board.agentId)+' 接手本份分工');
    }
  });
  reviews?.forEach((review,i)=>{
    lines.push('第 '+(i+1)+' 次整体评估　'+review.overall);
    for(const a of review.assessments){
      const index=nodes?.findIndex(n=>n.id===a.source.memberId)??-1;
      lines.push('分工 '+(index+1)+' · 第 '+a.round+' 轮 · '+verdictLabels[a.verdict]+'　'+a.reason);
      if(a.verdict==='partial')lines.push('已采用 '+a.keep.length+' 段，来源版本 '+a.source.hash.slice(0,10));
      if(a.correction)lines.push('缺口　'+a.correction);
    }
    for(const m of review.missing??[]){
      lines.push(name(m.agentId)+' · 第 '+m.round+' 轮 · '+m.reason+'　'+
        (m.targetId?'交给 '+name(m.targetId)+' · '+m.instruction:'主 Agent 接手'));
    }
  });
  if(merge)lines.push('合并　采用 '+merge.sources.length+' 份回执，'+(merge.overlaps?.length??0)+' 处同名文件待比对或已复核');
  for(const gap of board.gaps??[])lines.push('交由主 Agent 核实　'+gap);
  if(final)lines.push('交付　'+final.at+' · 版本 '+final.hash.slice(0,10)+(final.confirmed?' · 已确认回复':''));
  return lines;
}
