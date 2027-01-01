import { splitReviewRows } from './splitReview';
import { taskCloseouts } from './taskCloseout';
import { businessTaskFilter } from './projectWorkflow';
import type { Snapshot } from './types';

/** Read-only projections: planning runs remain in the ledger and discussion history. */
export function businessTasks(snapshot: Snapshot) {
  const include = businessTaskFilter(snapshot);
  return Object.values(snapshot.tasks).filter(task => include(task.id));
}

// A group created solely by unconfirmed, legacy work is not shared context.
export function visibleSubprojects(snapshot: Snapshot, tasks = businessTasks(snapshot)) {
  const held = new Set(splitReviewRows(snapshot).map(task => task.subprojectId));
  const active = new Set(tasks.map(task => task.subprojectId));
  return (snapshot.projectPlanning?.subprojects ?? []).filter(group => !held.has(group.id) || active.has(group.id));
}

export function businessJournal(snapshot: Snapshot, filter: 'all' | 'active' | 'done' = 'all', closeouts=taskCloseouts(snapshot)) {
  const include = businessTaskFilter(snapshot);
  const businessBlocks = snapshot.journal.blocks.filter(block => {
    if (block.kind === 'task') return !!snapshot.tasks[block.taskId] && include(block.taskId);
    if (block.kind === 'session') {
      const session = snapshot.sessions[block.sessionId];
      const taskId = session?.runtime?.taskId ?? session?.taskId;
      return !taskId || include(taskId);
    }
    return true;
  });
  const taskBlocks = businessBlocks.filter(block => block.kind === 'task');
  const completed = taskBlocks.filter(block => !!closeouts.get(block.taskId)?.done).length;
  return {
    total: taskBlocks.length,
    completed,
    blocks: businessBlocks.filter(block => block.kind !== 'task' || filter === 'all' ||
      (!!closeouts.get(block.taskId)?.done) === (filter === 'done')),
  };
}
