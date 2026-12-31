import {parallelScope,parallelView,type ParallelTask,type ParallelCommand,type ParallelMember} from './parallelTask';
import {changed,checkTask,connectionFor,currentMemory,bounded,initialGroup,launchNodes,reserveNodes,
  startMaster,type Dependencies} from './parallelDispatch';
import {needsRelease,releaseNodes} from './parallelLifecycle';
import {reviewOutputs} from './parallelCoordination';
import {deliveryPrompt,NODE_ROUNDS,readPlan,readReview,reviewPrompt,targets,missingTargets,
  type MasterControl,type MasterReview} from './semanticRouting';
import {retainedEvidence,remainingGaps} from './parallelMemory';
import {taskObjective,type DecisionReceipt} from './taskRouting';
import {hashText} from './contentHash';
import type {RuntimeEvent} from './runtimeContracts';
import type {Session,Snapshot,Task} from './types';

const rowId=()=>'part-'+crypto.randomUUID();
const unresolved='未能核对原主会话的发送回执，已暂停，未自动重发。';
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

/** A private planning/review turn is not a public task answer. It cannot be
 * confirmed, quoted as completed work, or injected into the next node. */
export function collectMasterTurn(task:Task|undefined,session:Session,event:RuntimeEvent,reply?:{id:string;text:string}) {
  const master=task?.routing?.master;
  if(!master || master.sessionId!==session.id)return false;
  if(master.halted)return true;
  if(master.uncertain && event.masterTurn===master.turn && (event.turnCompleted||event.message?.role==='system')){
    delete master.uncertain;
    delete master.issue;
    delete master.sending;
  }
  if(master.phase==='delivery')return false;
  if(session.agentId!==master.agentId || session.runtime?.parallelGroupId!==master.groupId ||
     event.targetSessionId && event.targetSessionId!==event.sessionId)return true;
  if(event.status==='failed'||event.status==='cancelled'){
    master.issue='主会话已中断。已保留分工和回执，不会改派主 Agent。';
    return true;
  }
  if(master.phase==='nodes' || master.answer?.complete)return true;
  if(event.message?.role==='system' || event.message?.role==='user')delete master.answer;
  if(reply)master.answer={id:reply.id,at:event.at,text:reply.text};
  if(event.turnCompleted && !event.error && !event.request){
    master.answer??={id:event.id,at:event.at,text:''};
    master.answer.complete=true;
    if(master.uncertain){delete master.issue;delete master.uncertain;}
  }
  return true;
}

function idle(session:Session|undefined) {
  const rt=session?.runtime;
  return !!rt?.runId && !!session?.source?.sessionId && session.dispatchPhase==='acknowledged' &&
    !session.linkedAsHistory && !rt.disconnected && !rt.request && !rt.controlPending && !Object.keys(rt.requests??{}).length &&
    (session.status==='waiting_reply' && !rt.stoppedConfirmed ||
      session.status==='paused' && rt.stoppedConfirmed && rt.reviewWaitInterrupted);
}

export function needsMasterStep(project:Snapshot,task:Task,view=parallelView(project,task)) {
  const master=task.routing?.master;
  if(!master || master.phase==='delivery')return false;
  if(master.phase==='nodes')return !!view && (view.ready && !master.issue ||
    view.rows.some(row=>needsRelease(row,master.halted)));
  if(master.issue)return false;
  return master.answer?.complete && idle(project.sessions[master.sessionId]);
}

