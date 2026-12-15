import {TravelReceiptContent} from './TravelReceiptContent';
import {NoteResultCard,ContinueInComments} from './NoteResultCard';
import { CaptureReceiptSections, ReceiptNote } from '../results/receiptMarkdownSections';
import { InlineResultReview, ResultReviewEntry, selectResultReview } from '../../../ui/workbench/ResultReviewEntry';
import { useRef, useState, useContext, type ReactNode } from 'react';
import { NoteAnswerCopyButton } from './NoteAnswerCopyButton';
import { CompactDelivery } from './CompactDelivery';
import { TaskEndAction } from '../projects/TaskEndAction';
import { taskEndIssue } from '../../data/taskClosure';
import { selectProductAttention } from '../../data/productAttention';
import { automaticReceiptRepair } from '../../data/automaticReceiptRepair';
import { deliveryReview } from '../../data/deliveryReview';
import { blockedTaskSession } from '../../data/blockedTask';
import { confirmableNoteReply, noteReplyStatus, type NoteReceipt } from '../../data/noteReceipts';
import { confirmRelayReplyCommand } from '../../data/collaboration';
import { executionQuestion, pendingSessionStatus } from '../../data/derive';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ActivityReply } from '../deck/ActivityReply';
import { ReceiptTextEdit } from './ReceiptTextEdit';
import { receiptNarrative } from '../../data/receiptNarrative';
import { resultExcerpt, type PresentedResult } from '../../data/resultPresentation';
import type { Snapshot } from '../../data/types';
import { BlockedTaskMaterials } from '../deck/BlockedTaskMaterials';
import { OutputPictures, outputPicture } from '../outputs/ArtifactThumbnail';
import { OutputAssets } from '../outputs/OutputAssets';
import { isVisualDocument, OutputPreview } from '../results/OutputPreview';
import { ResultContent } from '../results/ResultDocument';
import { ResultReply, lastResultReply } from '../results/ResultReply';
import { ReceiptAcceptance } from '../results/DeliveryReview';
import { Icon } from '../ui/Icon';
import type { OpenNoteReceipt } from './NoteReceiptMarks';

function ReceiptEvidence({ text }: { text: string }) {
  if (!text) return null;
  return <details className="qnr-evidence"><summary><Icon name="list-bullets" size={14}/>执行记录</summary>
    <pre tabIndex={0} aria-label="执行记录原文">{text}</pre>
  </details>;
}

interface DeliveryProps {
  project: Snapshot;
  entry: PresentedResult;
  taskId: string;
  showReply?: boolean;
  workingBody?:string;
  compact?: boolean;
  confirmResult?: boolean;
  message?: boolean;
  compactAction?: ReactNode;
  reviewActionHost?: HTMLElement | null;
  headingTitle?: string;
  receipt?:NoteReceipt;
  onDraftChange?: (text:string)=>void;
  onOpenTask?: OpenNoteReceipt;
}

