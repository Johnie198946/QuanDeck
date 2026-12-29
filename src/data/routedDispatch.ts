import {parallelScope,parallelTaskIssue,type ParallelCommand} from './parallelTask';
import {forbidsSplit,namedAgent,noAutoHandoff,taskObjective,type DispatchMode,type TaskRouting} from './taskRouting';
import {alternateIds,recordRoute,sameDirectory,taskAgents,type Candidate} from './taskAgentPool';
import {askLead} from './semanticRouting';
import {dispatchProjectMemory,hashText} from './collaboration';
import {taskConnection,taskSourceDirectory} from './taskSourceDirectory';
import {quotaMessage} from './relayHandoff';
import {noteWorkGuard} from './noteWorkSharing';
import {needsSplitReview} from './splitReview';
import type {RuntimeConnectionBinding,RuntimeDriver} from './runtimeContracts';
import type {LocalWorkdeckDataSource} from './repository';
import type {Snapshot,CommandResult} from './types';

type Result=CommandResult & {sessionId?:string;groupId?:string};
type Input={
  base:LocalWorkdeckDataSource;
  driver:RuntimeDriver;
  projectId:string;
  taskId:string;
  agentId:string;
  mode:DispatchMode;
  reference?:string;
  closed:()=>boolean;
  single:(project:Snapshot,agentId:string,routing?:TaskRouting)=>Promise<Result>;
  parallel:(command:ParallelCommand,routing:TaskRouting)=>Promise<Result>;
};
const changed='任务要求或连接已变化，本次没有重复派发。';

/** The first submit captures a task revision and its provider roster. Only a
 * handshake may be retried here. Once a run is reserved, its receipts have sole authority. */