function owner(snapshot:Snapshot,task:Task,deps:Dependencies) {
  const master=task.routing!.master!;
  const session=snapshot.sessions[master.sessionId],rt=session?.runtime;
  if(!rt || !idle(session) || session.agentId!==master.agentId || session.taskId!==task.id ||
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
  if(group){
    const accepted=group.reviews!.flatMap(r=>r.assessments.filter(a=>a.verdict!=='reject').map(a=>a.source));
    const omitted=group.members.filter(m=>!accepted.some(s=>s.memberId===m.id)).map(m=>m.id);
    group.merge={sessionId:session.id,sources:accepted,omitted,overlaps,at:new Date().toISOString()};
  }
  return deliveryPrompt(retained,group?remainingGaps(group):[],overlaps,task.routing!.criteria);
}

/** All transitions run under the same per-project/task reservation as manual commands.
 * No renderer command can provide a plan response, an assessment or a replacement master. */
export async function advanceMaster(projectId:string,taskId:string,deps:Dependencies,explicit=false) {
  const {base,driver}=deps;
  const read=async()=>{
    const snapshot=(await base.getProjectSnapshot(projectId))!;
    const task=checkTask(snapshot,projectId,taskId,deps);
    const master=task.routing?.master;
    if(!master || master.uncertain || master.phase==='delivery' || master.issue&&!explicit&&master.phase!=='nodes')throw Error(master?.issue||changed);
    return {snapshot,task,master,view:parallelView(snapshot,task)};
  };
  let current=await read();
  if(current.master.phase==='nodes' && current.view) {
    await releaseNodes(projectId,taskId,current.view,deps,current.master.halted,explicit);
    current=await read();
    if(current.master.halted || current.master.issue && !explicit)return {ok:true,message:'已停止自动调度。'};
    if(explicit && current.master.issue && !current.view?.ready){
      base.mutateRuntimeProject(projectId,d=>{
        const live=d.tasks[taskId].routing?.master;
        if(!live || !same(live,current.master) || live.halted)throw Error(changed);
        owner(d,d.tasks[taskId],deps);
        delete live.issue;
      });
    }
    if(!current.view?.ready)return {ok:true,message:'已回收本轮结果，等待其他分工。'};
  }
  const {snapshot,task,master,view}=current;
  const session=owner(snapshot,task,deps);
  const {pin,document,brief}=currentMemory(snapshot,task,driver);
  const route=task.routing!;
  const next=structuredClone(master);
  delete next.issue;
  delete next.answer;
  const group=task.parallel && structuredClone(task.parallel);
  let members:ParallelMember[]=[];
  let planned:ReturnType<typeof readPlan>;
  let nextGroup=group;
  let prompt='';
  const repair=(description:string)=>{
    if(master.repair && !explicit)throw Error(description+'，请复核后重试。');
    next.repair=true;
    next.turn=crypto.randomUUID();
    prompt=description+'。仅修正上一轮结构，不得执行工作、授权或重新派发。逐项核对原协议和来源，返回完整 JSON。将 turn 改为 '+JSON.stringify(next.turn)+'。';
  };
  if(master.phase==='planning') {
    if(pin.indexHash!==route.memoryHash)throw Error('规划期间项目记忆有变化，未派发。');
    const goal=taskObjective(task,brief?.fields)||task.originalTitle||task.title;
    planned=readPlan(master.answer?.text??'',master,route.pool,goal);
    if(!planned)repair('主 Agent 尚未给出有效的目标、方法、验收条件及分工');
    else {
      next.plan=planned.plan;
      delete next.manual;
      delete next.repair;
      if(planned.assignments.length){
        next.phase='nodes';
        nextGroup=group??initialGroup(snapshot,task,planned.assignments);
        if(!group)members=nextGroup.members;
      }else next.phase='delivery';
    }
  }else if(master.phase==='nodes'){
    if(!view?.ready || !group || group.merge || view.rows.some(row=>!row.session?.runtime?.nodeReleased))throw Error(changed);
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
  if(prompt)prompt=bounded([pin.indexHash!==route.memoryHash && document,prompt].filter(Boolean).join('\n\n'));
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
    if(members.length)sessions=reserveNodes(d,root,nextGroup!,members,deps);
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
        projectId,taskId,groupId:master.groupId,previousTurn:master.turn,turn:next.turn,delivery:next.phase==='delivery',prompt});
    }catch(error){failure=error;}
    base.mutateRuntimeProject(projectId,d=>{
      const saved=d.tasks[taskId]?.routing?.master;
      if(saved?.sessionId!==session.id || saved.sending?.id!==next.turn)return;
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
      {legacy:view.group,plan:{coordinatorId:view.group.coordinatorId,assignments:view.group.members},reference:view.group.reference});
    if(master.phase!=='nodes')throw Error(changed);
  }else if(command.kind!=='continue' || !master || !master.issue || master.turn!==command.turn ||
      master.groupId!==command.groupId)throw Error(changed);
  return advanceMaster(projectId,taskId,deps,true);
}
