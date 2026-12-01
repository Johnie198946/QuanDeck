import { useEffect, useRef } from 'react';
import { flattenOverview, overviewProject, type OverviewNode } from '../../src/data/overviewTree';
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

/** Move keyboard and reading position to the selected detail, including when the tree stacks above it. */
export function useMonitorTaskArrival(entry: (TaskSource & {monitorArrival?: number}) | undefined, view: string, current?: OverviewNode) {
  const layout = useRef<HTMLDivElement>(null);
  const arrived = useRef<number | undefined>(undefined);
  const arrival = entry?.monitorArrival;
  const exact = !!entry && sameSource(entry, current);
  useEffect(() => {
    if (!arrival || arrived.current === arrival || view !== 'tasks' || !exact) return;
    const frame = requestAnimationFrame(() => {
      const panel = layout.current?.querySelector<HTMLElement>('article.qp-task');
      const heading = panel?.querySelector<HTMLElement>('.qp-task-heading h2');
      if (!panel || !heading) return;
      arrived.current = arrival;
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
      const bounds = heading.getBoundingClientRect();
      const tree = layout.current?.querySelector('.qp-tree')?.getBoundingClientRect();
      const belowTree = tree && panel.getBoundingClientRect().top >= tree.bottom - 1;
      if (belowTree || bounds.top < 0 || bounds.bottom > window.innerHeight) {
        panel.scrollIntoView({block: 'start', inline: 'nearest', behavior: 'instant'});
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [arrival, view, exact]);
  return layout;
}
