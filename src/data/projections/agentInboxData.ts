import {parallelView} from '../parallelTask';
import { noteQueryOutcome, returnedRelayReply } from '../relayReply';
import { rejectedAdmissionStopped } from '../dispatchRecovery';
import { closureLabel } from '../taskClosure';
import { referenceCorrectionRunning } from '../resultReferenceRepair';
import { partialDeliveryPresentation } from '../sessionDelivery';
import { receiptRepairReader, type ReceiptRepair } from '../automaticReceiptRepair';
import { taskDisplayTitle } from '../taskDisplayTitle';
import { currentChangeRequestFor, deliveryReview } from '../deliveryReview';
import { taskKey } from '../collaboration';
import { rejectedResultReply, resultReplyTarget } from '../resultReply';
import { reviewWaitPresentation } from '../reviewWaitPresentation';
import { pendingSessionStatus, waitingQuestion } from '../derive';
import { businessTasks } from '../businessTasks';
import { receiptForSlot } from '../deliveryContract';
import { createDeliveryReader } from '../deliveryPresentation';
import { productReminderHidden, selectProductAttention, type ProductAttention, type ReminderActions } from '../productAttention';
import { noteWorkGuard } from '../noteWorkSharing';
import { groupRecords } from '../recordLookup';
import type { PresentedResult } from '../resultPresentation';
import type { Session, Snapshot, Task, WorkItem } from '../types';

