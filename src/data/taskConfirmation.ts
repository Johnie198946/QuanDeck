import {taskDependencyReady,taskKey} from './collaboration';
import {deriveProjectActivity} from './projectActivity';
import {executionQuestion,executionQuestionKey} from './derive';
import {sourceOwner} from './taskSourceDirectory';
import {analysisAdmission} from '../../ui/workbench/analysisTaskExecution';
import {assignedAgent} from '../../ui/workbench/projectSpaceTaskSend';
import {taskInputDeliveryState} from '../../ui/workbench/projectSpaceTaskActivity';
import type {Snapshot} from './types';
import type {LocalWorkdeckDataSource,WorkdeckDataSource} from './repository';
import type {RuntimeCommands} from './runtimeContracts';

// All cards in a snapshot share the same source-owned requests. Exclude
// permissions, status messages and obsolete sessions from the reply controls.
const requestsBySnapshot=new WeakMap<Snapshot,Map<string,string>>();
export function taskQuestionSession(snapshot:Snapshot,taskId:string,itemId?:string) {
  let pending=requestsBySnapshot.get(snapshot);
  if (!pending) {
    pending=new Map();
    for (const entry of deriveProjectActivity(snapshot).entries) {
      if (!entry.taskId || !entry.sessionId || !['waiting_reply','failed'].includes(entry.state)) continue;
      const session=snapshot.sessions[entry.sessionId];
      const question=session && executionQuestion(session,snapshot);
      if (question && session && !session.linkedAsHistory && session.runtime?.purpose==='execution' &&
          session.runtime.taskId===entry.taskId && session.runtime.workItemId===entry.itemId &&
          session.runtime.projectId===snapshot.project.id && session.runtime.controlDeliveries?.[executionQuestionKey(session,question)]?.status!=='sent')
        pending.set(taskKey(entry.taskId,entry.itemId),session.id);
    }
    requestsBySnapshot.set(snapshot,pending);
  }
  const id=pending.get(taskKey(taskId,itemId));
  return id ? snapshot.sessions[id] : undefined;
}

export function priorityStartAction(snapshot:Snapshot,taskId:string,itemId?:string) {
  const task=snapshot.tasks[taskId], tree=snapshot.orchestrations?.[taskId], item=itemId ? tree?.items[itemId] : undefined;
  const key=taskKey(taskId,itemId),unit=snapshot.collaboration?.tasks[key];
  if (!task || snapshot.project.deletedAt || task.manualClosure || task.completion || !sourceOwner(snapshot,taskId,itemId) ||
      (item?.owner ?? task.owner)==='me' || unit?.archived || unit?.latestSubmissionId ||
      ['blocked','waiting_permission','waiting_input','paused','in_review','done','cancelled'].includes(unit?.status??'') ||
      unit?.dependencies.some(id=>!taskDependencyReady(snapshot,key,id)) ||
      Object.values(tree?.items??{}).some(child=>child.parentTaskId===(itemId??taskId) && child.status!=='cancelled' &&
        !taskDependencyReady(snapshot,key,taskKey(taskId,child.id)))) return;
  const admission=analysisAdmission(snapshot,task,undefined,itemId), agentId=assignedAgent(snapshot,taskId,itemId);
  if (admission.mayStart && agentId) return {kind:'start' as const,id:agentId};
  if (admission.retrySession) return {kind:'retry' as const,id:admission.retrySession.id};
}

export async function startConfirmedTask(api:Pick<LocalWorkdeckDataSource,'getProjectSnapshot'> & Pick<WorkdeckDataSource,'retryDispatch'> & Pick<RuntimeCommands,'dispatchProjectTask'|'setTaskSourceDirectory'>, projectId:string,taskId:string,itemId:string|undefined,inputId:string) {
  const snapshot=await api.getProjectSnapshot(projectId);
  const key=taskKey(taskId,itemId);
  if (!snapshot || snapshot.projectPlanning?.priorityAssessments?.[key]?.executionInputId!==inputId ||
      !sourceOwner(snapshot,taskId,itemId)?.inputs?.some(input=>input.id===inputId)) throw Error('任务已经更新，请查看最新问题。');
  const delivery=taskInputDeliveryState(snapshot,taskId,itemId,inputId);
  if (delivery==='accepted') return {ok:true,message:'回答已送达，任务已开始。'};
  if (delivery==='unconfirmed') return {ok:false,message:'回答已保存，正在核对启动回执。'};
  const action=priorityStartAction(snapshot,taskId,itemId);
  if (!action) return {ok:false,message:'回答已保存，任务状态已变化。请查看当前任务进展。'};
  const task=snapshot.tasks[taskId];
  const directory=!itemId && action.kind==='start' && task.scheduleDispatch?.sourceDirectory;
  if (directory && directory!==task.sourceDirectory?.path) {
    if (task.sourceDirectory) return {ok:false,message:'回答已保存。任务的工作目录已经变更，请在任务中核对。'};
    const binding=await api.setTaskSourceDirectory(projectId,taskId,action.id,directory);
    if (!binding.ok) return {ok:false,message:'回答已保存。'+(binding.message || '连接任务的工作目录后可以重试。')};
  }
  const result=action.kind==='start' ? await api.dispatchProjectTask(projectId,taskId,action.id,itemId,true)
    : await api.retryDispatch(action.id,true);
  const latest=await api.getProjectSnapshot(projectId);
  if (latest && taskInputDeliveryState(latest,taskId,itemId,inputId)==='accepted')
    return {ok:true,message:'回答已送达，任务已开始。'};
  return {ok:false,message:result.ok ? '回答已保存，尚未收到这条回答的启动回执。' : '回答已保存。'+(result.message || '暂时无法启动，可以重试。')};
}
