import {InlineAnswers,useWorkspaceAssistant} from '../chat/WorkspaceAssistant';
import {plainDeliveryIssue, publicResearchStatus} from '../../data/publicResearch';
import { Icon } from "../ui/Icon";
import { ResultReviewEntry } from '../../../ui/workbench/ResultReviewEntry';
import { reviewDrafts } from '../../../ui/workbench/reviewDrafts';
import {useContext} from 'react';
import {ReviewNotesContext,mergeMonitorFeedback,feedbackOverflow} from '../../../ui/workbench/monitorAnnotations';
import {useEffect} from 'react';
import {MonitorFeedbackMeter} from '../../../ui/workbench/MonitorFeedbackMeter';
import {MonitorDecisionContext} from '../../../ui/workbench/monitorDecisionContext';
import { currentDeliverySlots, receiptForSlot } from "../../data/deliveryContract";
import { ReviewEvidence } from './ReviewEvidence';
import { AcceptedReflection, NewLesson } from "../projects/AcceptedReflection";
import { taskInputClipboardFiles } from '../../data/taskInput';
import { MAX_ATTACHMENT_BYTES, MAX_TASK_ATTACHMENTS } from '../../data/taskAttachments';
import { downloadOutputFile, saveOutputFile, removeOutputFile } from '../../data/outputFiles';
import type { OutputAttachment, Snapshot } from '../../data/types';
import { createPortal } from "react-dom";
import { useId, useRef, useState } from "react";
import { assessCriterionEvidence } from '../../data/evidencePreflight';
import { resultReplyTarget } from '../../data/resultReply';
import { taskResultEntries } from '../../data/resultPresentation';
import { automaticReceiptRepair } from '../../data/automaticReceiptRepair';
import { isApprovalReply, deliveryReview, deliveryReviewCommand, directAcceptanceBlocker, directAcceptanceCommand } from "../../data/deliveryReview";
import { useWorkdeck } from "../../state/WorkdeckContext";
import "./delivery-map.css";
import { reviewChecklist } from "../outputs/reviewChecklist";

export function DeliveryReview({ artifactId, newLessonOnly, snapshot }: { artifactId?: string; newLessonOnly?: boolean; snapshot?:Snapshot }) {
  const { snap:activeSnapshot } = useWorkdeck();
  const snap=snapshot ?? activeSnapshot;
  const monitor = useContext(MonitorDecisionContext);
  const view = deliveryReview(snap, artifactId);
  const [fileError,setFileError] = useState('');
  if (!view) return null;
  const pastReviews = snap.collaboration!.reviews.filter(review => review.attachments?.length && snap.collaboration!.submissions.some(s => s.id === review.submissionId && s.artifactId === artifactId));
  const evidence = pastReviews.length > 0 && <div>{pastReviews.map(review => <details key={review.id}><summary>验收截图 · {review.attachments!.length} 张</summary>{review.attachments!.map(file => <button key={file.id} className="qd-link" type="button" onClick={() => void downloadOutputFile(snap.project.id,file).catch(error => setFileError(error.message))}>{file.name} · 下载</button>)}</details>)}{fileError && <p role="alert">{fileError}</p>}</div>;
  if (monitor && (snap.tasks[view.task.taskId]?.manualClosure || view.accepted)) return null;
  if (snap.tasks[view.task.taskId]?.manualClosure) return evidence || null;
  if (view.accepted) return <>{evidence}{ view.fresh && view.current && !view.task.archived && !view.task.requiresRevalidation ? (newLessonOnly ? <NewLesson key={view.artifact.id} artifactId={view.artifact.id}/> : <AcceptedReflection key={view.artifact.id} artifactId={view.artifact.id}/>) : null}</>;
  if (!monitor && document.documentElement.dataset.workbench==='desktop' && view.reviewable) {
    return <>{evidence}<ResultReviewEntry snapshot={snap} taskId={view.task.taskId}
      itemId={view.task.workItemId} artifactId={view.artifact.id}>去验收</ResultReviewEntry></>;
  }
  return (
    <>{monitor?(monitor.infoHost&&createPortal(evidence,monitor.infoHost)):evidence}<ReviewForm
      key={`${snap.project.id}:${artifactId}:${view.submission?.id}:${view.task.specRevision}:${currentDeliverySlots(
        snap,
        view.task.key,
      )
        .map((slot) => `${slot.id}:${slot.contract?.revision}`)
        .join(",")}`}
      artifactId={artifactId!} receiptSnapshot={snapshot}
    /></>
  );
}

