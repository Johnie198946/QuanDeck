import { localValues } from '../integration/protectedStorage';
import { activeExecution, isTaskExecution, rootExecution } from './sessionHistory';
import { dateInZone, instant, timeInZone } from './timeline';
import type { PlanItem, Snapshot, Task } from './types';

export interface AgentReminder {
  at: string;
  source: 'note' | 'deadline' | 'default' | 'manual';
  sourceKey?: string;
}

/** A saved note is a personal arrangement until an owner or a real root dispatch identifies an Agent. */
export function isAgentTaskPlan(project:Snapshot,plan:PlanItem) {
  const task=plan.taskId && project.tasks[plan.taskId];
  if (!task || plan.workItemId || plan.follows || task.schedulePlanId!==plan.id) return false;
  const record=project.collaboration?.tasks[task.id];
  if (task.owner==='agent' || record?.owner==='agent' || task.scheduleDispatch?.agentId) return true;
  // Project dispatch keeps the person responsible for the task. A run
  // attached later still belongs to its original calendar entry.
  if (rootExecution(project,task) || task.parallel?.members.some(member=>
    member.sessionId && isTaskExecution(project,project.sessions[member.sessionId],task.id,member.id))) return true;
  return !!activeExecution(project,task.id) || (task.owner!=='me' && !!task.noteWork?.agentId);
}

export function noteReminder(noteId:string,todoId:string,dueAt:unknown): AgentReminder | undefined {
  if (typeof dueAt!=='string' || !Number.isFinite(Date.parse(dueAt))) return;
  return {at:new Date(dueAt).toISOString(),source:'note',sourceKey:'note:'+noteId+':'+todoId};
}

// Older task registrations kept the note/todo IDs but did not copy its due time.
// Resolve only exact IDs; absent, deleted or unreadable sources fall back to the task itself.
export function historicalNoteReminders() {
  const reminders=new Map<string,AgentReminder>();
  try {
    const library=JSON.parse(localValues.getItem('quandeck.personal-knowledge.v1') ?? 'null');
    for (const note of Array.isArray(library?.notes) ? library.notes : []) {
      if (!note?.id || !Array.isArray(note.todos) || library.deletedNoteIds?.includes(note.id)) continue;
      for (const todo of note.todos) {
        const value=todo?.id && noteReminder(note.id,todo.id,todo.dueAt);
        if (value) reminders.set(value.sourceKey!,value);
      }
    }
  } catch { /* Project tasks remain readable if the old note library cannot be recovered. */ }
  return reminders;
}

// Keep a date-only deadline distinct from a notification time. A reminder
// may use the end of the day, but that clock time was never promised.
export function taskDeadline(project:Snapshot,task:Task){
  const date=project.projectPlanning?.tasks[task.id]?.end || task.due?.date;
  if(!date)return;
  const time=task.due?.date===date && task.due.precision==='time' ? task.due.time : undefined;
  return {date,time,display:[date,time].filter(Boolean).join(' ')};
}

export function taskReminder(project:Snapshot,task:Task,plan:PlanItem,source?:AgentReminder): AgentReminder | undefined {
  if (plan.reminder?.source==='manual') return plan.reminder;
  if (source || plan.reminder?.source==='note') return source ?? plan.reminder!;
  const zone=project.project.timeZone;
  const due=taskDeadline(project,task);
  if (due) {
    const {date,time}=due;
    try { return {at:instant(time || '23:59',date,zone),source:'deadline'}; } catch { /* Invalid legacy deadline. */ }
  }
}

export function taskScheduleAt(project:Snapshot,plan:PlanItem) {
  if (plan.timing==='immediate') {
    const task = plan.taskId ? project.tasks[plan.taskId] : undefined;
    const reminder = task ? taskReminder(project,task,plan) : plan.reminder;
    if (reminder && reminder.source !== 'default') return Date.parse(reminder.at);
    const created = Date.parse(task?.createdAt ?? '');
    if (Number.isFinite(created)) return created;
  }
  return Date.parse(instant(plan.start,plan.date ?? project.date,project.project.timeZone));
}

/** Progress keeps its real appointment, even after completion. An immediate
 * run's creation timestamp must never become a scheduled event in memory. */
export function calendarInstant(project:Snapshot,plan:PlanItem){
  if(plan.cancelled)return;
  const immediate=plan.timing==='immediate';
  const task=immediate&&plan.taskId?project.tasks[plan.taskId]:undefined;
  const source=(task?taskReminder(project,task,plan):plan.reminder)?.source;
  if(immediate&&(!source||source==='default'))return;
  const deadline=immediate&&source==='deadline'&&task?taskDeadline(project,task):undefined;
  try{
    const at=taskScheduleAt(project,plan);
    if(!Number.isFinite(at))return;
    const dayEnd=Date.parse(plan.scheduleDayEndAt??'')===at||!!deadline&&!deadline.time;
    return {scheduledAt:new Date(at).toISOString(),dayEnd:dayEnd||undefined};
  }catch{ /* A malformed legacy time cannot invalidate the whole project. */ }
}

/** A deadline alone is not a second event. Keep a user reservation even
 * when they changed only its duration and did not move the reminder. */
export function taskCalendarSlot(project:Snapshot,plan:PlanItem) {
  if(plan.cancelled||plan.completedAt)return;
  const immediate=plan.timing==='immediate';
  if(immediate&&plan.reminder?.source!=='manual'&&plan.reminder?.source!=='note'&&!plan.reservedMinutes)return;
  const clock=calendarInstant(project,plan);
  if(!clock)return;
  const zone=project.project.timeZone??'Asia/Shanghai',at=Date.parse(clock.scheduledAt);
  return {id:plan.id,date:dateInZone(at,zone),start:clock.dayEnd?'':timeInZone(at,zone),
    minutes:plan.reservedMinutes??plan.minutes??0,kind:plan.kind,...(immediate&&{reminder:true})};
}

export function setTaskScheduleAt(project:Snapshot,plan:PlanItem,at:number) {
  if (plan.timing==='immediate') plan.reminder={at:new Date(at).toISOString(),source:'manual'};
  else {
    const zone=project.project.timeZone ?? 'Asia/Shanghai';
    plan.date=dateInZone(at,zone);plan.start=timeInZone(at,zone);
    plan.timing='scheduled';
  }
}