const dateFormat = new Intl.DateTimeFormat('zh-CN',{month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'});
export function formatInboxTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : '';
}

export type InboxFilter = 'all' | 'running' | 'returned' | 'attention';
export interface InboxResult extends PresentedResult { slotId?: string }
export interface InboxTarget { projectId: string; taskId?: string; itemId?: string; attentionId?: string }
export interface InboxRow {
  key: string;
  snapshot: Snapshot;
  task: Task;
  agent: string;
  at: string;
  status: string;
  group: InboxFilter;
  results: InboxResult[];
  /** Manual work is readable in the selected task, but never counts as an Agent reply. */
  published?: InboxResult[];
  item?: WorkItem;
  reminderGone?: boolean;
  session?: Session;
  attention?: ProductAttention;
  handledBlocker?: ProductAttention;
  partial?: ReturnType<typeof partialDeliveryPresentation>;
  receiptRepair?: ReceiptRepair;
  automaticReview?: ReturnType<typeof reviewWaitPresentation>;
  problem?: string;
  canDispatch: boolean;
}

export { inboxHeading } from '../taskDisplayTitle';
export function inboxTaskTitle(row: InboxRow) {
  return taskDisplayTitle(row.task, row.results.map(entry => entry.record.title));
}

export function inboxPausedExecution(row: InboxRow): { available: boolean; reason?: string } | undefined {
  const { task, session, snapshot } = row;
  if (row.automaticReview || row.partial || row.receiptRepair && row.receiptRepair.state !== 'needs_help' || session?.status !== 'paused' || task.manualClosure || task.completion ||
      (row.attention && (row.attention.kind !== 'blocked' || row.attention.blockedSessionId)) || row.handledBlocker ||
      session.linkedAsHistory || pendingSessionStatus(session) || returnedRelayReply(snapshot,task.id,row.item?.id,session)?.confirmed===false) return;
  const rt = session.runtime;
  if (rt?.handedOffTo && snapshot.sessions[rt.handedOffTo]?.dispatchPhase !== 'rejected') return;
  if (rt?.collaboration && !rt.relay) {
    const binding = rt.collaboration;
    const owner = snapshot.collaboration?.tasks[taskKey(binding.taskId,binding.workItemId)];
    const run = snapshot.collaboration?.runs[binding.runId];
    if (!run || ['lost','failed','cancelled','succeeded'].includes(run.status) ||
        !owner || owner.archived || ['done','cancelled','in_review'].includes(owner.status) ||
        owner.activeRunId !== binding.runId || owner.specRevision !== binding.specRevision ||
        owner.claimEpoch !== binding.claimEpoch) return;
  }
  if (!rt?.runId || !session.source?.sessionId || session.dispatchPhase !== 'acknowledged')
    return {available:false, reason:'找不到这次执行的原会话记录。'};
  if (rt.protocol === 'legacy-rc2' || rt.connection.protocol === 'legacy-rc2' || rt.connection.capabilities?.resume === false)
    return {available:false, reason:'此 Agent 连接不支持恢复，请到原 Agent 中继续。'};
  return {available:true};
}

export function inboxRowStatus(row: InboxRow) {
  if (row.task.manualClosure) return closureLabel(row.task.manualClosure);
  const query = !row.item && noteQueryOutcome(row.snapshot,row.task.id);
  if (query) return query.label;
  if (!row.task.completion && row.session?.runtime?.relay && row.session.status==='waiting_reply' && !pendingSessionStatus(row.session)) return 'Agent 已回复';
  const latest = row.results[0];
  if (!latest || row.partial || row.automaticReview || row.receiptRepair || row.attention?.kind === 'permission' || row.attention?.kind === 'decision' || row.attention?.kind === 'question') return row.status;
  if (row.group !== 'running' && !row.handledBlocker && !row.attention?.blockedSessionId) {
    const { target } = resultReplyTarget(row.snapshot, row.task.id, latest);
    if (rejectedResultReply(row.snapshot, target)) return '修改意见待发送';
  }
  if (row.group !== 'returned') return row.status;
  const view = deliveryReview(row.snapshot, row.results[0].artifactId);
  if (view?.current) {
    if (currentChangeRequestFor(row.snapshot, view.task.key)) return '已退回';
    if (view.canAccept) return '待验收';
    if (view.accepted && view.fresh && !view.task.requiresRevalidation) return '已验收';
  }
  return row.status;
}

/** Restore prior Agent versions for an opened task, including immutable slot receipts from older plans. */
export function findInboxVersion(versions: InboxResult[], id: string) {
  return versions.find(entry => entry.record.id === id) ?? versions.find(entry => entry.slotId === id ||
    entry.artifactId === id || entry.record.outputId === id || entry.record.outputId && 'output:' + entry.record.outputId === id);
}

// Preserve the order of the visible list. Only a current submission can pass
// review, so older versions need no spec, dependency or freshness walk here.
export function initialInboxVersion(snapshot: Snapshot, versions: readonly InboxResult[]): InboxResult | undefined {
  const ledger=snapshot.collaboration;
  if(!ledger || versions.length<2)return versions[0];
  const candidates=new Set<string>();
  for(const submission of ledger.submissions){
    const task=ledger.tasks[submission.key];
    if(task?.status==='in_review' && !task.archived && task.latestSubmissionId===submission.id &&
      task.specRevision===submission.specRevision)candidates.add(submission.artifactId);
  }
  for(const entry of versions){
    if(entry.artifactId && candidates.delete(entry.artifactId) && deliveryReview(snapshot,entry.artifactId)?.canAccept)return entry;
  }
  return versions[0];
}

export function inboxResultVersions(row: InboxRow, itemId?:string, pinnedId?:string): InboxResult[] {
  const {snapshot,task}=row;
  const ledger=snapshot.collaboration;
  const reader = createDeliveryReader(snapshot);
  const entries=[...row.results,...(row.published ?? [])];
  const versions=itemId ? entries.filter(entry=>entry.record.itemId===itemId) : entries;
  // Receipts can point to a manually published version outside the normal Agent inbox.
  if (pinnedId && !findInboxVersion(versions, pinnedId)) {
    const entry = findInboxVersion(reader.entries(task.id, itemId ?? null), pinnedId);
    if (entry) versions.push(entry);
  }
  if (!ledger) return versions.sort((a,b)=>b.record.at.localeCompare(a.record.at));
  const represented=new Set(versions.map(entry=>entry.artifactId));
  for (const artifact of ledger.artifacts) {
    const owner=ledger.tasks[artifact.key];
    if (!owner || owner.taskId!==task.id || itemId && owner.workItemId!==itemId) continue;
    const prefix='artifact:'+artifact.id+':';
    if (pinnedId?.startsWith(prefix) && !versions.some(entry=>entry.record.id===pinnedId)) {
      const slotId=pinnedId.slice(prefix.length);
      // Look up the contract revision which verifies this receipt. A newer slot with the same ID can have a different contract.
      for (const history of Object.values(ledger.goalPlans ?? {})) {
        const slot=history.flatMap(plan=>plan.slots).find(slot=>slot.taskKey===artifact.key && slot.id===slotId &&
          (slot.contract ? receiptForSlot(artifact,slot)
            : artifact.deliverySlotIds?.includes(slotId)));
        if (!slot) continue;
        const entry=reader.slot({...slot,artifact,state:'stale',sourceSessionId:artifact.runId ? ledger.runs[artifact.runId]?.sessionId : undefined});
        if (entry) { versions.push(entry);represented.add(artifact.id);break; }
      }
    }
    if (!artifact.runId || represented.has(artifact.id)) continue;
    versions.push(reader.present(task.id,{
      id:'submission:'+artifact.id,artifactId:artifact.id,outputId:artifact.outputId,origin:'agent',title:artifact.title,
      text:artifact.body,at:artifact.createdAt,itemId:owner.workItemId,sessionId:ledger.runs[artifact.runId]?.sessionId,
      links:artifact.links,attachments:artifact.attachments,
    },true));
  }
  return versions.sort((a,b)=>b.record.at.localeCompare(a.record.at));
}

function statusOf(session: Session | undefined, attention: ProductAttention | undefined, hasResult: boolean, completed: boolean, guard?: string): Pick<InboxRow, 'status'|'group'|'problem'> {
  if (session?.dispatchPhase === 'unknown') return {status:'受理待核实', group:'attention', problem:'尚未收到 Agent 的受理回执。'};
  if (session?.runtime?.relay && rejectedAdmissionStopped(session))
    return {status:'未发送', group:'attention', problem:session.failure || 'Agent 未受理任务，请重试发送。'};
  if (attention) return {status:attention.label, group:'attention', problem:attention.entry?.detail || attention.detail};
  if (session?.status === 'failed' || session?.dispatchPhase === 'rejected') return {status:'发送或执行失败', group:'attention', problem:session.failure || 'Agent 未能完成这次执行。'};
  if (session?.status === 'waiting_permission') return {status:'待授权', group:'attention', problem:session.waitingReason || 'Agent 需要工具授权。'};
  if (session?.status === 'waiting_reply' && !hasResult) {
    const question = waitingQuestion(session);
    return question ? {status:'待回复', group:'attention', problem:question} : {status:'本轮已结束', group:'all'};
  }
  if (session?.status === 'running') return {status:'执行中', group:'running'};
  if (session?.status === 'pending' || session?.status === 'queued') return {status:'排队中', group:'running'};
  if (completed) return {status:'已完成', group:hasResult?'returned':'all'};
  if (hasResult) return {status:'已收结果', group:'returned'};
  if (guard) return {status:'等待分工', group:'attention', problem:guard};
  if (session?.status === 'paused' || session?.status === 'cancelled') return {status:session.status === 'paused' ? '已暂停' : '已取消', group:'attention',problem:session.failure};
  if (session?.status === 'archived') return {status:'已结束', group:'all'};
  return {status:'待发送', group:'all'};
}

export function inboxRows(snapshots: Snapshot[], target?: InboxTarget, reminders: ReminderActions = {}, now = Date.now()): InboxRow[] {
  const rows: InboxRow[] = [];
  for (const snapshot of snapshots) {
    if (!snapshot.project.id || snapshot.project.deletedAt) continue;
    const entries = new Map<string, InboxResult[]>();
    const representedOutputs = new Set<string>();
    const published: InboxResult[]=[];
    function add(taskId: string, entry: InboxResult) {
      if (!entry.sessionId && !entry.runId && entry.record.origin !== 'agent') {
        if (entry.record.origin==='human' && target?.projectId===snapshot.project.id && taskId===target.taskId &&
          (!target.itemId || entry.record.itemId===target.itemId)) published.push(entry);
        return;
      }
      const group = entries.get(taskId) ?? [];
      group.push(entry);
      entries.set(taskId, group);
    }
    const repairs = receiptRepairReader(snapshot);
    const reader = createDeliveryReader(snapshot);
    const deliveries = reader.view({}, true);
    for (const slot of deliveries.contributions) {
      const result = reader.slot(slot);
      if (!result) continue;
      add(slot.taskId,{ ...result, slotId:slot.id });
      if (result.record.outputId) representedOutputs.add(result.record.outputId);
    }
    for (const {taskId, entry} of deliveries.history) {
      if (!entry.record.outputId || !representedOutputs.has(entry.record.outputId)) add(taskId,entry);
    }
    const alerts = groupRecords(selectProductAttention([snapshot],now), alert => alert.taskId);
    const executions = new Map<string, Session[]>();
    for (const session of Object.values(snapshot.sessions)) {
      const rt = session.runtime;
      if (!session.taskId || session.linkedAsHistory || (rt ?
        rt.projectId !== snapshot.project.id || rt.taskId !== session.taskId || rt.purpose !== 'execution' : session.origin !== 'dispatch')) continue;
      const group = executions.get(session.taskId) ?? [];
      group.push(session);
      executions.set(session.taskId,group);
    }
    for (const task of businessTasks(snapshot)) {
      const focus = target?.projectId === snapshot.project.id && target.taskId === task.id ? target : undefined;
      const itemId = focus?.itemId;
      const item = itemId ? snapshot.orchestrations?.[task.id]?.items[itemId] : undefined;
      const taskResults = entries.get(task.id) ?? [];
      const taskSessions = executions.get(task.id) ?? [];
      if (!task.noteWork && !task.inputs?.some(input=>input.noteSource) && !taskSessions.length && !taskResults.length) continue;
      const results = itemId ? taskResults.filter(entry=>entry.record.itemId === itemId) : taskResults;
      results.sort((a,b)=> b.record.at.localeCompare(a.record.at) || a.record.id.localeCompare(b.record.id));
      const attempts = snapshot.orchestrations?.[task.id]?.attempts;
      const itemSessions = new Set(item?.attemptIds.map(id=>attempts?.[id]?.sessionId));
      const team = !itemId && task.parallel && !task.parallel.merge && !task.completion && parallelView(snapshot,task);
      const ordered = taskSessions.filter(s=>!(s.runtime?.parallelGroupId && s.runtime.workItemId) &&
          (!itemId || s.runtime?.workItemId===itemId || itemSessions.has(s.id)))
        .sort((a,b)=> (b.startedAt || b.lastActivity).localeCompare(a.startedAt || a.lastActivity));
      const activeSession = ordered.find(s=>s.status==='running'||s.status==='queued'||s.status==='pending') ?? ordered[0];
      const notices = alerts.get(task.id) ?? [];
      const taskAlerts = itemId ? notices.filter(alert => alert.itemId === itemId) : notices;
      const currentAttention = focus?.attentionId ? taskAlerts.find(alert=>alert.id===focus.attentionId) : taskAlerts.find(alert=>(
        alert.kind === 'permission' || alert.kind === 'decision' || alert.kind === 'partial' ||
        alert.kind === 'blocked' && !(alert.label === '待修改' && activeSession?.status === 'running') ||
        alert.kind === 'question'
      ));
      const handledBlocker = currentAttention?.blockedSessionId && productReminderHidden(currentAttention,reminders,now)
        ? currentAttention : undefined;
      const attention = handledBlocker ? undefined : currentAttention;
      const attentionSessionId = currentAttention?.partialSessionId || currentAttention?.blockedSessionId || currentAttention?.entry?.sessionId;
      const session = ordered.find(s=>s.id===attentionSessionId) ?? activeSession;
      const automaticReview = reviewWaitPresentation(snapshot,session);
      const partial = (!attention || attention.kind === 'partial') ? partialDeliveryPresentation(snapshot,session) : undefined;
      const receiptRepair = session?.runtime?.relay ? undefined : repairs.current(task.id, itemId);
      const guard = !itemId && !ordered.length && task.noteWork ? noteWorkGuard(snapshot,task.id) : undefined;
      const agentId = session?.agentId ?? (itemId ? undefined : task.noteWork?.agentId) ?? results[0]?.record.agentId;
      const agent = team ? team.rows.map(r=>r.name).join('、') : snapshot.agents.find(a=>a.id===agentId)?.name || agentId || 'Agent';
      const at = [task.createdAt,task.manualClosure?.at || '',results[0]?.record.at || '',...(itemId?ordered:taskSessions).map(s=>s.lastActivity)].sort().at(-1)!;
      const completed = itemId ? item?.status === 'done' : !!task.completion || snapshot.collaboration?.tasks[taskKey(task.id)]?.status==='done';
      const state = task.manualClosure ? {status:closureLabel(task.manualClosure), group:results.length ? 'returned' as const : 'all' as const} : team
        ? {status:team.label,group:(team.label==='并行执行中'||team.label==='正在整理结果')?'running' as const:'attention' as const}
        : handledBlocker
        ? {status: '提醒已处理', group: results.length ? 'returned' as const : 'all' as const}
        : !attention && referenceCorrectionRunning(session) ? {status:'纠正引用中', group:'running' as const}
        : receiptRepair && receiptRepair.state !== 'needs_help' && !attention
          ? {status:receiptRepair.state === 'pending' ? '待补齐' : '补齐中', group:session?.status === 'running' ? 'running' as const : 'all' as const}
        : partial ? {status:partial.label, group:partial.action === 'waiting' ? 'all' as const : 'attention' as const}
        : automaticReview && !automaticReview.needsHelp && !attention
          ? {status:automaticReview.label, group:'all' as const}
        : !completed && !attention && session?.runtime?.relay && (session.status==='waiting_reply'||returnedRelayReply(snapshot,task.id,itemId,session)?.confirmed===false) ? {status:'Agent 已回复',group:'returned' as const}
        : statusOf(session,attention,results.length>0,completed,guard);
      rows.push({item, partial, automaticReview, receiptRepair, reminderGone:!!focus?.attentionId && !currentAttention, key:JSON.stringify([snapshot.project.id,task.id]), snapshot, task, at, agent, results, session, attention, handledBlocker,
        ...(focus && published.length ? {published} : {}),
        ...state, canDispatch:!task.manualClosure && !task.parallel && !itemId && !!task.noteWork && !guard && !session && !results.length && !task.completion});
    }
  }
  return rows.sort((a,b)=>b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}
