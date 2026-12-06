import {taskKey} from '../../data/collaboration';
import {planningTask} from '../../data/projectPlanning';
import type {Snapshot} from '../../data/types';
import {TaskPriorityPill} from './TaskPriorityPill';

export function TaskPriorityStatus({snapshot,taskId,itemId}:{snapshot:Snapshot; taskId:string; itemId?:string}) {
  const assessment=snapshot.projectPlanning?.priorityAssessments?.[taskKey(taskId,itemId)];
  const priority=planningTask(snapshot,taskId,itemId).priority;
  if (priority) return <TaskPriorityPill priority={priority}/>;
  if (!assessment || assessment.status==='question') return null;
  return <span className="qd-priority-pending" title={assessment.reason}>
    {assessment.status==='retry'?'等待重试':'正在评估优先级'}
  </span>;
}
