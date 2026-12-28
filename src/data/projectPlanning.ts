import { taskKey } from './collaboration';
import type { TaskDue } from './intelligence';
import { instant, timeInZone } from './timeline';
import type { Snapshot } from './types';

export const priorityLevels = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5'] as const;
export type TaskPriority = typeof priorityLevels[number];
export interface PlannedTask {
  start?: string;
  end?: string;
  priority?: TaskPriority;
  information?: string;
  conclusion?: string;
  deliverable?: string;
  researchSourceId?: string;
  milestone?: boolean;
}
export interface PriorityAssessment {
  taskId:string;
  itemId?:string;
  status:'queued'|'question'|'retry'|'ranked';
  executionInputId?:string;
  question?:string;
  answer?:string;
  reason?:string;
  history?:{question:string;answer:string}[];
  backfill?:boolean;
  attempts?:number;
  retryAt?:number;
}

export interface ProjectPlanning {
  log?:import('./projectLog').ProjectLogEntry[];
  outlines?:import('./projectOutlines').ProjectOutline[];
  approvedOutlines?:import('./projectOutlines').ApprovedOutline[];
  subprojects?:import('./subprojects').Subproject[];
  priorityAssessments?:Record<string,PriorityAssessment>;
  revision: number;
  tasks: Record<string, PlannedTask>;
  /** Optional calendar links. These never affect assignment or dispatch. */
  scheduleAfter?: Record<string,string>;
  order?: string[];
  changes?: {eventId:string;key:string;fields:PlannedTask;previous?:PlannedTask}[];
}
// The explicit confirmation owns dispatch once the user has answered. The
// schedule scanner must not race it or send an unanswered task on recovery.
export function taskConfirmationHoldsSchedule(snapshot:Snapshot,taskId:string) {
  const plan=snapshot.projectPlanning, assessment=plan?.priorityAssessments?.[taskId];
  if (assessment?.executionInputId && snapshot.tasks[taskId]?.noteWork?.recoveredStartInputId===assessment.executionInputId) return false;
  return !!assessment && (!!assessment.executionInputId || assessment.status==='question' && !plan?.tasks[taskId]?.priority);
}

export type PlanningResult = import('./types').CommandResult & {subprojectId?:string};
export type PlanningEdit =
  | import('./workIntake').WorkIntakeEdit
  | import('./projectLog').ProjectLogEdit
  | import('./projectOutlines').OutlineEdit
  | import('./subprojects').SubprojectEdit
  | { kind: 'task'; taskId: string; itemId?: string; fields: PlannedTask; expectedRevision: number; cascadeStamp?:string; scheduleAfter?:string|null; expectedSpecRevision?: number; criteria?: string[]; deadline?: { expected: TaskDue | null; time?: string } }
  | { kind: 'appointment'; planId: string; date: string; time?: string; expectedRevision: number;
      expected: { date: string; start: string; timing: 'immediate' | 'scheduled'; reminderAt?: string } }
  | { kind: 'order'; order: string[]; expectedRevision: number };

const dayMs = 86400000;
export function dateDay(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const day = Date.parse(value + 'T00:00:00Z') / dayMs;
  if (Number.isFinite(day) && dayText(day) === value) return day;
}
export function dayText(day: number) {
  return new Date(day * dayMs).toISOString().slice(0, 10);
}
export function optionalDate(value?: string) {
  if (!value) return undefined;
  if (dateDay(value) === undefined) throw Error('请选择有效日期');
  return value;
}

const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function setPlanningDeadline(snapshot: Snapshot, edit: Extract<PlanningEdit, {kind:'task'}>, end?: string) {
  if (!edit.deadline) return;
  const task = snapshot.tasks[edit.taskId];
  if (edit.itemId || !task || !end) throw Error('请选择主任务的截止日期');
  const {expected, time} = edit.deadline;
  const prior = task.due;
  if (!('expected' in edit.deadline) || (prior?.date ?? null) !== (expected?.date ?? null) ||
      prior?.time !== expected?.time || prior?.precision !== expected?.precision || prior?.period !== expected?.period)
    throw Error('任务截止时间已变化，请重新打开日历');
  if (time === undefined && prior?.precision === 'period' && prior.period) {
    const label = {morning:'上午', afternoon:'下午', evening:'傍晚', night:'晚上'}[prior.period];
    task.due = {...prior, date:end, rawText:end + ' ' + label};
    return;
  }
  const clock = time ?? (prior?.precision === 'time' ? prior.time : '') ?? '';
  if (clock !== '') {
    if (typeof clock !== 'string' || !clockTime.test(clock)) throw Error('任务截止时间无效');
    instant(clock, end, snapshot.project.timeZone);
  }
  task.due = clock ? {date:end, precision:'time', time:clock, rawText:end+' '+clock}
    : {date:end, precision:'date', rawText:end};
}

