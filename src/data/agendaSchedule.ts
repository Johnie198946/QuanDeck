import {planRoots,pathLabel,taskScope,writtenProgress} from './projections/projectProgress';
import { isAgentTaskPlan, taskScheduleAt, taskReminder, type AgentReminder } from './agentScheduleTime';
import { noteDueEndsDay } from './noteTodos';
import type { KnowledgeNote } from './knowledgeNotes';
import { agentScheduleProgress, mergeScheduleProgress, type AgendaProgress } from './agentScheduleProgress';
import { dateInZone, dayBounds, instant, planFinished, timeInZone } from './timeline';
import type { PlanItem, Snapshot } from './types';
import { taskCloseouts } from './taskCloseout';
import { currentReceiptRepair } from './automaticReceiptRepair';

export type AgendaEntry = {
  key: string;
  title: string;
  source: string;
  subproject?: string;
  /** Original due/start instant. Carrying a row forward never rewrites the source schedule. */
  at: number;
  end?: number;
  dayEnd?: true;
  timing?: PlanItem['timing'];
  calendarEvent?: PlanItem['calendarEvent'];
  timeSource?: Exclude<AgentReminder['source'], 'default'>;
  remindAt?: number;
  reminderSourceKey?: string;
  startedAt?: number;
  createdAt?: number;
  done: boolean;
  cancelled?: true;
  followup?: true;
  linkedId?: string;
  parentKey?: string;
  progressId?: string;
  completedAt?: string;
  progress?: AgendaProgress[];
  taskUpdate?: {status:string; text:string; artifactId?:string};
} & ({ noteId: string; todoId: string } | { projectId: string; planId: string; taskId?: string });

