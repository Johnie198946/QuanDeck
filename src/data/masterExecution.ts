import {confirmMasterSend,unresolved} from './masterRecovery';
import {parallelScope,parallelView,type ParallelTask,type ParallelCommand,type ParallelMember} from './parallelTask';
import {changed,checkTask,connectionFor,currentMemory,bounded,initialGroup,launchNodes,reserveNodes,
  startMaster,type Dependencies} from './parallelDispatch';
import {needsRelease,releaseIssue,releaseNodes} from './parallelLifecycle';
import {taskAgents} from './taskAgentPool';
import {projectOverlap,reviewOutputs} from './parallelCoordination';
import {deliveryPrompt,planningPrompt,NODE_ROUNDS,readPlan,readReview,reviewPrompt,targets,missingTargets,takeoverTargets,
  type MasterControl,type MasterReview} from './semanticRouting';
import {retainedEvidence,remainingGaps} from './parallelMemory';
import {taskSlideGuide,taskObjective,type DecisionReceipt} from './taskRouting';
import {hashText} from './contentHash';
import type {RuntimeEvent} from './runtimeContracts';
import type {Session,Snapshot,Task} from './types';

const rowId=()=>'part-'+crypto.randomUUID();
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

/** A private planning/review turn is not a public task answer. It cannot be
 * confirmed, quoted as completed work, or injected into the next node. */
export function collectMasterTurn(task:Task|undefined,session:Session,event:RuntimeEvent,reply?:{id:string;text:string}) {
  const master=task?.routing?.master;
  if(!master || master.sessionId!==session.id)return false;
  if(master.halted || master.interrupted)return true;
  confirmMasterSend(master,event);
  if(session.agentId!==master.agentId || session.runtime?.parallelGroupId!==master.groupId ||
     event.targetSessionId && event.targetSessionId!==event.sessionId)return true;
  const interrupted=event.status==='paused' && event.stoppedConfirmed && event.executionInterrupted ||
    event.turnInterrupted && (event.status==='failed' || event.status==='paused');
  if(interrupted && session.dispatchPhase==='acknowledged' && !master.delivered && !master.sending &&
      !master.uncertain){
    delete master.waitingForRelease;
    master.interrupted=true;
    master.issue=event.incident?.code==='quota' && event.incident.status!=='resolved'?
      '主 Agent 额度不足，本轮已结束。已保留分工和回执，请在额度恢复后从原会话继续。':
      event.turnInterrupted?'主会话本轮中断，已核对结束回执。可在原会话继续。':'主会话执行中断，已核对停止回执。可在原会话继续。';
    delete master.answer;
    return true;
  }
  if(!master.delivered && (event.status==='failed'||event.status==='cancelled')){
    delete master.waitingForRelease;
    master.issue='主会话已中断。已保留分工和回执，不会改派主 Agent。';
    delete master.answer;
    return true;
  }
  if(master.phase==='delivery')return false;
  if(master.phase==='nodes' || master.answer?.complete)return true;
  if(event.message?.role==='system' || event.message?.role==='user')delete master.answer;
  if(reply)master.answer={id:reply.id,at:event.at,text:reply.text};
  if(event.turnCompleted && !event.error && !event.request){
    master.answer??={id:event.id,at:event.at,text:''};
    master.answer.complete=true;
  }
  return true;
}

function idle(session:Session|undefined,interrupted=false) {
  const rt=session?.runtime;
  return !!rt?.runId && !!session?.source?.sessionId && session.dispatchPhase==='acknowledged' &&
    !session.linkedAsHistory && !rt.disconnected && !rt.request && !rt.controlPending && !Object.keys(rt.requests??{}).length &&
    (session.status==='waiting_reply' ||
      session.status==='paused' && rt.stoppedConfirmed && rt.reviewWaitInterrupted ||
      interrupted && (session.status==='paused' || session.status==='failed'));
}

