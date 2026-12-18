import {useEffect, useState} from 'react';
import {pendingSessionStatus, sessionView} from '../../data/derive';
import {sessionProgress} from '../../data/executionProgress';
import type {ReceiptAnchor} from '../../data/noteReceipts';
import {replyIncludesNoteInput} from '../../data/relayReply';
import type {Snapshot} from '../../data/types';
import {ActivityReply} from '../deck/ActivityReply';
import type {OpenNoteReceipt} from './NoteReceiptMarks';
import {ActiveProgress} from '../ui/ActiveProgress';
import {Icon} from '../ui/Icon';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';

// A task can have several source notes, anchors and earlier runs. Show only
// current executions that actually received an input belonging to this note.
export function noteTaskProgress(noteId:string, anchors:ReceiptAnchor[], projects:Snapshot[]) {
  const sources=new Map(anchors.flatMap(anchor=>(anchor.sources ?? []).map(source=>
    [JSON.stringify([source.projectId,source.taskId]),source] as const)));
  return [...sources.values()].flatMap(({projectId,taskId,title})=>{
    const project=projects.find(p=>p.project.id===projectId);
    const task=project?.tasks[taskId];
    if(!project || project.project.deletedAt || !task || project.collaboration?.tasks[taskId]?.archived || task.manualClosure || task.completion)return [];
    return task.sessionIds.flatMap(id=>{
      const session=project.sessions[id],runtime=session?.runtime;
      if(!runtime || session.linkedAsHistory || session.taskId!==taskId || runtime.taskId!==taskId ||
         runtime.projectId!==projectId || runtime.workItemId || runtime.purpose!=='execution' ||
         runtime.stoppedConfirmed || runtime.disconnected || session.dispatchPhase!=='acknowledged' ||
         !task.inputs?.some(input=>input.noteSource?.noteId===noteId && replyIncludesNoteInput(runtime,input.id,session.lastActivity)))return [];
      const progress=sessionProgress(session);
      // A relay also ends an ordinary answer in waiting_reply. Only a live source
      // request is actionable, and an interrupted session must never be revived here.
      const pending=pendingSessionStatus(session);
      if(!progress || runtime.handedOffTo || (!['flowing','queued'].includes(progress.state) &&
        (!pending || sessionView(session)!==pending)))return [];
      const at=runtime.acceptedAt || session.startedAt;
      const agent=project.agents.find(agent=>agent.id===session.agentId)?.name || 'Agent';
      // While the turn is running this is an Agent message, not the final receipt.
      const latest=session.rounds.at(-1);
      const update=runtime.relay && latest && latest.id===runtime.finalReplyId &&
        !runtime.publicReplyIds?.includes(latest.id) && latest.reply.trim();
      return [{key:JSON.stringify([projectId,id,runtime.runId]),agent,title,at,progress,update,pending,project,session,taskId}];
    });
  }).sort((a,b)=>(a.at ?? '').localeCompare(b.at ?? ''));
}

// Browser-native prompts are not runtime approvals. Offer help on long-running
// tools without claiming a browser is open, changing the run or guessing a vendor.
function BrowserHelp({at}:{at:string}) {
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    const delay=Date.parse(at)+20_000-Date.now();
    if(!Number.isFinite(delay))return;
    if(delay<=0){setVisible(true);return;}
    const timer=setTimeout(()=>setVisible(true),delay);
    return ()=>clearTimeout(timer);
  },[at]);
  if(!visible)return null;
  return <details className="qn-task-browser-help">
    <summary>浏览器操作提示</summary>
    <p>如果 Agent 正在使用浏览器，请切回它操作的窗口，查看是否有定位或登录提示。你可以在原窗口允许或拒绝。处理后回到这里查看进度，有提问时再回复。</p>
  </details>;
}

export function NoteTaskProgress({tasks,onOpen}:{tasks:ReturnType<typeof noteTaskProgress>;onOpen:OpenNoteReceipt}) {
  return <>{tasks.map(({key,title,agent,at,progress,update,pending,project,session,taskId})=>{
    const open=()=>onOpen({projectId:project.project.id,taskId});
    return <article key={key} data-progress-id={'progress:'+key} tabIndex={-1} aria-label="笔记任务进度" className="qn-comment-card" data-comment-kind="task" data-result-kind="progress" data-active="true" data-author="ai">
      <header className="qn-comment-meta" role="status">
        <strong className="qn-comment-author"><TaskOwnerMark snapshot={project} task={project.tasks[taskId]} id={session.agentId} size={18}/><span className="qn-idea-kind">任务</span></strong>
        <small>{agent} {pending ? progress.label : '已受理'}</small>
        {at && <time dateTime={at}>{new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</time>}
        <button type="button" className="qn-comment-tools qd-link" onClick={open}>查看任务 <Icon name="external" size={14}/></button>
      </header>
      <p className="qn-comment-quote">{title}</p>
      {update && <p className="qn-task-update">{update}</p>}
      {pending ? <ActivityReply session={session} snapshot={project} projectDialog requestsOnly onOpen={open}/>
        : progress.state==='queued' ? <small>{progress.label}</small> : <ActiveProgress name={title} value={progress.value} total={progress.total}
        text={progress.amount || progress.stage || progress.label}/>}
      {at && session.step && (pending || progress.state==='flowing') && <BrowserHelp key={at} at={at}/>}
    </article>;
  })}</>;
}
