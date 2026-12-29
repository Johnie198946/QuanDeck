import {dispatchProjectMemory, type CollaborationContext} from './collaboration';
import {annotateOverlaps,projectOverlap,projectOverlapHint,reviewOutputs} from './parallelCoordination';
import {connectRelayHistory,relayHandoff} from './relayHandoff';
import {recordRoute,taskAgents,verifyTarget} from './taskAgentPool';
import {deliveryCheck,taskReplyGuide,type AgentPin,type TaskRouting} from './taskRouting';
import {askForCorrections} from './semanticRouting';
import {hashText} from './contentHash';
import {canRetryDispatch} from './dispatchRecovery';
import {parallelEvidence,parallelMemberPrompt,parallelMergePrompt,parallelScope,parallelTaskIssue,parallelView,validateParallelPlan,
  type ParallelCommand,type ParallelTask} from './parallelTask';
import type {LocalWorkdeckDataSource} from './repository';
import type {RuntimeConnectionBinding,RuntimeDriver} from './runtimeContracts';
import {noteWorkGuard} from './noteWorkSharing';
import {needsSplitReview} from './splitReview';
import {taskConnection,taskSourceDirectory} from './taskSourceDirectory';
import type {CommandResult,Session,Snapshot} from './types';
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
    runtime:{relay:true,dispatchId,projectId,taskId,workItemId:itemId,connection,purpose:'execution',
      ...(groupId && {parallelGroupId:groupId}),projectInputPin:pin,taskInputIds:inputIds,
      context:{taskTitle:title,prompt,capturedAt:at},sequence:-1,eventIds:[]}};
}

interface Dependencies {
  routing?:TaskRouting;
  target?:AgentPin & {manual?:boolean};
  base:LocalWorkdeckDataSource;
  driver:RuntimeDriver;
  removing:()=>boolean;
  materials:(project:Snapshot,connection:RuntimeConnectionBinding)=>Promise<{
    title:string;parts:(string|undefined)[];inputIds:string[];noteSourceTask:boolean;
    brief?:ReturnType<NonNullable<RuntimeDriver['readRelayBrief']>>;
  }>;
  launch:(project:Snapshot,session:Session,noteSourceTask:boolean)=>Promise<CommandResult>;
  archive:(sessionId:string)=>Promise<CommandResult>;
}

const changed='任务、分工或回复已更新，请核对最新内容。';
function check(project:Snapshot|undefined,taskId:string,command:ParallelCommand) {
  const task=project?.tasks[taskId];
  if (!project || !task || task.id!==taskId || needsSplitReview(project,task)) throw Error(changed);
  const issue=parallelTaskIssue(project,task,command.kind==='start');
  if (issue) throw Error(issue);
  const scope=parallelScope(project,task);
  if (command.kind==='start') {
    const conflict=noteWorkGuard(project,taskId);
    if (conflict) throw Error(conflict);
    if (command.reference!==undefined && (typeof command.reference!=='string'||command.reference.length>6000))
      throw Error('参考资料过长，请缩小范围。');
    if (scope!==command.expectedScope) throw Error(changed);
    return;
  }
  const view=parallelView(project,task);
  if (!view || view.group.id!==command.groupId) throw Error(changed);
  const {members,coordinatorId,merge}=view.group;
  const original=members.map(m=>({...m,agentId:m.initialAgentId??m.agentId}));
  validateParallelPlan({assignments:original,coordinatorId:original[0].agentId});
  if (!merge && !members.some(m=>m.agentId===coordinatorId)) throw Error(changed);
  if (new Set(members.map(m=>m.id)).size!==members.length || !members.every(m=>/^part-[\da-f-]{36}$/.test(m.id)))
    throw Error(changed);
  if (command.kind==='retry'||command.kind==='handoff') {
    const member=view.rows.find(row=>row.member.sessionId===command.sessionId);
    const prior=merge ? view.merge : member?.session;
    if (!prior || prior.id!==command.sessionId || prior.runtime?.request || prior.runtime?.controlPending ||
        (command.kind==='handoff'
          ? !prior.runtime?.stoppedConfirmed || !['paused','failed','cancelled'].includes(prior.status) ||
            prior.dispatchPhase==='unknown' || prior.agentId===command.targetAgentId ||
            !project.agents.some(a=>a.id===command.targetAgentId)
          : !canRetryDispatch(prior)))
      throw Error('这次执行不能重发，请先核对原会话及停止回执。');
    if (merge && (!view.ready || JSON.stringify(merge.sources)!==JSON.stringify(view.sources) ||
      JSON.stringify(merge.omitted)!==JSON.stringify(view.omitted))) throw Error(changed);
  } else if (command.kind==='merge') {
    if (merge || !view.ready || command.expectedSources!==view.stamp ||
        !members.some(m=>m.agentId===command.coordinatorId)) throw Error(changed);
    if (view.omitted.length && command.allowPartial!==true) throw Error('仍有分工缺失，请确认是否仅合并已收到的回复。');
  } else throw Error('不支持的分工操作。');
  return view;
}