export function needsMasterStep(project:Snapshot,task:Task,view=parallelView(project,task)) {
  const master=task.routing?.master;
  if(!master || master.phase==='delivery' || master.sending || master.uncertain)return false;
  if(master.phase==='nodes' && view){
    if(view.rows.some(row=>needsRelease(row,master.halted)))return true;
    if(master.halted || master.issue && !master.waitingForRelease)return false;
    return takeoverTargets(view).length>0 || !master.issue && view.ready &&
      view.rows.every(row=>row.session?.runtime?.nodeReleased);
  }
  if(master.issue)return false;
  return master.answer?.complete && idle(project.sessions[master.sessionId]);
}

function owner(snapshot:Snapshot,task:Task,deps:Dependencies) {
  const master=task.routing!.master!;
  const session=snapshot.sessions[master.sessionId],rt=session?.runtime;
  if(!rt || !idle(session,master.interrupted) || session.agentId!==master.agentId || session.taskId!==task.id ||
      !task.sessionIds.includes(master.sessionId) || rt.taskId!==task.id || rt.projectId!==snapshot.project.id ||
      rt.parallelGroupId!==master.groupId || rt.workItemId || rt.purpose!=='execution'||!rt.relay ||
      session.dispatchId!==rt.dispatchId || rt.retiredOnReopen || rt.handedOffTo ||
      master.scopeHash!==parallelScope(snapshot,task) || task.parallel && (task.parallel.id!==master.groupId ||
      task.parallel.coordinatorId!==master.agentId || task.parallel.directory!==rt.connection.projectPath))throw Error(changed);
  const current=connectionFor(snapshot,task,master.agentId,deps.driver);
  if(current.connectionId!==rt.connection.connectionId || current.projectPath!==rt.connection.projectPath ||
     current.tool!==rt.connection.tool || current.profileRevision!==rt.connection.profileRevision)throw Error(changed);
  return session;
}

function receipt(session:Session,master:MasterControl):DecisionReceipt {
  if(!master.answer?.complete || !session.source?.sessionId)throw Error(changed);
  return {sourceSessionId:session.source.sessionId,tool:session.runtime!.connection.tool,
    finishedAt:master.answer.at,actualTokens:session.tokens};
}

function draftReview(group:ParallelTask,review:MasterReview) {
  (group.reviews??=[]).push(review);
  const revisions:ParallelMember[]=[];
  for(const decision of review.assessments) {
    if(decision.verdict==='full' || decision.round>=NODE_ROUNDS)continue;
    const member=group.members.find(m=>m.id===decision.source.memberId);
    if(!member || !same(member.frozen,decision.source) || member.round!==decision.round || !decision.correction)
      throw Error(changed);
    member.revision={itemId:rowId(),source:decision.source,instruction:decision.correction};
    member.round=decision.round+1;
    revisions.push(member);
  }
  for(const failure of review.missing??[]){
    if(!failure.targetId)continue;
    const member=group.members.find(m=>m.id===failure.memberId);
    if(!member || member.sessionId!==failure.sessionId || member.round!==failure.round ||
       member.round>=NODE_ROUNDS || !failure.instruction || member.frozen)throw Error(changed);
    member.initialAgentId??=member.agentId;
    member.agentId=failure.targetId;
    member.revision={itemId:rowId(),instruction:failure.instruction};
    member.round++;
    revisions.push(member);
  }
  return revisions;
}

function prepareMerge(snapshot:Snapshot,task:Task,group:ParallelTask|undefined,session:Session) {
  const retained=group?retainedEvidence(snapshot,task.id,group):[];
  const overlaps=[...new Set(group?.reviews?.flatMap(r=>r.overlaps))];
  const gaps=group?remainingGaps(group):[];
  if(group && !group.merge){
    const accepted=group.reviews!.flatMap(r=>r.assessments.filter(a=>a.verdict!=='reject').map(a=>a.source));
    const omitted=group.members.filter(m=>!accepted.some(s=>s.memberId===m.id)).map(m=>m.id);
    group.merge={sessionId:session.id,sources:accepted,omitted,overlaps,at:new Date().toISOString(),
      pending:gaps.map(gap=>group.members[gap.来源-1].id)};
  }
  return [deliveryPrompt(retained,gaps,overlaps,task.routing!.criteria),taskSlideGuide(task)].filter(Boolean).join('\n');
}

