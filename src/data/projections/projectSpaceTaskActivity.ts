import { taskCheckpointDetails, taskProgressDetail } from '../runtimePresentation';
import {parallelView} from '../parallelTask';
import {readableHtmlFeedback} from '../htmlAnnotationFeedback';
import type { RuntimeExecutionMeta } from '../runtimeContracts';
import {noteTravelReplyFields,type NoteTravelReplyFields} from '../noteTravelContext';
import type { OutputAttachment, Round, Snapshot, Task } from '../types';
import { taskKey } from '../collaboration';
import { sourceOwner } from '../taskSourceDirectory';
import { taskDeliveries, legacyDeliveryAgent, type TaskDelivery } from './projectTaskDeliveries';

type Actor = 'user' | 'agent' | 'system';
export type TaskActivityKind = 'submission' | 'material' | 'record' | 'reply' | 'delivery' | 'progress' | 'receipt' | 'question' | 'failure' | 'completion';
export interface TaskActivity extends NoteTravelReplyFields {
  noteSource?:Input['noteSource'];
  relay?:boolean; runId?:string; replySource?:{sessionId:string;runId:string;roundId:string};
  id:string; at:string; actor:Actor; title:string; kind:TaskActivityKind;
  body?:string; files?:OutputAttachment[]; agentId?:string; tool?:string; status?:string;
  permission?:boolean;
  delivery?:TaskDelivery; inputId?:string; receiptDetails?:{at:string; agentId:string; status:string}[]; retryable?:boolean;
}
type Input = NonNullable<Task['inputs']>[number];
const submittedId = (id:string) => id.startsWith('qps-send-');
export const submissionInputId = (draftId:string) => 'qps-send-'+draftId;

function ownedRuntime(runtime:RuntimeExecutionMeta,snapshot:Snapshot,taskId:string,itemId?:string) {
  return runtime.projectId===snapshot.project.id && runtime.purpose==='execution' && runtime.taskId===taskId && runtime.workItemId===itemId;
}

function scopedSessions(snapshot:Snapshot, taskId:string, itemId?:string) {
  const tree=snapshot.orchestrations?.[taskId];
  const attempts=Object.values(tree?.attempts ?? {});
  return Object.values(snapshot.sessions).filter(session=>{
    if(session.taskId!==taskId) return false;
    if(session.runtime) return ownedRuntime(session.runtime,snapshot,taskId,itemId);
    const child=attempts.find(attempt=>attempt.sessionId===session.id && attempt.sessionId!==tree?.mainSessionId);
    return child ? child.workItemId===itemId : !itemId;
  });
}

/** Evidence follows the exact saved ID, including earlier turns of a resumed session. */
export function taskInputDeliveryState(snapshot:Snapshot,taskId:string,itemId:string|undefined,inputId:string) {
  let pending=false;
  const task=snapshot.tasks[taskId];
  const parallel=!itemId && task?.parallel ? parallelView(snapshot,task) : undefined;
  const members=parallel?.rows.flatMap(row=>row.session?[row.session]:[])??[];
  for (const session of [...scopedSessions(snapshot,taskId,itemId),...members]) {
    for (const turn of [...(session.previousTurns??[]),{runtime:session.runtime,dispatchPhase:session.dispatchPhase}]) {
      const rt=turn.runtime;
      const slot=members.includes(session) && rt?.parallelGroupId===parallel?.group.id ? session.runtime?.workItemId : itemId;
      if (!rt || !ownedRuntime(rt,snapshot,taskId,slot)) continue;
      const control=rt.controlDeliveries?.[(itemId?'item-input:':'input:')+inputId];
      const bound=rt.taskInputIds?.includes(inputId) || rt.blockedInputId===inputId;
      if (control?.status==='sent' || bound && (rt.acceptedAt || turn.dispatchPhase==='acknowledged')) return 'accepted';
      if (control?.status==='sending' || control?.status==='unknown' || bound && ['submitting','unknown'].includes(turn.dispatchPhase??'')) pending=true;
    }
  }
  return pending ? 'unconfirmed' : 'unsent';
}

export function taskInputReceipt(snapshot:Snapshot,taskId:string,itemId:string|undefined,inputId:string) {
  return taskInputDeliveryState(snapshot,taskId,itemId,inputId)==='accepted';
}

