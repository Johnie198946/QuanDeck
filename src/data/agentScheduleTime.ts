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
  if (task.owner==='me') return false;
  if (task.noteWork?.agentId || record?.activeRunId) return true;
  return task.sessionIds.some(id=>{
    const session=project.sessions[id], run=session?.runtime;
    return !session?.linkedAsHistory && run?.purpose==='execution' && run.taskId===task.id && !run.workItemId;
  });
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
    const library=JSON.parse(globalThis.localStorage?.getItem('quandeck.personal-knowledge.v1') ?? 'null');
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

export function taskReminder(project:Snapshot,task:Task,plan:PlanItem,source?:AgentReminder): AgentReminder {
  if (plan.reminder?.source==='manual') return plan.reminder;
  if (source || plan.reminder?.source==='note') return source ?? plan.reminder!;
  const zone=project.project.timeZone;
  const date=project.projectPlanning?.tasks[task.id]?.end || task.due?.date;
  if (date) {
    const time=task.due?.date===date && task.due.precision==='time' ? task.due.time : undefined;
    try { return {at:instant(time || '23:59',date,zone),source:'deadline'}; } catch { /* Invalid legacy deadline. */ }
  }
  const created=Date.parse(task.createdAt);
  const start=Number.isFinite(created) ? created : Date.parse(instant(plan.start,plan.date ?? project.date,zone));
  // The personal calendar follows up after eight elapsed hours when no time was provided.
  return {at:new Date(start+8*3600000).toISOString(),source:'default'};
}

export function taskScheduleAt(project:Snapshot,plan:PlanItem) {
  if (plan.timing==='immediate' && plan.reminder) return Date.parse(plan.reminder.at);
  return Date.parse(instant(plan.start,plan.date ?? project.date,project.project.timeZone));
}

export function setTaskScheduleAt(project:Snapshot,plan:PlanItem,at:number) {
  if (plan.timing==='immediate') plan.reminder={at:new Date(at).toISOString(),source:'manual'};
  else {
    const zone=project.project.timeZone ?? 'Asia/Shanghai';
    plan.date=dateInZone(at,zone);plan.start=timeInZone(at,zone);
    plan.timing='scheduled';
  }
}