export async function dispatchRouted(input:Input):Promise<Result>{
  const {base,driver,projectId,taskId,agentId,mode,reference}=input;
  const read=async()=>{
    const s=await base.getProjectSnapshot(projectId);
    if(input.closed() || !s || !s.tasks[taskId] || s.project.id!==projectId || s.project.deletedAt ||
      s.deletedTasks?.[taskId] || s.tasks[taskId].manualClosure)throw Error('任务已结束或项目已不可用。');
    return s;
  };
  const initial=await read(),task=initial.tasks[taskId];
  if(needsSplitReview(initial,task))throw Error('请先核对历史拆分。');
  if(task.parallel)throw Error('任务已有并行分工，请在任务中查看进展。');
  const prior=Object.values(initial.sessions).reverse().find(s=>s.taskId===taskId && s.origin==='dispatch' &&
    !s.linkedAsHistory && s.runtime?.purpose==='execution' && !s.runtime.workItemId);
  if(prior){
    if(mode==='single' && prior.agentId!==agentId)
      return {ok:false,message:'任务已由其他 Agent 接手，请从最新执行记录转交。'};
    if(task.routing && prior.agentId!==agentId)
      return {ok:prior.dispatchPhase==='acknowledged',sessionId:prior.id,message:'任务已有执行记录，未重复派发。'};
    return input.single(initial,agentId);
  }
  const scope=parallelScope(initial,task);
  const brief=driver.readRelayBrief?.(initial,taskId);
  const review=async()=>{
    const current=await read();
    if(parallelScope(current,current.tasks[taskId])!==scope || current.tasks[taskId].parallel ||
      JSON.stringify(brief)!==JSON.stringify(driver.readRelayBrief?.(current,taskId)) ||
      current.tasks[taskId].sessionIds.join()!==task.sessionIds.join()) throw Error(changed);
    return current;
  };
  const roster=taskAgents(initial,task,driver);
  const scheduled=task.scheduleDispatch && initial.plans.some(p=>p.id===task.schedulePlanId && p.timing!=='immediate');
  const locked=mode==='single' || !!task.plannedAgentId || !!scheduled || !!task.workIntake ||
    !!task.inputs?.some(row=>row.continuation) || !!task.breakdownKey || !!task.personalChecklist;
  const goal=taskObjective(task,brief?.fields);
  const strict=locked || noAutoHandoff(goal);
  const named=mode==='auto' && !task.plannedAgentId ? namedAgent(goal) : undefined;
  const chosen=roster.find(a=>named ? a.tool===named : a.id===agentId);
  if(named && !chosen)throw Error('指定的 Agent 尚未连接，任务未转给其他 Agent。');
  if(!roster.length || strict && !chosen) {
    if(driver.dispatchProfiles && !chosen)throw Error('没有与任务匹配的可执行连接，请检查 Agent 设置。');
    return input.single(initial,agentId);
  }
  const primary=chosen ?? roster.find(a=>a.id===initial.defaultAgent) ?? (roster.length===1 ? roster[0] : undefined);
  if(!primary)throw Error('原选定的 Agent 已失效，请检查连接。');
  const standby=strict ? [] : alternateIds(roster,primary.tool);
  const directory=taskSourceDirectory(initial,taskId);
  const ready=new Map<string,RuntimeConnectionBinding>();
  const excluded=new Set<string>();
  let issue='';
  const preflight=async(member:Candidate)=>{
    if(ready.has(member.id))return true;
    if(excluded.has(member.id))return false;
    const state=await review();
    if(!taskAgents(state,state.tasks[taskId],driver).some(c=>c.id===member.id && c.profile===member.profile))throw Error(changed);
    try {
      const r=directory ? await base.setTaskSourceDirectory(projectId,taskId,member.id,directory.path,undefined,true)
        :await base.resolveProjectAgentConnection(projectId,member.id);
      if(!r.ok)throw Error(r.message||'Agent 连接不可用。');
    }catch(e){
      excluded.add(member.id);issue=e instanceof Error?e.message:'Agent 连接不可用。';return false;
    }
    const current=await review(),binding=taskConnection(current,taskId,member.id);
    if(!taskAgents(current,current.tasks[taskId],driver).some(c=>c.id===member.id && c.profile===member.profile))throw Error(changed);
    if(!binding?.connectionId || binding.tool!==member.tool || binding.capabilities?.dispatch===false ||
      [...ready.values()].some(other=>other.connectionId===binding.connectionId || !sameDirectory(other.projectPath,binding.projectPath))){
      excluded.add(member.id);return false;
    }
    ready.set(member.id,binding);return true;
  };
  const fallback=async()=>{
    for(const id of standby){
      const member=roster.find(a=>a.id===id && !a.unavailable);
      if(member && await preflight(member))return member;
    }
  };
  let leader=(!strict && primary.unavailable && await fallback()) ||
    (await preflight(primary) ? primary : await fallback());
  if(!leader)throw Error(issue||'当前没有可用的任务连接。');

  const available=roster.filter(a=>!excluded.has(a.id) && (!a.unavailable || a.id===leader!.id));
  const canPlan=!strict && !forbidsSplit(goal) && goal.trim() && !task.noteIntakeRequested &&
    !parallelTaskIssue(initial,task,true) && !noteWorkGuard(initial,taskId) && available.length>1 && driver.decideTask;
  let proposal:Awaited<ReturnType<typeof askLead>>;
  if(canPlan){
    const state=await review();
    try{
      proposal=await askLead(driver,state,state.tasks[taskId],ready.get(leader.id)!,goal,available,leader);
    }catch(error){
      // A decision never executes the task. Only an explicit quota receipt can
      // direct the untouched request to its preconfigured secondary connection.
      if(quotaMessage(error instanceof Error ? error.message : String(error))){
        excluded.add(leader.id);
        leader=await fallback();
        if(!leader)throw Error('主 Agent 额度不足，尚无可用的备用连接。已保留任务。');
      }
    }
  }
  const selected=proposal?.assignments.length ? proposal.assignments.map(a=>a.agentId) : [proposal?.coordinatorId??leader.id];
  for(const id of selected) {
    const candidate=available.find(c=>c.id===id);
    if(!candidate || !await preflight(candidate)){
      // Never redistribute a partial plan or drop a responsibility.
      proposal=undefined;
      break;
    }
  }
  // Pin the project binding of every authorized standby before execution.
  // A configured profile alone must not acquire a new project at takeover time.
  const backups=proposal?.backups ?? (strict ? [] : alternateIds(available,leader.tool));
  for(const id of backups){
    const member=available.find(c=>c.id===id && !c.unavailable);
    if(member && !excluded.has(id))await preflight(member);
  }
  const now=await review();
  const current=taskAgents(now,now.tasks[taskId],driver);
  const usable=current.filter(a=>{
    const prepared=ready.get(a.id);
    const bound=taskConnection(now,taskId,a.id);
    return !!prepared && !excluded.has(a.id) && prepared.connectionId===bound?.connectionId &&
      prepared.projectPath===bound.projectPath && prepared.profileRevision===bound.profileRevision &&
      roster.some(c=>c.id===a.id && c.profile===a.profile);
  });
  if(!usable.some(a=>a.id===leader!.id) || proposal && (selected.some(id=>!usable.some(a=>a.id===id)) ||
      hashText(dispatchProjectMemory(now,undefined,taskId,brief?.fields,brief?.requirements))!==proposal.memoryHash))throw Error(changed);
  const make=(reason:string):TaskRouting=>({
    ...recordRoute(strict?'single':'auto',task,usable,reason),...(reference&&{reference}),
    backups:backups.filter(id=>usable.some(a=>a.id===id)),
    ...(proposal && {planner:proposal.planner,criteria:proposal.criteria,memoryHash:proposal.memoryHash}),
  });
  if(proposal?.assignments.length) {
    const {coordinatorId,assignments}=proposal;
    return input.parallel({kind:'start',plan:{coordinatorId,assignments},reference,expectedScope:scope},
      make('主 Agent 已确定分工和交付标准'));
  }
  const reason=strict?'按指定安排执行':proposal?'主 Agent 选择单人执行':
    forbidsSplit(goal)?'按要求不拆分任务':available.length===1?'派发时只有一位可用的 Agent':
    canPlan?'未取得可执行的分工方案，已交给一位 Agent':'交由一位 Agent 处理完整要求';
  return input.single(now,proposal?.coordinatorId??leader.id,make(reason));
}
