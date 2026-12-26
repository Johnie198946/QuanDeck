import { useState } from 'react';
import { ActivityReply } from './ActivityReply';
import { discussionPlan } from '../../data/projectReminders';
import type { ProjectActivityEntry } from '../../data/projectActivity';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';

export function ProjectActivityRow({ entry }: { entry: ProjectActivityEntry }) {
  const { snap, openWorkspace, openAttemptSource, openSourceSession } = useWorkdeck();
  const [expanded, setExpanded] = useState(false);
  const session = entry.sessionId ? snap.sessions[entry.sessionId] : undefined;
  const changedPlan = entry.decisionPlanId ? snap.ideaPlans?.[entry.decisionPlanId] : entry.state === 'failed' && session && session.runtime?.submissionIssue?.code === 'DISCUSSION_CONTEXT_STALE'
    ? discussionPlan(snap,session) : undefined;
  const open = () => {
    if (changedPlan) {
      openWorkspace(changedPlan.scope === 'project' ? '' : changedPlan.taskId, {view:'plan',projectId:snap.project.id,planId:changedPlan.id,itemId:changedPlan.itemId ?? null,focus:true});
      return;
    }
    if (entry.taskId && entry.attemptId) openAttemptSource(entry.taskId, entry.attemptId);
    else if (entry.sessionId) openSourceSession(entry.sessionId);
    else if (entry.taskId) openWorkspace(entry.taskId, { view: 'tasks', selected: entry.itemId || null });
  };
  const actionLabel = changedPlan ? '查看最新方案' : entry.state === 'waiting_reply' ? '回复' : entry.state === 'waiting_permission' ? '查看授权' : entry.state === 'failed' ? '处理问题' : '查看会话';
  const waiting = entry.state === 'waiting_reply' || entry.state === 'waiting_permission';
  const inline = !changedPlan && waiting && session?.runtime?.runId ? <ActivityReply key={[
    session.runtime.runId, session.runtime.finalReplyId,
    session.runtime.request || Object.keys(session.runtime.requests ?? {}).length ? 'requests' : 'turn'
  ].join('|')} session={session} onOpen={open} /> : undefined;
  return <div className="qd-task-attention-line">
    <span>{changedPlan?.title || entry.title}</span>
    <button type="button" className="qd-link" aria-expanded={inline ? expanded : undefined} aria-label={`${actionLabel}：${entry.title}`} onClick={() => inline ? setExpanded(!expanded) : open()}>{expanded && inline ? '收起' : actionLabel}<Icon name={inline ? "chevron-down" : "arrow-right"} size={14}/></button>
    {expanded && inline}
  </div>;
}
