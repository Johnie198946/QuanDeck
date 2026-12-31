import {hashText} from './contentHash';
import {dispatchProjectMemory,type CollaborationContext} from './collaboration';
import {projectOverlap,annotateOverlaps} from './parallelCoordination';
import {recordRoute,taskAgents,verifyTarget} from './taskAgentPool';
import {taskSlideGuide,taskObjective,forbidsSplit,namedAgent,type TaskRouting} from './taskRouting';
import {planningPrompt,validNodeEvidence,NODE_ROUNDS,type MasterControl} from './semanticRouting';
import {nodeMemory} from './parallelMemory';
import {parallelMemberPrompt,parallelScope,parallelTaskIssue,parallelView,validateParallelPlan,
  type ParallelTask,type ParallelMember,type ParallelPlan} from './parallelTask';
import type {LocalWorkdeckDataSource} from './repository';
import type {RuntimeConnectionBinding,RuntimeDriver} from './runtimeContracts';
import {noteWorkGuard} from './noteWorkSharing';
import {needsSplitReview} from './splitReview';
import {taskConnection,taskSourceDirectory} from './taskSourceDirectory';
import type {CommandResult,Session,Snapshot,Task} from './types';
import {preparationContext} from './workProduction';

const id=(prefix:string)=>prefix+'-'+globalThis.crypto.randomUUID();
type InputPin=CollaborationContext['projectInputPin'];

export function makeRelaySession({projectId,taskId,agentId,title,itemId,connection,prompt,inputIds,pin,groupId}:{
  projectId:string; taskId:string; agentId:string; title:string; itemId?:string; connection:RuntimeConnectionBinding;
  prompt:string; inputIds:string[]; pin:InputPin; groupId?:string;
}):Session {
  const dispatchId=id('dispatch'), at=new Date().toISOString();
  return {id:id('session'),agentId,title,taskId,origin:'dispatch',dispatchId,dispatchPhase:'submitting',
    status:'pending',startedAt:null,lastActivity:at,tokens:null,step:null,rounds:[],subAgents:[],
    runtime:{relay:true,dispatchId,projectId,taskId,workItemId:itemId,connection:structuredClone(connection),purpose:'execution',
      ...(groupId && {parallelGroupId:groupId}),projectInputPin:structuredClone(pin),taskInputIds:[...inputIds],
      context:{taskTitle:title,prompt,capturedAt:at},sequence:-1,eventIds:[]}};
}

export interface Dependencies {
  base:LocalWorkdeckDataSource;
  driver:RuntimeDriver;
  removing:()=>boolean;
  materials:(project:Snapshot,connection:RuntimeConnectionBinding)=>Promise<{
    title:string;parts:(string|undefined)[];inputIds:string[];noteSourceTask:boolean;
    brief?:ReturnType<NonNullable<RuntimeDriver['readRelayBrief']>>;
  }>;
  launch:(project:Snapshot,session:Session,noteSourceTask:boolean)=>Promise<CommandResult>;
  stopNode:(sessionId:string,action:'archive'|'cancel')=>Promise<CommandResult>;
}

export const changed='任务、资料、连接或分工版本已变化，请核对最新内容。';
export function bounded(prompt:string) {
  if(prompt.length>4*1024*1024-16384)throw Error('任务和材料超过连接容量，未截断或发送。请精简材料后重试。');
  return prompt;
}
export function checkTask(snapshot:Snapshot|undefined,projectId:string,taskId:string,deps:Dependencies,starting=false) {
  const task=snapshot?.tasks[taskId];
  if(!snapshot || snapshot.project.id!==projectId || !task || task.id!==taskId || deps.removing() ||
      needsSplitReview(snapshot,task))throw Error(changed);
  const issue=parallelTaskIssue(snapshot,task,starting);
  if(issue)throw Error(issue);
  return task;
}