export function scheduleEntries(notes: KnowledgeNote[], projects: Snapshot[]): AgendaEntry[] {
  const entries: AgendaEntry[] = [];
  const dayEndNotes = new Map<string,number>();
  for (const note of notes) {
    for (const todo of Array.isArray(note.todos) ? note.todos : []) {
      if (!todo?.id || typeof todo.text !== 'string') continue;
      const at = Date.parse(todo.dueAt);
      if (!Number.isFinite(at)) continue;
      const dayEnd = noteDueEndsDay(todo,note.updatedAt);
      const key = 'note:' + note.id + ':' + todo.id;
      if (dayEnd) dayEndNotes.set(key,at);
      const legacy = todo.followup;
      const history = legacy?.progress?.map(row => ({...row, id:'legacy:'+row.id})) ?? [];
      if (legacy?.note && todo.completedAt)
        history.push({id:'legacy-note:'+todo.id,text:legacy.note,at:todo.completedAt});

      entries.push({ ...(dayEnd && {dayEnd:true}), key, noteId: note.id, todoId: todo.id,
        ...(todo.follows && {followup: true, linkedId: todo.id, progressId: todo.follows.progressId,
          parentKey: (todo.follows.legacy ? 'followup:' : 'note:') + note.id + ':' + todo.follows.parentId}),
        title: todo.scheduleTitle ?? todo.text, source: note.title || '未命名笔记', at, done: !!todo.completedAt, completedAt: todo.completedAt, progress: mergeScheduleProgress(todo.progress,history) });
    }
  }
  for (const project of projects) {
    if (project.project.deletedAt) continue;
    const closeouts = project.plans.some(plan=>isAgentTaskPlan(project,plan)) ? taskCloseouts(project) : undefined;
    const agentProgress = closeouts && agentScheduleProgress(project.collaboration);
    const resolvePlan=planRoots(project);
    for (const plan of project.plans) {
      if (plan.cancelled) continue;
      let at: number;
      try { at = taskScheduleAt(project,plan); }
      catch { continue; } // One obsolete time, including a skipped DST hour, cannot hide other items.
      if (!Number.isFinite(at)) continue;
      const task = plan.taskId ? project.tasks[plan.taskId] : undefined;
      const parentId=resolvePlan(plan)?.taskId;
      const parent=parentId?project.tasks[parentId]:undefined;
      const scope=parent && taskScope(project,parent);
      const additions:AgendaProgress[]=parent?writtenProgress(parent).map(({id,at,text})=>({id,at,text,source:'progress'})):[];
      const current = task && closeouts && isAgentTaskPlan(project,plan) ? closeouts.get(task.id)?.root : undefined;
      const record = task && project.collaboration?.tasks[task.id];
      const cancelled = task?.schedulePlanId===plan.id && !current?.accepted && (!!task?.manualClosure || record?.archived || record?.status === 'cancelled');
      const repair = current?.artifactId && !current.accepted && !cancelled ? currentReceiptRepair(project, task!.id) : undefined;
      const legacyDone=!!current && !current.pending && !current.needsUpdate && !current.returned &&
        !cancelled && (!!record?.legacyCompletion || !!task?.completion && (!record || record.status==='done' && !current.artifactId));
      const status = plan.completedAt ? '日程已完成' : current?.query ? current.query.label : current?.accepted ? '已完成' : legacyDone ? '已记录完成' : cancelled ? '已取消'
        : repair?.state === 'needs_help' || record?.status === 'blocked' ? '受阻'
        : repair?.state === 'pending' || repair?.state === 'sent' ? '补齐中'
        : record?.status === 'running' ? '进行中' : current?.returned ? '待返工' : current?.label;
      const fact = plan.completedAt ? plan.outcomeText ?? '' : current?.query ? current.query.text : cancelled ? task?.manualClosure?.note ?? '' : repair?.reason || record?.blockReason || '';
      const item = plan.taskId && plan.workItemId ? project.orchestrations?.[plan.taskId]?.items[plan.workItemId] : undefined;
      if (plan.taskId && !task || plan.workItemId && !item || item?.status === 'cancelled') continue;
      const completion = plan.completedAt ?? current?.query?.confirmedAt ?? (legacyDone ? task?.completion?.at : current ? current.accepted && project.collaboration?.reviews.find(review=>review.submissionId===record?.latestSubmissionId && review.verdict==='accepted')?.at || undefined : (item ? item.completedAt : task?.completion?.at));
      // A legacy completion recorded only as HH:mm has no reliable calendar day.
      const completedAt = completion && /^\d{4}-\d\d-\d\dT/.test(completion) && Number.isFinite(Date.parse(completion)) ? completion : undefined;
      const reminder = plan.timing === 'immediate' ? (task ? taskReminder(project,task,plan) : plan.reminder) : undefined;
      const sourceKey = reminder?.source === 'note' ? reminder.sourceKey : undefined;
      const dayEnd = Date.parse(plan.scheduleDayEndAt ?? '') === at || (sourceKey && dayEndNotes.get(sourceKey) === at);
      entries.push({ ...(dayEnd && {dayEnd:true}), key: 'plan:' + project.project.id + ':' + plan.id, projectId: project.project.id, planId: plan.id, taskId: plan.taskId,
        ...(plan.follows && {followup: true, linkedId: plan.id, progressId: plan.follows.progressId, parentKey: 'plan:'+project.project.id+':'+plan.follows.parentId}),
        ...(plan.calendarEvent && {calendarEvent:plan.calendarEvent}), title: plan.scheduleTitle ?? (current ? plan.title : item?.title ?? task?.title ?? plan.title), source: scope?pathLabel(scope):project.project.name, ...(scope?.subprojectName && {subproject:scope.subprojectName}), at, ...(plan.timing && {timing:plan.timing}),
        ...(reminder && reminder.source !== 'default' && {remindAt:at,timeSource:reminder.source,reminderSourceKey:sourceKey}),
        ...(plan.timing==='immediate' && task?.firstExecutionAt && {startedAt:Date.parse(task.firstExecutionAt)}), ...(plan.follows || !plan.minutes ? {} : { end: at + plan.minutes * 60000 }),
        ...(current && plan.timing === 'immediate' && task && {createdAt: Date.parse(task.createdAt)}),
        ...(current && status && {taskUpdate:{status,text:fact.split(/[。！？\n]/u)[0].slice(0,80),artifactId:!repair && (current.pending || current.accepted) ? current.artifactId : undefined}}),
        ...(cancelled && {cancelled: true as const}), done: !!plan.completedAt || (current ? (current.accepted || !!current.query?.confirmed || legacyDone) : planFinished(plan, project)), completedAt, progress: mergeScheduleProgress(plan.progress, [...additions,...(current && task ? agentProgress?.get(task.id)??[] : [])]) });
    }
  }
  return entries.sort((a, b) => Number(a.done) - Number(b.done) || a.at - b.at || a.key.localeCompare(b.key));
}

export function overdueScheduleDays(at: number, now: number, zone: string) {
  return Math.max(0, (Date.parse(dateInZone(now, zone)) - Date.parse(dateInZone(at, zone))) / 86400000);
}

export function carriedScheduleAt(at: number, day: string, zone: string) {
  if (dateInZone(at, zone) >= day) return at;
  const time = timeInZone(at, zone);
  try { return Date.parse(instant(time, day, zone)); }
  catch {
    // A clock can skip a whole hour when daylight saving starts. Use the first available minute after the gap.
    const [start, end] = dayBounds(day, zone);
    for (let t = start; t < end; t += 60000) if (timeInZone(t, zone) > time) return t;
    return end;
  }
}
