import {dailyExcerpt, type DailyReport} from './dailyWorkReport';
import {reportFactLabel, type ReportFact} from './workReport';
import type {WeeklyFact} from './weeklyWorkFacts';

type Series = {id: string; title: string; items: ReportFact[]};
export type ReviewProject = {
  id: string; name: string; rows: ReportFact[]; tasks: number; checks: ReportFact[];
  groups: Map<string, {name: string; tasks: Map<string, Series>}>;
};

export const factTime = (row: ReportFact) => Date.parse(row.at || row.date) || 0;
export const weeklyKind = (row: ReportFact) => (row as Partial<WeeklyFact>).weeklyKind;
export function showsProgress(row: ReportFact) {
  if (row.discarded || row.manual || row.privateMemo || ['plan', 'created', 'started'].includes(row.action ?? '')) return false;
  const weekly = weeklyKind(row);
  return weekly ? ['progress', 'milestone', 'submitted', 'accepted', 'completed', 'outcome'].includes(weekly)
    : ['progress', 'submission', 'accepted', 'revision', 'done'].includes(row.kind);
}
export const taskCount = (rows: ReportFact[]) =>
  new Set(rows.filter(row => row.task && row.project).map(row => JSON.stringify([row.project, row.task]))).size;

/** A checkpoint may appear both as a topic and as an explicit next step. */
export function visibleReportRows(rows: ReportFact[], day?: DailyReport) {
  rows = rows.filter(row => !row.privateMemo);
  if (!day) return rows;
  const admitted = new Set(Object.values(day).flat().flatMap(topic => topic.rows.map(row => row.id)));
  return rows.filter(row => admitted.has(row.id));
}

function needsCheck(row: ReportFact, recent: ReportFact[]) {
  if (row.kind !== 'block' && row.kind !== 'revision') return false;
  return !recent.some(other => {
    if ((other.discarded || other.manual) && !other.item && factTime(other) >= factTime(row)) return true;
    if (row.delivery && row.delivery !== other.delivery) return false;
    if (row.item && other.item && row.item !== other.item) return false;
    if (other.kind === 'block' || other.kind === 'revision') return true;
    if (factTime(other) <= factTime(row)) return false;
    return ['accepted', 'submission', 'done'].includes(other.kind) ||
      ['cancelled', 'closed'].includes(weeklyKind(other) ?? '') ||
      (row.kind === 'block' && (other.action === 'reply' || weeklyKind(other) === 'progress'));
  });
}

/** Keep task, work item and delivery identity. They cannot be inferred from the displayed title. */
export function reviewProjects(rows: ReportFact[]): ReviewProject[] {
  const projects = new Map<string, ReviewProject>();
  const points = rows.filter(row => !row.privateMemo && row.project && row.task && !row.task.startsWith('planning:') &&
    (row.progressSource || ['progress', 'done', 'block', 'revision', 'submission', 'accepted', 'decision'].includes(row.kind)));
  points.sort((a, b) => factTime(b) - factTime(a));
  for (const point of points) {
    const id = point.project!, groupId = point.subproject ?? '', taskId = point.task!;
    const project: ReviewProject = projects.get(id) ?? {
      id, name: point.projectName || '项目', groups: new Map(), rows: [], tasks: 0, checks: [],
    };
    const group = project.groups.get(groupId) ?? {name: point.subprojectName || '直属任务', tasks: new Map<string, Series>()};
    if (!group.tasks.has(taskId)) project.tasks++;
    const series = group.tasks.get(taskId) ?? {title: point.taskTitle || point.title, id: taskId, items: [] as ReportFact[]};
    if (needsCheck(point, series.items)) project.checks.push(point);
    series.items.push(point);
    group.tasks.set(taskId, series);
    project.groups.set(groupId, group);
    project.rows.push(point);
    projects.set(id, project);
  }
  return [...projects.values()];
}

// Acceptance this month and acceptance of this month's submissions are different sets.
export function deliveryReview(rows: ReportFact[]) {
  const key = (row: ReportFact) => JSON.stringify([row.project, row.delivery]);
  function distinct(kind: 'accepted' | 'submission') {
    const index = new Map<string, ReportFact>();
    for (const row of rows) {
      if (row.privateMemo || row.manual || row.discarded || !row.delivery || row.kind !== kind) continue;
      const previous = index.get(key(row));
      if (!previous || factTime(row) > factTime(previous)) index.set(key(row), row);
    }
    return index;
  }
  const approved = distinct('accepted');
  const submitted = [...distinct('submission').values()];
  const matched: ReportFact[] = [], outstanding: ReportFact[] = [];
  for (const row of submitted) {
    const approval = approved.get(key(row));
    if (approval && (approval.version !== undefined && row.version !== undefined
      ? approval.version >= row.version : factTime(approval) >= factTime(row))) matched.push(approval);
    else outstanding.push(row);
  }
  return {submitted, accepted: [...approved.values()], matched, outstanding};
}

export function nextCheck(row: ReportFact) {
  if (row.kind === 'revision') return '核对修订与重交记录';
  if (row.action === 'waiting' || weeklyKind(row) === 'waiting') return '核对后续回复';
  if (row.kind === 'block') return '核对后续执行结果';
  return dailyExcerpt(row.nextSteps?.[0] || row.unresolved?.[0] || '', 42);
}

export const shortEvent = reportFactLabel;