/** One atomic reservation, independent native admissions, a separately requested parent turn. */
export async function dispatchParallel(projectId:string,taskId:string,command:ParallelCommand,deps:Dependencies) {
  const {base,driver}=deps;
  if (!driver.relayTasks || !command || !['start','retry','handoff','merge'].includes(command.kind)) throw Error('请在桌面版中安排并行分工。');
  const read=async()=>{
    const project=await base.getProjectSnapshot(projectId);
    if (!project || project.project.id!==projectId || deps.removing()) throw Error('项目已不可用。');
    return project;
  };
  const initial=await read();
  const view=check(initial,taskId,command);
  const starting=command.kind==='start';
  const plan=starting ? validateParallelPlan(command.plan) : undefined;
  const scope=parallelScope(initial,initial.tasks[taskId]);
  const group:ParallelTask=plan ? {
    ...(command.kind==='start' && command.reference && {reference:command.reference}),
    id:id('team'),createdAt:new Date().toISOString(),coordinatorId:plan.coordinatorId,
    members:plan.assignments.map(row=>({...row,id:id('part'),sessionId:''})),scopeHash:scope,memoryHash:'',
  } : structuredClone(view!.group);
  let merging=command.kind==='merge' || !!group.merge;
  if (command.kind==='merge') group.coordinatorId=command.coordinatorId;
  delete group.attention;
  const replacing=command.kind==='retry'||command.kind==='handoff';
  if (command.kind==='handoff') {
    if (merging) group.coordinatorId=command.targetAgentId;
    else {
      const row=group.members.find(m=>m.sessionId===command.sessionId)!;
      if (group.coordinatorId===row.agentId) group.coordinatorId=command.targetAgentId;
      row.initialAgentId??=row.agentId;
      row.agentId=command.targetAgentId;
    }
  }
  // A single healthy Agent may cover two independent slots after a transfer.
  // The final turn always has exactly one owner, regardless of slot count.
  let selected=merging ? [{...group.members[0],agentId:group.coordinatorId}]
    : group.members.filter(row=>!replacing || row.sessionId===command.sessionId);
  if (!selected.length) throw Error(changed);

  const roster=driver.dispatchProfiles && (starting || command.kind==='handoff') ? taskAgents(initial,initial.tasks[taskId],driver) : undefined;
  if(roster && selected.some(m=>!roster.some(r=>r.id===m.agentId)))
    throw Error('所选 Agent 已断开，请重新选择分工。');
  // Resolve in order: the first connection can create the managed project directory.
  // No provider receives the user request during this phase.
  const directory=taskSourceDirectory(initial,taskId);
  for (const {agentId} of selected) {
    if (!initial.agents.some(a=>a.id===agentId)) throw Error('所选 Agent 不在这个项目里。');
    const resolved=directory ? await base.setTaskSourceDirectory(projectId,taskId,agentId,directory.path,undefined,true)
      : await base.resolveProjectAgentConnection(projectId,agentId);
    if (!resolved.ok) throw Error(resolved.message||'Agent 连接尚未准备好。');
  }
  const current=await read();
  check(current,taskId,command);
  let connections=selected.map(({agentId})=>{
    const binding=taskConnection(current,taskId,agentId);
    if (!binding?.connectionId || binding.capabilities?.dispatch===false) throw Error('所选 Agent 暂时不能接收任务。');
    return binding;
  });
  if (new Set(connections.map(c=>c.connectionId)).size!==selected.length ||
      connections.some(c=>c.projectPath!==connections[0].projectPath)) throw Error('请选择同一项目目录中不同的 Agent 连接。');
  if (command.kind==='handoff' && current.sessions[command.sessionId].runtime?.connection.connectionId===connections[0].connectionId)
    throw Error('请选择另一个 Agent 接手。');
  if (starting) group.directory=connections[0].projectPath;
  if (!group.directory || group.directory!==connections[0].projectPath) throw Error('项目目录有变化，请恢复原分工目录再继续。');
  const materials=await deps.materials(current,connections[0]);
  const summary=merging ? parallelMergePrompt(view!) : '';
  let audit:Awaited<ReturnType<typeof reviewOutputs>>|undefined;
  const prepare=(snapshot:Snapshot)=>{
    const memory:Pick<CollaborationContext,'projectInputPin'>={};
    if (!merging) annotateOverlaps(snapshot,snapshot.tasks[taskId],group.members);
    const document=dispatchProjectMemory(snapshot,memory,taskId,materials.brief?.fields,materials.brief?.requirements);
    const pin=memory.projectInputPin;
    if (!pin?.indexHash || pin.projectId!==projectId || pin.taskKey!==taskId) throw Error('无法核对项目记忆归属。');
    const criteria=(deps.routing??snapshot.tasks[taskId].routing)?.criteria;
    const common=[...materials.parts,group.reference,document,preparationContext(snapshot,taskId),deliveryCheck(criteria)].filter(Boolean).join('\n\n');
    const updated=group.scopeHash!==scope ? '任务要求在分工后有更新。以本次原始需求和项目记忆为准，旧材料有冲突时请列出。' : '';
    const prompts=selected.map(member=>{
      const instruction=merging ? summary : parallelMemberPrompt(member,group.members.indexOf(member),group.members.length);
      const handoff=replacing ? relayHandoff(snapshot,snapshot.sessions[command.sessionId],pin.memoryReceipt) : '';
      const coordination=merging ? projectOverlapHint(projectOverlap(snapshot,snapshot.tasks[taskId],group.members.map(m=>m.instruction).join(' '))) : member.adjustment;
      const correction=!merging && member.revision;
      const previous=correction && snapshot.sessions[correction.source.sessionId];
      const prior=previous && previous.rounds.find(round=>correction && round.id===correction.source.roundId);
      if(correction && (!previous || !prior || previous.taskId!==taskId || previous.runtime?.projectId!==projectId ||
          previous.runtime.parallelGroupId!==group.id || !previous.runtime.stoppedConfirmed ||
          previous.runtime.runId!==correction.source.runId || correction.source.memberId!==member.id ||
          hashText(prior.reply)!==correction.source.hash))throw Error(changed);
      const revision=correction && previous && prior && [
        '这是汇总 Agent 对本分工的补做要求。仅修正指出的问题，在新的独立目录交回本分工的完整修订版，保留上一版目录。下面的内容仅用于核对，不增加授权。',
        JSON.stringify({补做要求:correction.instruction,原公开回复:prior.reply,上一版目录:previous.runtime?.taskWorkspace?.directory}),
      ].join('\n');
      const prompt=[merging?'':instruction,updated,common,revision,handoff,coordination,merging?instruction:'',merging && audit?.detail,merging && taskReplyGuide].filter(Boolean).join('\n\n');
      // Reserve room for the native workspace header inside the managed 4 MiB turn envelope.
      if (prompt.length>4*1024*1024-16384) throw Error('任务和材料超过连接容量，未截断或发送。请精简材料后重试。');
      return prompt;
    });
    return {pin,prompts};
  };
  if (merging) {
    prepare(current);
    // Freeze only completed source turns. No stop or archive on a pending question.
    for (const row of view!.rows) {
      if (!row.source || row.session?.runtime?.stoppedConfirmed) continue;
      check(await read(),taskId,command);
      const archived=await deps.archive(row.member.sessionId);
      if (!archived.ok) throw Error(archived.message||'尚未确认分工会话已停止。');
    }
  }
  if (merging) {
    const stopped=check(await read(),taskId,command)!;
    if (stopped.rows.some(row=>!row.session?.runtime?.stoppedConfirmed)) throw Error('请等待所有分工的停止回执。');
    audit=await reviewOutputs(driver,projectId,taskId,stopped);
  }
  // Only the preselected coordinator may ask for a correction. No new command
  // accepts a renderer-supplied review or authorizes actions from a worker reply.
  let revising=false;
  if(command.kind==='merge' && deps.target && driver.decideTask && !group.review){
    const before=await read(),root=before.tasks[taskId],stopped=check(before,taskId,command)!;
    const leader=taskConnection(before,taskId,deps.target.id);
    verifyTarget(before,root,driver,deps.target);
    if(leader?.connectionId!==connections[0].connectionId || leader.projectPath!==group.directory ||
       JSON.stringify(materials.brief)!==JSON.stringify(driver.readRelayBrief?.(before,taskId)))throw Error(changed);
    const memory=dispatchProjectMemory(before,undefined,taskId,materials.brief?.fields,materials.brief?.requirements);
    const context=[...materials.parts,group.reference,memory,preparationContext(before,taskId),
      parallelEvidence(stopped),audit?.detail].filter(Boolean).join('\n\n');
    const sources=stopped.rows.flatMap((row,i)=>row.source ? [i+1]:[]);
    const review=await askForCorrections(driver,projectId,leader,context,sources,root.routing?.criteria).catch(()=>undefined);
    const fresh=await read(),active=check(fresh,taskId,command)!;
    verifyTarget(fresh,fresh.tasks[taskId],driver,deps.target);
    if(memory!==dispatchProjectMemory(fresh,undefined,taskId,materials.brief?.fields,materials.brief?.requirements))throw Error(changed);
    if(review)group.review={receipt:review.receipt,stamp:stopped.stamp,memoryHash:hashText(memory),sources:stopped.sources};
    if(review?.corrections.length){
      const targets=review.corrections.map(({source,instruction})=>{
        const {member,source:origin,session}=active.rows[source-1];
        const pin=root.routing?.pool.find(a=>a.id===member.agentId);
        const binding=taskConnection(fresh,taskId,member.agentId);
        if(!pin || !origin || !binding || binding.capabilities?.dispatch===false || binding.projectPath!==group.directory ||
            binding.connectionId!==session?.runtime?.connection.connectionId || !session.runtime.stoppedConfirmed)throw Error(changed);
        verifyTarget(fresh,fresh.tasks[taskId],driver,pin);
        const target=group.members[source-1];
        target.revision={source:origin,itemId:id('part'),instruction};
        return {target,binding};
      });
      merging=false;
      revising=true;
      selected=targets.map(row=>row.target);
      connections=targets.map(row=>row.binding);
    }
  }
  const project=await read(), task=project.tasks[taskId];
  const finalView=check(project,taskId,command);
  if (scope!==parallelScope(project,task) || JSON.stringify(materials.brief)!==JSON.stringify(driver.readRelayBrief?.(project,taskId)) ||
      selected.some((m,index)=>{
        const current=taskConnection(project,taskId,m.agentId);
        return current?.connectionId!==connections[index].connectionId || current.projectPath!==group.directory;
      }))
    throw Error(changed);
  if (merging && finalView!.rows.some(row=>!row.session?.runtime?.stoppedConfirmed)) throw Error('请等待所有分工的停止回执。');

  const {pin,prompts}=prepare(project);
  if(starting && deps.routing?.memoryHash && deps.routing.memoryHash!==pin.indexHash ||
     command.kind==='merge' && !view?.group.review && group.review && group.review.memoryHash!==pin.indexHash)throw Error(changed);
  if (starting) group.memoryHash=pin.indexHash!;
  const sessions=selected.map((member,index)=>{
    const prompt=prompts[index];
    const session=makeRelaySession({projectId,taskId,agentId:member.agentId,title:materials.title,
      itemId:merging?undefined:member.revision?.itemId??member.id,connection:connections[index],prompt,inputIds:materials.inputIds,pin,groupId:group.id});
    if (merging) group.merge={overlaps:audit?.overlaps,sessionId:session.id,sources:finalView!.sources,omitted:finalView!.omitted,at:new Date().toISOString()};
    else member.sessionId=session.id;
    return session;
  });
  base.mutateRuntimeProject(projectId,d=>{
    check(d,taskId,command);
    if (parallelScope(d,d.tasks[taskId])!==scope || deps.removing()) throw Error(changed);
    const root=d.tasks[taskId];
    if (starting) {
      const route=deps.routing??recordRoute('manual',root,taskAgents(d,root,driver).filter(a=>selected.some(m=>m.agentId===a.id)),'按手动分工执行');
      if(deps.routing || roster)for(const member of selected) {
        const pin=route.pool.find(c=>c.id===member.agentId);
        if(!pin || roster && !roster.some(r=>r.id===member.agentId && r.profile===pin.profile))throw Error(changed);
        verifyTarget(d,root,driver,pin);
      }
      root.routing=route;
    }
    if(revising){
      verifyTarget(d,root,driver,deps.target!);
      for(const {agentId,revision} of selected){
        const pin=root.routing?.pool.find(a=>a.id===agentId);
        const original=revision && d.sessions[revision.source.sessionId];
        if(!pin || !original?.runtime?.stoppedConfirmed || original.linkedAsHistory)throw Error(changed);
        verifyTarget(d,root,driver,pin);
        original.linkedAsHistory=true;
      }
    } else if (deps.target) {
      if(selected.length!==1 || selected[0].agentId!==deps.target.id)throw Error(changed);
      verifyTarget(d,root,driver,deps.target);
      if(replacing && !deps.target.manual)sessions[0].runtime!.automaticHandoff=true;
    }
    if(roster&&command.kind==='handoff'){
      const verified=roster.find(member=>member.id===command.targetAgentId);
      if(!verified)throw Error(changed);
      verifyTarget(d,root,driver,{id:verified.id,profile:verified.profile});
    }
    if (replacing) {
      connectRelayHistory(d,command.sessionId,sessions[0]);
      if(root.routing?.pause?.sessionId===command.sessionId)delete root.routing.pause;
      if((!deps.target || deps.target.manual) && root.routing && command.kind==='handoff'){
        // A manual decision can explicitly grant the newly selected target this task.
        const pin=taskAgents(d,root,driver).find(a=>a.id===command.targetAgentId);
        if(pin)root.routing.pool=[...root.routing.pool.filter(a=>a.id!==pin.id),{id:pin.id,profile:pin.profile,binding:pin.binding}];
      }
    }
    if(root.noteWork)root.noteWork.agentId=group.coordinatorId;
    d.tasks[taskId].parallel=group;
    for (const session of sessions) {
      d.sessions[session.id]=session;
      d.tasks[taskId].sessionIds.push(session.id);
    }
  });
  const results=await Promise.allSettled(sessions.map(session=>deps.launch(project,session,materials.noteSourceTask)));
  const accepted=results.filter(result=>result.status==='fulfilled' && result.value.ok).length;
  const first=results.findIndex(result=>result.status==='fulfilled' && result.value.ok);
  const message=accepted!==sessions.length ? '已受理 '+accepted+' / '+sessions.length+'，请在任务里核对其余回执。'
    : revising ? '已交回原执行者补做。' : merging ? '汇总 Agent 已受理。' : '已受理 '+accepted+' 份分工。';
  return {ok:accepted>0,message,sessionId:sessions[first]?.id,groupId:group.id};
}
