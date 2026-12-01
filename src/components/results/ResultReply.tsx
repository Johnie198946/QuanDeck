import { reviewDrafts } from '../../../ui/workbench/reviewDrafts';
import {useOfflineReportDraft} from '../../../ui/workbench/reportDraftMode';
import {useContext} from 'react';
import {MonitorDecisionContext} from '../../../ui/workbench/monitorDecisionContext';
import {MonitorFeedbackMeter} from '../../../ui/workbench/MonitorFeedbackMeter';
import {mergeMonitorFeedback,feedbackOverflow} from '../../../ui/workbench/monitorAnnotations';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { PresentedResult } from '../../data/resultPresentation';
import { rejectedResultReply, resultReplyTarget, type ResultReplyTarget } from '../../data/resultReply';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import './result-reply.css';

interface Props { snapshot: Snapshot; taskId: string; entry: PresentedResult; compact?: boolean; quietReceipt?: boolean; onDraftChange?: (text:string)=>void }
interface Draft { wireText?: string; text: string; messageId: string; target?: ResultReplyTarget }

function readDraft(key: string): Draft {
  try {
    const saved = JSON.parse(reviewDrafts.getItem(key) || 'null');
    if (saved && typeof saved.text === 'string' && typeof saved.messageId === 'string') return saved;
  } catch { /* Private browsing can disable storage. */ }
  return { text: '', messageId: '' };
}

function storeDraft(key: string, draft: Draft) {
  try {
    if (draft.text) reviewDrafts.setItem(key, JSON.stringify(draft));
    else reviewDrafts.removeItem(key);
  } catch { /* The in-memory draft still works. */ }
}

function savedReview(snapshot: Snapshot, entry: PresentedResult) {
  const ledger = snapshot.collaboration;
  const submission = entry.artifactId ? ledger?.submissions.find(item => item.artifactId === entry.artifactId) : undefined;
  return submission && [...(ledger?.reviews ?? [])].reverse().find(review =>
    review.submissionId === submission.id && review.reviewer === '用户回复成果' && review.verdict === 'needs_changes' && review.note
  );
}

export function lastResultReply(snapshot: Snapshot, entry: PresentedResult) {
  const review = savedReview(snapshot, entry);
  if (!review) return '';
  const submission = snapshot.collaboration?.submissions.find(item => item.id === review.submissionId);
  // Older clients attributed the preset supplement button to the user.
  const unresolved = submission?.unresolved?.join('；');
  if (unresolved && review.note === '请补齐本版交付后重新提交。' + unresolved) return '';
  return review.note;
}

export function ResultReply(props: Props) {
  const { snapshot, taskId, entry } = props;
  const key = 'quandeck.result-reply.' + JSON.stringify([snapshot.project.id, taskId, entry.artifactId ?? entry.record.id, entry.record.at, entry.sessionId]);
  if (snapshot.tasks[taskId]?.manualClosure) return null;
  return <ReplyForm key={key} {...props} draftKey={key} />;
}