export function NoteDelivery({ project, entry, taskId, workingBody, receipt, showReply = true, compact, message, confirmResult, compactAction, reviewActionHost, headingTitle, onDraftChange, onOpenTask }: DeliveryProps) {
  const lastDraft = useRef('');
  const [ending, setEnding] = useState(false);
  const [wholeMessage, setWholeMessage] = useState(false);
  const { record } = entry;
  const outputId = record.outputId;
  const files = record.attachments ?? [];
  const original=receiptNarrative(record.text);
  const body=workingBody ?? original.body, evidence=original.evidence;
  const pictureScope = outputId ? { projectId: project.project.id, outputId, files: entry.inlineAttachments ?? files } : undefined;
  const bodyRunId = entry.inlineAttachments?.length ? undefined : entry.runId;
  const embedded = new Set(Array.from(body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g), match => outputPicture(pictureScope, match[1])?.id));
  const previews = outputId ? files.filter(file => isVisualDocument(file) && (compact || bodyRunId || !embedded.has(file.id))) : [];
  const others = files.filter(file => !previews.includes(file));
  const prose=<div className="qnr-content"><ResultContent text={body} runId={bodyRunId}/></div>;
  const document = <>
    <OutputPictures.Provider value={pictureScope}>
      {receipt ? <TravelReceiptContent reply={receipt} body={body} edited={workingBody!==undefined && workingBody!==original.body}>{prose}</TravelReceiptContent> : body && prose}
    </OutputPictures.Provider>
    {outputId && previews.map(file => <OutputPreview key={file.id} projectId={project.project.id} outputId={outputId} file={file} initialOpen={!compact && !message}/>)}
    {(!!others.length || !!record.links?.length) && <OutputAssets projectId={project.project.id} report={{ ...record, attachments: others }}/>}
    <ReceiptEvidence text={evidence}/>
  </>;
  const artifact = entry.artifactId && project.collaboration?.artifacts.find(candidate=>candidate.id===entry.artifactId);
  const sharedDocument = !!artifact && receiptNarrative(artifact.body).body.trim()===original.body.trim() &&
    (!artifact.attachments?.length || (artifact.outputId===outputId && artifact.attachments.every(file=>files.some(item=>item.id===file.id)))) &&
    (artifact.links ?? []).every(link=>record.links?.some(item=>item.url===link.url && item.label===link.label));
  const closure = project.tasks[taskId]?.manualClosure;
  const repair = automaticReceiptRepair(project, entry.artifactId);
  const autoInProgress = repair?.state === 'pending' || repair?.state === 'sent';
  const accept = !closure && <ReceiptAcceptance snapshot={project} artifactId={entry.artifactId} actionHost={reviewActionHost} headingTitle={headingTitle} sharedDocument={sharedDocument} confirmResult={confirmResult}/>;
  const reply = !closure && showReply && !autoInProgress && <ResultReply onDraftChange={text=>{lastDraft.current=text; onDraftChange?.(text);}} snapshot={project} taskId={taskId} entry={entry} compact quietReceipt={!compact}/>;
  if (message) {
    const long = body.length > 420 || body.split('\n').length > 12;
    const selection = selectResultReview({snapshot:project,taskId,itemId:record.itemId,result:entry});
    return <div className="qr-delivery-message">
      {long && !wholeMessage ? (receipt
        ? <TravelReceiptContent reply={receipt} body={body} edited={workingBody!==undefined && workingBody!==original.body}><p className="qd-result-prose qr-message-opening">{resultExcerpt(body,180)}</p></TravelReceiptContent>
        : <p className="qd-result-prose qr-message-opening">{resultExcerpt(body,180)}</p>) : document}
      {long && <button type="button" className="qr-message-more" aria-expanded={wholeMessage} onClick={()=>setWholeMessage(!wholeMessage)}>
        {wholeMessage?'收起正文':'展开完整内容'}<Icon name="chevron-down" size={14}/></button>}
      <div className="qr-delivery-message-actions">
        {selection ? <ResultReviewEntry snapshot={project} taskId={taskId} itemId={record.itemId} result={entry}/> : accept}
        {reply}
      </div>
    </div>;
  }
  if (compact) {
    const selection = selectResultReview({snapshot:project,taskId,itemId:record.itemId,result:entry});
    const fullReview = selection && <ResultReviewEntry snapshot={project} taskId={taskId} itemId={record.itemId} result={entry}>
      <Icon name="expand" size={14}/>查看完整成果
    </ResultReviewEntry>;
    return <CompactDelivery key={record.id} project={project} entry={entry} taskId={taskId} body={body} hasEvidence={!!evidence}
      actions={<>{compactAction}{!selection && <>{accept}{reply}</>}</>} fullReview={fullReview}
      showReply={showReply && !closure}>{document}</CompactDelivery>;
  }
  const previous = lastResultReply(project, entry);
  const view = deliveryReview(project, entry.artifactId);
  const humanAction = selectProductAttention([project]).find(alert =>
    alert.taskId === taskId && alert.itemId === record.itemId &&
    ['blocked','permission','decision','question','partial'].includes(alert.kind) && alert.label !== '待修改');
  const canEnd = view?.current && !record.itemId && !autoInProgress && !taskEndIssue(project, taskId);
  const showTaskAction = !view?.reviewable || autoInProgress || !!humanAction || !!closure;
  const taskActionLabel = humanAction?.action || (closure || view?.accepted || !view?.current ? '查看任务记录' : '查看任务进度');
  return <>
    {document}
    {previous && <details className="qi-previous-long"><summary>上次修改意见</summary><p>{previous}</p></details>}
    {closure?.note && <p className="qi-end-note">{closure.note}</p>}
    <footer className="qnr-footer qnr-delivery-actions" aria-label="回执操作">
      {!ending && <>
        {accept}
        {showTaskAction && onOpenTask && <button className="qd-btn ghost" type="button"
          onClick={()=>onOpenTask({projectId:project.project.id, taskId, itemId:record.itemId, attentionId:humanAction?.id})}>
          {taskActionLabel}<Icon name="arrow-right" size={14}/>
        </button>}
        {reply}
      </>}
      {(canEnd || ending) && <TaskEndAction snapshot={project} taskId={taskId} draft={()=>lastDraft.current} onConfirmationChange={setEnding}/>}
    </footer>
  </>;
}

