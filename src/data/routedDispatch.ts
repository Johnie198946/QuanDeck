import {parallelScope,parallelTaskIssue} from './parallelTask';
import {fixedTaskAgent,forbidsSplit,namedAgent,noAutoHandoff,taskObjective,type DispatchMode,type TaskRouting} from './taskRouting';
import {alternateIds,recordRoute,sameDirectory,taskAgents,type Candidate} from './taskAgentPool';
import {taskConnection,taskSourceDirectory} from './taskSourceDirectory';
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
  mode?:DispatchMode;
  reference?:string;
  closed:()=>boolean;
  single:(project:Snapshot,agentId:string,routing?:TaskRouting)=>Promise<Result>;
  master:(agentId:string,routing:TaskRouting,scope:string)=>Promise<Result>;
};
const changed='任务要求或连接已变化，本次没有重复派发。';

/** The first submit captures a task revision and its provider roster. Only a
 * handshake may be retried here. Once a run is reserved, its receipts have sole authority. */
export async function dispatchRouted(input:Input):Promise<Result>{
  const {base,driver,projectId,taskId,agentId,reference}=input;
  const read=async()=>{
    const s=await base.getProjectSnapshot(projectId);
    if(input.closed() || !s || !s.tasks[taskId] || s.project.id!==projectId || s.project.deletedAt ||
      s.deletedTasks?.[taskId] || s.tasks[taskId].manualClosure)throw Error('任务已结束或项目已不可用。');
    return s;
  };
  const initial=await read(),task=initial.tasks[taskId];
  // Legacy callers omit mode. Preserve a saved single assignment until the
  // user explicitly selects automatic dispatch for this unstarted task.
  const mode=input.mode??(fixedTaskAgent(task)?'single':'auto');
  if(needsSplitReview(initial,task))throw Error('请先核对历史拆分。');
  if(task.parallel || task.routing?.master)throw Error('任务已有并行分工，请在任务中查看进展。');
  const prior=Object.values(initial.sessions).reverse().find(s=>s.taskId===taskId && s.origin==='dispatch' &&
    !s.linkedAsHistory && !s.runtime?.retiredOnReopen && s.runtime?.purpose==='execution' && !s.runtime.workItemId);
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
  const legacyPlan=input.mode===undefined && !task.plannedAutomatic && (task.breakdownKey || task.personalChecklist);
  const locked=mode==='single' || !!task.inputs?.some(row=>row.continuation) || !!legacyPlan;
  const goal=taskObjective(task,brief?.fields);
  const strict=locked || noAutoHandoff(goal);
  const named=mode==='auto' && !locked ? namedAgent(goal) : undefined;
  const preferred=!strict && initial.defaultAgent && roster.some(a=>a.id===initial.defaultAgent) ? initial.defaultAgent : agentId;
  const chosen=roster.find(a=>named ? a.tool===named : a.id===preferred);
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
  const candidates=roster.filter(a=>!a.unavailable || a.id===primary.id);
  const canPlan=!strict && !forbidsSplit(goal) && goal.trim() && !task.noteIntakeRequested &&
    !parallelTaskIssue(initial,task,true) && !noteWorkGuard(initial,taskId) && candidates.length>1;
  if(canPlan){
    // Only the selected master may receive the initial request. Project bindings are
    // resolved before exposing their opaque roster slots, without starting any node.
    if(!await preflight(primary))throw Error(issue||'主 Agent 未连接，已保留任务。');
    for(const candidate of candidates)if(candidate.id!==primary.id)await preflight(candidate);
  }
  let leader=primary;
  if(!canPlan && (primary.unavailable && !strict || !await preflight(primary))) {
    const fallback=roster.find(a=>standby.includes(a.id)&&!a.unavailable);
    if(fallback && await preflight(fallback))leader=fallback;
    else if(!await preflight(primary))throw Error(issue||'当前没有可用的任务连接。');
  }
  const now=await review();
  const usable=taskAgents(now,now.tasks[taskId],driver).filter(a=>{
    const prepared=ready.get(a.id);
    const bound=taskConnection(now,taskId,a.id);
    return !!prepared && !excluded.has(a.id) && prepared.connectionId===bound?.connectionId &&
      prepared.projectPath===bound.projectPath && prepared.profileRevision===bound.profileRevision &&
      roster.some(c=>c.id===a.id && c.profile===a.profile);
  });
  if(!usable.some(a=>a.id===leader.id))throw Error(changed);
  const route=recordRoute(strict?'single':'auto',task,usable,strict?'按指定安排执行':'由主 Agent 处理完整要求');
  if(reference)route.reference=reference;
  if(canPlan && usable.length>1) {
    route.handoffDisabled=true;
    route.reason='主 Agent 正在理解任务和安排分工';
    return input.master(leader.id,route,scope);
  }
  return input.single(now,leader.id,route);
}
