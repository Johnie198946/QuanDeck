import type { Session, Snapshot, Task } from './types';

/** Ownership is independent of dispatch. Only an execution in this exact
 * project and task scope can supply a live status or a reply. */
export function isTaskExecution(snapshot:Snapshot, session:Session|undefined, taskId:string, itemId?:string) {
  const run=session?.runtime;
  return !!session && !session.linkedAsHistory && session.taskId===taskId &&
    run?.purpose==='execution' && run.projectId===snapshot.project.id &&
    run.taskId===taskId && run.workItemId===itemId;
}

/** Select the current attempt before inspecting its admission or outcome.
 * A retry must never keep showing the previous attempt's status. */
export function rootExecution(snapshot:Snapshot, task:Task) {
  let current:Session|undefined;
  for (const id of task.sessionIds) {
    const session=snapshot.sessions[id];
    if (!isTaskExecution(snapshot,session,task.id)) continue;
    if (task.parallel && task.parallel.merge?.sessionId!==id) continue;
    if (!current || (session.startedAt||session.lastActivity)>=(current.startedAt||current.lastActivity)) current=session;
  }
  return current;
}

export function activeExecution(snapshot:Snapshot,taskId:string) {
  const row=snapshot.collaboration?.tasks[taskId];
  const claim=row?.activeRunId && snapshot.collaboration?.runs[row.activeRunId];
  if (claim && claim.key===taskId && claim.purpose==='execution' &&
      claim.claimEpoch===row.claimEpoch && claim.specRevision===row.specRevision) return claim;
}

/** A newer admitted ledger claim supersedes a stopped failure for display only.
 * Source history remains intact. Unknown admission, outstanding requests and live
 * old processes must never disappear merely because another session exists. */
export function supersededStoppedSession(snapshot: Snapshot, session: Session): boolean {
  const meta = session.runtime, binding = meta?.collaboration;
  if (!meta || !binding || meta.stoppedConfirmed !== true || session.dispatchPhase === 'unknown' ||
      !['failed', 'cancelled'].includes(session.status) || meta.request || Object.keys(meta.requests ?? {}).length) return false;
  const previous = snapshot.collaboration?.runs[binding.runId];
  if (!previous || previous.sessionId !== session.id || previous.claimEpoch !== binding.claimEpoch) return false;
  return Object.values(snapshot.sessions).some(next => {
    const current = next.runtime, claim = current?.collaboration;
    if (!current || !claim || next.dispatchPhase !== 'acknowledged' || !next.source?.sessionId ||
        claim.projectId !== binding.projectId || claim.taskId !== binding.taskId || claim.workItemId !== binding.workItemId ||
        current.purpose !== meta.purpose || claim.claimEpoch <= binding.claimEpoch ||
        current.purpose === 'discussion' && (current.planId !== meta.planId || current.scope !== meta.scope)) return false;
    const run = snapshot.collaboration?.runs[claim.runId];
    return !!run && run.sessionId === next.id && run.key === previous.key && run.claimEpoch === claim.claimEpoch;
  });
}