interface Props {
  row: NoteReceipt;
  expanded: boolean;
  unread: boolean;
  project?: Snapshot;
  onSelect: () => void;
  message?:boolean;
  inline?:'latest'|'normal';
  previous?:boolean;
  onComment?: (trigger:HTMLElement) => void;
  onOpen: OpenNoteReceipt;
}

function ReceiptMessage({ row, project, workingBody }: Pick<Props, 'row' | 'project'> & {workingBody?:string}) {
  const original=receiptNarrative(row.text);
  const body=workingBody ?? original.body, evidence=original.evidence;
  const session = row.blockedSessionId && project?.sessions[row.blockedSessionId];
  const canContinue = !!(session && project && !project.tasks[row.taskId]?.manualClosure && blockedTaskSession(project, session));
  // For a blocked run the first paragraph is its request. Keep the agent's
  // complete explanation one disclosure away when it adds more context.
  const paragraphs = canContinue ? body.split(/\n\s*\n/) : [body];
  const [reason, ...context] = paragraphs;
  return <>
    {row.kind==='回复'
      ? <TravelReceiptContent reply={row} body={reason ?? ''} edited={workingBody!==undefined && workingBody!==original.body}>
          <div className="qnr-content"><ResultContent text={reason ?? ''} runId={row.replyTurn?.runId}/></div>
        </TravelReceiptContent>
      : reason && <div className="qnr-content"><ResultContent text={reason} runId={row.replyTurn?.runId}/></div>}
    {canContinue && <details className="qnr-recover">
      <summary><Icon name="reply" size={15}/>补充材料并继续原任务</summary>
      <BlockedTaskMaterials key={session.id} snapshot={project} session={session}/>
    </details>}
    {!!context.length && <details className="qnr-context"><summary>Agent 补充说明</summary>
      <div className="qnr-content"><ResultContent text={context.join('\n\n')}/></div>
    </details>}
    <ReceiptEvidence text={evidence}/>
  </>;
}

export function ReplyConfirmation({project,row,reply,compact=false}:{compact?:boolean;project:Snapshot;row:NoteReceipt;reply:NonNullable<ReturnType<typeof confirmableNoteReply>>}) {
  const {api,refreshProjects,toast} = useWorkdeck();
  const pending = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function confirm() {
    if (pending.current || reply.confirmed) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api.collaborate(confirmRelayReplyCommand(project,row.taskId,row.itemId,reply));
      if (!result.ok) throw Error(result.message || '结果确认未保存，请重试。');
      toast('已确认这次回复');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '结果确认未保存，请重试。');
    } finally {
      await refreshProjects().catch(() => toast('任务状态暂未刷新。','error'));
      pending.current = false;
      setBusy(false);
    }
  }
  if (noteReplyStatus(row,reply)==='已确认') return null;
  return <>
    <button type="button" className={compact?'qnr-confirm-reply':'qd-btn primary'} disabled={busy}
      aria-busy={busy || undefined} aria-label={compact && !busy?'确认这次回复':undefined} onClick={()=>void confirm()}>
      {compact && !busy && <Icon name="check" size={14}/>}
      {busy ? '确认中…' : compact ? '确认回复' : '确认这次回复'}
    </button>
    {error && <p role="alert">{error}</p>}
  </>;
}

