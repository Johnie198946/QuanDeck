import {plainDeliveryIssue} from '../../data/publicResearch';
import { Icon } from "../ui/Icon";
import { ResultReviewEntry } from '../../../ui/workbench/ResultReviewEntry';
import { reviewDrafts } from '../../../ui/workbench/reviewDrafts';
import {useFormQuestion} from '../chat/useFormQuestion';
import {ReviewNotesContext,mergeMonitorFeedback,feedbackOverflow} from '../../../ui/workbench/monitorAnnotations';
import {MonitorFeedbackMeter} from '../../../ui/workbench/MonitorFeedbackMeter';
import {MonitorDecisionContext} from '../../../ui/workbench/monitorDecisionContext';
import { currentDeliverySlots } from "../../data/deliveryContract";
import { ReviewEvidenceDetails } from './ReviewEvidence';
import { AcceptedReflection, NewLesson } from "../projects/AcceptedReflection";
import { taskInputClipboardFiles } from '../../data/taskInput';
import { MAX_ATTACHMENT_BYTES, MAX_TASK_ATTACHMENTS } from '../../data/taskAttachments';
import { downloadOutputFile, saveOutputFile, removeOutputFile } from '../../data/outputFiles';
import type { OutputAttachment, Snapshot } from '../../data/types';
import { createPortal } from "react-dom";
import { useContext, useEffect, useId, useRef, useState, type ContextType } from "react";
import { automaticReceiptRepair, type ReceiptRepair } from '../../data/automaticReceiptRepair';
import { isApprovalReply, deliveryReview, deliveryReviewCommand, directAcceptanceBlocker, directAcceptanceCommand } from "../../data/deliveryReview";
import { useWorkdeck } from "../../state/WorkdeckContext";
import "./delivery-map.css";

export type ReviewView = NonNullable<ReturnType<typeof deliveryReview>>;

function ReviewNotice({view, repair}: {view: ReviewView; repair?: ReceiptRepair}) {
  if (repair && repair.state !== 'needs_help') return <p role="status">正在补交：{plainDeliveryIssue(repair.reason)}</p>;
  return <p className="qd-receipt-acceptance">{plainDeliveryIssue(view.reason)}</p>;
}

function artifactReviews(snapshot: Snapshot, view: ReviewView) {
  const ledger=snapshot.collaboration!;
  const ids=new Set(ledger.submissions.filter(s=>s.key===view.task.key && s.artifactId===view.artifact.id).map(s=>s.id));
  return ledger.reviews.filter(review=>review.key===view.task.key && ids.has(review.submissionId));
}

export function DeliveryReview({ artifactId, newLessonOnly, snapshot }: { artifactId?: string; newLessonOnly?: boolean; snapshot?:Snapshot }) {
  const { snap:activeSnapshot } = useWorkdeck();
  const snap=snapshot ?? activeSnapshot;
  const view = deliveryReview(snap, artifactId);
  const [fileError,setFileError] = useState('');
  if (!view) return null;
  const pastReviews = artifactReviews(snap, view).filter(review=>review.attachments?.length);
  const evidence = pastReviews.length > 0 && <div>{pastReviews.map(review => <details key={review.id}><summary>验收截图 · {review.attachments!.length} 张</summary>{review.attachments!.map(file => <button key={file.id} className="qd-link" type="button" onClick={() => void downloadOutputFile(snap.project.id,file).catch(error => setFileError(error.message))}>{file.name} · 下载</button>)}</details>)}{fileError && <p role="alert">{fileError}</p>}</div>;
  if (snap.tasks[view.task.taskId]?.manualClosure) return evidence || null;
  if (view.accepted) return <>{evidence}{ view.fresh && view.current && !view.task.archived && !view.task.requiresRevalidation ? (newLessonOnly ? <NewLesson key={view.artifact.id} artifactId={view.artifact.id}/> : <AcceptedReflection key={view.artifact.id} artifactId={view.artifact.id}/>) : null}</>;
  return <>{evidence}{view.reviewable
    ? <ResultReviewEntry snapshot={snap} taskId={view.task.taskId} itemId={view.task.workItemId} artifactId={view.artifact.id}>去验收</ResultReviewEntry>
    : <ReviewNotice view={view} repair={automaticReceiptRepair(snap, view.artifact.id)}/>}</>;
}

