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
  unavailable:boolean;
}
const pathKey=(s:string)=>/^[a-z]:/i.test(s)?s.replace(/\\/g,'/').replace(/\/+$/,'').toLowerCase():s.replace(/\/+$/,'');
export function sameDirectory(a:string,b:string) {return pathKey(a)===pathKey(b);}
export function agentPins(pool:Candidate[]):AgentPin[] {return pool.map(({id,profile,binding})=>({id,profile,binding}));}
function bindingKey(binding:RuntimeConnectionBinding) {
  return hashText(JSON.stringify([binding.connectionId,binding.tool,pathKey(binding.projectPath),binding.profileRevision]));
}

/** Native profiles, not renderer-supplied names, define the roster. The host
 * still resolves every chosen identity in the target directory before launch. */
function roster(project:Snapshot,task:Task,driver:RuntimeDriver,itemId?:string) {
  const directory=taskSourceDirectory(project,task.id,itemId);
  const workspace=directory?.path ?? project.project.workspacePath;
  const configured=driver.dispatchProfiles?.();
  const entries=configured ?? project.agents.flatMap(agent=>{
    const binding=taskConnection(project,task.id,agent.id,itemId);
    if(!binding || workspace && !sameDirectory(workspace,binding.projectPath))return [];
    return [{...binding,id:agent.id}];
  });
  const result=new Map<string,Candidate>(),connections=new Set<string>();
  for (const {id,connectionId,tool,capabilities,profileRevision} of entries) {
    const agent=project.agents.find(a=>a.id===id);
    if (!agent || !connectionId || !tool || capabilities?.dispatch===false || connections.has(connectionId) || result.has(id))continue;
    connections.add(connectionId);
    const bound=taskConnection(project,task.id,id,itemId);
    result.set(id,{id,name:agent.name,tool,profile:profileRevision && configured ? profileRevision : hashText(JSON.stringify([id,tool,connectionId,profileRevision])),
      binding:bound && bindingKey(bound),load:0,unavailable:false});
  }
  return result;
}

// A project may not have a transport for this account yet. Verify the live
// application identity without pinning an old project cache before resolution.
export function handoffProfile(project:Snapshot,task:Task,driver:RuntimeDriver,id:string,itemId?:string):AgentPin|undefined {
  if(!driver.dispatchProfiles)return;
  const entry=roster(project,task,driver,itemId).get(id);
  if(!entry)throw Error('所选 Agent 已断开或无法接收任务，请重新选择。');
  return {id,profile:entry.profile};
}

export function taskAgents(project:Snapshot,task:Task,driver:RuntimeDriver):Candidate[] {
  const result=roster(project,task,driver);
  const activity=new Map<string,{quota:number;success:number}>();
  for (const s of Object.values(project.sessions)) {
    const rt=s.runtime,member=result.get(s.agentId);
    if (!member || !rt?.relay || rt.projectId!==project.project.id || rt.taskId!==s.taskId ||
        rt.connection.tool!==member.tool || rt.purpose!=='execution' || !project.tasks[rt.taskId]) continue;
    const identity=project.tasks[rt.taskId].routing?.pool.find(pin=>pin.id===member.id);
    if(identity ? identity.profile!==member.profile : member.binding!==bindingKey(rt.connection))continue;
    const history=activity.get(member.id)??{quota:0,success:0};
    activity.set(member.id,history);
    if (!s.linkedAsHistory && !rt.stoppedConfirmed && ['running','queued','pending','waiting_permission'].includes(s.status)) member.load++;
    if (rt.incident?.code==='quota' && rt.incident.kind==='failure' && rt.incident.status==='open')
      history.quota=Math.max(history.quota,Date.parse(rt.incident.detectedAt)||0);
    if (s.dispatchPhase==='acknowledged' && rt.finalReplyId && s.rounds.some(r=>r.id===rt.finalReplyId)) {
      history.success=Math.max(history.success,Date.parse(s.lastActivity)||0);
    }
  }
  for (const [id,{quota,success}] of activity) {
    // Only provider evidence. Elapsed time never changes a connection's priority.
    result.get(id)!.unavailable=quota>success;
  }
  return [...result.values()];
}

/** Follow only the lead's designated alternates or the existing Codex → Antigravity
 * connection. Never promote an arbitrary account by score or response order. */
export function alternateIds(pool:Candidate[],source:Candidate['tool'],route?:TaskRouting) {
  if(route?.backups)return route.backups;
  const backup=source==='codex' && pool.filter(a=>a.tool==='antigravity');
  return backup && backup.length===1 ? [backup[0].id] : [];
}

export function recordRoute(mode:TaskRouting['mode'],task:Task,pool:Candidate[],reason:string):TaskRouting {
  return {mode,reason,pool:agentPins(pool),...((mode==='single'||noAutoHandoff(taskObjective(task)))&&{handoffDisabled:true})};
}

export function verifyTarget(project:Snapshot,task:Task,driver:RuntimeDriver,target:AgentPin,itemId?:string):AgentPin {
  const member=roster(project,task,driver,itemId).get(target.id);
  const binding=taskConnection(project,task.id,target.id,itemId);
  if(!member || !matches(target,member) || !binding?.connectionId || binding.tool!==member.tool || binding.capabilities?.dispatch===false)
    throw Error('Agent 连接在派发前已变化，本次没有转交。');
  return {id:member.id,profile:member.profile,binding:member.binding};
}

function matches(pin:AgentPin,candidate:Candidate) {
  return pin.id===candidate.id && pin.profile===candidate.profile && (!pin.binding || pin.binding===candidate.binding);
}
export function samePin(route:TaskRouting,candidate:Candidate) {
  return route.pool.some(pin=>matches(pin,candidate));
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
  return alternateIds(candidates,source.runtime!.connection.tool,route)
    .flatMap(id=>candidates.filter(a=>a.id===id));
}