export function connectionFor(snapshot:Snapshot,task:Task,agentId:string,driver:RuntimeDriver,route=task.routing) {
  const pin=route?.pool.find(p=>p.id===agentId);
  if(!pin)throw Error(changed);
  verifyTarget(snapshot,task,driver,pin);
  return taskConnection(snapshot,task.id,agentId)!;
}

export function currentMemory(snapshot:Snapshot,task:Task,driver:RuntimeDriver) {
  const brief=driver.readRelayBrief?.(snapshot,task.id);
  const memory:Pick<CollaborationContext,'projectInputPin'>={};
  // The live task changes from ready to running because of our own receipt.
  // Compare its business inputs independently of that transient execution.
  const group=task.routing?.master?.groupId??task.parallel?.id;
  const belongs=(id:string)=>group && snapshot.sessions[id]?.runtime?.parallelGroupId===group;
  const inputs=group?{...snapshot,
    tasks:{...snapshot.tasks,[task.id]:{...task,parallel:undefined,routing:undefined,sessionIds:task.sessionIds.filter(id=>!belongs(id))}},
    sessions:Object.fromEntries(Object.entries(snapshot.sessions).filter(([id])=>!belongs(id))),
  }:snapshot;
  const document=dispatchProjectMemory(inputs,memory,task.id,brief?.fields,brief?.requirements);
  const pin=memory.projectInputPin;
  if(!pin?.indexHash || pin.projectId!==snapshot.project.id || pin.taskKey!==task.id)throw Error(changed);
  return {document,pin,brief};
}

async function resolve(base:LocalWorkdeckDataSource,snapshot:Snapshot,taskId:string,agentId:string) {
  const directory=taskSourceDirectory(snapshot,taskId);
  const result=directory ? await base.setTaskSourceDirectory(snapshot.project.id,taskId,agentId,directory.path,undefined,true)
    : await base.resolveProjectAgentConnection(snapshot.project.id,agentId);
  if(!result.ok)throw Error(result.message||'所选 Agent 未连接，任务已保留。');
}

/** Bind inherited results by their original source and count all previous attempts. */
function adoptExisting(s:Snapshot,task:Task,legacy:ParallelTask,expected:string){
  const group=task.parallel;
  const view=parallelView(s,task);
  if(!group || group.id!==legacy.id || group.merge || group.reviews || !view?.ready || view.stamp!==expected ||
     ![parallelScope(s,task),parallelScope(s,task,true)].includes(group.scopeHash))throw Error(changed);
  for(const {member,source,session} of view.rows){
    const rt=session?.runtime;
    if(!session || !rt || rt.node || rt.nodeReleased || session.dispatchPhase==='unknown' || rt.request ||
       rt.controlPending || rt.retiredOnReopen || !source && !rt.stoppedConfirmed)throw Error(changed);
    const attempts=task.sessionIds.filter(id=>{
      const old=s.sessions[id]?.runtime;
      return old?.parallelGroupId===group.id && (old.workItemId===member.id ||
        !!member.revision && old.workItemId===member.revision.itemId);
    });
    member.round=Math.min(NODE_ROUNDS,Math.max(member.revision?2:1,attempts.length));
    rt.node={memberId:member.id,round:member.round};
    if(source){
      rt.nodeFinished=source.roundId;
      if(rt.stoppedConfirmed)member.frozen=source;
    }
    if(task.routing?.mode==='manual')member.requested??=member.instruction;
  }
  group.reviews=[];
  delete group.attention;
}

