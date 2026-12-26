import type {Snapshot} from './types';
import { taskKey } from './collaboration';
import { hashText } from './contentHash';
import { analysisAdmission, assignedAgent } from './projections/analysisTaskExecution';
import { taskInputDeliveryState,taskInputReceipt } from './projections/projectSpaceTaskActivity';
import { canReplyToTask } from './taskInput';
import { sourceOwner } from './taskSourceDirectory';
import type { WorkdeckDataSource } from './repository';
import type { RuntimeCommands } from './runtimeContracts';

type Commands = WorkdeckDataSource & Partial<Pick<RuntimeCommands,'dispatchProjectTask'|'controlSession'>>;

export function currentTaskExecution(snapshot:Snapshot,taskId:string,itemId?:string) {
  const scoped=Object.values(snapshot.sessions).filter(s=>!s.linkedAsHistory&&s.taskId===taskId&&s.runtime?.purpose==='execution'&&
    s.runtime.projectId===snapshot.project.id&&s.runtime.taskId===taskId&&s.runtime.workItemId===itemId);
  const session=scoped.sort((a,b)=>(b.runtime?.context?.capturedAt||b.lastActivity).localeCompare(a.runtime?.context?.capturedAt||a.lastActivity))[0];
  return {session,identity:session?JSON.stringify([session.id,session.agentId,session.runtime?.runId]):undefined};
}

/** Re-read the task for each action. A successful command alone is not a receipt for this input. */
export async function sendProjectSpaceTaskInput(api:Commands,projectId:string,taskId:string,itemId:string|undefined,inputId:string,expectedExecution?:string,selectedAgent?:string) {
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
  if(task.manualClosure) throw Error('任务已手动结束');
  const {session,identity}=currentTaskExecution(snapshot,taskId,itemId);
  if(selectedAgent && (session || itemId || !snapshot.agents.some(a=>a.id===selectedAgent)))throw Error('执行者已变化，输入已保留。');
  if(expectedExecution&&identity!==expectedExecution)throw Error('执行会话已变化，请核对任务后重新发送。');
  const source=input.annotationSource;
  if(source && (session?.id!==source.sessionId || source.runId && session.runtime?.runId!==source.runId))
    throw Error('此批注对应的原执行已变化，请查看最新回复。');
  const key=taskKey(taskId,itemId),unit=snapshot.collaboration?.tasks[key];
  const admission=analysisAdmission(snapshot,task,undefined,itemId);
  let result:{ok:boolean;message?:string};
  if(session && canReplyToTask(snapshot,session) && api.controlSession) {
    result=await api.controlSession(session.id,'reply',{inputId,...(itemId && {inputItemId:itemId}),prompt:input.text || '请查看我补充的附件。',
      attachmentIds:(input.attachments??[]).map(file=>file.id)});
  } else if(!session?.runtime?.relay && unit?.latestSubmissionId && session && ['in_review','ready'].includes(unit.status)) {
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
  } else if(source){
    throw Error('此批注对应的原会话暂时无法接收补充。');
  } else if(admission.retrySession) {
    result=await api.retryDispatch(admission.retrySession.id);
  } else if(admission.mayStart && api.dispatchProjectTask) {
    const agentId=assignedAgent(snapshot,taskId,itemId);
    if(expectedExecution&&agentId!==session?.agentId)throw Error('执行者已更改，请核对任务后重新发送。');
    if(!agentId)throw Error('请先为任务配置执行 Agent。');
    result=selectedAgent ? await api.dispatchProjectTask(projectId,taskId,selectedAgent,itemId,false,undefined,'single')
      :await api.dispatchProjectTask(projectId,taskId,agentId,itemId);
  } else {
    throw Error('输入已保存。当前执行暂时无法接收补充，可在会话可用时重试。');
  }
  const fresh=await read();
  if(taskInputReceipt(fresh,taskId,itemId,inputId))return;
  if(!result.ok)throw Error(result.message || '输入已保存，尚无受理回执。');
  throw Error('输入已保存，尚未收到这条输入的受理回执。');
}
