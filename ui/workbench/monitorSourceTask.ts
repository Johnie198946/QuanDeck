import { flattenOverview, overviewProject } from '../../src/data/overviewTree';
import type { Snapshot } from '../../src/data/types';

interface TaskSource {
  projectId: string;
  taskId?: string;
  itemId?: string;
}

function sameSource(a: TaskSource, b?: TaskSource) {
  return !!b && a.projectId === b.projectId && a.taskId === b.taskId && a.itemId === b.itemId;
}

export function canOpenMonitorTask(snapshot: Snapshot, target: TaskSource) {
  return !!target.taskId && snapshot.project.id === target.projectId && !snapshot.project.deletedAt &&
    flattenOverview(overviewProject(snapshot).children).some(node => sameSource(target, node));
}
