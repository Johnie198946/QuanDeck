import {hashText} from './contentHash';
import {quotaExhausted} from './relayHandoff';
import {taskConnection,taskSourceDirectory} from './taskSourceDirectory';
import {noAutoHandoff,taskObjective,type AgentPin,type TaskRouting} from './taskRouting';
import type {RuntimeConnectionBinding,RuntimeDriver} from './runtimeContracts';
import type {Session,Snapshot,Task} from './types';

export type DispatchProfile=Pick<RuntimeConnectionBinding,'connectionId'|'tool'|'capabilities'|'profileRevision'> & {id:string};
export interface Candidate extends AgentPin {
  tool:DispatchProfile['tool'];
  name:string;
  load:number;
  related:Set<string>;
  unavailable:boolean;
}
const topics=[
  /测试|回归|验收|复核|验证|test|verify|audit/iu,
  /程序|代码|重构|实现|接口|后端|开发|数据库|\b(?:api|server|backend|code)\b/iu,
  /设计|交互|前端|视觉|原型|界面|\b(?:ux|ui|web|frontend|design)\b/iu,
  /调研|查证|调查|竞品|来源|研究|\b(?:research|compare|source)\b/iu,
  /预算|价格|定价|成本|财务|报价|测算|数据|统计|\b(?:price|cost|data|budget)\b/iu,
  /文案|撰写|策划|品牌|翻译|营销|内容|文章|\b(?:translate|write|copy|marketing)\b/iu,
  /行程|酒店|景点|航班|旅行|交通|机票|路线|旅游|travel/iu,
];
const areas=(s:string)=>topics.flatMap((pattern,i)=>pattern.test(s)?[String(i)]:[]);
const pathKey=(s:string)=>/^[a-z]:/i.test(s)?s.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase():s.replace(/\/+$/,'');
export function sameDirectory(a:string,b:string) {return pathKey(a)===pathKey(b);}
export function agentPins(pool:Candidate[]):AgentPin[] {return pool.map(({id,profile})=>({id,profile}));}

/** Native profiles, not renderer-supplied names, define the roster. The host
 * still resolves every chosen identity in the target directory before launch. */
export function taskAgents(project:Snapshot,task:Task,driver:RuntimeDriver):Candidate[] {
  const directory=taskSourceDirectory(project,task.id);
  const workspace=directory?.path ?? project.project.workspacePath;
  const configured=driver.dispatchProfiles?.();
  const entries=configured ?? project.agents.flatMap(agent=>{
    const binding=taskConnection(project,task.id,agent.id);
    if(!binding || workspace && !sameDirectory(workspace,binding.projectPath))return [];
    return [{...binding,id:agent.id}];
  });
  const result=new Map<string,Candidate>(),connections=new Set<string>();
  for (const {id,connectionId,tool,capabilities,profileRevision} of entries) {
    const agent=project.agents.find(a=>a.id===id);
    if (!agent || !connectionId || !tool || capabilities?.dispatch===false || connections.has(connectionId) || result.has(id))continue;
    connections.add(connectionId);
    result.set(id,{id,name:agent.name,tool,profile:profileRevision && configured ? profileRevision : hashText(JSON.stringify([id,tool,connectionId,profileRevision])),
      load:0,related:new Set(),unavailable:false});
  }
  const activity=new Map<string,{quota:number;success:number}>();
  for (const s of Object.values(project.sessions)) {
    const rt=s.runtime,member=result.get(s.agentId);
    if (!member || !rt?.relay || rt.projectId!==project.project.id || rt.taskId!==s.taskId ||
        rt.connection.tool!==member.tool || rt.purpose!=='execution' || !project.tasks[rt.taskId]) continue;
    const history=activity.get(member.id)??{quota:0,success:0};
    activity.set(member.id,history);
    if (!s.linkedAsHistory && !rt.stoppedConfirmed && ['running','queued','pending','waiting_permission'].includes(s.status)) member.load++;
    if (rt.incident?.code==='quota' && rt.incident.resolvedReason!=='activity_resumed')
      history.quota=Math.max(history.quota,Date.parse(rt.incident.detectedAt)||0);
    if (s.dispatchPhase==='acknowledged' && rt.finalReplyId && s.rounds.some(r=>r.id===rt.finalReplyId)) {
      history.success=Math.max(history.success,Date.parse(s.lastActivity)||0);
      if (rt.taskId===task.id) continue;
      const prior=project.tasks[rt.taskId];
      const focus=prior.parallel?.members.find(m=>m.sessionId===s.id)?.instruction || prior.originalTitle || prior.title;
      for (const key of areas(focus))member.related.add(key);
    }
  }
  for (const [id,{quota,success}] of activity) {
    // This is a recent failure signal, never an estimate of remaining credits.
    result.get(id)!.unavailable=quota>success && quota>Date.now()-30*60*1000;
  }
  return [...result.values()];
}

