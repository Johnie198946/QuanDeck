import { visibleWork } from './projections/visibleWork';
import {plainDeliveryIssue} from './publicResearch';
import { partialDeliveryPresentation } from './sessionDelivery';
import { receiptRepairReader } from './automaticReceiptRepair';
import { blockedTaskSession } from './blockedTask';
import { businessTasks } from './businessTasks';
import { deriveProjectActivity, type ProjectActivityEntry } from './projectActivity';
import { taskCloseouts } from './taskCloseout';
import { reviewWaitPresentation } from './reviewWaitPresentation';
import { taskKey } from './collaboration';
import { dateInZone } from './timeline';
import type { Snapshot } from './types';

export type ProductAttentionKind = 'permission' | 'question' | 'review' | 'decision' | 'blocked' | 'overdue' | 'stalled' | 'partial';
export interface ProductAttention {
  id: string;
  projectId: string;
  taskId?: string;
  itemId?: string;
  planId?: string;
  title: string;
  detail: string;
  kind: ProductAttentionKind;
  action: string;
  label: string;
  urgent?: boolean;
  entry?: ProjectActivityEntry;
  blockedSessionId?: string;
  partialSessionId?: string;
  /** This blocker only describes the returned submission. */
  returned?: boolean;
}

/** Reminders counted beside 项目管理 and in its project spaces. */
export function requiresProjectResponse(row: ProductAttention) {
  return row.kind === 'permission' || row.kind === 'question' || row.kind === 'review' ||
    row.kind === 'decision' || row.kind === 'partial';
}

const urgency: Record<ProductAttentionKind, number> = {permission:0, question:1, review:2, decision:3, partial:4, blocked:5, overdue:6, stalled:7};
export const compareProductAttention = (a: ProductAttention, b: ProductAttention) =>
  urgency[a.kind] - urgency[b.kind] || Number(b.urgent ?? false) - Number(a.urgent ?? false) || a.title.localeCompare(b.title, 'zh-CN');
const stateLabels: Record<ProductAttentionKind, string> = {
  permission:'待授权', question:'待回复', review:'待验收', decision:'待确认', partial:'部分完成 · 待续做', blocked:'遇到问题', overdue:'已逾期', stalled:'进展待核对',
};
const actions: Record<ProductAttentionKind, string> = { permission:'查看授权', question:'去回复', review:'去验收', decision:'去确认', partial:'查看进展', blocked:'查看原因', overdue:'看任务', stalled:'查看进度' };
const reminderKey = 'quandeck.product.reminder-actions.v1';
export const PRODUCT_REMINDERS_CHANGED = 'quandeck:product-reminders-changed';
export type ReminderActions = Record<string, { action: 'later' | 'declined' | 'handled'; at: number; until?: number }>;
export function productReminderSnapshot() {
  try { return globalThis.localStorage?.getItem(reminderKey) ?? '{}'; }
  catch { return '{}'; }
}
export function watchProductReminders(notify: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === null || event.key === reminderKey) notify(); };
  window.addEventListener(PRODUCT_REMINDERS_CHANGED, notify);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(PRODUCT_REMINDERS_CHANGED, notify);
    window.removeEventListener('storage', storage);
  };
}
export function readProductReminderActions(raw = productReminderSnapshot()): ReminderActions {
  try { return JSON.parse(raw) ?? {}; }
  catch { return {}; }
}
export function updateProductReminder(id: string, action: ReminderActions[string]['action'] | 'restore', at = Date.now()) {
  const current = readProductReminderActions();
  if (action === 'restore') delete current[id];
  else current[id] = { action, at, ...(action === 'later' ? { until: at + 86400000 } : {}) };
  const retained = Object.fromEntries(Object.entries(current).sort((a,b) => b[1].at - a[1].at).slice(0,500));
  globalThis.localStorage?.setItem(reminderKey, JSON.stringify(retained));
  globalThis.dispatchEvent(new Event(PRODUCT_REMINDERS_CHANGED));
}
/** Delete only the reviewed scope, including snoozed reminders. Other projects
 * and similarly named tasks retain their own dismissals. */
export function forgetProductReminders(projectId: string, target?: {snapshot: Snapshot; taskId: string; items?: Set<string>}) {
  const current = readProductReminderActions();
  const keys = Object.keys(current).filter(key => key.startsWith(projectId + ':'));
  if (!keys.length) return;
  const ids = target && new Set(selectProductAttention([target.snapshot])
    .filter(row => row.taskId === target.taskId && (!target.items || row.itemId && target.items.has(row.itemId)))
    .map(row => row.id));
  let changed = false;
  for (const key of keys) {
    if (target && !ids?.has(key)) {
      // An earlier due date or review version may have a different reminder id.
      const scope = /^(?:overdue|review|blocked):([^:]+)(?:::([^:]+))?:/.exec(key.slice(projectId.length + 1));
      if (!scope || scope[1] !== target.taskId || (target.items && !target.items.has(scope[2]))) continue;
    }
    delete current[key];
    changed = true;
  }
  if (changed) {
    globalThis.localStorage?.setItem(reminderKey, JSON.stringify(current));
    globalThis.dispatchEvent(new Event(PRODUCT_REMINDERS_CHANGED));
  }
}

