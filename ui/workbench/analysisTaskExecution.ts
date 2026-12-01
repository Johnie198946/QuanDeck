import type { InboxRow } from '../../src/components/projects/agentInboxData';
import { canRetryDispatch } from '../../src/data/dispatchRecovery';
import { taskKey } from '../../src/data/collaboration';
import type { Snapshot, Task } from '../../src/data/types';

type RunPhase = 'starting'|'running'|'completed'|'blocked';
export interface AnalysisTaskEvent {
  id: string;
  at: string;
  phase: RunPhase;
  activity: string;
  percent: number | null;
  detail?: string;
}
export interface AnalysisTaskRun {
  phase: RunPhase;
  percent: number | null;
  activity: string;
  mode: 'local'|'agent';
  result?: string;
  error?: string;
  awaitingReceipt?: boolean;
  updatedAt: string;
  method?: {source?: string; tool: string; logic?: string};
  events?: AnalysisTaskEvent[];
}

export function analysisAdmission(project:Snapshot,task:Task,row?:InboxRow,itemId?:string) {
  const scope=taskKey(task.id,itemId), owner=project.collaboration?.tasks[scope];
  const item=itemId?project.orchestrations?.[task.id]?.items[itemId]:undefined;
  const sessions=Object.values(project.sessions).filter(session=>!session.linkedAsHistory && session.taskId===task.id && (session.runtime
    ? session.runtime.projectId===project.project.id && session.runtime.purpose==='execution' && session.runtime.workItemId===itemId
    : session.origin==='dispatch' && (!itemId || session.id===row?.session?.id)));
  const latest=sessions.sort((a,b)=>(b.startedAt||b.lastActivity).localeCompare(a.startedAt||a.lastActivity))[0];
  const claim=owner?.activeRunId && project.collaboration?.runs[owner.activeRunId];
  const failedClaim=claim && claim.status==='failed' && latest?.runtime?.collaboration?.runId===claim.id;
  const active=!!(task.manualClosure || task.completion || owner?.archived || owner?.activeRunId && !failedClaim || row?.results.length ||
    ['done','cancelled','in_review','running'].includes(owner?.status??'') || item?.status==='done' || item?.status==='cancelled');
  const retrySession=!active && latest && canRetryDispatch(latest) && sessions.every(s=>s===latest ||
    !['running','queued','pending','waiting_reply','waiting_permission'].includes(s.status)) ? latest:undefined;
  const recorded=sessions.length || (item?item.attemptIds.length:task.firstExecutionAt||task.sessionHistory?.length) ||
    Object.values(project.collaboration?.runs??{}).some(run=>run.purpose==='execution' && run.key===scope);
  return {mayStart:!active && !recorded,retrySession};
}