export function projectSpaceTaskActivity(snapshot:Snapshot,taskId:string,itemId?:string):TaskActivity[] {
  const owner=sourceOwner(snapshot,taskId,itemId),task=snapshot.tasks[taskId];
  if(!owner||!task)return [];
  const events:TaskActivity[]=[];
  const inputs=new Map((owner.inputs??[]).map(input=>[input.id,input]));
  const atCreated = itemId ? '' : task.createdAt;
  const scope=taskKey(taskId,itemId);
  const metadata = snapshot.collaboration?.tasks[scope];
  const inputEvents = new Map<string,TaskActivity>();
  const relatedFiles = new Set<string>();
  const tree=snapshot.orchestrations?.[taskId];
  const sessions=scopedSessions(snapshot,taskId,itemId);
  const material=(input:Input)=>input.noteSource?.selection?.quote || readableHtmlFeedback(input.text);
  for(const input of inputs.values()) {
    input.attachments?.forEach(file=>relatedFiles.add(file.id));
    const event:TaskActivity={id:'input:'+input.id,inputId:input.id,at:input.at,actor:input.autoReviewCheckpointId?'system':'user',
      kind:submittedId(input.id) && !input.autoReviewCheckpointId && !input.noteSource ? 'submission' : 'material',
      title:input.autoReviewCheckpointId?'关联复核材料':input.noteSource?'从笔记添加了原文':submittedId(input.id)?'提交了任务输入':'添加了任务资料',
      body:material(input),files:input.attachments,...(input.noteSource && {noteSource:input.noteSource})};
    inputEvents.set(input.id,event);
    events.push(event);
  }
  for(const note of owner.personalRecords??[]) {
    const confirmed=note.progressOrigin?.kind==='reply';
    events.push({id:'note:'+note.id,at:note.at,actor:confirmed?'system':'user',kind:confirmed?'progress':'record',
      title:confirmed?'已确认回复并记录进展':'写了一条记录',body:note.text,files:note.attachments});
  }
  const looseFiles=owner.attachments?.filter(file=>!relatedFiles.has(file.id));
  if(looseFiles?.length) events.push({id:'files',at:'',actor:'system',kind:'material',title:'任务关联的附件',files:looseFiles});
  const original = itemId ? tree?.items[itemId]?.expected : task.brief?.background || task.originalTitle || task.noteGoal;
  const isOriginal=(input:Input)=> {
    const text=material(input).trim();
    return text===original?.trim() || !!input.noteSource && text.replace(/^来自笔记《[^\n]*》\n/,'')===original?.trim();
  };
  if(original && ![...inputs.values()].some(isOriginal)) events.push({id:'brief',at:atCreated,actor:'system',kind:'material',title:'任务原文',body:original});
  const seenRound = new Set<string>(),seenEvent = new Set<string>();
  const deliveries = taskDeliveries(snapshot,taskId,itemId).filter(delivery=>{
    const record=delivery.result?.record;
    if (!record || record.outputId || record.artifactId || !record.sessionId || !snapshot.sessions[record.sessionId]) return true;
    return sessions.some(session=>session.id===record.sessionId);
  });
  const recordReceipt = (ids:string[], status:string, at:string, agentId:string) => {
    for(const id of ids){
      const entry=inputEvents.get(id);
      if(!entry)continue;
      (entry.receiptDetails??=[]).push({at,agentId,status});
    }
  };
  const roundKey=(source:string,id:string)=>JSON.stringify([source,id]);
  const historicalRound=(sessionId:string,round:Round,agentId?:string,tool?:string,attemptId?:string,historical=false,relay=false,runId?:string,travel?:NoteTravelReplyFields)=>{
    if(!round.reply || !relay && (!round.reply.trim() || /<quandeck[-_]/i.test(round.reply)))return;
    const key=roundKey(sessionId||'attempt:'+attemptId,round.id);
    if(seenRound.has(key))return;
    seenRound.add(key);
    const delivered=deliveries.some(d=>{
      const record=d.result?.record;
      return record && ((sessionId && (d.result?.sessionId || record.sessionId)===sessionId) || (attemptId && record.attemptId===attemptId)) &&
        (record.replyRoundId===round.id || record.at===round.at && record.text===round.reply);
    });
    const replySource = !historical && sessionId && runId ? {sessionId,runId,roundId:round.id} : undefined;
    if(relay || !delivered)events.push({...travel,relay,runId,replySource,id:'reply:'+key,at:round.at,actor:'agent',kind:'reply',title:historical?'历史会话回复':'返回了一条回复',agentId,tool,body:round.reply});
  };
  for (const session of sessions) {
    const agentId=session.agentId;
    for (const turn of [...(session.previousTurns??[]),{runtime:session.runtime,dispatchPhase:session.dispatchPhase}]) {
      const rt=turn.runtime;
      if(!rt||!ownedRuntime(rt,snapshot,taskId,itemId))continue;
      const key=rt.dispatchId || rt.runId;
      const tool=rt.connection?.tool;
      const bound=[...new Set([...(rt.taskInputIds??[]),...(rt.blockedInputId?[rt.blockedInputId]:[])])].filter(id=>inputs.has(id));
      const receiptKey='dispatch:'+key;
      if(key && !seenEvent.has(receiptKey)){
        seenEvent.add(receiptKey);
        const received=!!rt.acceptedAt || turn.dispatchPhase==='acknowledged';
        const title=received?'已受理任务':turn.dispatchPhase==='rejected' ?
          (rt.relay && rt.stoppedConfirmed ? '任务未发送' : '执行请求被拒绝') : '执行请求尚无受理回执';
        const at=rt.acceptedAt || rt.context?.capturedAt || session.lastActivity;
        if(bound.length)recordReceipt(bound,title,at,agentId);
        else events.push({id:receiptKey,at,actor:received?'agent':'system',agentId,tool,kind:'receipt',title});
      }
      for(const [key,receipt] of Object.entries(rt.controlDeliveries??{})){
        const prefix=itemId?'item-input:':'input:';
        if(!key.startsWith(prefix))continue;
        const id=key.slice(prefix.length),eventId='control:'+session.id+':'+(rt.runId||rt.dispatchId)+':'+id;
        if(!inputEvents.has(id)||seenEvent.has(eventId))continue;
        seenEvent.add(eventId);
        const titles={sent:'已收到补充内容',sending:'正在发送补充',failed:'补充内容发送失败',unknown:'回执待核对'};
        recordReceipt([id],[titles[receipt.status],receipt.error].filter(Boolean).join(' · '),receipt.sentAt || receipt.at,agentId);
      }
    }
    if(!session.runtime && session.dispatchPhase==='acknowledged' && session.origin==='dispatch'){
      events.push({id:'legacy-receipt:'+session.id,at:session.startedAt || '',kind:'receipt',title:'已受理任务',actor:'agent',agentId});
    }
    // Some hosts batch progress and the final reply with one timestamp.
    // Stable sorting must leave the reply (or failure) after that progress.
    const tool=session.runtime?.connection?.tool;
    let previous:string|undefined;
    for(const update of session.runtime?.progressUpdates??[]) {
      const title=taskProgressDetail(update.stage || update.label);
      if(!title && !update.amount)continue;
      const detail=JSON.stringify([update.at,title,update.amount]);
      if(detail===previous)continue;
      previous=detail;
      events.push({id:'progress:'+session.id+':'+update.id,actor:'agent',agentId,tool,at:update.at,kind:'progress',title,body:update.amount});
    }
    const turns=[session,...(session.previousTurns??[])];
    for(const round of session.rounds) {
      const turn=turns.find(turn=>turn.runtime && ownedRuntime(turn.runtime,snapshot,taskId,itemId) && (turn.runtime.finalReplyId===round.id || turn.runtime.publicReplyIds?.includes(round.id)));
      // A continued relay replaces finalReplyId. Match older rounds to their run by its start time.
      const owned=turn?.runtime ?? turns.map(t=>t.runtime).filter((r):r is RuntimeExecutionMeta=>
        !!r && ownedRuntime(r,snapshot,taskId,itemId) && Date.parse(r.context?.capturedAt || r.acceptedAt || session.startedAt || '')<=Date.parse(round.at))
        .sort((a,b)=>Date.parse(b.context?.capturedAt || b.acceptedAt || '')-Date.parse(a.context?.capturedAt || a.acceptedAt || ''))[0];
      const travel=owned && noteTravelReplyFields(task,session,owned,round);
      historicalRound(session.id,round,agentId,owned?.connection?.tool ?? tool,undefined,session.linkedAsHistory,owned?.relay ?? session.runtime?.relay,turn?.runtime?.runId,travel);
    }
    if(session.waitingQuestion && !session.linkedAsHistory) {
      const permission=session.status==='waiting_permission' || session.runtime?.request?.kind==='permission' ||
        Object.values(session.runtime?.requests??{}).some(r=>r.kind==='permission' && r.prompt===session.waitingQuestion);
      events.push({id:'question:'+session.id,at:session.lastActivity,kind:'question',permission,
        title:permission?'需要你授权':'需要你答复',actor:'agent',agentId,tool,body:session.waitingQuestion});
    }
    if(session.failure)events.push({id:'failed:'+session.id,at:session.lastActivity,kind:'failure',
      title:session.runtime?.relay && session.dispatchPhase==='rejected' && session.runtime.stoppedConfirmed ? '发送失败' : '执行遇到问题',
      actor:'system',body:session.failure});
  }
  if(itemId) {
    for(const id of tree?.items[itemId]?.attemptIds??[]) {
      const attempt=tree?.attempts[id];
      if(!attempt || attempt.workItemId!==itemId)continue;
      const agentId=tree?.executors[attempt.executorId]?.agentId ?? undefined;
      for(const round of attempt.rounds)historicalRound(attempt.sessionId,round,agentId,undefined,id);
    }
  } else {
    for (const past of task.sessionHistory??[]) for(const round of past.rounds)
      historicalRound(past.sessionId,round,undefined,past.source?.tool,undefined,true);
  }
  for(const delivery of deliveries){
    const source=delivery.result?.record,art=delivery.artifact;
    const submission=art && snapshot.collaboration?.submissions.find(entry=>entry.artifactId===art.id && entry.key===scope);
    const runId=submission?.runId || art?.runId;
    const run=runId ? snapshot.collaboration?.runs[runId] : undefined;
    const session=sessions.find(s=>s.id===(delivery.result?.sessionId || source?.sessionId || run?.sessionId));
    const isDelivery=!!(art||source?.outputId||source?.artifactId);
    events.push({id:'result:'+delivery.id,at:delivery.at,actor:source?.origin==='human' || submission&&!runId?'user':'agent',
      agentId:session?.agentId || source?.agentId || (source?.origin==='agent' ? legacyDeliveryAgent(snapshot,taskId,itemId) : undefined),tool:session?.runtime?.connection?.tool,kind:isDelivery?'delivery':'reply',title:isDelivery?'提交了交付物':'返回了一条回复',
      body:art?.body || source?.text,files:!isDelivery?source?.attachments:undefined,delivery,status:isDelivery?delivery.status:undefined});
  }
  for(const point of snapshot.collaboration?.checkpoints??[]) {
    const run=snapshot.collaboration?.runs[point.runId];
    if(!metadata || point.key!==scope || run?.purpose!=='execution' || run.key!==scope)continue;
    const session=sessions.find(source=>source.id===run.sessionId);
    const body=taskCheckpointDetails(point);
    if(body)events.push({id:'checkpoint:'+point.id,at:point.at,kind:'progress',title:'回报执行进展',actor:'agent',
      agentId:session?.agentId,tool:session?.runtime?.connection?.tool,body});
  }
  if(!itemId && task.completion)events.push({id:'closed',at:task.completion.at,actor:'system',kind:'completion',title:'任务已完成'});
  if(itemId && tree?.items[itemId]?.completedAt)events.push({id:'closed',at:tree.items[itemId].completedAt!,actor:'system',kind:'completion',title:'任务已完成'});
  for(const [id,event] of inputEvents) {
    if(!submittedId(id) && !event.receiptDetails?.length)continue;
    const state=taskInputDeliveryState(snapshot,taskId,itemId,id);
    event.status=state==='accepted'?'已收到回执':state==='unconfirmed'?'回执待核对':'尚无受理回执';
    event.retryable=submittedId(id) && state==='unsent';
  }
  const time=(at:string)=>/^\d\d?:\d\d/.test(at) ? Date.parse(snapshot.date+'T'+at.padStart(5,'0')) || 0 : Date.parse(at)||0;
  return events.sort((a,b)=>time(a.at)-time(b.at));
}
