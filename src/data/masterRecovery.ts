import {hashText} from './contentHash';
import {ownedAdmissionRecord,rejectedAdmissionStopped} from './dispatchRecovery';
import {changed,checkTask,connectionFor,currentMemory,type Dependencies} from './parallelDispatch';
import {parallelScope} from './parallelTask';
import type {RuntimeEvent,RuntimeRunRecord} from './runtimeContracts';
import type {MasterControl} from './semanticRouting';
import type {Session,Snapshot} from './types';

export const unresolved='未能核对原主会话的发送回执，已暂停，未自动重发。';

// A local system message is written *before* transport admission. Only events
// from the provider can resolve a crash between persist, send and acknowledgement.
export function confirmMasterSend(master:MasterControl,event:RuntimeEvent) {
  if(master.halted || master.turn!==event.masterTurn ||
     !(event.turnCompleted || event.status==='running' || event.request) ||
     event.targetSessionId && event.targetSessionId!==event.sessionId)return false;
  if(master.uncertain){
    delete master.uncertain;
    delete master.issue;
  }
  if(master.sending?.id===master.turn)delete master.sending;
  return true;
}

export function reconcileMasterSend(d:Snapshot,session:Session,record?:RuntimeRunRecord) {
  const rt=session.runtime;
  const master=rt && d.tasks[rt.taskId]?.routing?.master;
  if(!master || master.sessionId!==session.id || !master.sending || master.sending.id!==master.turn ||
     master.halted || rt?.parallelGroupId!==master.groupId || session.agentId!==master.agentId)return;
  if(record?.acceptance==='acknowledged' && ownedAdmissionRecord(session,record) &&
      record.activeMasterTurn===master.turn && record.runId===rt.runId &&
      record.sessionId===session.source?.sessionId && record.connectionId===rt.connection.connectionId &&
      record.events?.some(event=>event.runId===record.runId && event.sessionId===record.sessionId &&
        confirmMasterSend(master,event)))return;
  master.uncertain=true;
  master.issue=unresolved;
}

/** Retry only a reservation for which no provider session ever existed.
 * Keep the local master, roster, original instructions and evidence of rejection. */
export async function retryUnsentMaster(projectId:string,taskId:string,sessionId:string,dispatchId:string,deps:Dependencies){
  const {base,driver}=deps;
  const check=(s:Snapshot)=>{
    const task=checkTask(s,projectId,taskId,deps),master=task.routing?.master;
    const owner=s.sessions[sessionId],rt=owner?.runtime;
    if(!master || master.sessionId!==sessionId || master.phase!=='planning' || master.halted || master.plan ||
       master.uncertain || master.sending || !rt || rt.workItemId || !rt.relay || rt.projectId!==projectId ||
       rt.taskId!==taskId || rt.parallelGroupId!==master.groupId || owner.agentId!==master.agentId ||
       owner.dispatchId!==dispatchId || rt.dispatchId!==dispatchId || !rejectedAdmissionStopped(owner) ||
       owner.source?.sessionId || rt.resumeFromRunId || rt.retiredOnReopen || owner.linkedAsHistory ||
       !task.sessionIds.includes(sessionId) || master.scopeHash!==parallelScope(s,task) ||
       currentMemory(s,task,driver).pin.indexHash!==task.routing?.memoryHash)throw Error(changed);
    for(const entry of task.routing!.pool)connectionFor(s,task,entry.id,driver);
    return {master,owner,rt};
  };
  const snapshot=(await base.getProjectSnapshot(projectId))!;
  const {rt}=check(snapshot);
  const materials=await deps.materials(snapshot,rt.connection);
  const records=await driver.listRuns?.();
  const previous=records?.filter(row=>row.dispatchId===dispatchId);
  if(previous?.some(r=>r.acceptance!=='rejected' || !r.stoppedConfirmed || r.acceptedAt ||
      !ownedAdmissionRecord(snapshot.sessions[sessionId],r) || r.runId!==rt.runId))throw Error(unresolved);
  base.mutateRuntimeProject(projectId,d=>{
    const {master,owner,rt}=check(d);
    if(hashText(JSON.stringify(materials))!==master.materialsHash ||
       JSON.stringify(driver.readRelayBrief?.(d,taskId))!==JSON.stringify(materials.brief))throw Error(changed);
    (master.rejections??=[]).push({dispatchId,runId:rt.runId,at:owner.lastActivity});
    const newId='dispatch-'+crypto.randomUUID();
    owner.dispatchId=rt.dispatchId=newId;
    owner.dispatchPhase='submitting';
    owner.status='pending';
    owner.lastActivity=new Date().toISOString();
    rt.eventIds=[];
    rt.sequence=-1;
    delete rt.runId;
    delete rt.incident;
    delete rt.stoppedConfirmed;
    delete owner.failure;
    delete master.issue;
  });
  const saved=(await base.getProjectSnapshot(projectId))!;
  return deps.launch(saved,saved.sessions[sessionId],materials.noteSourceTask);
}