function resultState(project: Snapshot, row: NoteReceipt) {
  const entry = row.entry!;
  if (project.tasks[row.taskId]?.manualClosure) return '已结束';
  const view = deliveryReview(project, entry.artifactId);
  if (!view) return entry.status;
  const repair = automaticReceiptRepair(project, entry.artifactId);
  if (view.current && repair) {
    if (repair.state === 'needs_help') return '待确认';
    return repair.state === 'sent' ? '补齐中' : '处理中';
  }
  const ledger = project.collaboration!;
  const submission = ledger.submissions.find(item => item.artifactId === view.artifact.id && item.key === view.task.key);
  const verdict = submission && [...ledger.reviews].reverse().find(item => item.submissionId === submission.id)?.verdict;
  if (verdict === 'needs_changes') return '已退回';
  if (view.accepted) return view.fresh && !view.task.requiresRevalidation ? '已验收' : '待复核';
  if (!view.current) return verdict === 'accepted' ? '曾验收' : '历史版本';
  if (view.reviewable) return '待确认';
  return entry.status;
}

// Keep tables in the expanded result. A folded reply shows only the first prose paragraph.
function inlineReplyExcerpt(body:string) {
  if(!body.includes('|'))return resultExcerpt(body,72);
  const lines=body.split('\n'), opening:string[]=[];
  let table=false;
  for(const [index,line] of lines.entries()) {
    table=line.includes('|') && (table || /^\s*\|/.test(line) || /^\s*:?-{2,}:?\s*\|/.test(lines[index+1] ?? ''));
    if(table || !line.trim() || /^\s*#{1,6}\s/.test(line)) {
      if(opening.length)break;
    } else opening.push(line);
  }
  return resultExcerpt(opening.join('\n'),72);
}