export function productReminderHidden(row: ProductAttention, state: ReminderActions, now = Date.now()) {
  if (row.kind === 'permission' || row.kind === 'question') return false;
  const mark = state[row.id];
  return Boolean(mark && (mark.action !== 'later' || (mark.until ?? 0) > now));
}

/** Home, the bell and the monitor read the same business and source records. */
export function selectProductAttention(projects: Snapshot[], now = Date.now()): ProductAttention[] {
  const rows: ProductAttention[] = [];
  for (const source of projects) {
    if (source.project.deletedAt) continue;
    const snapshot = visibleWork(source);
    const projectId = snapshot.project.id;
    const today = dateInZone(now, snapshot.project.timeZone ?? 'Asia/Shanghai');
    const unique = new Map<string, ProductAttention>();
    const explicitlyAssigned = (text?: string) => Boolean(text && /(?:^|[【\[「\s])领导交办(?:[】\]」\s：:]|$)/u.test(text));
    const expresslyAssignedRoot = (taskId?: string) => Boolean(taskId && explicitlyAssigned(snapshot.tasks[taskId]?.originalTitle));
    const add = (input: Omit<ProductAttention, 'action' | 'label' | 'projectId'> & Partial<Pick<ProductAttention, 'action' | 'label'>>) => {
      if (input.taskId && snapshot.tasks[input.taskId]?.manualClosure) return;
      const urgent = explicitlyAssigned(input.title) || (!input.itemId && expresslyAssignedRoot(input.taskId));
      const item = { action: actions[input.kind], label: stateLabels[input.kind], ...input, urgent, id: `${projectId}:${input.id}`, projectId };
      const key = (input.kind === 'permission' || input.kind === 'question') && input.entry?.sessionId ? `response:${input.entry.sessionId}` : input.taskId ? `${input.taskId}:${input.itemId ?? ''}` : input.planId ? `plan:${input.planId}` : `entry:${input.entry?.id ?? input.id}`;
      const prior = unique.get(key);
      // The current run can need material while an older result in the same task still awaits review.
      if (prior?.blockedSessionId && item.kind !== 'permission' && item.kind !== 'question') return;
      if (!prior || urgency[item.kind] < urgency[prior.kind]) unique.set(key, item);
    };
    const machineWaits = new Set<string>();
    for (const session of Object.values(snapshot.sessions)) {
      const partial = partialDeliveryPresentation(snapshot,session);
      if (partial && session.taskId) {
        machineWaits.add(taskKey(session.taskId,session.runtime?.workItemId));
        if (partial.action !== 'waiting') add({id:'partial:'+session.id+':'+partial.round.id, kind:'partial',
          label:partial.label, detail:partial.detail, title:session.title, taskId:session.taskId,
          itemId:session.runtime?.workItemId, partialSessionId:session.id});
        continue;
      }
      const reviewWait = reviewWaitPresentation(snapshot,session);
      if (reviewWait && session.taskId) {
        const key = taskKey(session.taskId,session.runtime?.workItemId);
        machineWaits.add(key);
        if (reviewWait.needsHelp) add({id:'peer-review:'+session.id, kind:'blocked', label:reviewWait.label,
          title:session.title, taskId:session.taskId, itemId:session.runtime?.workItemId, detail:reviewWait.detail,
          ...(blockedTaskSession(snapshot,session) ? {blockedSessionId:session.id} : {})});
        continue;
      }
      if (!blockedTaskSession(snapshot,session)) continue;
      const rt = session.runtime!, issue = rt.submissionIssue!;
      add({id:'materials:'+session.id+':'+issue.messageId, kind:'blocked', action:'补充材料并重新派发',
        title:session.title, taskId:rt.taskId, itemId:rt.workItemId, detail:issue.message, blockedSessionId:session.id});
    }
    for (const entry of deriveProjectActivity(snapshot).entries) {
      const session = entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
      if (blockedTaskSession(snapshot,session) && entry.state !== 'waiting_permission') continue;
      if (entry.decisionPlanId) {
        add({id:'direction:'+entry.decisionPlanId, title:entry.title, detail:entry.detail || '请核对当前方案。', kind:'decision', planId:entry.decisionPlanId, taskId:entry.taskId,itemId:entry.itemId,entry});
        continue;
      }
      const incident = session?.runtime?.incident;
      if (entry.state === 'running' || entry.state === 'queued') {
        if (incident?.status === 'open' && incident.code === 'suspected_stall') add({id:`${entry.id}:stalled:${incident.id}`,title:entry.title,detail:'一段时间没有新进展，执行者可能还在处理。',kind:'stalled',taskId:entry.taskId,itemId:entry.itemId,entry});
        continue;
      }
      const pending = session?.runtime?.requests ?? (session?.runtime?.request ? { [session.runtime.request.id]:session.runtime.request } : {});
      const kind = entry.state === 'waiting_permission' ? 'permission' : entry.state === 'waiting_reply' ? 'question' : 'blocked';
      const signal = Object.keys(pending).sort().join(',') || session?.runtime?.finalReplyId || session?.lastActivity || entry.attemptId || '';
      add({id:`${entry.id}:${kind}:${signal}`, title:entry.title, detail:kind === 'permission' ? '执行者需要你的授权。' : kind === 'question' ? entry.detail || '打开原会话查看问题。' : entry.detail ? plainDeliveryIssue(entry.detail) : '这项任务遇到了问题。', kind, taskId:entry.taskId, itemId:entry.itemId, entry});
    }
    const relayScopes = new Set(Object.values(snapshot.sessions).flatMap(session => {
      const runtime=session.runtime;
      return runtime?.relay && !session.linkedAsHistory ? [taskKey(runtime.taskId,runtime.workItemId)] : [];
    }));
    const closeouts = taskCloseouts(snapshot);
    const repairs = receiptRepairReader(snapshot);
    for (const task of businessTasks(snapshot)) {
      const closeout = closeouts.get(task.id);
      for (const scope of closeout ? [closeout.root,...closeout.children] : []) {
        const ledger = snapshot.collaboration?.tasks[scope.key];
        if (relayScopes.has(scope.key) || machineWaits.has(scope.key) || ledger?.archived || ledger?.status === 'cancelled' || scope.settled) continue;
        const common = {taskId:task.id, itemId:scope.itemId, title:scope.title};
        const repair = repairs.forArtifact(scope.artifactId);
        if (repair) {
          if (repair.state === 'needs_help') add({...common,id:'repair:'+scope.artifactId,kind:'blocked',label:'补齐受阻',detail:plainDeliveryIssue(repair.reason)});
          continue;
        }
        if (scope.pending || scope.needsUpdate) add({...common,id:`review:${scope.key}:${ledger?.latestSubmissionId ?? ledger?.specRevision ?? ''}:${scope.needsUpdate}`,kind:'review',...(scope.needsUpdate ? {label:'需复核',action:'去复核'} : {}),detail:scope.needsUpdate ? '任务要求或依据已经变化，请重新核对。' : scope.remaining.length ? '本版未完成：'+scope.remaining.map(plainDeliveryIssue).join(' ') : '成果已交付，等你验收。'});
        if (ledger?.blockReason || scope.returned) add({...common,id:`blocked:${scope.key}:${ledger?.version ?? ''}`,kind:'blocked',...(scope.returned ? {label:'待重新交付',returned:true} : {}),detail:scope.returned ? '成果已退回，等修好后重新提交。' : '缺少继续工作的条件。'});
        const plannedDue = snapshot.projectPlanning?.tasks[scope.key]?.end;
        const due = plannedDue || (!scope.itemId ? task.due?.date : undefined);
        if (due && due < today) add({...common,id:`overdue:${scope.key}:${due}`,kind:'overdue',detail:`截止日期 ${due}，任务仍未完成。`});
      }
    }
    for (const plan of Object.values(snapshot.ideaPlans ?? {})) {
      const proposal = plan.discussion?.conclusions?.at(-1);
      if (!proposal || plan.adopted?.draftVersion === plan.draftVersion) continue;
      if (!(proposal.tasks?.length || proposal.outline?.length)) continue;
      add({id:`plan:${plan.id}:${plan.draftVersion}:${proposal.id}`,planId:plan.id,taskId:plan.taskId || undefined,itemId:plan.itemId ?? undefined,title:plan.title,kind:'decision',detail:'方案有新的建议，等你确认。'});
    }
    const needsResponse = new Set([...unique.values()].filter(row => (row.kind === 'permission' || row.kind === 'question') && row.taskId).map(row => `${row.taskId}:${row.itemId ?? ''}`));
    rows.push(...[...unique.values()].filter(row => !row.taskId || !needsResponse.has(`${row.taskId}:${row.itemId ?? ''}`) || row.kind === 'permission' || row.kind === 'question'));
  }
  return rows.sort(compareProductAttention);
}

export type ReviewTarget = {row:ProductAttention; scope:string; submission?:string; artifact?:string; hash?:string; version?:number; output?:string; updated?:string};
