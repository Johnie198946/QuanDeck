import type {AgendaEntry} from '../agendaSchedule';
import {taskKey} from '../collaboration';
import {dateDay,planningTask,type PlannedTask,type TaskPriority} from '../projectPlanning';
import type {scheduleOccurrence} from '../scheduleOccurrence';
import {taskExecutionStarts} from '../taskExecutionStart';
import type {Snapshot} from '../types';
import type {BoardCard} from './homeBoardData';
import {bookedEntry} from './projectAgenda';
import {completedTaskTimes} from './projectWork';

export type Timing = {priority?:TaskPriority; first?: number; last?: number; milestone?: boolean; startedAt?: number; completedAt?: number };
export type Row = {
  card: BoardCard;
  key: string;
  title: string;
  itemId?: string;
  nested?: boolean;
  state: BoardCard['state'];
  appointment?: AgendaEntry;
  planned: Timing;
  estimate?: {at:number;until:number};
  occurrence?: ReturnType<typeof scheduleOccurrence>;
};

export function chartRows(cards: BoardCard[], project: Snapshot | undefined) {
  const itemOf = new Map(project?.plans.map(plan => [plan.id, plan.workItemId]));
  const rows: Row[] = [];
  const closed=project&&completedTaskTimes(project);
  const starts = project && taskExecutionStarts(project);
  function append(card: BoardCard, key: string, title: string, state: Row['state'], plan: PlannedTask,
    scheduled: AgendaEntry[], itemId?: string) {
    const task = !itemId && card.taskId ? project?.tasks[card.taskId] : undefined;
    const timing: Timing = { first:dateDay(plan.start), last:dateDay(plan.end ?? task?.due?.date), milestone:plan.milestone, priority:plan.priority };
    if (card.taskId) timing.startedAt = starts?.get(taskKey(card.taskId, itemId));
    const created = Date.parse(task?.createdAt ?? '');
    const finished=task&&state==='done'?Date.parse(task.manualClosure?.at??task.completion?.at??closed?.get(task.id)??''):NaN;
    if(Number.isFinite(finished))timing.completedAt=finished;
    // The default execution slot belongs to this task, even after a note
    // transfer. Keep independent appointments, never infer a match by title.
    const primary = task && scheduled.find(entry=>'planId' in entry &&
      entry.planId===task.schedulePlanId && entry.taskId===task.id && !entry.followup);
    const deadline = (primary??scheduled[0])?.end ?? (primary??scheduled[0])?.at;
    const duration = task?.estimate && task.estimate>0 ? Math.min(1440, task.estimate)*60_000 : 86_400_000;
    const estimate = task && card.owners.includes('agent') && Number.isFinite(created) && state!=='done' &&
      !plan.start&&!plan.end&&!primary?.association&&!primary?.reservedMinutes
      ? {at:created,until:Math.min(created+duration,deadline!==undefined && deadline>created ? deadline : created+duration)} : undefined;
    const row = { card, key, title, state, itemId, nested:!!itemId, planned:timing,estimate };
    if(primary){
      rows.push({...row,appointment:primary});
      scheduled=scheduled.filter(entry=>entry!==primary);
    }else if (scheduled.length === 1 && (!card.taskId||!scheduled[0].association&&!scheduled[0].followup)) {
      const entry = scheduled[0];
      rows.push({...row, state:entry.done ? 'done' : state === 'done' ? 'pending' : state, appointment:entry});
      return;
    } else rows.push(row);
    for (const entry of scheduled) rows.push({...row, key:entry.key, title:entry.title, nested:true,
        state:entry.done ? 'done' : entry.activity||entry.progress?.some(point=>!point.source) ? 'running' : 'pending',
        appointment:entry, planned:{}, estimate:undefined});
  }
  for (const card of cards) {
    const itemIds = new Set(card.steps.map(step => step.id));
    const slots = (card.schedule ?? []).filter(entry=>!entry.cancelled&&!entry.unavailable&&!entry.splitStatus).map(bookedEntry);
    const byStep = new Map<string, AgendaEntry[]>();
    const main: AgendaEntry[] = [];
    for (const entry of slots) {
      const item = 'planId' in entry ? itemOf.get(entry.planId) : undefined;
      if (item && itemIds.has(item)) {
        const group = byStep.get(item) ?? [];
        group.push(entry);
        byStep.set(item, group);
      } else main.push(entry);
    }
    append(card,card.key,card.title,card.state,project && card.taskId ? planningTask(project,card.taskId) : {},main);
    for (const step of card.steps) {
      if (!project || !card.taskId) continue;
      append(card,JSON.stringify([card.key,step.id]),step.title,step.bucket ?? card.state,
        planningTask(project,card.taskId,step.id),byStep.get(step.id) ?? [],step.id);
    }
  }
  return rows;
}
