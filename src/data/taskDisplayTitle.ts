import type { PlanItem, Task } from './types';

const sourceHeading = /^(?:(?:源代码|源码(?:目录)?|代码路径|项目路径|工作目录|工作树|worktree|source\s*(?:code|directory))\s*[:：]|(?:\/|~\/|[A-Za-z]:[\\/])\S)/i;

export function inboxHeading(value: string) {
  const title = value.trim();
  return title && !sourceHeading.test(title) ? title : undefined;
}

// Older note dispatches used the first line, even when it only described a folder.
export function taskDisplayTitle(task: Task, resultTitles: readonly string[]) {
  const title = inboxHeading(task.title);
  if (title) return title;
  for (const candidate of resultTitles) {
    const resultTitle = inboxHeading(candidate);
    if (resultTitle) return resultTitle;
  }
  const source = task.inputs?.find(input => input.noteSource);
  const text = source?.noteSource?.selection?.quote || source?.text || task.originalTitle || '';
  const requirement = text.match(/(?:^|\n)\s*(?:需求|任务目标|目标|要求)\s*[:：]\s*([^\n]+)/)?.[1];
  const wording = requirement || text.split(/\r?\n/).map(line => line.trim()).find(line =>
    line && !sourceHeading.test(line) && !line.startsWith('来自笔记《'));
  return wording || '查看任务需求';
}

// A legacy note task may have inherited its source directory as a title.
// Display the same selection as its task drawer without renaming any user's records.
export function noteLinkedTaskTitle(task: Task) {
  return task.inputs?.some(input => input.noteSource) ? taskDisplayTitle(task, []) : task.title;
}

export function progressPlanTitle(plan: PlanItem, task?: Task, fallback = plan.title) {
  if (plan.scheduleTitle != null) return plan.scheduleTitle;
  if (task && !plan.workItemId && !plan.follows && fallback === task.title) return noteLinkedTaskTitle(task);
  return fallback;
}
