import type { InboxRow } from './agentInboxData';
import { taskKey } from '../collaboration';
import { noteLinkedTaskTitle } from '../taskDisplayTitle';
import { taskResultEntries } from '../resultPresentation';
import { sessionProgress } from '../executionProgress';
import type { Session, Snapshot, Task, WorkItem } from '../types';
import { analysisNoteId } from '../projectAnalysisIdentity';
import type { AnalysisTaskEvent, AnalysisTaskRun } from './analysisTaskExecution';

function ownsExecution(snapshot:Snapshot,task:Task,session:Session) {
  const rt=session.runtime;
  if(session.linkedAsHistory || session.taskId!==task.id)return false;
  return rt ? rt.projectId===snapshot.project.id && rt.taskId===task.id && rt.purpose==='execution' : session.origin==='dispatch';
}

function parentExecutions(snapshot:Snapshot,task:Task) {
  return Object.values(snapshot.sessions).filter(session=>ownsExecution(snapshot,task,session) && !session.runtime?.workItemId);
}

export function scopedAnalysisRow(row:InboxRow):InboxRow {
  const {snapshot,task}=row;
  const covered=new Set(row.results.flatMap(item=>[item.artifactId,item.record.outputId,item.record.id]).filter(Boolean));
  // The Agent inbox deliberately excludes human-published outputs. They belong to this task's own detail.
  const published=taskResultEntries(snapshot,task.id,null).filter(item=>
    (item.artifactId || item.record.outputId || item.record.attemptId) &&
    ![item.artifactId,item.record.outputId,item.record.id].some(id=>id && covered.has(id)));
  const results=[...row.results,...published].sort((a,b)=>b.record.at.localeCompare(a.record.at)).filter(item=>{
    const id=item.sessionId ?? item.record.sessionId;
    if(!id)return true;
    const session=snapshot.sessions[id];
    if(!session)return !!(item.artifactId || item.record.outputId ||
      item.record.attemptId && snapshot.orchestrations?.[task.id]?.attempts[item.record.attemptId]);
    if(!ownsExecution(snapshot,task,session))return !session.runtime && !session.linkedAsHistory && !!session.mergedAt &&
      session.taskId===task.id && task.sessionIds.includes(session.id);
    return !session.runtime?.workItemId || !!item.record.itemId && item.record.itemId===session.runtime.workItemId &&
      !!(item.artifactId || item.record.outputId || item.record.attemptId);
  });
  const chosen=row.session;
  const session=chosen && (ownsExecution(snapshot,task,chosen) && !chosen.runtime?.workItemId ? chosen : parentExecutions(snapshot,task)
    .sort((a,b)=>(b.startedAt || b.lastActivity).localeCompare(a.startedAt || a.lastActivity))[0]);
  if(results.length && !row.results.length && !session && !row.problem && !row.attention)
    return {...row,session,results,group:'returned',status:results[0].status};
  return {...row,session,results};
}

export function methodEvidence(snapshot:Snapshot,task:Task,run?:AnalysisTaskRun,session?:Session,item?:WorkItem) {
  const data=item??task;
  const noteId=analysisNoteId(snapshot.project.id);
  const inputs=(data.inputs ?? []).map(input=>{
    const match=input.text.match(/^来自笔记《([^\n]*)》\n/);
    const original=input.noteSource?.selection?.quote.trim() || (match?input.text.slice(match[0].length):input.text).trim();
    const name=match?.[1] || (input.noteSource?.noteId===noteId?'项目分析笔记':'');
    return {id:input.id,title:name || (input.noteSource?'来源笔记':'任务输入'),
      line:input.noteSource && input.noteSource.lineIndex>=0?input.noteSource.lineIndex+1:undefined,
      original,sourceId:input.noteSource?.noteId};
  });
  const files=Array.from(new Map([...(data.attachments??[]),...(data.inputs??[]).flatMap(i=>i.attachments??[])].map(f=>[f.id,f.name])).values());
  const steps=Array.from(new Map((data.inputs??[]).flatMap(i=>i.noteLogic ?? []).map(step=>[step.id,step])).values());
  const connection=session?.runtime?.connection;
  const method=session && run?.mode==='local'?undefined:run?.method;
  const tool=connection ? [connection.tool,connection.model].filter(Boolean).join(' · ') : session?.client || session?.source?.tool || method?.tool;
  const owner=snapshot.collaboration?.tasks[taskKey(task.id,item?.id)];
  const spec=owner && snapshot.collaboration?.specs.find(s=>s.key===owner.key && s.revision===owner.specRevision);
  // noteWork.request identifies a dispatch. Only user content belongs in the goal.
  // A recovered note heading may differ from the stored folder path. Neither
  // heading should obscure a more specific instruction in the original note.
  const stored=data.title.trim(),heading=item?stored:noteLinkedTaskTitle(task).trim();
  const summary=[spec?.goal,item?.expected,!item?task.noteGoal:undefined,!item?task.originalTitle:undefined,...inputs.map(i=>i.original)]
    .find(text=>text?.trim() && text.trim()!==stored && text.trim()!==heading);
  return {inputs,files,steps,tool,logic:method?.logic,source:method?.source,summary,criteria:spec?.criteria.filter(s=>s.trim())??[]};
}