// The compact task reader delegates the decision to the drawer. Reading
// evidence here must not add another submission button or pre-check a row.
export function ReceiptReviewDetails({snapshot,artifactId,taskPanel,headingTitle,sharedDocument}:{
  snapshot:Snapshot;artifactId?:string;taskPanel:boolean;headingTitle?:string;sharedDocument?:boolean;
}){
  const view = deliveryReview(snapshot, artifactId);
  if (!view) return null;
  const ledger=snapshot.collaboration!;
  const accepted=artifactReviews(snapshot,view).reverse().find(review=>review.verdict==='accepted');
  const submission=accepted
    ? ledger.submissions.find(row=>row.id===accepted.submissionId && row.key===view.task.key && row.artifactId===view.artifact.id)
    : view.submission?.artifactId===view.artifact.id ? view.submission : undefined;
  const spec=submission && ledger.specs.find(row=>row.key===view.task.key && row.revision===submission.specRevision);
  if(!spec||!accepted&&(!view.reviewable||snapshot.tasks[view.task.taskId]?.manualClosure||
    !(view.artifact.criterionReviewHash||view.artifact.criterionEvidence?.length||view.artifact.criterionVisualReview)))return null;
  return <ReviewEvidenceDetails key={view.artifact.id} artifact={view.artifact} snapshot={snapshot} criteria={spec.criteria}
    history={!!accepted} taskPanel={taskPanel} headingTitle={headingTitle} sharedDocument={sharedDocument}/>;
}

export function ReceiptAcceptance({ snapshot, artifactId, actionHost, headingTitle, sharedDocument }: { snapshot: Snapshot; artifactId?: string; actionHost?: HTMLElement | null; headingTitle?: string; sharedDocument?: boolean }) {
  const view = deliveryReview(snapshot, artifactId);
  if (!view) return null;
  if (!view.reviewable || snapshot.tasks[view.task.taskId]?.manualClosure) return <ReceiptReviewDetails key={artifactId}
    snapshot={snapshot} artifactId={artifactId} taskPanel={actionHost!==undefined} headingTitle={headingTitle} sharedDocument={sharedDocument}/>;
  const button=<ResultReviewEntry snapshot={snapshot} taskId={view.task.taskId} itemId={view.task.workItemId}
      artifactId={view.artifact.id}>去验收</ResultReviewEntry>;
  return actionHost ? createPortal(button,actionHost) : button;
}

// The reading window owns the exact artifact and its version history. Only it
// can mount a decision form. Keep the repository's checks on every submit.
export function MonitorReviewForm({snapshot,view,repair}: {snapshot: Snapshot; view: ReviewView; repair?: ReceiptRepair}) {
  const monitor=useContext(MonitorDecisionContext);
  if (!monitor || snapshot.tasks[view.task.taskId]?.manualClosure || view.accepted) return null;
  if (!view.reviewable || !view.spec) {
    if ((!repair || repair.state==='needs_help') && artifactReviews(snapshot,view).length) return null;
    return <ReviewNotice view={view} repair={repair}/>;
  }
  const contracts=currentDeliverySlots(snapshot,view.task.key).map(slot=>[slot.id,slot.contract?.revision]);
  return <ReviewForm key={JSON.stringify([snapshot.project.id,view.artifact.id,view.submission?.id,view.task.specRevision,contracts])}
    snap={snapshot} view={view} monitor={monitor}/>;
}