/** All transitions run under the same per-project/task reservation as manual commands.
 * No renderer command can provide a plan response, an assessment or a replacement master. */
export async function advanceMaster(projectId:string,taskId:string,deps:Dependencies,explicit=false) {
  const {base,driver}=deps;
  const read=async()=>{
    const snapshot=(await base.getProjectSnapshot(projectId))!;
    const task=checkTask(snapshot,projectId,taskId,deps);
    const master=task.routing?.master;
    if(!master || master.uncertain || master.sending || master.phase==='delivery' &&
       (!explicit || !(master.emptyDelivery || master.interrupted) || master.delivered || master.halted) ||
       master.issue&&!explicit&&master.phase!=='nodes')throw Error(master?.issue||changed);
    return {snapshot,task,master,view:parallelView(snapshot,task)};
  };
  let current=await read();
  let takeovers:ReturnType<typeof takeoverTargets>=[];
  let stopIssue:string|undefined;
  if(current.master.phase==='nodes' && current.view) {
    await releaseNodes(projectId,taskId,current.view,deps,current.master.halted,explicit);
    current=await read();
    if(current.master.halted || current.master.issue && !current.master.waitingForRelease && !explicit)
      return {ok:true,message:'已停止自动调度。'};
    stopIssue=current.view && releaseIssue(current.view);
    takeovers=current.view?takeoverTargets(current.view):[];
    if(!takeovers.length && (stopIssue || (explicit || current.master.waitingForRelease) && current.master.issue && !current.view?.ready)){
      base.mutateRuntimeProject(projectId,d=>{
        const live=d.tasks[taskId].routing?.master;
        if(!live || !same(live,current.master) || live.halted)throw Error(changed);
        if(stopIssue){
          live.waitingForRelease=true;
          live.issue=stopIssue;
          return;
        }
        owner(d,d.tasks[taskId],deps);
        delete live.waitingForRelease;
        delete live.issue;
      });
      if(stopIssue)return {ok:false,message:stopIssue};
    }
    if(!takeovers.length && !current.view?.ready)return {ok:true,message:'已回收本轮结果，等待其他分工。'};
  }
  const {snapshot,task,master,view}=current;
  const session=owner(snapshot,task,deps);
  const {pin,document,brief}=currentMemory(snapshot,task,driver);
  const route=task.routing!;
  if(master.briefHash && master.briefHash!==hashText(JSON.stringify(brief??null)))
    throw Error('任务卡资料或附件已变化，请先核对原始版本。');
  const next=structuredClone(master);
  if(stopIssue){next.issue=stopIssue;next.waitingForRelease=true;}
  else {delete next.issue;delete next.waitingForRelease;}
  delete next.answer;
  if(!takeovers.length)delete next.interrupted;
  if(master.interrupted)delete next.repair;
  const group=task.parallel && structuredClone(task.parallel);
  let members:ParallelMember[]=[];
  let planned:ReturnType<typeof readPlan>;
  let nextGroup=group;
  let prompt='';
  const repair=(description:string,detail?:string)=>{
    if(master.repair && !explicit)throw Error(description+'，请复核后重试。');
    next.repair=true;
    next.turn=crypto.randomUUID();
    prompt=description+'。'+(detail??'')+'仅修正上一轮结构，不得执行工作、授权或重新派发。逐项核对原协议和来源，返回完整 JSON。将 turn 改为 '+JSON.stringify(next.turn)+'。';
  };
  const goal=taskObjective(task,brief?.fields)||task.originalTitle||task.title;
  if(takeovers.length){
    // Keep the master turn idle. Reserve a separate, one-shot session for
    // each failed responsibility, even while unrelated nodes are still busy.
    if(!group || group.coordinatorId!==master.agentId || group.merge)throw Error(changed);
    for(const {source,member:prior,reason} of takeovers){
      const member=group.members[source-1];
      if(member.sessionId!==prior.sessionId || !member.round || member.round>=NODE_ROUNDS)throw Error(changed);
      const itemId=rowId();
      (member.takeovers??=[]).push({sessionId:member.sessionId,agentId:member.agentId,
        round:member.round,reason,itemId,at:new Date().toISOString()});
      member.initialAgentId??=member.agentId;
      member.agentId=master.agentId;
      member.round++;
      member.revision={itemId,instruction:member.revision?.instruction??''};
      members.push(member);
    }
  }else if(master.phase==='planning') {
    if(pin.indexHash!==route.memoryHash)throw Error('规划期间项目记忆有变化，未派发。');
    let detail:string|undefined;
    planned=readPlan(master.answer?.text??'',master,route.pool,goal,reason=>{detail=reason;});
    if(master.interrupted){
      const candidates=taskAgents(snapshot,task,driver);
      const pool=route.pool.map(pin=>{
        connectionFor(snapshot,task,pin.id,driver);
        const candidate=candidates.find(c=>c.id===pin.id && c.profile===pin.profile);
        if(!candidate)throw Error(changed);
        return candidate;
      });
      next.turn=crypto.randomUUID();
      prompt=planningPrompt(next,pool,goal,projectOverlap(snapshot,task));
    }else if(!planned)repair('主 Agent 的分工计划未通过校验，尚未派发',detail);
    else {
      next.plan=planned.plan;
      delete next.manual;
      delete next.repair;
      if(master.adopting){
        if(!group || !view?.ready || !group.reviews)throw Error(changed);
        next.phase='nodes';
        delete next.adopting;
      }else if(planned.assignments.length){
        next.phase='nodes';
        nextGroup=group??initialGroup(snapshot,task,planned.assignments);
        if(!group)members=nextGroup.members;
      }else next.phase='delivery';
    }
  }else if(master.phase==='delivery'){
    delete next.emptyDelivery;
  }else if(master.phase==='nodes'||master.phase==='reviewing' && master.interrupted){
    if(master.phase==='reviewing' && master.interrupted && (!master.pending || master.pending.stamp!==view?.stamp ||
       master.pending.memoryHash!==pin.indexHash))throw Error(changed);
    if(!view?.ready || !group || group.merge || releaseIssue(view) ||
      view.rows.some(row=>!row.session?.runtime?.nodeReleased))throw Error(changed);
    if(targets(view).length || missingTargets(view).length){
      const audit=await reviewOutputs(driver,projectId,taskId,view);
      next.phase='reviewing';
      next.turn=crypto.randomUUID();
      next.pending={stamp:view.stamp,overlaps:audit.overlaps,memoryHash:pin.indexHash!};
      prompt=reviewPrompt(next.turn,view,route.criteria,retainedEvidence(snapshot,taskId,group),audit.detail,route.pool);
    }else next.phase='delivery';
  }else {
    if(!group || !view?.ready || group.merge || !master.pending || master.pending.stamp!==view.stamp ||
      master.pending.memoryHash!==pin.indexHash)throw Error(changed);
    const parsed=readReview(master.answer?.text??'',master.turn,view,route.pool);
    if(!parsed)repair('评估回执缺项、重复、来源或保留片段不符');
    else {
      members=draftReview(group,{...master.pending,...parsed,turn:master.turn,receipt:receipt(session,master)});
      next.phase=members.length?'nodes':'delivery';
      delete next.pending;
      delete next.repair;
    }
  }
  if(next.phase==='delivery'){
    next.turn=crypto.randomUUID();
    prompt=prepareMerge(snapshot,{...task,routing:{...route,criteria:planned?.criteria??route.criteria}},nextGroup,session);
  }
  // Re-read before every turn. Only changed, authorized project facts are needed
  // when the master still owns its original context.
  if(prompt)prompt=bounded([master.interrupted && '在原主会话继续中断的工作。先核实原件与回执，只补齐未完成部分，不得重复执行已发生的操作。',
    pin.indexHash!==route.memoryHash && document,prompt].filter(Boolean).join('\n\n'));
  let sessions:Session[]=[];
  base.mutateRuntimeProject(projectId,d=>{
    const root=checkTask(d,projectId,taskId,deps);
    const routing=root.routing;
    if(!routing || !same(routing.master,master) || !same(root.parallel,task.parallel) ||
       owner(d,root,deps).runtime!.sequence!==session.runtime!.sequence ||
       view && parallelView(d,root)?.stamp!==view.stamp ||
       currentMemory(d,root,driver).pin.indexHash!==pin.indexHash ||
       !same(brief,driver.readRelayBrief?.(d,taskId)))throw Error(changed);
    if(planned){
      routing.planner=receipt(session,master);
      routing.criteria=planned.criteria;
      routing.reason=nextGroup?'主 Agent 已确定分工和交付标准':'主 Agent 独立交付';
    }
    if(nextGroup)root.parallel=nextGroup;
    routing.master=next;
    if(members.length)sessions=reserveNodes(d,root,nextGroup!,members,goal,deps);
    if(prompt){
      const live=d.sessions[session.id].runtime!;
      live.progressTurnStartedAt=new Date().toISOString();
      live.finalReplyId=null;
      next.sending={id:next.turn,hash:hashText(prompt),at:live.progressTurnStartedAt};
    }
  });
  if(sessions.length)return launchNodes(snapshot,sessions,deps);
  if(prompt){
    let failure:unknown;
    try {
      await driver.control(session.runtime!.runId!,'reply',{origin:'master-turn',sourceSessionId:session.source!.sessionId,
        projectId,taskId,groupId:master.groupId,previousTurn:master.turn,turn:next.turn,delivery:next.phase==='delivery',retryEmpty:!!master.emptyDelivery,
        resumeInterrupted:!!master.interrupted,prompt});
    }catch(error){failure=error;}
    base.mutateRuntimeProject(projectId,d=>{
      const saved=d.tasks[taskId]?.routing?.master;
      if(saved?.sessionId!==session.id || saved.turn!==next.turn)return;
      if(!saved.sending){failure=undefined;return;}
      if(saved.sending.id!==next.turn)return;
      if(failure && !saved.answer?.complete){
        if(typeof failure==='object' && 'notSent' in failure && failure.notSent===true) {
          d.tasks[taskId].routing=route;
          d.tasks[taskId].parallel=task.parallel;
          route.master!.issue='主 Agent 尚未收到本轮要求，已保留原进度。';
        }else{saved.uncertain=true;saved.issue=unresolved;}
      }else delete saved.sending;
    });
    if(failure)throw failure;
  }
  return {ok:true,sessionId:session.id,groupId:master.groupId,message:'已在原主会话继续。'};
}

