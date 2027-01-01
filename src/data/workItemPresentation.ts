import {plainDeliveryIssue} from './publicResearch';
import { sessionView } from './derive';
import { deriveProjectActivity, type ProjectActivityEntry } from './projectActivity';
import { executionProgress, executionStage } from './executionProgress';
import { goalDeliveryReadiness } from './goalDelivery';
import { taskKey } from './collaboration';
import { redactRuntimeText } from './runtimePresentation';
import { idleSessionDelivery } from './sessionDelivery';
import { activityText, latestAttempt, WORK_LABEL } from './orchestration';
import type { Orchestration, Snapshot, WorkItem, WorkStatus } from './types';

/** Read-only leaf display. Every surface uses the same concrete source request as the rail. */
export function workItemPresentation(snapshot: Snapshot, orchestration: Orchestration, item: WorkItem, activity = deriveProjectActivity(snapshot).entries) {
  const entry = activity.find(value => value.taskId === orchestration.taskId && value.itemId === item.id);
  return presentItem(snapshot, orchestration, item, entry);
}

/** Keep the first (highest-priority) activity per item. Filters and rows use
 * the same presentation for the lifetime of this projection. */
export function workItemPresenter(snapshot: Snapshot, orchestration: Orchestration, activity: ProjectActivityEntry[]) {
  const first = new Map<string, ProjectActivityEntry>();
  for (const entry of activity) {
    if (entry.taskId === orchestration.taskId && entry.itemId !== undefined && !first.has(entry.itemId))
      first.set(entry.itemId, entry);
  }
  const items = new Map<WorkItem, ReturnType<typeof presentItem>>();
  return (item: WorkItem) => {
    let result = items.get(item);
    if (!result) {
      result = presentItem(snapshot, orchestration, item, first.get(item.id));
      items.set(item, result);
    }
    return result;
  };
}

function presentItem(snapshot: Snapshot, orchestration: Orchestration, item: WorkItem, entry?: ProjectActivityEntry) {
  const attempt = latestAttempt(orchestration, item);
  const readiness=goalDeliveryReadiness(snapshot,taskKey(orchestration.taskId,item.id));
  const partial=readiness.partial&&!['done','cancelled'].includes(item.status);
  const session=entry?.sessionId?snapshot.sessions[entry.sessionId]:attempt?.sessionId?snapshot.sessions[attempt.sessionId]:undefined;
  const delivery = idleSessionDelivery(snapshot, session);
  const idle = item.status === 'waiting_reply' && session && sessionView(session) === 'turn_ended' && !item.waiting?.question;
  const state: WorkStatus = entry?.state ?? (delivery ? delivery.accepted ? 'done' : 'review' : partial || idle ? 'paused' : item.status);
  const requests=session?.runtime?.requests??(session?.runtime?.request?{[session.runtime.request.id]:session.runtime.request}:{});
  const priority=state==='waiting_permission'||state==='failed'||state==='running'||state==='queued'||state==='waiting_reply'&&Object.keys(requests).length>0;
  const awaitingCompletion=partial&&!priority;
  const label=awaitingCompletion?'待补齐':idle && state==='paused'?'本轮已结束':WORK_LABEL[state];
  const progress=entry?executionProgress(entry.state,entry.step,entry.percent):awaitingCompletion?executionProgress('paused'):null;
  const detail = delivery ? delivery.accepted ? '成果已认可。' : '完整候选成果已保存，等待验收。' : awaitingCompletion?plainDeliveryIssue(redactRuntimeText(readiness.reason??'这版还有内容没完成。')):entry?.detail??item.waiting?.question??item.statusReason;
  const activityLabel = delivery || awaitingCompletion ? detail : entry?.detail ?? activityText(orchestration, { ...item, status: state });
  const attention = ['waiting_permission', 'waiting_reply', 'failed'].includes(state);
  return {
    state, label, partial, awaitingCompletion, delivery, entry, attempt,
    detail, activity: attention ? redactRuntimeText(activityLabel ?? label) : executionStage(activityLabel) || label,
    progress: progress&&awaitingCompletion?{...progress,label}:progress,
  };
}