export function ReceiptAcceptance({ snapshot, artifactId, actionHost, headingTitle, sharedDocument, confirmResult }: { snapshot: Snapshot; artifactId?: string; actionHost?: HTMLElement | null; headingTitle?: string; sharedDocument?: boolean; confirmResult?: boolean }) {
  const view = deliveryReview(snapshot, artifactId);
  const [historyOpen,setHistoryOpen] = useState(false);
  if (!view) return null;
  if (!view.reviewable || snapshot.tasks[view.task.taskId]?.manualClosure) {
    const ledger=snapshot.collaboration!;
    const submission=ledger.submissions.find(row=>row.key===view.task.key && row.artifactId===view.artifact.id);
    const accepted=submission && ledger.reviews.some(row=>row.key===view.task.key && row.submissionId===submission.id && row.verdict==='accepted');
    const spec=accepted && ledger.specs.find(row=>row.key===view.task.key && row.revision===submission.specRevision);
    if (!spec) return null;
    return <details className="qd-review-options" onToggle={event=>{if(event.target===event.currentTarget)setHistoryOpen(event.currentTarget.open);}}>
      <summary>验收记录</summary>
      {historyOpen && <ReviewEvidence artifact={view.artifact} snapshot={snapshot} assessment={assessCriterionEvidence(snapshot, view.artifact)}
        rows={spec.criteria.map((text,index)=>({text,taskIndexes:[index],itemIndexes:[]}))} taskPanel={actionHost!==undefined} headingTitle={headingTitle} sharedDocument={sharedDocument}/>}
    </details>;
  }
  if (document.documentElement.dataset.workbench==='desktop') {
    const button=<ResultReviewEntry snapshot={snapshot} taskId={view.task.taskId} itemId={view.task.workItemId}
      artifactId={view.artifact.id}>去验收</ResultReviewEntry>;
    return actionHost ? createPortal(button,actionHost) : button;
  }
  const key = JSON.stringify([snapshot.project.id, view.artifact.id, view.submission?.id, view.task.specRevision,
    currentDeliverySlots(snapshot, view.task.key).map(slot => [slot.id, slot.contract?.revision])]);
  return <ReviewForm key={key} artifactId={view.artifact.id} receiptSnapshot={snapshot} confirmResult={confirmResult} actionHost={actionHost} headingTitle={headingTitle} sharedDocument={sharedDocument}/>;
}

