import type { PlannedTask } from '../../src/data/projectPlanning';
import type { BoardCard } from '../../src/data/projections/homeBoardData';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { dateDay, planningTask } from '../../src/data/projectPlanning';
import type { WorkdeckDataSource } from '../../src/data/repository';
import { dateInZone, instant, timeInZone } from '../../src/data/timeline';
import type { Snapshot } from '../../src/data/types';

const changed = '日期刚有变化，请重新打开日历';
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function noteEntry(card: BoardCard) {
  return card.schedule?.find(entry => !!entry.linkedTask?.plan && entry.linkedTask.task===card.taskId &&
    entry.linkedTask.project===card.projectId) ?? card.schedule?.find(entry => 'noteId' in entry && (card.noteId
    ? entry.noteId === card.noteId && entry.todoId === card.todoId
    : entry.key === card.key && entry.followup && !entry.linkedId));
}

export function boardDate(card: BoardCard) {
  if (!card.due) return '';
  if (dateDay(card.due) !== undefined) return card.due;
  const at = Date.parse(card.due);
  return Number.isFinite(at) ? dateInZone(at - (noteEntry(card)?.dayEnd ? 1 : 0), localZone()) : '';
}

export function boardDueLabel(card: BoardCard, format: (value?: string) => string) {
  return noteEntry(card)?.dayEnd ? boardDate(card).slice(5).replace('-','/')+' 24:00' : format(card.due);
}

function sameTimeOn(original: number, day: string, zone: string) {
  const minute = Date.parse(instant(timeInZone(original, zone), day, zone));
  return new Date(minute + ((original % 60000) + 60000) % 60000).toISOString();
}

export interface BoardDateEdit {
  value: string;
  min?: string;
  time: string;
  timeRequired?: boolean;
  save: (value: string, time?:string) => Promise<void>;
}

export function boardDateEdit(card: BoardCard, project: Snapshot | undefined, api: WorkdeckDataSource, includeUnscheduled=false,
  review?:(s:Snapshot,title:string,id:string,item:string|undefined,fields:PlannedTask)=>Promise<string|false|undefined>): BoardDateEdit | undefined {
  const existing = boardDate(card);
  const value=existing || dateInZone(Date.now(),localZone());
  if (!existing && !(includeUnscheduled && card.taskId && project)) return;
  if (card.taskId && project && project.project.id === card.projectId) {
    const taskId = card.taskId;
    const fields = planningTask(project, taskId);
    const expectedRevision = project.projectPlanning?.revision ?? 0;
    const due=project.tasks[taskId]?.due;
    const linked=noteEntry(card);
    const time=linked?.linkedTask?.plan ? (linked.dayEnd?'':timeInZone(linked.at,localZone()))
      : due?.date===existing && due.precision==='time' ? due.time || '' : '';
    return { value:!existing && fields.start && fields.start>value ? fields.start : value, time, min: fields.start, async save(end, newTime) {
      if (!api.updateProjectPlanning) throw Error('任务日期暂不可编辑');
      const choice=await review?.(project,card.title,taskId,undefined,{...fields,end});
      if(choice===false)return;
      const edit={kind:'task' as const, taskId,...choice&&{cascadeStamp:choice}, expectedRevision, fields:{...fields,end},
        deadline:{expected:due ?? null, time:newTime}};
      const saved=await api.updateProjectPlanning(project.project.id,edit);
      if (!saved.ok) throw Error(saved.message || '任务日期未保存');
    }};
  }
  const entry = noteEntry(card);
  if (card.noteId && card.todoId || entry && 'noteId' in entry) {
    const noteId = card.noteId ?? (entry && 'noteId' in entry ? entry.noteId : '');
    const todoId = card.todoId ?? (entry && 'noteId' in entry ? entry.todoId : '');
    const original = Date.parse(card.due!);
    const zone = localZone();
    const time=entry?.dayEnd ? '' : timeInZone(original,zone);
    return { value, time, async save(date, newTime) {
      await mutateKnowledge(library => {
        const note = library.notes.find(row => row.id === noteId && !row.archivedAt);
        const target = note?.todos?.find(row => row.id === todoId);
        if (!target || Date.parse(target.dueAt) !== original || target.dayEnd!==undefined && target.dayEnd!==!!entry?.dayEnd) throw Error(changed);
        const dayEnd = newTime===undefined ? !!entry?.dayEnd : !newTime;
        target.dueAt = dayEnd ? instant('24:00', date, zone) : newTime!==undefined ? instant(newTime,date,zone) : sameTimeOn(original,date,zone);
        target.dayEnd = dayEnd;
      }, noteId);
    }};
  }
  // Older manual project appointments have an independent plan identity.
  // A task's attached appointment or delegated note must never be edited here.
  const plan = project?.plans.find(row => !row.cancelled && !row.taskId && card.key === JSON.stringify([project.project.id, 'plan', row.id]));
  if (!project || !plan) return;
  const zone=project.project.timeZone ?? 'Asia/Shanghai';
  const immediate=plan.timing==='immediate';
  const time=immediate ? (plan.reminder && plan.reminder.source !== 'default' ? timeInZone(Date.parse(plan.reminder.at),zone) : '') : plan.start;
  return { value, time, timeRequired:!immediate, async save(date,newTime) {
    if (!api.updateProjectPlanning) throw Error('日程暂不可编辑');
    const saved = await api.updateProjectPlanning(project.project.id, {
      kind:'appointment', planId:plan.id, date, time:newTime,
      expectedRevision:project.projectPlanning?.revision ?? 0,
      expected:{date:plan.date ?? project.date, start:plan.start, timing:plan.timing ?? 'scheduled', reminderAt:plan.reminder?.at}
    });
    if (!saved.ok) throw Error(saved.message || '日程日期未保存');
  }};
}