/** The very first run is the master. Planning, review and delivery are turns on that run. */
export async function startMaster(projectId:string,taskId:string,agentId:string,scope:string,deps:Dependencies,
  options:{routing?:TaskRouting;plan?:ParallelPlan;reference?:string;legacy?:ParallelTask;expectedSources?:string}) {
  const {driver,base}=deps;
  const legacy=options.legacy;
  const manual=legacy ? {coordinatorId:legacy.coordinatorId,
    assignments:legacy.members.map(({agentId,instruction})=>({agentId,instruction}))} :
    options.plan && validateParallelPlan(options.plan);
  const initial=await base.getProjectSnapshot(projectId);
  const validate=(s:Snapshot|undefined)=>{
    const task=checkTask(s,projectId,taskId,deps,!legacy);
    if(!driver.relayTasks || task.routing?.master || parallelScope(s!,task)!==scope ||
       (legacy && (legacy.merge || legacy.reviews || legacy.coordinatorId!==agentId ||
       JSON.stringify(task.parallel)!==JSON.stringify(legacy) || parallelView(s!,task)?.stamp!==options.expectedSources ||
       ![scope,parallelScope(s!,task,true)].includes(legacy.scopeHash))))throw Error(changed);
    const conflict=noteWorkGuard(s!,taskId);
    if(conflict)throw Error(conflict);
    return task;
  };
  const original=validate(initial);
  const selected=new Set([agentId,...(manual?.assignments.map(row=>row.agentId)??[])]);
  if(options.reference!==undefined && (typeof options.reference!=='string'||options.reference.length>6000))
    throw Error('参考资料过长，请缩小范围。');
  const before=taskAgents(initial!,original,driver);
  if(!options.routing)for(const id of selected){
    if(!before.some(c=>c.id===id))throw Error('所选 Agent 已断开，请重新选择。');
    await resolve(base,initial!,taskId,id);
  }
  const active=(await base.getProjectSnapshot(projectId))!;
  const task=validate(active);
  if(legacy)for(const id of selected)connectionFor(active,task,id,driver);
  const candidates=taskAgents(active,task,driver).filter(c=>selected.has(c.id));
  if(!options.routing && (candidates.length!==selected.size ||
      candidates.some(row=>!before.some(prev=>prev.id===row.id && prev.profile===row.profile))))
    throw Error('所选 Agent 在核对期间发生变化，未发送任务。');
  const routing=options.routing ?? recordRoute('manual',task,candidates,'主 Agent 按指定分工核对任务');
  if(options.reference)routing.reference=options.reference;
  const pool=routing.pool.map(pin=>{
    const row=before.find(c=>c.id===pin.id && c.profile===pin.profile);
    if(!row)throw Error(changed);
    return row;
  });
  const connection=connectionFor(active,task,agentId,driver,routing);
  const bindings=pool.map(c=>connectionFor(active,task,c.id,driver,routing));
  if(new Set(bindings.map(c=>c.connectionId)).size!==pool.length ||
      bindings.some(c=>c.projectPath!==connection.projectPath) || legacy && legacy.directory!==connection.projectPath)
    throw Error('请选择同一项目目录下的独立连接。');
  const materials=await deps.materials(active,connection);
  const current=(await base.getProjectSnapshot(projectId))!;
  const root=validate(current);
  const {document,pin,brief}=currentMemory(current,root,driver);
  if(JSON.stringify(brief)!==JSON.stringify(materials.brief))throw Error(changed);
  const goal=taskObjective(root,brief?.fields) || root.originalTitle || root.title;
  if(manual && (forbidsSplit(goal) || namedAgent(goal)))throw Error('本轮明确限定了执行者或禁止拆分，请按原要求单人执行。');
  const master:MasterControl={sessionId:'',agentId,groupId:legacy?.id??id('team'),scopeHash:scope,
    materialsHash:hashText(JSON.stringify(materials)),briefHash:hashText(JSON.stringify(brief??null)),
    phase:'planning',turn:crypto.randomUUID(),manual,...(legacy && {adopting:true})};
  const prompt=bounded([...materials.parts,routing.reference,document,preparationContext(current,taskId),
    planningPrompt(master,pool,goal,projectOverlap(current,root))].filter(Boolean).join('\n\n'));
  const session=makeRelaySession({projectId,taskId,agentId,title:materials.title,connection,prompt,
    inputIds:materials.inputIds,pin,groupId:master.groupId});
  master.sessionId=session.id;
  base.mutateRuntimeProject(projectId,d=>{
    const t=validate(d);
    for(const row of pool)connectionFor(d,t,row.id,driver,routing);
    if(currentMemory(d,t,driver).pin.indexHash!==pin.indexHash)throw Error(changed);
    if(legacy)adoptExisting(d,t,legacy,options.expectedSources!);
    t.routing={...routing,handoffDisabled:true,master,memoryHash:pin.indexHash};
    if(t.noteWork)t.noteWork.agentId=agentId;
    t.sessionIds.push(session.id);
    d.sessions[session.id]=session;
  });
  const result=await deps.launch(current,session,materials.noteSourceTask);
  return {...result,sessionId:session.id,groupId:master.groupId};
}

