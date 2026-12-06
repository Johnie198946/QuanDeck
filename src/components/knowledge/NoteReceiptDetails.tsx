import { InlineResultReview, ResultReviewEntry, selectResultReview } from '../../../ui/workbench/ResultReviewEntry';
import { useId, useRef, useState, type ReactNode } from 'react';
import { CompactDelivery } from './CompactDelivery';
import { TaskEndAction } from '../projects/TaskEndAction';
import { taskEndIssue } from '../../data/taskClosure';
import { selectProductAttention } from '../../data/productAttention';
import { automaticReceiptRepair } from '../../data/automaticReceiptRepair';
import { deliveryReview } from '../../data/deliveryReview';
import { blockedTaskSession } from '../../data/blockedTask';
import type { NoteReceipt } from '../../data/noteReceipts';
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
  compact?: boolean;
  confirmResult?: boolean;
  message?: boolean;
  compactAction?: ReactNode;
  reviewActionHost?: HTMLElement | null;
  headingTitle?: string;
  onDraftChange?: (text:string)=>void;
  onOpenTask?: OpenNoteReceipt;
}

export function NoteDelivery({ project, entry, taskId, showReply = true, compact, message, confirmResult, compactAction, reviewActionHost, headingTitle, onDraftChange, onOpenTask }: DeliveryProps) {
  const lastDraft = useRef('');
  const [ending, setEnding] = useState(false);
  const [wholeMessage, setWholeMessage] = useState(false);
  const { record } = entry;
  const outputId = record.outputId;
  const files = record.attachments ?? [];
  const { body, evidence } = receiptNarrative(record.text);
  const pictureScope = outputId ? { projectId: project.project.id, outputId, files: entry.inlineAttachments ?? files } : undefined;
  const bodyRunId = entry.inlineAttachments?.length ? undefined : entry.runId;
  const embedded = new Set(Array.from(body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g), match => outputPicture(pictureScope, match[1])?.id));
  const previews = outputId ? files.filter(file => isVisualDocument(file) && (compact || bodyRunId || !embedded.has(file.id))) : [];
  const others = files.filter(file => !previews.includes(file));
  const document = <>
    <OutputPictures.Provider value={pictureScope}>
      {body && <div className="qnr-content"><ResultContent text={body} runId={bodyRunId}/></div>}
    </OutputPictures.Provider>
    {outputId && previews.map(file => <OutputPreview key={file.id} projectId={project.project.id} outputId={outputId} file={file} initialOpen={!compact && !message}/>)}
    {(!!others.length || !!record.links?.length) && <OutputAssets projectId={project.project.id} report={{ ...record, attachments: others }}/>}
    <ReceiptEvidence text={evidence}/>
  </>;
  const artifact = entry.artifactId && project.collaboration?.artifacts.find(candidate=>candidate.id===entry.artifactId);
  const sharedDocument = !!artifact && receiptNarrative(artifact.body).body.trim()===body.trim() &&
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
      {long && !wholeMessage ? <p className="qd-result-prose qr-message-opening">{resultExcerpt(body,180)}</p> : document}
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
  onComment?: (trigger:HTMLElement) => void;
  onOpen: OpenNoteReceipt;
}

function ReceiptMessage({ row, project }: Pick<Props, 'row' | 'project'>) {
  const { body, evidence } = receiptNarrative(row.text);
  const session = row.blockedSessionId && project?.sessions[row.blockedSessionId];
  const canContinue = !!(session && project && !project.tasks[row.taskId]?.manualClosure && blockedTaskSession(project, session));
  // For a blocked run the first paragraph is its request. Keep the agent's
  // complete explanation one disclosure away when it adds more context.
  const paragraphs = canContinue ? body.split(/\n\s*\n/) : [body];
  const [reason, ...context] = paragraphs;
  return <>
    {reason && <div className="qnr-content"><ResultContent text={reason}/></div>}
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

export function NoteReceiptDetails({ row, expanded, unread, project, message, onSelect, onOpen, onComment }: Props) {
  const panel = useId();
  const date = row.at && new Date(row.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const alertPrefix = row.kind === '提醒' ? /^([^·]+?) · (.+)$/s.exec(row.title) : null;
  const status = row.entry && project ? resultState(project, row) : row.blockedSessionId ? '等待补充' : alertPrefix?.[1] || row.kind;
  const version = row.entry?.artifactId && project?.collaboration?.artifacts.find(artifact => artifact.id === row.entry!.artifactId)?.version;
  const selection=!message && project && row.entry && document.documentElement.dataset.workbench==='desktop' &&
    selectResultReview({snapshot:project,taskId:row.taskId,itemId:row.entry.record.itemId,result:row.entry});
  const excerpt = !expanded && row.kind === '成果' && !version ? resultExcerpt(receiptNarrative(row.text).body, 72) : '';
  const icon = row.kind === '成果' ? 'inbox' : row.kind === '分工' ? 'merge' : 'alert';
  return <li className="qnr-record" data-expanded={expanded} data-kind={row.kind}>
    <button type="button" className="qnr-record-head" onClick={onSelect} aria-expanded={expanded} aria-controls={expanded ? panel : undefined}>
      <span className="qnr-meta">
        <span className="qnr-kind"><Icon name={icon} size={13}/>{row.kind}{version ? ' · v' + version : ''}</span>
        <span className="qnr-project">{row.projectName}</span>
        {date && <time dateTime={row.at}>{date}</time>}{unread && <i aria-label="未读"/>}
      </span>
      <span className="qnr-badge-state" data-state={status}>{status}</span>
      <strong>{alertPrefix?.[2] || row.title}</strong>
      {excerpt && <span className="qnr-excerpt">{excerpt}</span>}
      <Icon name="chevron-down" size={16}/>
    </button>
    {expanded && <div id={panel} className="qnr-record-body">
      {onComment && <button type="button" className="qr-message-comment" onClick={e=>onComment(e.currentTarget)}><Icon name="message" size={14}/>查看原文批注</button>}
      {row.entry && project ? selection && 'target' in selection ? <InlineResultReview snapshot={project} entry={row.entry} taskId={row.taskId}/> : <NoteDelivery project={project} taskId={row.taskId} entry={row.entry} message={message} confirmResult onOpenTask={onOpen}/> : <ReceiptMessage row={row} project={project}/>}
      {row.kind !== '成果' && <footer className="qnr-footer">
        <button className="qd-link qnr-source-link" type="button" onClick={() => onOpen(row)}>
          {row.blockedSessionId ? '在帮你管中查看任务' : row.kind === '提醒' ? '处理提醒' : '查看相关任务'} <Icon name="external" size={12}/>
        </button>
      </footer>}
    </div>}
  </li>;
}
