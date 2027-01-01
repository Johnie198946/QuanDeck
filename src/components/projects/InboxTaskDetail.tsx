import './inbox-task-detail.css';
import { currentReferenceFailure, referenceCorrectionRunning } from '../../data/resultReferenceRepair';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {TaskParallelEntry} from './TaskParallelEntry';
import {AUTO_AGENT, TaskAgentPicker} from './TaskAgentPicker';
import {fixedTaskAgent} from '../../data/taskRouting';
import {useTaskAgents} from './useTaskAgents';
import { TaskEndAction } from './TaskEndAction';
import { TaskReplyActions } from './TaskReplyActions';
import { interruptedDispatch, isDiscarded } from '../../data/taskClosure';
import { ActivityReply } from '../deck/ActivityReply';
import { BlockedTaskMaterials } from '../deck/BlockedTaskMaterials';
import { blockedTaskSession } from '../../data/blockedTask';
import { partialContinuationPrompt } from '../../data/partialDelivery';
import { receiptNarrative } from '../../data/receiptNarrative';
import { resultExcerpt } from '../../data/resultExcerpt';
import { pendingSessionStatus } from '../../data/derive';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import { canRetryDispatch } from '../../data/dispatchRecovery';
import { WORK_LABEL } from '../../data/orchestration';
import { currentChangeRequestFor } from '../../data/deliveryReview';
import { updateProductReminder } from '../../data/productAttention';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { buildProjectBranches } from '../../data/projections/projectBranches';
import { ProjectSpaceTaskComposer } from '../../../ui/workbench/ProjectSpaceTaskComposer';
import { NoteDelivery } from '../knowledge/NoteReceiptDetails';
import { NoteExcerpt } from '../knowledge/NoteExcerpt';
import { Icon } from '../ui/Icon';
import { NoteDispatchTrail, type OpenNoteSource } from './NoteDispatchTrail';
import { findInboxVersion, initialInboxVersion, formatInboxTime, inboxHeading, inboxPausedExecution, inboxResultVersions, inboxRowStatus, inboxTaskTitle, type InboxRow } from '../../data/projections/agentInboxData';

interface DetailProps {
  row: InboxRow;
  itemId?: string;
  resultId?: string;
  inlinePermissions?: boolean;
  startInHeader?: boolean;
  replyActionsInHeader?: boolean;
  onArtifact?: (id?:string|null)=>void;
  onReadResult?: (record:{id:string;at:string})=>void;
  actionFooter?: HTMLElement | null;
  renderHeading?: (title: string, versionLabel?: string) => ReactNode;
  showHistory?: boolean;
  onShowTask: () => void;
  onOpenNote: OpenNoteSource;
  onAttention: (id:string)=>void;
}

