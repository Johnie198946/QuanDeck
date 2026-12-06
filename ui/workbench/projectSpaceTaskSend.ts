import { analysisAdmission } from './analysisTaskExecution';
import { taskInputDeliveryState,taskInputReceipt } from './projectSpaceTaskActivity';
import { canReplyToTask } from '../../src/data/taskInput';
import { taskKey } from '../../src/data/collaboration';
import { hashText } from '../../src/data/contentHash';
import { sourceOwner } from '../../src/data/taskSourceDirectory';
import type { WorkdeckDataSource } from '../../src/data/repository';
import type { RuntimeCommands } from '../../src/data/runtimeContracts';
import type { Snapshot } from '../../src/data/types';

type Commands = WorkdeckDataSource & Partial<Pick<RuntimeCommands,'dispatchProjectTask'|'controlSession'>>;

/** Re-read the task for each action. A successful command alone is not a receipt for this input. */
export async function sendProjectSpaceTaskInput(api:Commands,projectId:string,taskId:string,itemId:string|undefined,inputId:string) {
  const read = async () => {
    const snapshot=(await api.listProjects()).find(s=>s.project.id===projectId && !s.project.deletedAt);
    if(!snapshot || !snapshot.tasks[taskId] || !sourceOwner(snapshot,taskId,itemId))throw Error('任务已移除。');
    return snapshot;
  };
  const snapshot=await read(),task=snapshot.tasks[taskId],owner=sourceOwner(snapshot,taskId,itemId)!;
  const input=owner.inputs?.find(entry=>entry.id===inputId);
  if(!input)throw Error('这条提交记录暂时不可用。');
  const delivery=taskInputDeliveryState(snapshot,taskId,itemId,inputId);
  if(delivery==='accepted')return;
  if(delivery==='unconfirmed')throw Error('这次提交的回执尚待核对。');
  if(api.mode!=='live')throw Error('输入已保存在任务中。请在已连接 Agent 的桌面端发送。');
  const key=taskKey(taskId,itemId),unit=snapshot.collaboration?.tasks[key];
  if(task.manualClosure || task.completion || unit?.archived || ['done','cancelled'].includes(unit?.status??'') || 'status' in owner && ['done','cancelled'].includes(owner.status))
    throw Error('任务已结束，可继续写个人记录。');
  const scoped = Object.values(snapshot.sessions).filter(s=>!s.linkedAsHistory && s.taskId===taskId && s.runtime?.purpose==='execution' &&
    s.runtime.projectId===projectId && s.runtime.taskId===taskId && s.runtime.workItemId===itemId);
  const mostRecent = scoped.sort((a,b)=>(b.runtime?.context.capturedAt||b.lastActivity).localeCompare(a.runtime?.context.capturedAt||a.lastActivity))[0];
  const session = scoped.find(s=>unit?.activeRunId && s.runtime?.collaboration?.runId===unit.activeRunId) ?? mostRecent;
  const admission=analysisAdmission(snapshot,task,undefined,itemId);
  let result:{ok:boolean;message?:string};
  if(session && canReplyToTask(snapshot,session) && api.controlSession) {
    result=await api.controlSession(session.id,'reply',{inputId,...(itemId && {inputItemId:itemId}),prompt:input.text || '请查看我补充的附件。',
      attachmentIds:(input.attachments??[]).map(file=>file.id)});
  } else if(unit?.latestSubmissionId && session && ['in_review','ready'].includes(unit.status)) {
    // A submitted candidate has closed its claim. Start the next turn on the
    // owned source thread through the versioned feedback route. Task inputs
    // (including their verified task files) are already packed by dispatch.
    const submission=snapshot.collaboration?.submissions.find(row=>row.id===unit.latestSubmissionId && row.key===key);
    const artifact=snapshot.collaboration?.artifacts.find(row=>row.id===submission?.artifactId && row.key===key);
    const run=artifact?.runId ? snapshot.collaboration?.runs[artifact.runId] : undefined;
    if (!artifact || run?.sessionId!==session.id) throw Error('此成果的原执行已变更，请打开最新成果。');
    const text=input.text.trim();
    result=await api.replyToResult({target:{projectId,taskId,itemId,agentId:session.agentId,sessionId:session.id,
      artifactId:artifact.id,hash:artifact.hash}, text:text && text.length<=5000 ? text : '请根据本次补充的任务输入继续，并交回结果。',
      messageId:'task-input-'+hashText(JSON.stringify([projectId,taskId,itemId,inputId]))});
  } else if(admission.retrySession) {
    result=await api.retryDispatch(admission.retrySession.id,true);
  } else if(admission.mayStart && api.dispatchProjectTask) {
    const agentId=assignedAgent(snapshot,taskId,itemId);
    if(!agentId)throw Error('请先为任务配置执行 Agent。');
    result=await api.dispatchProjectTask(projectId,taskId,agentId,itemId,true);
  } else {
    throw Error('输入已保存。当前执行暂时无法接收补充，可在会话可用时重试。');
  }
  const fresh=await read();
  if(taskInputReceipt(fresh,taskId,itemId,inputId))return;
  if(!result.ok)throw Error(result.message || '输入已保存，尚无受理回执。');
  throw Error('输入已保存，尚未收到这条输入的受理回执。');
}
export function assignedAgent(snapshot:Snapshot,taskId:string,itemId?:string) {
  const task=snapshot.tasks[taskId],tree=snapshot.orchestrations?.[taskId],item=itemId?tree?.items[itemId]:undefined;
  return (item?.executorId && tree?.executors[item.executorId]?.agentId) || item?.suggestedAgentId || task.noteWork?.agentId || task.scheduleDispatch?.agentId || snapshot.defaultAgent;
}