export async function runParallelCommand(projectId:string,taskId:string,command:ParallelCommand,deps:Dependencies) {
  if(!command || !deps.driver.relayTasks)throw Error('请在桌面版中安排并行分工。');
  if(command.kind==='start')return startMaster(projectId,taskId,command.plan.coordinatorId,command.expectedScope,deps,
      {plan:command.plan,reference:command.reference});
  const snapshot=(await deps.base.getProjectSnapshot(projectId))!;
  const task=checkTask(snapshot,projectId,taskId,deps),master=task.routing?.master;
  if(master?.halted)throw Error('调度已停止，不能继续派发。');
  if(command.kind==='retry'||command.kind==='handoff')throw Error('分工的重试与改派只能由主 Agent 在评估后决定。');
  if(command.kind==='merge'){
    const view=parallelView(snapshot,task);
    if(!view?.ready || view.group.merge || view.group.id!==command.groupId || view.stamp!==command.expectedSources ||
       view.group.coordinatorId!==command.coordinatorId || (view.omitted.length&&!command.allowPartial))throw Error(changed);
    if(!master)return startMaster(projectId,taskId,view.group.coordinatorId,parallelScope(snapshot,task),deps,
      {legacy:view.group,expectedSources:view.stamp,reference:view.group.reference});
    if(master.phase!=='nodes')throw Error(changed);
  }else if(command.kind!=='continue' || !master || !master.issue || master.turn!==command.turn ||
      master.groupId!==command.groupId)throw Error(changed);
  return advanceMaster(projectId,taskId,deps,true);
}
