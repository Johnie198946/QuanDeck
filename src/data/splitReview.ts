import type {Snapshot,Task} from './types';

// A historical split had no review step. Only unchanged, unstarted rows can
// be set aside. The original task, schedule, quote and files stay intact.
export function needsSplitReview(snapshot:Snapshot,task?:Task):task is Task & {breakdownKey:string} {
  if(!task?.breakdownKey || task.splitApproval || task.firstExecutionAt || task.sessionIds.length ||
    task.inputs?.length!==1 || !task.inputs[0].noteSource || task.personalRecords?.length || task.completion ||
    task.manualClosure || task.scheduleDispatch || task.due || snapshot.projectPlanning?.tasks[task.id])return false;
  const record=snapshot.collaboration?.tasks[task.id];
  return !!record && record.status==='ready' && record.version===1 && record.specRevision===1 &&
    !record.archived && !record.activeRunId && !record.dependencies.length && !record.latestSubmissionId &&
    !record.acceptedArtifactId && !snapshot.plans.some(p=>p.taskId===task.id && (p.completedAt||p.progress?.length||p.reminder?.source==='manual'||p.timing==='scheduled'));
}
export function splitReviewRows(snapshot:Snapshot) {
  return Object.values(snapshot.tasks).filter(t=>needsSplitReview(snapshot,t));
}