/** Legacy appointments belong to a project but have no backing task. */
export function rescheduleAppointment(snapshot: Snapshot, edit: Extract<PlanningEdit, {kind:'appointment'}>) {
  const plan = snapshot.plans.find(row => row.id === edit.planId && !row.cancelled && !row.taskId && !row.workItemId);
  const {expected, date, time} = edit;
  if (!plan || !expected || (plan.date ?? snapshot.date) !== expected.date ||
      plan.start !== expected.start || (plan.timing ?? 'scheduled') !== expected.timing ||
      plan.reminder?.at !== expected.reminderAt) throw Error('日程已变化，请重新打开日历');
  if (dateDay(date) === undefined || (time !== undefined && (typeof time !== 'string' || time && !clockTime.test(time))))
    throw Error('请选择有效的日期和时间');
  const zone = snapshot.project.timeZone ?? 'Asia/Shanghai';
  if (plan.timing === 'immediate') {
    if (time === '') delete plan.reminder;
    else if (time !== undefined) plan.reminder = {source:'manual', at:instant(time, date, zone)};
    else if (plan.reminder && plan.reminder.source !== 'default') {
      const original = Date.parse(plan.reminder.at);
      const minute = Date.parse(instant(timeInZone(original, zone), date, zone));
      const at = new Date(minute + ((original % 60000) + 60000) % 60000).toISOString();
      plan.reminder = {source:'manual', at};
    }
  } else {
    const start = time ?? plan.start;
    if (!clockTime.test(start)) throw Error('已排入日程的事项需要开始时间');
    instant(start, date, zone);
    plan.start = start;
  }
  plan.date = date;
}
export function planningTask(snapshot: Snapshot, taskId: string, itemId?: string): PlannedTask {
  const own = snapshot.projectPlanning?.tasks[taskKey(taskId, itemId)];
  const oldDue = !itemId ? snapshot.tasks[taskId]?.due?.date : undefined;
  return own ?? (oldDue && dateDay(oldDue) !== undefined ? { end: oldDue } : {});
}
export function validatePlannedTask(value: PlannedTask): PlannedTask {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('任务信息无效');
  const start = optionalDate(value.start), end = optionalDate(value.end);
  if (start && end && end < start) throw Error('结束日期不能早于开始日期');
  const priority = value.priority || undefined;
  if (priority && !priorityLevels.includes(priority)) throw Error('任务优先级无效');
  const field = (text?: string) => {
    if (typeof text === 'string' && text.length <= 8000) return text.trim() || undefined;
    if (text !== undefined) throw Error('每项任务信息最多 8000 字');
  };
  if(value.milestone!==undefined && typeof value.milestone!=='boolean') throw Error('里程碑标记无效');
  const source = field(value.researchSourceId);
  return { start, end, priority, information: field(value.information), conclusion: field(value.conclusion), deliverable: field(value.deliverable), researchSourceId:source?.slice(0,200),milestone:value.milestone || undefined };
}

export type GanttScale = 'day' | 'week' | 'month';
export interface GanttColumn { label: string; start: number; end: number }
function monthStart(day: number, offset = 0) {
  const date = new Date(day * dayMs);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.valueOf() / dayMs;
}
export function ganttColumns(day: number, scale: GanttScale, offset = 0): GanttColumn[] {
  const label = (day: number) => dayText(day).slice(5).replace('-', '/');
  if (scale === 'month') return Array.from({length: 6}, (_, i) => {
    const start = monthStart(day, offset * 6 + i);
    return { label: dayText(start).slice(0, 7), start, end: monthStart(start, 1) };
  });
  const step = scale === 'week' ? 7 : 1;
  const count = scale === 'week' ? 6 : 14;
  const base = scale === 'week' ? day - ((new Date(day * dayMs).getUTCDay() + 6) % 7) : day;
  return Array.from({length:count}, (_, i) => {
    const start = base + (offset * count + i) * step;
    return { label: step === 1 ? label(start) : label(start) + '–' + label(start + 6), start, end: start + step };
  });
}
export function shiftPlannedTask(task: PlannedTask, delta: number, edge: 'move' | 'start' | 'end'): PlannedTask {
  const start = dateDay(task.start);
  const end = dateDay(task.end);
  if (start === undefined || end === undefined) return task;
  const nextStart = edge === 'end' ? start : Math.min(start + delta, edge === 'move' ? end + delta : end);
  const nextEnd = edge === 'start' ? end : Math.max(end + delta, nextStart);
  return {...task, start: dayText(nextStart), end: dayText(nextEnd)};
}
