import {useFormQuestion} from '../chat/useFormQuestion';
import {readableHtmlFeedback} from '../../data/htmlAnnotationFeedback';
import {HtmlAnnotationChips,htmlAnnotationFeedback,useHtmlAnnotations} from '../runtime/HtmlAnnotationContext';
import { deliveryReview, directAcceptanceCommand, isApprovalReply } from '../../data/deliveryReview';
import { reviewDrafts } from '../../../ui/workbench/reviewDrafts';
import {useOfflineReportDraft} from '../../../ui/workbench/reportDraftMode';
import {useContext} from 'react';
import {MonitorDecisionContext} from '../../../ui/workbench/monitorDecisionContext';
import {MonitorFeedbackMeter} from '../../../ui/workbench/MonitorFeedbackMeter';
import {mergeMonitorFeedback,feedbackOverflow} from '../../../ui/workbench/monitorAnnotations';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { PresentedResult } from '../../data/resultPresentation';
import { rejectedResultReply, resultReplyTarget, type ResultReplyTarget } from '../../data/resultReply';
import { saveOutputFile } from '../../data/outputFiles';
import { taskInputClipboardFiles } from '../../data/taskInput';
import { MAX_ATTACHMENT_BYTES, MAX_TASK_ATTACHMENTS } from '../../data/taskAttachments';
import type { OutputAttachment, Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import './result-reply.css';

interface Props { snapshot: Snapshot; taskId: string; entry: PresentedResult; compact?: boolean; quietReceipt?: boolean; onDraftChange?: (text:string)=>void }
interface Draft { wireText?: string; text: string; messageId: string; target?: ResultReplyTarget; attachments?:OutputAttachment[] }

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
  return readableHtmlFeedback(review.note);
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
  const annotations=useHtmlAnnotations();
  const annotationText=htmlAnnotationFeedback(annotations?.marks);
  const offlineDraft=useOfflineReportDraft();
  const inputId = useId();
  const [edited, setDraft] = useState<Draft | null>(() => {
    const saved = readDraft(draftKey);
    return saved.text ? saved : null;
  });
  const [composerOpen, setComposerOpen] = useState<boolean | null>(null);
  const question=useFormQuestion(draftKey);
  const busy = useRef(false);
  const [screenshots,setScreenshots]=useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; answer?: boolean } | null>(null);
  const { target, reason } = resultReplyTarget(snapshot, taskId, entry);
  const recovered = rejectedResultReply(snapshot, target);
  const draft:Draft = edited ?? (recovered && {...recovered,wireText:recovered.text,text:readableHtmlFeedback(recovered.text)}) ?? {text:'',messageId:''};
  useEffect(()=>{
    onDraftChange?.(draft.text);
    return ()=>onDraftChange?.('');
  },[draft.text,onDraftChange]);

  const review = savedReview(snapshot, entry);
  const session = entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
  const revision = session?.runtime?.resultRevision;
  const received = !!(review && session?.dispatchPhase === 'acknowledged' && revision?.sourceSessionId === session.id &&
    session.runtime?.resumeFromRunId && revision.reviewId === review.id);
  const priorNote = compact || monitor ? '' : lastResultReply(snapshot, entry);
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
  const wireText=frozenWire || [mergeMonitorFeedback(draft.text.trim(),monitor?.marks??'').trim(),annotationText].filter(Boolean).join('\n\n');
  const hasFeedback=!!(wireText || screenshots.length || draft.attachments?.length) && (!(monitor || annotationText) || !feedbackOverflow(wireText));

  const approving = !!entry.artifactId && !draft.messageId && !screenshots.length && !draft.attachments?.length &&
    !monitor?.marks && !annotationText && !!deliveryReview(snapshot,entry.artifactId)?.reviewable && isApprovalReply(draft.text);
  const approvalLabel = approving && deliveryReview(snapshot,entry.artifactId)?.submission?.unresolved.length ? '按现状验收' : '验收通过';

  function edit(text: string) {
    const value = { text, messageId: '', attachments:draft.attachments };
    setDraft(value);
    storeDraft(draftKey, value);
    setFeedback(null);
  }

  function addScreenshots(files:File[]) {
    if (busy.current || draft.messageId) return;
    if (files.length+screenshots.length+(draft.attachments?.length??0)>MAX_TASK_ATTACHMENTS ||
        files.some(file=>!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)||file.size>MAX_ATTACHMENT_BYTES)) {
      setFeedback({error:true,text:'截图仅支持 PNG、JPEG、WebP、GIF，每张最多 25 MB。'});return;
    }
    setScreenshots(current=>[...current,...files]);setFeedback(null);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || (!recipient && !approving) || !hasFeedback) return;
    busy.current = true;
    setSending(true);
    setFeedback(null);
    try {
      if (approving && entry.artifactId) {
        const result=await api.collaborate(directAcceptanceCommand(snapshot,entry.artifactId,draft.text,[],true));
        if (!result.ok) throw Error(result.message || '未能保存验收决定。');
        storeDraft(draftKey,{text:'',messageId:''});
        setDraft({text:'',messageId:''});
        setFeedback({text:'已验收通过'});
        monitor?.onSubmitted();
        toast('已验收通过');
        void refreshProjects().catch(()=>{});
        return;
      }
      if (!recipient) return;
      const response=!draft.messageId&&!annotationText&&!monitor?.marks&&!screenshots.length&&!draft.attachments?.length&&
        question.ask(draft.text,{projectId:snapshot.project.id,taskId,itemId:session?.runtime?.workItemId,
          agentConnectionId:session?.runtime?.connection?.connectionId},entry.record.title);
      if(response){
        const answer=await response;
        const stored=readDraft(draftKey);
        if(!stored.messageId&&stored.text===draft.text)storeDraft(draftKey,{text:'',messageId:''});
        setDraft({text:'',messageId:''});
        setFeedback({text:answer.text,answer:true});
        return;
      }
      question.clear();
      const saved=await Promise.all(screenshots.map(file=>saveOutputFile(snapshot.project.id,file,true)));
      const attachments=[...(draft.attachments??[]),...saved].filter((file,index,all)=>all.findIndex(other=>other.id===file.id)===index);
      const text=wireText || '请查看附上的验收截图。';
      const pending = { ...draft, ...((monitor || annotationText)?{wireText:text}:{}), text:draft.text||text, target: recipient, messageId: draft.messageId || crypto.randomUUID(),
        ...(attachments.length && {attachments}) };
      setScreenshots([]);
      setDraft(pending);
      storeDraft(draftKey,pending);
      const reply = await api.replyToResult({target:recipient,text:pending.wireText || pending.text.trim(),messageId:pending.messageId,attachments:pending.attachments});
      if (!reply.ok) throw new Error(reply.message || '发送失败，请重试。');
      for(const mark of annotations?.marks??[])annotations?.remove(mark.id);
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
      const explanation = approving ? detail : '未确认送达原会话。' + detail;
      setFeedback({ text: explanation, error: true });
      if (!formRef.current) toast(explanation, 'error');
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  if (!monitor && !feedback?.answer && !annotationText && !draft.text && (received || feedback && !feedback.error)) {
    if (quietReceipt) return null;
    return <>{priorComment}<p role="status" className="qd-result-sent"><Icon name="check-circle" size={15}/>{feedback && !feedback.error ? feedback.text : delivered}</p></>;
  }
  if (!monitor && !target && !sending && !feedback && !draft.text) {
    if (compact) return null;
    return <>{priorComment}{reason && <p className="qd-result-reply-note">{reason}</p>}</>;
  }
  if(offlineDraft)return <section className="qr-offline-reply" aria-label="修改草稿">
      <label htmlFor={inputId}>修改草稿</label><textarea id={inputId} aria-label={monitor?'回复成果':undefined} rows={monitor ? 1 : 2} maxLength={5000} value={draft.text} placeholder="希望哪里改一下？" onChange={event=>edit(event.target.value)}/>
      <small>连接原 Agent 后可发送修改意见。</small>{!!draft.text&&<small role="status">{readDraft(draftKey).text===draft.text?'草稿已保存在此设备':'草稿仅保留在当前窗口'}</small>}
    </section>;
  const form = <form ref={formRef} className="qd-result-reply" aria-label="回复成果" onSubmit={send}>
    {priorComment}
    <HtmlAnnotationChips disabled={sending || !!frozenWire}/>
    {!monitor&&<label htmlFor={inputId}><Icon name="reply" size={16} />回复 {agent}</label>}
    <div className="qd-result-reply-field">
      <textarea id={inputId} aria-label={monitor?'回复成果':undefined} rows={monitor ? 1 : 2} maxLength={5000} placeholder="提问、写修改意见，或粘贴截图…" value={draft.text}
        onPaste={event=>{
          if(!monitor || !recipient?.artifactId || draft.messageId)return;
          const files=taskInputClipboardFiles(event.clipboardData);
          if(files.length){event.preventDefault();addScreenshots(files);}
        }}
        readOnly={sending} onChange={event => edit(event.target.value)} onKeyDown={event => {
          if (!event.nativeEvent.isComposing && event.keyCode!==229 && !event.repeat && (event.metaKey || event.ctrlKey || (approving || !!monitor) && !event.shiftKey) && event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }} />
      {monitor && recipient?.artifactId && <label className="qmr-add-image" title="添加截图"><Icon name="plus" size={18}/>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple aria-label="添加截图" disabled={sending||!!draft.messageId}
          onChange={event=>{addScreenshots(Array.from(event.currentTarget.files??[]));event.currentTarget.value='';}}/></label>}
      <button type="submit" aria-label={monitor?(approving?approvalLabel:retrying?'重试发送':'发送修改意见'):undefined} title={monitor?'发送':undefined} disabled={sending || (!recipient && !approving) || !hasFeedback}>
        <Icon name="send" size={14} />{!monitor && (sending ? '正在发送…' : approving ? approvalLabel : retrying ? '重试发送' : '继续修改')}
      </button>
    </div>
    {monitor && !!(draft.attachments?.length || screenshots.length) && <div className="qmr-reply-screenshots">
      {draft.attachments?.map(file=><span key={file.id}>{file.name}</span>)}
      {screenshots.map((file,index)=><button type="button" key={index} disabled={sending} aria-label={'移除截图 '+file.name}
        onClick={()=>setScreenshots(current=>current.filter((_,i)=>i!==index))}>{file.name} ×</button>)}
    </div>}
    {(monitor || annotationText)&&feedbackOverflow(wireText)&&<MonitorFeedbackMeter text={wireText} frozen={!!frozenWire}/>}
    <div role={feedback?.error ? 'alert' : 'status'} className={feedback?.error ? 'is-error' : monitor && !feedback?.answer ? 'qd-visually-hidden' : ''}>
      {sending ? '正在把修改意见发给 ' + agent + ' 的原会话…' :
        feedback?.text || (recovered && recovered.messageId === draft.messageId ? '修改意见已保存，等待发送到原会话。' : !target ? reason : '')}
    </div>
  </form>;
  if (!compact) return form;
  return <details className="qi-reply-editor" open={composerOpen ?? (!!draft.text || !!annotationText)}
    onToggle={event => setComposerOpen(event.currentTarget.open)}>
    <summary><Icon name="reply" size={14}/>提修改意见</summary>
    {form}
  </details>;
}