export function rankAgents(pool:Candidate[],preferred:string,focus:string,source?:Session) {
  const keys=areas(focus);
  const score=(agent:Candidate)=>{
    const matches=keys.filter(k=>agent.related.has(k)).length;
    const takeover=source?.runtime?.connection.tool==='codex' && agent.tool==='antigravity';
    return (takeover?1000:0)+(agent.id===preferred?3:0)+Math.min(2,matches)*5-Math.min(8,agent.load)*6;
  };
  return [...pool].sort((a,b)=>Number(a.unavailable)-Number(b.unavailable)||score(b)-score(a));
}

export function recordRoute(mode:TaskRouting['mode'],task:Task,pool:Candidate[],reason:string):TaskRouting {
  return {mode,reason,pool:agentPins(pool),...(noAutoHandoff(taskObjective(task))&&{handoffDisabled:true})};
}

export function verifyTarget(project:Snapshot,task:Task,driver:RuntimeDriver,target:AgentPin) {
  const member=taskAgents(project,task,driver).find(a=>a.id===target.id && a.profile===target.profile);
  if(!member || taskConnection(project,task.id,target.id)?.tool!==member.tool)
    throw Error('Agent 连接在派发前已变化，本次没有转交。');
}

export function samePin(route:TaskRouting,candidate:Candidate) {
  return route.pool.some(pin=>pin.id===candidate.id && pin.profile===candidate.profile);
}

/** Never cycle A → B → A or select a provider that already reported quota in
 * another slot. Explicit manual switches remain possible outside this list. */
export function backupAgents(project:Snapshot,task:Task,source:Session,driver:RuntimeDriver) {
  const route=task.routing;
  if (!route || route.handoffDisabled || noAutoHandoff(taskObjective(task))) return [];
  const tried=new Set([source.agentId]);
  const priorConnections=new Set([source.runtime!.connection.connectionId]);
  for (const id of task.sessionIds) {
    const s=project.sessions[id];
    if (s?.runtime?.taskId!==task.id || s.runtime.projectId!==project.project.id)continue;
    if (quotaExhausted(s) || s.runtime.incident?.code==='quota' || s.runtime.handedOffTo && s.runtime.workItemId===source.runtime?.workItemId) {
      tried.add(s.agentId);
      priorConnections.add(s.runtime.connection.connectionId);
    }
  }
  const candidates=taskAgents(project,task,driver).filter(a=>{
    if (a.unavailable || tried.has(a.id) || !samePin(route,a))return false;
    const binding=taskConnection(project,task.id,a.id);
    return !binding || !priorConnections.has(binding.connectionId);
  });
  const availablePeer=task.parallel?.members.find(m=>candidates.some(a=>a.id===m.agentId) &&
    project.sessions[m.sessionId]?.runtime?.finalReplyId);
  const focus=task.parallel?.members.find(m=>m.sessionId===source.id)?.instruction||task.title;
  return rankAgents(candidates,availablePeer?.agentId??project.defaultAgent,focus,source);
}
