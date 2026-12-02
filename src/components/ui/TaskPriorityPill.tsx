import type { TaskPriority } from '../../data/projectPlanning';
import './task-priority-pill.css';

export function TaskPriorityPill({priority,showUnset=false}:{priority?:TaskPriority;showUnset?:boolean}) {
  return priority ? <span className="qd-priority-pill" data-priority={priority} aria-label={'优先级 '+priority}>{priority}</span> : showUnset ? <span className="qd-priority-pill" title="此任务尚未设置优先级">未设优先级</span> : null;
}
