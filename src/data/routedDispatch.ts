import {parallelScope,parallelTaskIssue,MAX_PARTICIPANTS,type ParallelCommand} from './parallelTask';
import {assignmentTexts,namedAgent,noAutoHandoff,selectedNoteGoal,splitObjective,taskObjective,type DispatchMode,type TaskRouting} from './taskRouting';
import {rankAgents,recordRoute,sameDirectory,taskAgents,type Candidate} from './taskAgentPool';
import {classifyObjective} from './semanticRouting';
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
    if(task.routing && prior.agentId!==agentId)
      return {ok:prior.dispatchPhase==='acknowledged',sessionId:prior.id,message:'任务已有执行记录，未重复派发。'};
    return input.single(initial,agentId);
  }
  const scope=parallelScope(initial,task);
  const review=async()=>{
    const current=await read();
    if(parallelScope(current,current.tasks[taskId])!==scope || current.tasks[taskId].parallel ||
      current.tasks[taskId].sessionIds.join()!==task.sessionIds.join()) throw Error(changed);
    return current;
  };
  const roster=taskAgents(initial,task,driver);
  const scheduled=task.scheduleDispatch && initial.plans.some(p=>p.id===task.schedulePlanId && p.timing!=='immediate');
  const locked=mode==='single' || !!task.plannedAgentId || !!scheduled || !!task.workIntake ||
    !!task.inputs?.some(row=>row.continuation) || !!task.breakdownKey || !!task.personalChecklist;
  const goal=taskObjective(task);
  let split=splitObjective(goal);
  const canSplit=!locked && !parallelTaskIssue(initial,task,true) && !noteWorkGuard(initial,taskId);
  const named=mode==='auto' && !task.plannedAgentId ? namedAgent(goal) : undefined;
  const chosen=roster.find(a=>named ? a.tool===named : a.id===agentId);
  if(named && !chosen)throw Error('指定的 Agent 尚未连接，任务未转给其他 Agent。');
  const strict=locked || noAutoHandoff(goal);
  if(!roster.length || strict && !chosen) {
    if(driver.dispatchProfiles && !chosen)throw Error('没有与任务匹配的可执行连接，请检查 Agent 设置。');
    return input.single(initial,agentId);
  }
  const alternate=chosen?.unavailable && chosen.tool==='codex' && roster.find(a=>a.tool==='antigravity' && !a.unavailable);
  const preferred=alternate ? alternate.id : chosen?.id??initial.defaultAgent;
  const order=rankAgents(roster,preferred,goal);
  const willing=strict ? [chosen!] : order.filter(a=>!a.unavailable);
  if(!willing.length)willing.push(order[0]);
  const directory=taskSourceDirectory(initial,taskId);
  const ready=new Map<string,RuntimeConnectionBinding>();
  const excluded=new Set<string>();
  let issue='';
  const preflight=async(member:Candidate)=>{
    if(ready.has(member.id))return true;
    if(excluded.has(member.id))return false;
    const state=await review();
    if(!taskAgents(state,state.tasks[taskId],driver).some(c=>c.profile===member.profile))throw Error(changed);
    try {
      const r=directory ? await base.setTaskSourceDirectory(projectId,taskId,member.id,directory.path,undefined,true)
        :await base.resolveProjectAgentConnection(projectId,member.id);
      if(!r.ok)throw Error(r.message||'Agent 连接不可用。');
    }catch(e){
      excluded.add(member.id);issue=e instanceof Error?e.message:'Agent 连接不可用。';return false;
    }
    const current=await review(),binding=taskConnection(current,taskId,member.id);
    if(!taskAgents(current,current.tasks[taskId],driver).some(c=>c.profile===member.profile))throw Error(changed);
    if(!binding?.connectionId || binding.tool!==member.tool || binding.capabilities?.dispatch===false ||
      [...ready.values()].some(other=>other.connectionId===binding.connectionId || !sameDirectory(other.projectPath,binding.projectPath))){
      excluded.add(member.id);return false;
    }
    ready.set(member.id,binding);return true;
  };
  const available=()=>willing.filter(c=>!excluded.has(c.id));
  const firstReady=async(list:Candidate[])=>{
    for(const a of list)if(await preflight(a))return a;
  };
  let planner:TaskRouting['planner'];
  let leader:Candidate|undefined;
  if(canSplit && available().length>1 && split.consult && driver.assist && !task.noteIntakeRequested && !selectedNoteGoal(task)){
    // A planning pass is useful only on an ambiguous, substantial request.
    // Ask an eligible prospective executor, without sending its project attachments.
    const analyst=available().find(a=>['codex','claude','dsh'].includes(a.tool));
    if(analyst && await preflight(analyst)){
      try{
        const proposal=await classifyObjective(driver,projectId,ready.get(analyst.id)!,goal,available().length);
        if(proposal){split=proposal.split; planner=proposal.planner;leader=analyst;}
      }catch(e){
        if(quotaMessage(e instanceof Error?e.message:String(e))){
          excluded.add(analyst.id);ready.delete(analyst.id);
        }
      }
    }
  }
  const selected:Candidate[]=[];
  const width=canSplit ? Math.min(MAX_PARTICIPANTS,split.parts.length,available().length) : 0;
  for(const part of assignmentTexts(split.parts,width)){
    const choices=rankAgents(available().filter(c=>!selected.includes(c)),preferred,part);
    const next=leader && !selected.length ? leader : await firstReady(choices);
    if(!next)break;
    selected.push(next);
  }
  await review();
  const usable=roster.filter(a=>!excluded.has(a.id));
  const make=(reason:string):TaskRouting=>({
    ...recordRoute(strict?'single':'auto',task,usable,reason),...(planner&&{planner}),...(reference&&{reference}),
  });
  if(selected.length>1){
    const parts=assignmentTexts(split.parts,selected.length);
    if(parts.length===selected.length){
      const coordinatorId=leader?.id??(selected.some(a=>a.id===preferred)?preferred:selected[0].id);
      const plan={coordinatorId,assignments:selected.map(({id},i)=>({agentId:id,instruction:parts[i]}))};
      return input.parallel({kind:'start',plan,reference,expectedScope:scope},make(split.reason));
    }
  }
  const single=leader || selected[0] || await firstReady(available());
  if(!single)throw Error(issue||'当前没有可用的任务连接。');
  const now=await review();
  if(!taskAgents(now,now.tasks[taskId],driver).some(c=>c.profile===single.profile))throw Error(changed);
  const reason=strict?'按指定安排执行':available().length<2?'当前由一位可用的 Agent 执行':
    split.parts.length?'这项任务适合在一个会话里完成':split.reason;
  return input.single(now,single.id,make(reason));
}