export function InboxTaskDetail({row,itemId,resultId,onShowTask,onOpenNote,onAttention,inlinePermissions,onArtifact,onReadResult,actionFooter,renderHeading,showHistory=true,replyActionsInHeader,startInHeader}: DetailProps) {
  const {api,refreshProjects,openSourceSession,switchProject,snap} = useWorkdeck();
  const runtime = api as typeof api & Partial<RuntimeCommands>;
  const {available,defaultId}=useTaskAgents(row.snapshot);
  const [choice,selectAgent]=useState(()=>fixedTaskAgent(row.task)??AUTO_AGENT);
  const recipient=choice===AUTO_AGENT?defaultId:choice;
  const versions=useMemo(()=>inboxResultVersions(row,itemId,resultId),[row,itemId,resultId]);
  // The parent remounts on scope changes. Follow a running session until
  // it delivers a real version, then keep the artifact being read in view.
  const [version,setVersion] = useState(resultId);
  const current = version ? findInboxVersion(versions,version) : initialInboxVersion(row.snapshot,versions);
  const displayedId=current?.record.id;
  const artifactId=version && !current ? null : current?.artifactId ?? (current?.record.origin==='human' ? null : undefined);
  useLayoutEffect(()=>{
    if(!version && artifactId && displayedId)setVersion(displayedId);
    onArtifact?.(artifactId);
  },[artifactId,displayedId,version,onArtifact]);
  const { session, attention } = row;
  const closure = row.task.manualClosure;
  const [confirmingEnd,setConfirmingEnd] = useState(false);
  const [reviewActionHost,setReviewActionHost] = useState<HTMLDivElement | null>(null);
  const continuationDraft = useRef('');
  const resultDraft = useRef('');
  const rememberContinuation = useCallback((text:string)=>{continuationDraft.current=text;},[]);
  const rememberReply = useCallback((text:string)=>{resultDraft.current=text;},[]);
  const gate = attention?.kind === 'permission' || attention?.kind === 'decision';
  const recoverable = !closure && !gate && (!row.automaticReview || row.automaticReview.needsHelp) && blockedTaskSession(row.snapshot,session);
  const blocked = recoverable && !row.handledBlocker;
  const question = !gate && !blocked && attention?.kind==='question' && session?.runtime?.runId &&
    session.id===attention.entry?.sessionId && pendingSessionStatus(session)!=='waiting_permission';
  const runtimeState = session?.runtime;
  const correcting = referenceCorrectionRunning(session);
  const referenceIssue = currentReferenceFailure(row.snapshot,session);
  const correctionReceipt = session?.runtime?.referenceRepair;
  const correctSupported = api.mode === 'live' && typeof runtime.correctResultReferences === 'function';
  const canCorrect = !!referenceIssue && correctSupported && (!correctionReceipt || correctionReceipt.state === 'failed' || correctionReceipt.messageId !== referenceIssue.issue.messageId && correctionReceipt.state === 'sent');
  const paused = referenceIssue || correcting ? undefined : inboxPausedExecution(row);
  const permission = inlinePermissions && attention?.kind === 'permission' && session?.id === attention.entry?.sessionId &&
    runtimeState?.runId && (Object.values(runtimeState.requests ?? {}).some(request=>request.kind==='permission') ||
      runtimeState.request?.kind==='permission');
  const resend = !row.automaticReview && !closure && !gate && !blocked && !question && ((row.canDispatch && !startInHeader) || canRetryDispatch(session));
  const currentArtifact = current?.artifactId && row.snapshot.collaboration?.artifacts.find(artifact=>artifact.id===current.artifactId);
  const revisionPending = resend && !!currentArtifact && !!currentChangeRequestFor(row.snapshot,currentArtifact.key) &&
    !!session?.runtime?.resultRevision && session.dispatchPhase === 'rejected';
  const reviewOutside = !row.partial && attention && !referenceIssue && !correcting && !permission && !blocked && !question && !resend && !paused?.available && (gate || !current || attention.label !== '待修改');
  const ledger=row.snapshot.collaboration;
  const feedbackBranch = useMemo(() => !current && !closure && !gate && !blocked && !question &&
    row.task.inputs?.some(input => input.noteSource) ?
      buildProjectBranches(row.snapshot).find(branch => branch.taskId === row.task.id && branch.itemId === itemId) :
      undefined, [current,closure,gate,blocked,question,row.snapshot,row.task,itemId]);
  const {versionLabels,latestByKey}=useMemo(()=>{
    const reviews=new Map(ledger?.reviews.map(review=>[review.submissionId,review.verdict]));
    const verdicts=new Map(ledger?.submissions.map(submission=>[submission.artifactId,reviews.get(submission.id)]));
    const latestByKey=new Map(ledger?.submissions.filter(submission=>ledger.tasks[submission.key]?.latestSubmissionId===submission.id)
      .map(submission=>[submission.key,submission.artifactId]));
    const versionLabels=new Map(ledger?.artifacts.map(artifact=>{
      const verdict=verdicts.get(artifact.id);
      const state=ledger?.tasks[artifact.key];
      let status='历史版本';
      if (latestByKey.get(artifact.key)===artifact.id) status = state?.status === 'in_review' ? '待验收' : '已提交';
      if (verdict==='needs_changes') status='已退回';
      if (verdict==='accepted') {
        status=state?.acceptedArtifactId===artifact.id ? '已验收' : '曾验收';
        if (ledger?.freshness[artifact.id]==='stale' || state?.requiresRevalidation) status='需复核';
      }
      return [artifact.id, 'v'+artifact.version+' · '+status];
    }));
    return {versionLabels,latestByKey};
  },[ledger]);
  const latestId=currentArtifact && latestByKey.get(currentArtifact.key);
  const latest=latestId && latestId!==current?.artifactId && versionLabels.has(latestId)
    ? versions.find(entry=>entry.artifactId===latestId && entry.slotId===current?.slotId) : undefined;
  function showVersion(id:string){
    const selected=versions.find(entry=>entry.record.id===id);
    if(selected){setVersion(selected.record.id);onReadResult?.(selected.record);}
  }
  const [busy,setBusy] = useState(false), [feedback,setFeedback] = useState('');
  const pending = useRef(false);
  async function resume() {
    if (pending.current || !paused?.available || !session) return;
    if (!runtime.controlSession || api.mode !== 'live') { setFeedback('请在桌面版打开这项任务以继续执行。'); return; }
    pending.current = true;
    setBusy(true);
    setFeedback('');
    try {
      const result = await runtime.controlSession(session.id, 'resume');
      setFeedback(result.ok ? '已将继续执行的请求发给原会话。' : result.message || '恢复失败，请重试。');
      await refreshProjects();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '暂时无法确认恢复状态，请查看任务进展。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function continuePartial() {
    if (pending.current || row.partial?.action !== 'continue' || !session) return;
    if (api.mode !== 'live' || !runtime.controlSession) { setFeedback('请在桌面版打开原任务以继续。'); return; }
    pending.current = true;
    setBusy(true);
    setFeedback('');
    try {
      const result = await runtime.controlSession(session.id, session.status === 'paused' ? 'resume' : 'reply', {
        partialDeliveryId:row.partial.round.id, prompt:partialContinuationPrompt,
      });
      setFeedback(result.message || (result.ok ? '已将续做请求发给原会话。' : '续做请求未获确认。'));
      if (result.ok && attention?.kind === 'partial') onShowTask();
      await refreshProjects();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '暂时无法确认续做请求，请查看原会话。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function retry() {
    if (pending.current) return;
    if (api.mode !== 'live' || !runtime.dispatchProjectTask) { setFeedback('请在桌面版连接 Agent 后再发送。'); return; }
    const {session,task,snapshot}=row;
    if (!resend || (!session && !available.has(recipient))) return;
    pending.current=true;
    setBusy(true);
    setFeedback('');
    try {
      const result = session ? await api.retryDispatch(session.id) :
        await runtime.dispatchProjectTask(snapshot.project.id,task.id,recipient,undefined,false,undefined,
          choice===AUTO_AGENT?'auto':'single');
      setFeedback(result.message || (result.ok?'已发给 '+(session?row.agent:available.get(recipient)):'发送失败，请重试'));
      await refreshProjects();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '暂时无法确认发送状态');
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }
  const resultTitle = current && inboxHeading(current.record.title);
  const label = current?.artifactId ? versionLabels.get(current.artifactId) : undefined;
  const retryOpinion = current?.record.id === row.results[0]?.record.id && inboxRowStatus(row)==='修改意见待发送';
  const isLatestReturned = currentArtifact && current?.record.id === row.results[0]?.record.id && ['已退回','修改意见待发送'].includes(inboxRowStatus(row));
  const displayVersion = isLatestReturned ? 'v' + currentArtifact.version + ' · 尚未收到新版' : label;
  // The reply form already says the opinion is still on this device. Don't
  // tell the user to wait for a revision that hasn't been requested yet.
  const redundantReturn = retryOpinion && !resend && row.attention?.returned &&
    row.attention.itemId === current?.record.itemId && row.problem === row.attention.detail;
  const problem = correcting || redundantReturn ? undefined : revisionPending ? '修改意见已保存，重试发送后即可继续。' : row.problem;
  const problemBody = problem && receiptNarrative(problem).body;
  const problemPreview = problemBody && (blocked ? problemBody : resultExcerpt(problemBody, 100));
  const materialForm = session && recoverable && <BlockedTaskMaterials key={session.id} snapshot={row.snapshot} session={session} onDraftChange={rememberContinuation}/>;
  const recovery = materialForm && (blocked ? <div className="qi-blocked-reply">{materialForm}</div> :
    <details className="qi-continue"><summary><Icon name="reply" size={14}/>继续原任务</summary>{materialForm}</details>);
  const interrupted=!itemId && !confirmingEnd && interruptedDispatch(row.snapshot,row.task.id);
  const endAction = !itemId && !closure && (!replyActionsInHeader || confirmingEnd) && (interrupted
    ? <TaskReplyActions project={row.snapshot} taskId={row.task.id} interrupted={interrupted} surface="task"/>
    : <TaskEndAction snapshot={row.snapshot} taskId={row.task.id} onConfirmationChange={setConfirmingEnd} draft={()=>recoverable ? continuationDraft.current : resultDraft.current}/>);
  const decisions = <div className="qi-task-decisions" aria-label="任务操作">
    {endAction}
    <div ref={setReviewActionHost} className="qi-review-action" hidden={confirmingEnd}/>
  </div>;
  const heading = renderHeading?.(resultTitle || inboxTaskTitle(row), displayVersion);
  if (row.reminderGone && !closure) return <section aria-label="任务详情" className="qi-detail">{heading}<p role="status">这条提醒已处理或更新。</p>
    <button type="button" className="qi-link" onClick={onShowTask}>查看当前任务</button></section>;
  if (itemId && !row.item && !current && !row.attention && !closure) return <section aria-label="任务详情" className="qi-detail">
    {heading}
    <div className="qi-missing-item">
      <span><Icon name="folder" size={15}/>{row.snapshot.project.name}</span>
      <h2>{row.task.title}</h2>
      <p role="status">暂时找不到这项分工。</p>
      <button type="button" className="qd-btn" onClick={onShowTask}>查看整个任务<Icon name="arrow-right" size={15}/></button>
    </div>
  </section>;
  return <section aria-label="任务详情" className="qi-detail" data-ending={(confirmingEnd && !closure) || undefined}>
    {heading}
    {closure && <p className="qi-end-note"><strong>{isDiscarded(closure)?'废止记录':'结束记录'}</strong> <time dateTime={closure.at}>{formatInboxTime(closure.at)}</time>{closure.note && <span>{closure.note}</span>}</p>}
    {itemId && <header className="qi-scope">
      <div><small>子任务</small><h2>{row.item?.title ?? '找不到原子任务'}</h2>
        {row.item && <p>{WORK_LABEL[row.item.status]}{row.item.statusReason && ' · ' + row.item.statusReason}</p>}</div>
      <button type="button" className="qi-link" onClick={onShowTask}>查看整个任务</button>
    </header>}
    {row.automaticReview && !row.automaticReview.needsHelp && <p className="qi-muted" role="status">{row.automaticReview.detail}</p>}
    {problem && !question && !permission && <div className="qi-attention">
      <p className="qi-problem"><Icon name="alert" size={16}/><span>{problemPreview || '请查看 Agent 的说明。'}</span></p>
      {problemPreview !== problem && <details className="qi-message"><summary>完整说明</summary><p>{problem}</p></details>}
    </div>}
    {correcting && <p className="qi-muted" role="status">原 Agent 正在纠正成果引用。</p>}
    {referenceIssue && !correcting && !correctSupported && <p className="qi-muted">请在 QuanDeck 桌面版处理成果引用。</p>}
    {referenceIssue && !correcting && correctSupported && (canCorrect ? <button type="button" className="qd-btn primary" disabled={busy} onClick={async()=>{
      if (pending.current || !session) return;
      if (!runtime.correctResultReferences || api.mode !== 'live') { setFeedback('请在桌面版打开这项任务。'); return; }
      pending.current=true; setBusy(true);
      try { const result=await runtime.correctResultReferences(session.id); setFeedback(result.message || '请查看最新进展。'); await refreshProjects(); }
      catch (cause) { setFeedback(cause instanceof Error ? cause.message : '暂未确认纠正回执。'); }
      finally { pending.current=false; setBusy(false); }
    }}>让 Agent 纠正引用</button> : <button type="button" className="qi-link" onClick={async()=>{
      if (session && (snap.project.id===row.snapshot.project.id || await switchProject(row.snapshot.project.id))) openSourceSession(session.id);
    }}>查看原会话</button>)}
    {row.partial && session && <div className="qi-attention">
      <p>{row.partial.detail}</p>
      <details className="qi-message"><summary>查看本轮进展</summary><p>{row.partial.round.reply}</p></details>
      {row.partial.action === 'continue' &&
        <button type="button" className="qd-btn primary" disabled={busy || !!runtimeState?.controlPending} onClick={()=>void continuePartial()}>
          <Icon name="play" size={14}/>{busy ? '正在发送…' : '继续原任务'}
        </button>}
      {row.partial.action === 'inspect' && <button type="button" className="qi-link" onClick={async()=>{
        if (snap.project.id === row.snapshot.project.id || await switchProject(row.snapshot.project.id)) openSourceSession(session.id);
      }}>查看原会话</button>}
    </div>}
    {blocked && <div className="qi-detail-actions">{recovery}
      {attention?.blockedSessionId === session?.id && attention && <button type="button" className="qi-link" onClick={()=>updateProductReminder(attention.id,'handled')}>标记提醒已处理</button>}
    </div>}
    {(question || permission) && session && attention && <ActivityReply key={session.id} session={session} snapshot={row.snapshot} onOpen={()=>onAttention(attention.id)}/>}
    {paused && <div className="qi-detail-actions">{paused.available
      ? <button type="button" className="qd-btn primary" disabled={busy || !!runtimeState?.controlPending} onClick={()=>void resume()}>
          <Icon name="play" size={14}/>{busy || runtimeState?.controlPending === 'resume' ? '正在恢复…' : '继续执行'}
        </button>
      : <p className="qi-muted">{paused.reason}</p>}</div>}
    {resend && <div className="qi-detail-actions">
      {!session&&<TaskAgentPicker available={available} defaultId={defaultId} label="选择执行 Agent"
        value={choice} change={selectAgent} busy={busy}/>}
      <button type="button" className="qd-btn primary" disabled={busy||(!session&&!available.has(recipient))}
        onClick={()=>void retry()}>{busy?'正在发送…':session?'重试发送':'发送任务'}</button>
      {!session&&!itemId&&<TaskParallelEntry snapshot={row.snapshot} task={row.task} preferred={recipient} disabled={busy} onStarted={onShowTask}/>}
    </div>}
    {reviewOutside && attention && <div className="qi-detail-actions"><button className="qi-link" type="button" onClick={()=>onAttention(attention.id)}>{attention.action}<Icon name="arrow-right" size={13}/></button></div>}
    {feedback && <p role="status">{feedback}</p>}
    {current && <>
      <div className="qi-result-head">
        {!renderHeading && <h2>成果{displayVersion && <small>{displayVersion}</small>}</h2>}
        {latest?.artifactId && <button type="button" className="qi-link" onClick={()=>showVersion(latest.record.id)}>
          查看 {versionLabels.get(latest.artifactId)}
        </button>}
        {versions.length>1 && <label>成果记录 <select aria-label="选择成果记录" value={current.record.id} onChange={event=>showVersion(event.target.value)}>
        {versions.map(entry => <option key={entry.record.id} value={entry.record.id}>{[entry.artifactId && versionLabels.get(entry.artifactId), formatInboxTime(entry.record.at), inboxHeading(entry.record.title)].filter(Boolean).join(' · ')}</option>)}
        </select></label>}
      </div>
      {!renderHeading && resultTitle && resultTitle !== inboxTaskTitle(row) && <h3>{resultTitle}</h3>}
      <NoteDelivery key={current.record.id} compact reviewActionHost={reviewActionHost} headingTitle={resultTitle || inboxTaskTitle(row)} compactAction={row.handledBlocker ? recovery : undefined} project={row.snapshot} taskId={row.task.id} entry={current} onDraftChange={rememberReply} showReply={!closure && !blocked && !question && !permission && !resend && (!reviewOutside || retryOpinion)}/>
    </>}
    {!current && row.handledBlocker && recovery}
    {!current && version && <p className="qi-muted" role="status">这版成果已不可用。{versions.length>0 && <button type="button" className="qi-link" onClick={()=>setVersion(undefined)}>查看最新成果</button>}</p>}
    {!current && !version && !row.automaticReview && !row.problem && !row.partial && !paused &&
      <p className="qi-muted qi-result-placeholder">
        {!renderHeading && <><Icon name="box" size={18}/><strong>任务成果</strong></>}
        {row.group==='running'?'结果会显示在这里。':'暂未收到成果。'}
      </p>}
    {feedbackBranch && <ProjectSpaceTaskComposer key={feedbackBranch.key} branch={feedbackBranch}/>}
    {showHistory && <InboxTaskHistory row={row} onOpenNote={onOpenNote}/>}
    {actionFooter ? createPortal(decisions,actionFooter) : decisions}
  </section>;
}

export function InboxTaskHistory({row,onOpenNote}: Pick<DetailProps,"row"|"onOpenNote">) {
  return <footer className="qi-history">
      {!row.task.manualClosure && row.handledBlocker && <details className="qi-source"><summary>查看已处理的提醒</summary>
        <p>{row.handledBlocker.detail}</p>
        <button type="button" className="qi-link" onClick={()=>updateProductReminder(row.handledBlocker!.id,'restore')}>恢复提醒</button>
      </details>}
      {row.task.inputs?.some(input=>input.noteSource) ? <details className="qi-source"><summary>原始需求</summary>
        <NoteDispatchTrail task={row.task} results={[]} onOpenNote={onOpenNote} onResult={()=>{}}/>
      </details> : (row.task.originalTitle || row.task.title !== inboxTaskTitle(row)) && <details className="qi-source"><summary>原始需求</summary><NoteExcerpt text={row.task.originalTitle || row.task.title}/></details>}
    </footer>;
}