export function NoteReceiptDetails({ row, expanded, unread, project, message, inline, previous, onSelect, onOpen, onComment }: Props) {
  const latest=inline==='latest';
  const note=useContext(ReceiptNote);
  const noteId=note?.id;
  const workingBody=note?.receiptEdits?.[row.id];
  const originalBody=receiptNarrative(row.entry?.record.text ?? row.text).body;
  const collectible=!!noteId && (row.kind==='回复' || row.kind==='成果');
  const date = row.at && new Date(row.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const alertPrefix = row.kind === '提醒' ? /^([^·]+?) · (.+)$/s.exec(row.title) : null;
  const reply = row.replyTurn && project ? confirmableNoteReply(project,row) : undefined;
  const status = row.entry && project ? resultState(project, row) :
    noteReplyStatus(row,reply) ?? (row.blockedSessionId ? '等待补充' : alertPrefix?.[1] || row.kind);
  const requestSession = row.requestSessionId && project?.sessions[row.requestSessionId];
  const canRespond = requestSession && project && requestSession.taskId === row.taskId && !requestSession.linkedAsHistory &&
    requestSession.runtime?.projectId === row.projectId && requestSession.runtime.workItemId === row.itemId &&
    !project.tasks[row.taskId]?.manualClosure && (pendingSessionStatus(requestSession) || executionQuestion(requestSession,project));
  const version = row.entry?.artifactId && project?.collaboration?.artifacts.find(artifact => artifact.id === row.entry!.artifactId)?.version;
  const selection=!message && project && row.entry && document.documentElement.dataset.workbench==='desktop' &&
    selectResultReview({snapshot:project,taskId:row.taskId,itemId:row.entry.record.itemId,result:row.entry});
  const excerpt = !expanded && (row.kind === '成果' || row.kind === '回复') ?
    inline ? inlineReplyExcerpt(workingBody ?? originalBody) : resultExcerpt(workingBody ?? originalBody, 72) : '';
  const icon = row.kind === '成果' ? 'inbox' : row.kind === '分工' ? 'merge' : row.kind === '回复' ? 'message' : 'alert';
  // In the note, the request immediately precedes the reply. Keep its context
  // accessible without repeating it as a second heading above the answer.
  const compact=!!inline && row.kind==='回复';
  const label=previous ? '上次回复' : (latest?'最新':'')+row.kind;
  const showStatus=!compact || (expanded && (status==='待确认' || status==='已确认'));
  const stamp=compact && date && new Date(row.at).toDateString()===new Date().toDateString()
    ? new Date(row.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) : date;
  const preview=compact ? expanded || (latest && !previous) ? 'featured' : 'compact' : undefined;
  return <NoteResultCard resultKind="task" data-kind={row.kind} data-latest={latest || undefined}
    data-preview={preview} data-previous={previous || undefined} icon={icon} label={label+(version ? ' · v'+version : '')}
    contextTitle={compact ? [row.projectName,row.title,status].join(' · ') : undefined}
    title={compact ? '' : alertPrefix?.[2] || row.title}
    metadata={<>{!compact && <span className="qnr-project">{row.projectName}</span>}{date && <time title={date} dateTime={row.at}>{stamp}</time>}{unread && <i aria-label="未读"/>}</>}
    status={showStatus && <span className="qnr-badge-state" data-state={status}>{status}</span>}
    excerpt={compact && !excerpt ? '查看完整回复' : excerpt}
    expanded={expanded} onSelect={onSelect} data-clip-note={collectible?noteId:undefined} data-clip-receipt={collectible?row.id:undefined}
    data-clip-project={collectible?row.projectId:undefined} data-clip-task={collectible?row.taskId:undefined}>
      {!inline && (row.kind === '回复' || row.kind === '成果') && <NoteAnswerCopyButton answer={workingBody ?? originalBody} noteId={noteId} projectId={row.projectId} outputId={row.entry?.record.outputId} files={note?.attachments}/>}
      {!inline && collectible && noteId && <ReceiptTextEdit noteId={noteId} receiptId={row.id} original={originalBody} working={workingBody}/>}
      {onComment && <ContinueInComments onOpen={onComment}/>}
      {workingBody!==undefined && <details className="qnr-origin"><summary>查看 Agent 原文</summary><pre>{originalBody}</pre></details>}
      <CaptureReceiptSections.Provider value={collectible}>{row.entry && project ? selection && 'target' in selection ? <>{workingBody!==undefined && <div className="qnr-content"><ResultContent text={workingBody}/></div>}<TravelReceiptContent reply={row} body={workingBody ?? originalBody} edited={workingBody!==undefined && workingBody!==originalBody}>{null}</TravelReceiptContent><InlineResultReview snapshot={project} entry={row.entry} taskId={row.taskId}/></> : <NoteDelivery receipt={row} workingBody={workingBody} project={project} taskId={row.taskId} entry={row.entry} message={message} confirmResult onOpenTask={onOpen}/> : <ReceiptMessage row={row} project={project} workingBody={workingBody}/>}</CaptureReceiptSections.Provider>
      {canRespond && <ActivityReply key={row.id} session={requestSession} snapshot={project} onOpen={()=>onOpen(row)}
        projectDialog confirmTask sourceLabel="在帮你管中查看请求"/>}
      {row.kind !== '成果' && <footer className="qnr-footer">
        {reply && project && <ReplyConfirmation project={project} row={row} reply={reply}/>}
        <button className="qd-link qnr-source-link" type="button" onClick={() => onOpen(row)}>
          {row.blockedSessionId ? '在帮你管中查看任务' : row.kind === '提醒' ? '处理提醒' : '查看相关任务'} <Icon name="external" size={12}/>
        </button>
      </footer>}
  </NoteResultCard>;
}