/** Reserve all new sessions with their exact instructions before any native admission. */
export function reserveNodes(d:Snapshot,task:Task,group:ParallelTask,members:ParallelMember[],goal:string,deps:Dependencies) {
  const {document,pin}=nodeMemory(d,task.id);
  const slides=taskSlideGuide(task);
  const sessions=members.map(member=>{
    const connection=connectionFor(d,task,member.agentId,deps.driver);
    if(connection.projectPath!==group.directory || !member.round || member.round>NODE_ROUNDS)throw Error(changed);
    if(member.evidence!==undefined && !validNodeEvidence(member.evidence,goal))throw Error(changed);
    const prompt=bounded([parallelMemberPrompt(member),document,slides&&'仅就分配给你的页面遵循格式，不扩展分工。'+slides].filter(Boolean).join('\n\n'));
    const session=makeRelaySession({projectId:d.project.id,taskId:task.id,agentId:member.agentId,
      title:'分工 '+(group.members.indexOf(member)+1),itemId:member.revision?.itemId??member.id,
      connection,prompt,inputIds:[],pin,groupId:group.id});
    session.runtime!.node={memberId:member.id,round:member.round};
    if(member.sessionId){
      const prior=d.sessions[member.sessionId];
      if(!prior?.runtime?.nodeReleased || prior.linkedAsHistory || !prior.runtime.stoppedConfirmed ||
         prior.runtime.nodeReleaseError || prior.runtime.disconnected || prior.runtime.retiredOnReopen ||
         prior.dispatchPhase!=='acknowledged' && prior.dispatchPhase!=='rejected' ||
         prior.runtime.node?.memberId!==member.id || prior.runtime.node.round!==member.round-1)throw Error(changed);
      prior.linkedAsHistory=true;
    }
    member.sessionId=session.id;
    delete member.frozen;
    task.sessionIds.push(session.id);
    d.sessions[session.id]=session;
    return session;
  });
  task.parallel=group;
  return sessions;
}

export async function launchNodes(snapshot:Snapshot,sessions:Session[],deps:Dependencies) {
  const results=await Promise.allSettled(sessions.map(s=>deps.launch(snapshot,s,false)));
  const accepted=results.filter(r=>r.status==='fulfilled' && r.value.ok).length;
  return {ok:true,message:'已受理 '+accepted+' / '+sessions.length+' 份分工。',sessionId:sessions[0]?.id,
    groupId:sessions[0]?.runtime?.parallelGroupId};
}

export function initialGroup(snapshot:Snapshot,task:Task,assignments:ParallelPlan['assignments']) {
  const master=task.routing!.master!;
  const group:ParallelTask={id:master.groupId,coordinatorId:master.agentId,createdAt:new Date().toISOString(),
    members:assignments.map(a=>({...a,id:id('part'),sessionId:'',round:1})),reviews:[],
    directory:snapshot.sessions[master.sessionId].runtime!.connection.projectPath,
    scopeHash:master.scopeHash,memoryHash:task.routing!.memoryHash!};
  annotateOverlaps(snapshot,task,group.members);
  return group;
}