function ReviewForm({snap, view, monitor}: {snap: Snapshot; view: ReviewView; monitor: NonNullable<ContextType<typeof MonitorDecisionContext>>}) {
  const { api, toast, refreshProjects } = useWorkdeck();
  const { artifact, task, spec } = view;
  const artifactId=artifact.id;
  const draftKey='quandeck.preview.review-reply.'+JSON.stringify([snap.project.id,artifactId,artifact.hash]);
  const question=useFormQuestion(draftKey);
  const [answer,setAnswer]=useState('');
  const monitorNotes=useContext(ReviewNotesContext);
  const reasonId = useId();
  const [note,setNote]=useState(()=>{try{return draftKey?reviewDrafts.getItem(draftKey)??'':'';}catch{return '';}});
  useEffect(()=>{if(!draftKey)return;try{if(note)reviewDrafts.setItem(draftKey,note);else reviewDrafts.removeItem(draftKey);}catch{/* The editable draft remains in memory. */}},[draftKey,note]);
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const saved = useRef(new Map<File, OutputAttachment>());
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [message, setMessage] = useState('');
  const [evidenceFailure, setEvidenceFailure] = useState('');
  const [submitted, setSubmitted] = useState<'accepted' | 'needs_changes'>();
  const remaining = view.submission?.unresolved ?? [];
  const acceptLabel = remaining.length ? '按现状验收' : '验收通过';
  const approveReply = isApprovalReply(note) && !screenshots.length && !monitorNotes;
  const blocker = plainDeliveryIssue(directAcceptanceBlocker(snap, artifactId, true) || evidenceFailure);

  async function submit(verdict: 'accepted' | 'needs_changes', reviewNote = note) {
    if (pending.current || submitted) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      setAnswer('');
      const response=!monitor.agentComposer&&verdict==='needs_changes'&&!monitorNotes&&
        !screenshots.length&&reviewNote===note&&question.ask(reviewNote,{projectId:snap.project.id,
          taskId:task.taskId,itemId:task.workItemId});
      if(response){
        const result=await response;
        setNote(current=>current===reviewNote?'':current);
        setAnswer(result.text);
        return;
      }
      question.clear();
      reviewNote=mergeMonitorFeedback(reviewNote,monitorNotes);
      const limit=feedbackOverflow(reviewNote);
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
      monitor.onSubmitted();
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

  if (submitted) return null;
  const reason = blocker && (blocker.length > 160
    ? <details className="qi-review-blocker" id={reasonId}><summary>查看验收前要解决的问题</summary><p>{blocker}</p></details>
    : <p className="qi-review-blocker" role="status" id={reasonId}><strong>暂时无法验收</strong>　{blocker}</p>);
  const decisionWire=mergeMonitorFeedback(note,monitorNotes);
  const decisionLimit=feedbackOverflow(decisionWire);
  const action = <button type="button" className="qmr-approve-icon" aria-label={acceptLabel}
    aria-describedby={blocker ? reasonId : undefined} title={blocker || acceptLabel} data-activity-control="action.accept" disabled={!!blocker || busy || monitor.sending || !!decisionLimit}
    onClick={()=>void submit('accepted')}><Icon name="check" size={16}/><span>{busy?'提交中…':acceptLabel}</span></button>;
  const feedbackFields=<>
        <label className="qd-delivery-review-note">
          <textarea aria-label="回复成果" maxLength={5000} rows={1} value={note} onChange={event => setNote(event.target.value)}
            onKeyDown={event=>{
              if(event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode!==229) {
                event.preventDefault(); if(!event.repeat&&!decisionLimit&&(note.trim()||monitorNotes||screenshots.length))void submit(approveReply?'accepted':'needs_changes');
              }
            }}
            placeholder="希望这一版怎么改？可粘贴截图。" onPaste={event => {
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
    {decisionLimit&&<MonitorFeedbackMeter text={decisionWire}/>}
  </>;
  return <>
    {monitor.acceptanceHost && createPortal(action,monitor.acceptanceHost)}
    {monitor.infoHost && createPortal(<>
      {!!remaining.length && <details className="qi-review-remaining"><summary>待完善事项 · {remaining.length}</summary>
        <ul>{remaining.map((item,i)=><li key={i}>{plainDeliveryIssue(item)}</li>)}</ul></details>}
      {reason}
    </>,monitor.infoHost)}
    {!monitor.agentComposer && <div className="qmr-reply-composer" data-slot="prompt-box" title={monitor.hint}>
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
    {(message||answer) && <p className={message?'qd-review-error':'qi-review-status'} role={message?'alert':'status'}>{message||answer}</p>}
  </>;
}