type HistoryCard = Pick<AnalysisTaskEvent,'id'|'activity'> & {at?:string;phase:AnalysisTaskEvent['phase']|'reply';percent?:number|null;detail?:string};
function timestamp(at:string|undefined) {
  const value=at ? Date.parse(at) : NaN;
  return Number.isFinite(value)?value:0;
}
export function progressEvidence(snapshot:Snapshot,task:Task,row?:InboxRow,run?:AnalysisTaskRun,item?:WorkItem) {
  const cards:HistoryCard[]=[];
  if(run?.events?.length)cards.push(...run.events);
  else if(run)cards.push({id:'saved-run',at:run.updatedAt,phase:run.phase,activity:run.activity,percent:run.percent,detail:run.error});
  const owns = (rt: NonNullable<Session['runtime']>) => rt.projectId===snapshot.project.id &&
    rt.taskId===task.id && rt.purpose==='execution' && (rt.workItemId??undefined)===item?.id;
  const sessions=item?Object.values(snapshot.sessions).filter(s=>ownsExecution(snapshot,task,s) && (s.runtime?s.runtime.workItemId===item.id:row?.session?.id===s.id)):parentExecutions(snapshot,task);
  const receipts=new Set<string>();
  const replies=new Set<string>();
  for(const session of sessions) {
    const attempts=[...(session.previousTurns ?? []).map(turn=>turn.runtime),session.runtime];
    for(const attempt of attempts) {
      if(!attempt?.acceptedAt || !owns(attempt))continue;
      const key='accepted:'+session.id+':'+(attempt.runId || attempt.dispatchId || attempt.acceptedAt);
      if(receipts.has(key))continue;
      receipts.add(key);
      cards.push({id:key,at:attempt.acceptedAt,phase:'starting',activity:'原会话已受理'});
    }
    for(const round of session.rounds) {
      if(!round.reply.trim() || /<quandeck[-_]/i.test(round.reply))continue;
      const key=session.id+':'+round.id;
      if(replies.has(key))continue;
      replies.add(key);
      cards.push({id:'round:'+key,at:round.at,phase:'reply',activity:'原会话回复',detail:round.reply});
    }
    const native=sessionProgress(session);
    const detail=session.waitingQuestion || session.failure || (row?.session?.id===session.id ? row.problem : undefined);
    const last=session.lastActivity || session.endedAt || session.startedAt || undefined;
    const updates=session.runtime?.progressUpdates ?? [];
    for(const [index,update] of updates.entries()){
      if(index===updates.length-1 && native && update.at===last &&
        update.label===native.label && update.stage===native.stage)continue;
      cards.push({id:'progress:'+session.id+':'+update.id,at:update.at,phase:'running',
        activity:update.stage || update.label,detail:update.amount || undefined});
    }
    if(native && !session.rounds.some(round=>round.at===last && round.reply===detail)) {
      const percent=native.value!==undefined && native.total ? Math.round(native.value/native.total*100) : undefined;
      cards.push({id:'source-status:'+session.id,at:last,phase:native.state==='stopped'||detail?'blocked':native.state==='queued'?'starting':native.state==='paused'?'reply':'running',
        activity:native.stage || native.label,detail,percent});
    }
  }
  if(item) {
    const tree=snapshot.orchestrations?.[task.id];
    for(const id of item.attemptIds) {
      const attempt=tree?.attempts[id];
      if(!attempt || attempt.workItemId!==item.id || sessions.some(s=>s.id===attempt.sessionId))continue;
      if(attempt.startedAt)cards.push({id:'attempt:'+id,at:attempt.startedAt,phase:'starting',activity:'开始执行'});
      for(const round of attempt.rounds)if(round.reply.trim() && !/<quandeck[-_]/i.test(round.reply))
        cards.push({id:'attempt-round:'+id+':'+round.id,at:round.at,phase:'reply',activity:'执行回复',detail:round.reply});
      if(attempt.endedAt)cards.push({id:'attempt-end:'+id,at:attempt.endedAt,phase:attempt.status==='done'?'completed':'reply',activity:'本次执行结束',detail:attempt.note});
    }
  }
  const collaboration=snapshot.collaboration;
  for(const point of collaboration?.checkpoints ?? []) {
    const owner=collaboration?.tasks[point.key],origin=collaboration?.runs[point.runId];
    if(owner?.taskId!==task.id || (owner.workItemId??undefined)!==item?.id || !origin || origin.purpose!=='execution' || origin.key!==point.key)continue;
    const detail=[point.note,...point.completed.map(s=>'已完成 · '+s),...point.remaining.map(s=>'待完成 · '+s)].filter(Boolean).join('\n');
    if(detail)cards.push({id:'checkpoint:'+point.id,at:point.at,phase:'running',activity:'执行进度回报',detail});
  }
  for(const result of row?.results ?? []) {
    const record=result.record;
    const source=snapshot.sessions[result.sessionId ?? record.sessionId ?? ''];
    // Unversioned archived replies may lack a round ID. Compare exact source, time and original text.
    if(!result.artifactId && !record.outputId && source && source.rounds.some(round=>
      replies.has(source.id+':'+round.id) && (round.id===record.replyRoundId || round.at===record.at && round.reply===record.text)))continue;
    cards.push({id:'delivery:'+record.id,at:record.at,phase:'reply',activity:result.status,
      detail:record.title || record.text});
  }
  if(row?.problem && !cards.some(c=>c.detail===row.problem))cards.push({id:'project-problem',at:row.at,phase:'blocked',activity:row.status,detail:row.problem});
  const completed=item?item.completedAt:task.completion?.at;
  if(completed)cards.push({id:'task-completion',at:completed,phase:'completed',activity:'任务已完成',percent:100});
  // Keep the last confirmed updates at the top. At equal clock times the later appended update wins.
  return cards.map((card,index)=>({card,index})).sort((a,b)=>timestamp(b.card.at)-timestamp(a.card.at) || b.index-a.index).map(item=>item.card);
}
