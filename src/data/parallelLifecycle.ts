import {parallelView} from './parallelTask';
import {changed,checkTask,type Dependencies} from './parallelDispatch';
import type {CommandResult,Session,Snapshot} from './types';

type View=NonNullable<ReturnType<typeof parallelView>>;
type Row=View['rows'][number];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

function failed(s:Session){
  return s.status==='failed' || s.status==='cancelled' || s.status==='paused' && s.runtime?.incident?.kind==='failure';
}
export function needsRelease({source,session}:Row,halted=false,explicit=false) {
  const rt=session?.runtime;
  if(!session || !rt || rt.nodeReleased && !rt.nodeReleaseError || rt.nodeReleaseError && !explicit ||
     session.dispatchPhase==='unknown' || session.dispatchPhase==='submitting' || rt.controlPending)return false;
  return !!source || halted || !!failed(session) || !!rt.nodeFinished || rt.nodeStopReason==='empty';
}

/** Release independently of the master being able to send a new turn. An
 * unconfirmed stop is never permission to retry, review or discard a source. */
export async function releaseNodes(projectId:string,taskId:string,view:View,deps:Dependencies,halted=false,explicit=false) {
  const errors:string[]=[];
  for(const row of view.rows) {
    if(!needsRelease(row,halted,explicit))continue;
    const session=row.session!,source=row.source;
    try{
      if(!session.runtime!.stoppedConfirmed){
        const result=await deps.stopNode(session.id,source || session.runtime!.nodeFinished?'archive':'cancel');
        if(!result.ok)throw Error(result.message||'请等待分工停止回执。');
      }
      deps.base.mutateRuntimeProject(projectId,d=>{
        const task=checkTask(d,projectId,taskId,deps);
        const live=parallelView(d,task)?.rows.find(r=>r.member.id===row.member.id);
        const s=live?.session,rt=s?.runtime;
        if(!live || !s || s.id!==session.id || !rt?.stoppedConfirmed || rt.request || rt.controlPending ||
            rt.parallelGroupId!==view.group.id || rt.runId!==session.runtime!.runId ||
            rt.dispatchId!==session.runtime!.dispatchId || task.routing?.master?.phase!=='nodes' ||
            !same(source,live.source) || !source && !live.retryable && !halted && rt.nodeStopReason!=='empty')throw Error('分工尚未确认停止或回执已变化。');
        if(source)live.member.frozen=source;
        else rt.nodeStopReason??=halted || session.status==='cancelled'?'cancelled':'failed';
        rt.nodeReleased=true;
        rt.context.prompt='';
        s.rounds=s.rounds.filter(r=>r.id===source?.roundId);
        s.subAgents=[];
        delete rt.nodeReleaseError;
        delete rt.controlDeliveries;
        delete rt.requests;
      });
      const rt=session.runtime!;
      if(rt.runId && rt.parallelGroupId && rt.workItemId)await deps.driver.releaseNode?.({
        runId:rt.runId,dispatchId:rt.dispatchId,projectId,taskId,groupId:rt.parallelGroupId,memberId:rt.workItemId,
      });
    }catch(cause){
      const message=cause instanceof Error?cause.message:'请核对分工的停止回执。';
      deps.base.mutateRuntimeProject(projectId,d=>{
        const rt=d.sessions[session.id]?.runtime;
        if(rt && rt.parallelGroupId===view.group.id && rt.dispatchId===session.runtime!.dispatchId)rt.nodeReleaseError=message;
      });
      errors.push(row.name+' · '+message);
    }
  }
  if(errors.length)throw Error(errors.join('；'));
}

/** Fence the task before requesting any stops. A late result cannot start a new round. */
export async function haltMaster(snapshot:Snapshot,session:Session,deps:Dependencies,stop:()=>Promise<CommandResult>) {
  const projectId=snapshot.project.id,taskId=session.runtime!.taskId;
  const previous=snapshot.tasks[taskId]?.routing?.master;
  if(!previous || previous.sessionId!==session.id || previous.delivered)throw Error(changed);
  deps.base.mutateRuntimeProject(projectId,d=>{
    const task=checkTask(d,projectId,taskId,deps);
    const control=task.routing?.master;
    if(!control || control.sessionId!==session.id || control.turn!==previous.turn ||
        control.delivered || d.sessions[session.id]?.runtime?.runId!==session.runtime!.runId)throw Error(changed);
    control.halted=true;
    control.issue='已停止调度，正在核对各个会话。';
    delete control.answer;
  });
  const view=parallelView(snapshot,snapshot.tasks[taskId]);
  const results=await Promise.allSettled([
    !session.runtime!.stoppedConfirmed?stop():Promise.resolve({ok:true}),
    view && previous.phase==='nodes'?releaseNodes(projectId,taskId,view,deps,true,true):Promise.resolve(),
  ]);
  let stopped=false;
  deps.base.mutateRuntimeProject(projectId,d=>{
    const master=d.tasks[taskId]?.routing?.master;
    if(master?.sessionId!==session.id || !master.halted)throw Error(changed);
    stopped=results.every(r=>r.status==='fulfilled' && (!r.value || r.value.ok)) &&
      Object.values(d.sessions).filter(s=>s.runtime?.parallelGroupId===master.groupId && s.runtime.taskId===taskId)
      .every(s=>s.runtime?.stoppedConfirmed && !s.runtime.nodeReleaseError && !s.runtime.controlPending &&
        s.dispatchPhase!=='unknown' && s.dispatchPhase!=='submitting' && (!s.runtime.node || s.runtime.nodeReleased));
    master.stopped=stopped;
    master.issue=stopped?'主会话与全部分工已停止，保留已收到的结果。':'已停止调度，部分会话仍需核对停止回执。';
  });
  return {ok:stopped,message:stopped?'已停止主会话与全部分工。':'部分会话仍需核对停止回执，未再派发。'};
}