function ReplyForm({ snapshot, taskId, entry, draftKey, compact, quietReceipt, onDraftChange }: Props & { draftKey: string }) {
  const { api, refreshProjects, toast } = useWorkdeck();
  const monitor=useContext(MonitorDecisionContext);
  const offlineDraft=useOfflineReportDraft();
  const inputId = useId();
  const [edited, setDraft] = useState<Draft | null>(() => {
    const saved = readDraft(draftKey);
    return saved.text ? saved : null;
  });
  const [composerOpen, setComposerOpen] = useState<boolean | null>(null);
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const { target, reason } = resultReplyTarget(snapshot, taskId, entry);
  const recovered = rejectedResultReply(snapshot, target);
  const draft:Draft = edited ?? recovered ?? {text:'',messageId:''};
  useEffect(()=>{
    onDraftChange?.(draft.text);
    return ()=>onDraftChange?.('');
  },[draft.text,onDraftChange]);

  const review = savedReview(snapshot, entry);
  const session = entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
  const revision = session?.runtime?.resultRevision;
  const received = !!(review && session?.dispatchPhase === 'acknowledged' && revision?.sourceSessionId === session.id &&
    session.runtime?.resumeFromRunId && revision.reviewId === review.id);
  const priorNote = compact ? '' : lastResultReply(snapshot, entry);
  const priorComment = priorNote ? <div className="qd-result-reply-previous">
    <strong>我的修改意见</strong><p>{priorNote}</p>
  </div> : null;
  // A lost acknowledgement can change the visible result's status. Reuse only
  // the original version and message ID so the server can reconcile the send.
  const retryTarget = draft.messageId && draft.target?.projectId === snapshot.project.id &&
    draft.target.taskId === taskId && (entry.artifactId ? draft.target.artifactId === entry.artifactId :
      draft.target.sessionId === entry.sessionId && !draft.target.artifactId) ? draft.target : undefined;
  const recipient = retryTarget ?? target;
  const agentId = recipient?.agentId ?? snapshot.sessions[entry.sessionId ?? '']?.agentId;
  const agent = snapshot.agents.find(value => value.id === agentId)?.name ?? agentId ?? 'Agent';
  const delivered = '修改意见已送达 ' + agent + ' 的原会话';
  const retrying = !!draft.messageId && (feedback?.error || draft.messageId === recovered?.messageId);
  const formRef = useRef<HTMLFormElement>(null);
  const notifySending=monitor?.setSending;
  useEffect(()=>{notifySending?.(sending);return ()=>notifySending?.(false);},[sending,notifySending]);
  const frozenWire=draft.messageId && (draft.wireText || draft.messageId===recovered?.messageId && draft.text);
  const wireText=frozenWire || mergeMonitorFeedback(draft.text.trim(),monitor?.marks??'').trim();
  const hasFeedback=!!wireText && (!monitor || !feedbackOverflow(wireText));

  function edit(text: string) {
    const value = { text, messageId: '' };
    setDraft(value);
    storeDraft(draftKey, value);
    setFeedback(null);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !recipient || !hasFeedback) return;
    busy.current = true;
    setSending(true);
    setFeedback(null);
    const pending = { ...draft, ...(monitor?{wireText}:{}), text:draft.text||wireText, target: recipient, messageId: draft.messageId || crypto.randomUUID() };
    setDraft(pending);
    storeDraft(draftKey, pending);
    try {
      const reply = await api.replyToResult({ target: recipient, text: monitor ? wireText : pending.text.trim(), messageId: pending.messageId });
      if (!reply.ok) throw new Error(reply.message || '发送失败，请重试。');
      // A second viewer may have edited its own draft while this request was in flight.
      if (readDraft(draftKey).messageId === pending.messageId) storeDraft(draftKey, { text: '', messageId: '' });
      monitor?.onSubmitted();
      setDraft({ text: '', messageId: '' });
      // An old client may have handed a previously sent opinion to another session.
      const acknowledgement = reply.sessionId && reply.sessionId !== recipient.sessionId
        ? '这条修改意见已送达此前的执行会话。' : delivered;
      setFeedback({ text: acknowledgement });
      if (!formRef.current) toast(acknowledgement);
      void refreshProjects().catch(() => {});
    } catch (error) {
      const detail = error instanceof Error ? error.message : '请重试。';
      const explanation = '未确认送达原会话。' + detail;
      setFeedback({ text: explanation, error: true });
      if (!formRef.current) toast(explanation, 'error');
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  if (!draft.text && (received || feedback && !feedback.error)) {
    if (quietReceipt) return null;
    return <>{priorComment}<p role="status" className="qd-result-sent"><Icon name="check-circle" size={15}/>{feedback && !feedback.error ? feedback.text : delivered}</p></>;
  }
  if (!target && !sending && !feedback && !draft.text) {
    if (compact) return null;
    return <>{priorComment}{reason && <p className="qd-result-reply-note">{reason}</p>}</>;
  }
  if(offlineDraft)return <section className="qr-offline-reply" aria-label="修改草稿">
      <label htmlFor={inputId}>修改草稿</label><textarea id={inputId} rows={2} maxLength={5000} value={draft.text} placeholder="希望哪里改一下？" onChange={event=>edit(event.target.value)}/>
      <small>连接原 Agent 后可发送修改意见。</small>{!!draft.text&&<small role="status">{readDraft(draftKey).text===draft.text?'草稿已保存在此设备':'草稿仅保留在当前窗口'}</small>}
    </section>;
  const form = <form ref={formRef} className="qd-result-reply" aria-label="回复成果" onSubmit={send}>
    {priorComment}
    <label htmlFor={inputId}><Icon name="reply" size={16} />{monitor?'回复这版，让 AI 修改':'回复 ' + agent}</label>
    <div className="qd-result-reply-field">
      <textarea id={inputId} rows={2} maxLength={5000} placeholder="希望哪里改一下？" value={draft.text}
        readOnly={sending} onChange={event => edit(event.target.value)} onKeyDown={event => {
          if (!event.nativeEvent.isComposing && (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} />
      {monitor && <div className="qmr-acceptance-host" ref={monitor.setAcceptanceHost}/>}
      <button type="submit" disabled={sending || !recipient || !hasFeedback}>
        <Icon name="send" size={14} />{sending ? '正在发送…' : retrying ? '重试发送' : monitor?'发送修改意见':'继续修改'}
      </button>
    </div>
    {monitor&&<MonitorFeedbackMeter text={wireText} frozen={!!frozenWire}/>}
    <div role={feedback?.error ? 'alert' : 'status'} className={feedback?.error ? 'is-error' : ''}>
      {sending ? '正在把修改意见发给 ' + agent + ' 的原会话…' :
        feedback?.text || (recovered && recovered.messageId === draft.messageId ? '修改意见已保存，等待发送到原会话。' : !target ? reason : '')}
    </div>
  </form>;
  if (!compact) return form;
  return <details className="qi-reply-editor" open={composerOpen ?? !!draft.text}
    onToggle={event => setComposerOpen(event.currentTarget.open)}>
    <summary><Icon name="reply" size={14}/>提修改意见</summary>
    {form}
  </details>;
}