function ReviewForm({ artifactId, receiptSnapshot, actionHost, headingTitle, sharedDocument, confirmResult }: { artifactId: string; receiptSnapshot?: Snapshot; actionHost?: HTMLElement | null; headingTitle?: string; sharedDocument?: boolean; confirmResult?: boolean }) {
  const { snap: activeSnapshot, api, toast, refreshProjects } = useWorkdeck();
  const snap = receiptSnapshot ?? activeSnapshot;
  const view = deliveryReview(snap, artifactId);
  const monitor=useContext(MonitorDecisionContext);

  const [reviewOpened,setReviewOpened]=useState(false);
  const draftKey=monitor?'quandeck.preview.review-reply.'+JSON.stringify([snap.project.id,artifactId,view?.artifact.hash]):'';
  const monitorNotes=useContext(ReviewNotesContext);
  const reasonId = useId();
  const taskPanel = actionHost !== undefined;
  const [open, setOpen] = useState(false);
  const [note,setNote]=useState(()=>{try{return draftKey?reviewDrafts.getItem(draftKey)??'':'';}catch{return '';}});
  useEffect(()=>{if(!draftKey)return;try{if(note)reviewDrafts.setItem(draftKey,note);else reviewDrafts.removeItem(draftKey);}catch{/* The editable draft remains in memory. */}},[draftKey,note]);
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const saved = useRef(new Map<File, OutputAttachment>());
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [message, setMessage] = useState('');
  const [evidenceFailure, setEvidenceFailure] = useState('');
  const [submitted, setSubmitted] = useState<'accepted' | 'needs_changes'>();
  const revision = useRef<{text:string;id:string} | null>(null);
  const field=useRef<HTMLTextAreaElement>(null);
  const run=view?.artifact.runId&&snap.collaboration?.runs[view.artifact.runId];
  const assistant=useWorkspaceAssistant({id:'review:'+draftKey+':'+artifactId,area:'task',field,
    origin:{projectId:snap.project.id,taskId:view?.task.taskId,itemId:view?.task.workItemId,
      agentConnectionId:run&&run.sessionId?snap.sessions[run.sessionId]?.runtime?.connection?.connectionId:undefined}});
  if (!view) return null;
  const repair = automaticReceiptRepair(snap, artifactId);
  if (repair && !view.reviewable && repair.state !== 'needs_help') return <p role="status">正在补交：{plainDeliveryIssue(repair.reason)}</p>;
  if (monitor && !view.reviewable && snap.collaboration?.reviews.some(review=>review.key===view.task.key &&
      snap.collaboration?.submissions.some(sub=>sub.id===review.submissionId && sub.artifactId===artifactId))) return null;
  if (!view.reviewable || !view.spec) return <p className="qd-receipt-acceptance">{plainDeliveryIssue(view.reason)}</p>;
  const { artifact, task, spec } = view;
  const remaining = view.submission?.unresolved ?? [];
  const acceptLabel = remaining.length ? '按现状验收' : '验收通过';
  const approveReply = isApprovalReply(note) && !screenshots.length && !monitorNotes;
  const blocker = plainDeliveryIssue(directAcceptanceBlocker(snap, artifactId, true) || evidenceFailure);
  const managed = !!(artifact.runId && snap.collaboration?.runs[artifact.runId]?.sessionId);
  const entry = managed && taskResultEntries(snap, task.taskId, task.workItemId ?? null).find(item => item.artifactId === artifactId);
  const agent = entry ? resultReplyTarget(snap, task.taskId, entry) : undefined;

  async function submit(verdict: 'accepted' | 'needs_changes', reviewNote = note) {
    if (pending.current || submitted || assistant.busy) return;
    if(monitor&&!monitor.agentComposer&&verdict==='needs_changes'&&!monitorNotes&&!screenshots.length&&assistant.ask(reviewNote,headingTitle)){
      setNote('');setMessage('');return;
    }
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      reviewNote=mergeMonitorFeedback(reviewNote,monitorNotes);
      const limit=monitor&&feedbackOverflow(reviewNote);
      if(limit)throw Error(limit);
      const files = await saveScreenshots();
      const command = verdict === 'accepted' ? directAcceptanceCommand(snap, artifactId, reviewNote, files, true)
        : deliveryReviewCommand(snap, artifactId, verdict, spec!.criteria.map(() => false), reviewNote, files);
      const result = await api.collaborate(command);
      if (!result.ok) {
        if (verdict === 'accepted' && result.code === 'EVIDENCE_REQUIRED') {
          void refreshProjects().catch(() => {});
          setEvidenceFailure(result.message || '本版交付的证据未能通过校验。');
          return;
        }
        void refreshProjects().catch(() => {});
        throw new Error(result.message || '未能保存验收结果，请重试。');
      }
      saved.current.clear();
      if(draftKey){try{reviewDrafts.removeItem(draftKey);}catch{/* Review already committed. */}}
      monitor?.onSubmitted();
      setSubmitted(verdict);
      toast(verdict === 'accepted' ? '已验收通过' : '成果已退回修改');
      void refreshProjects().catch(() => {});
    } catch (error) {
      const detail = plainDeliveryIssue(error instanceof Error ? error.message : String(error));
      setMessage(detail);
      toast(detail, 'error');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function saveScreenshots() {
    for (const file of screenshots) {
      if (saved.current.has(file)) continue;
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const attachment = await saveOutputFile(snap.project.id, file);
      saved.current.set(file, { ...attachment, sha256: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') });
    }
    return screenshots.map(file => saved.current.get(file)!);
  }

  async function askForEvidence(text: string) {
    if (pending.current || submitted) return;
    if (!managed) { await submit('needs_changes', text); return; }
    if (!agent?.target) {
      setMessage(agent?.reason || '当前交付找不到原执行会话。');
      return;
    }
    text=mergeMonitorFeedback(text,monitorNotes);
    const limit=monitor&&feedbackOverflow(text);
    if(limit){setMessage(limit);return;}
    const request = revision.current?.text === text ? revision.current : {text, id:crypto.randomUUID()};
    revision.current = request;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const reply = await api.replyToResult({target:agent.target, text:request.text, messageId:request.id});
      if (!reply.ok) throw new Error(reply.message || '原会话尚未确认接收。');
      if(draftKey){try{reviewDrafts.removeItem(draftKey);}catch{/* Original session already acknowledged. */}}
      monitor?.onSubmitted();
      setSubmitted('needs_changes');
      toast('补交要求已送达原会话');
      void refreshProjects().catch(() => {});
    } catch (error) {
      const detail = plainDeliveryIssue(error instanceof Error ? error.message : '发送失败，请重试。');
      setMessage(detail);
      toast(detail, 'error');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (submitted) return receiptSnapshot ? null : <p className="qd-receipt-acceptance" role="status">{submitted === 'accepted' ? '已验收通过' : '已退回修改'}</p>;
  const reason = blocker && (blocker.length > 160
    ? <details className="qi-review-blocker" id={reasonId}><summary>查看验收前要解决的问题</summary><p>{blocker}</p></details>
    : <p className="qi-review-blocker" role="status" id={reasonId}><strong>暂时无法验收</strong>　{blocker}</p>);
  const cannotRequest = managed && !agent?.target;
  const sendReason = agent?.reason || '当前交付找不到原执行会话。';
  const decisionWire=mergeMonitorFeedback(note,monitorNotes);
  const decisionLimit=monitor&&feedbackOverflow(decisionWire);
  const action = monitor ? <button type="button" className="qmr-approve-icon" aria-label={acceptLabel}
    title={blocker || acceptLabel} data-activity-control="action.accept" disabled={!!blocker || busy || monitor.sending || !!decisionLimit}
    onClick={()=>void submit('accepted')}><Icon name="check" size={18}/></button> : blocker
    ? <button type="button" className="qd-btn primary" disabled={busy || cannotRequest} aria-describedby={reasonId}
        title={cannotRequest ? sendReason : undefined}
        onClick={() => void askForEvidence('请补齐本版交付后重新提交。' + blocker)}>
        {busy ? '正在提交…' : managed ? '让 Agent 补齐' : '退回补齐'}</button>
    : <button type="button" className="qd-btn primary qmr-accept-label" data-activity-control="action.accept" disabled={busy} onClick={() => void submit('accepted')}>
        {busy ? '正在提交…' : acceptLabel}</button>;
  const feedbackFields=<>
    <InlineAnswers assistant={assistant}/>
<label className="qd-delivery-review-note">
          {!monitor && <span>验收说明（选填）</span>}
          <textarea ref={field} aria-label={monitor?'回复成果':undefined} maxLength={5000} rows={monitor ? 1 : 2} value={note} onChange={event => setNote(event.target.value)}
            onKeyDown={event=>{
              if(monitor && !monitor.agentComposer && event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode!==229) {
                event.preventDefault(); if(!event.repeat&&!decisionLimit&&(note.trim()||monitorNotes||screenshots.length))void submit(approveReply?'accepted':'needs_changes');
              }
            }}
            placeholder={monitor && !monitor.agentComposer?'希望这一版怎么改？可粘贴截图。':'可粘贴截图'} onPaste={event => {
              const files = taskInputClipboardFiles(event.clipboardData);
              if (!files.length) return;
              event.preventDefault();
              if (pending.current) return;
              if (screenshots.length + files.length > MAX_TASK_ATTACHMENTS || files.some(file => !['image/png','image/jpeg','image/gif','image/webp'].includes(file.type) || file.size > MAX_ATTACHMENT_BYTES)) {
                setMessage('可粘贴 PNG、JPEG、GIF 或 WebP 截图，每张最多 25 MB，最多 20 张。'); return;
              }
              const pasted = event.clipboardData.getData('text/plain');
              const { selectionStart, selectionEnd } = event.currentTarget;
              if (pasted) setNote(value => value.slice(0, selectionStart) + pasted + value.slice(selectionEnd));
              setScreenshots(current => [...current, ...files]);
              setMessage('');
            }}/>
        </label>
        {!!screenshots.length && <ul aria-label="待提交验收截图">{screenshots.map((file,i) => <li key={i}>{file.name} <button type="button" className="qd-link" onClick={() => {
          const stored = saved.current.get(file);
          if (stored) { void removeOutputFile(snap.project.id,stored.id).catch(() => {}); saved.current.delete(file); }
          setScreenshots(current => current.filter((_,n) => n !== i));
        }}>移除</button></li>)}</ul>}
    {monitor&&decisionLimit&&<MonitorFeedbackMeter text={decisionWire}/>}
</>;
  if (monitor) return <>
    {monitor.acceptanceHost && createPortal(action,monitor.acceptanceHost)}
    {monitor.infoHost && createPortal(<>
      {!!remaining.length && <details className="qi-review-remaining"><summary>待完善事项 · {remaining.length}</summary>
        <ul>{remaining.map((item,i)=><li key={i}>{plainDeliveryIssue(item)}</li>)}</ul></details>}
      {reason}
    </>,monitor.infoHost)}
    {!monitor.agentComposer && <div className="qmr-reply-composer" title={monitor.hint}>
      {feedbackFields}
      <div className="qmr-submit-reply">
        <label className="qmr-add-image" title="添加截图"><Icon name="plus" size={18}/>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple aria-label="添加截图" disabled={busy}
            onChange={event=>{
              const selected=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';
              if (selected.some(file=>!['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)||file.size>MAX_ATTACHMENT_BYTES) || screenshots.length+selected.length>MAX_TASK_ATTACHMENTS){
                setMessage('可添加 PNG、JPEG、GIF 或 WebP 截图，每张最多 25 MB，最多 20 张。');return;
              }
              setScreenshots(current=>[...current,...selected]);setMessage('');
            }}/></label>
        <button type="button" className="qmr-send-icon" title="发送" aria-label={approveReply?acceptLabel:'发送修改意见'}
          disabled={busy || !!decisionLimit || !(note.trim()||monitorNotes||screenshots.length)} data-activity-control="action.revision"
          onClick={()=>void submit(approveReply?'accepted':'needs_changes')}><Icon name="send" size={16}/></button>
      </div>
    </div>}
    {message && <p className="qd-review-error" role="alert">{message}</p>}
  </>;
  const inventory = currentDeliverySlots(snap, task.key).filter(slot => slot.contract);
  const items = inventory.filter(slot => slot.contract!.required || receiptForSlot(artifact, slot));
  const checklist = reviewChecklist(spec.criteria, inventory.map(slot => ({
    id:slot.id, criteria:slot.contract!.criteria, canShare:slot.contract!.required || !!receiptForSlot(artifact, slot),
  })));
  const assessment = open ? assessCriterionEvidence(snap, artifact) : undefined;
  const taskRows = assessment?.applicable ? spec.criteria.map((text,index) => ({text,taskIndexes:[index],itemIndexes:[]})) : checklist.taskRows;
  const actions = confirmResult ? <>
    <button type="button" className="qd-btn primary" disabled={busy}
      onClick={()=>{setReviewOpened(true);if(!blocker)void submit('accepted');}}>
      {busy?'正在确认…':'确认结果'}
    </button>
    {reviewOpened && blocker && <p className="qi-review-blocker" role="status">暂不能标为验收通过。{blocker}</p>}
  </> : <>{reason}{blocker && cannotRequest && <small className="qi-review-status">{sendReason}</small>}{action}</>;
  return <section className={'qd-delivery-review' + (receiptSnapshot ? ' qd-receipt-acceptance' : '') + (taskPanel ? ' qi-inline-review' : '')} aria-label="成果验收">
    {remaining.length > 0 && <details className="qi-review-remaining" open>
      <summary>这版还缺什么 · {remaining.length}</summary>
      <ul>{remaining.map((item,i)=><li key={i}>{plainDeliveryIssue(item)}</li>)}</ul>
      {publicResearchStatus(snap,view.submission) && <p>{publicResearchStatus(snap,view.submission)}</p>}
    </details>}
    {taskPanel ? actionHost && createPortal(actions, actionHost) : <div className="qd-direct-review-actions">{actions}</div>}
    {message && <p className="qd-review-error" role="alert">{message}</p>}
    {!monitor && <details className="qd-review-options" onToggle={event => {if (event.target === event.currentTarget) setOpen(event.currentTarget.open);}}>
      <summary>验收详情</summary>
      {open && assessment && <fieldset className="qd-delivery-review-form" disabled={busy}>
        <ReviewEvidence sharedDocument={sharedDocument} taskPanel={taskPanel} headingTitle={headingTitle}
          rows={taskRows} snapshot={snap} artifact={artifact} assessment={assessment}
          requestLabel={managed ? '让 Agent 补证' : '退回补证'} onRequest={text => void askForEvidence(text)}/>
        {items.map(slot => {
          const receipt = receiptForSlot(artifact, slot);
          const rows = checklist.itemRows[slot.id].filter(row => !assessment.applicable || !row.taskIndexes.length);
          return <section className="qd-delivery-item-review" key={slot.id}>
            <h4>{slot.title}<small>{slot.contract!.format.toUpperCase()}</small></h4>
            {!receipt && <p>待交付</p>}
            {receipt?.fileName && <p>{receipt.fileName}</p>}
            {receipt?.textBody && <p>{receipt.textBody}</p>}
            {rows.length > 0 && <ul>{rows.map((row,i) => <li key={i}>{row.text}</li>)}</ul>}
          </section>;
        })}
        {feedbackFields}
        {!receiptSnapshot && <button type="button" className="qd-btn" disabled={!!decisionLimit || (!note.trim() && !monitorNotes && !screenshots.length)} onClick={() => void submit('needs_changes')}>要求修改</button>}
      </fieldset>}
    </details>}
  </section>;
}
