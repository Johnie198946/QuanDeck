import {progressPlanTitle} from './taskDisplayTitle';
import { visibleWork } from './projections/visibleWork';
import {linkedTasks} from './projections/taskLinks';
import {needsSplitReview} from './splitReview';
import {type ProgressPoint,associationScope,planRoots,pathLabel,taskScope,writtenProgress} from './projections/projectProgress';
import {statusLookup} from './projections/taskStatus';
import { isAgentTaskPlan, taskScheduleAt, taskReminder, type AgentReminder } from './agentScheduleTime';
import { canFilePersonalProgress,noteDueEndsDay } from './noteTodos';
import type { KnowledgeNote } from './knowledgeNotes';
import { agentScheduleProgress, mergeScheduleProgress, type AgendaProgress } from './agentScheduleProgress';
import { dateInZone, dayBounds, instant, planFinished, timeInZone } from './timeline';
import type { PlanItem, Snapshot } from './types';
import { isDiscarded } from './taskClosure';

function agendaProgress({id,at,text,nextStep,origin}:ProgressPoint):AgendaProgress {
  return {id,at,text,nextStep,source:origin==='reply'?'reply':'progress'};
}

export type AgendaEntry = {
  key: string;
  association?:import('./noteTodos').ScheduleAssociation;
  canFileProgress?:true;
  sourceNoteId?:string;
  unavailable?:true;
  linkedTask?:{project:string;task:string;plan?:string};
  splitStatus?:string;
  title: string;
  source: string;
  subproject?: string;
  /** Original due/start instant. Carrying a row forward never rewrites the source schedule. */
  at: number;
  end?: number;
  reservedMinutes?:number;
  /** Mirror fallback comes from the note, but guard edits against the actual plan value. */
  planReservation?:number;
  dayEnd?: true;
  timing?: PlanItem['timing'];
  calendarEvent?: PlanItem['calendarEvent'];
  timeSource?: Exclude<AgentReminder['source'], 'default'>;
  remindAt?: number;
  reminderSourceKey?: string;
  /** A personal note transfer may carry a reminder without reserving an additional appointment. */
  noteMirror?: true;
  mirroredPlanKey?: string;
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
  /** A personal status has no Agent receipt or review/reminder side effects. */
  activity?: string;
  taskUpdate?: {status:string; text:string; artifactId?:string};
} & ({ noteId: string; todoId: string } | { projectId: string; planId: string; taskId?: string });

type AgendaOrder = {done: boolean; at: number; finishedAt: number};

export function compareAgendaRows(a: AgendaOrder, b: AgendaOrder) {
  return Number(a.done) - Number(b.done) || (a.done ? a.finishedAt - b.finishedAt : a.at - b.at);
}

export function agendaStatus(entry:AgendaEntry) {
  return entry.splitStatus ?? entry.taskUpdate?.status ??
    (entry.cancelled?'已取消':entry.done?'已完成':entry.activity??'待办');
}

/** Multiple schedule sources can describe the same uniquely identified reminder. */
export function combineNoteAppointments(entries: AgendaEntry[]): AgendaEntry[] {
  if (!entries.some(row => row.noteMirror)) return entries;
  const notes = new Map<string, AgendaEntry | null>();
  const mirrors = new Map<string, AgendaEntry | null>();
  for (const row of entries) {
    if ('noteId' in row) notes.set(row.key, notes.has(row.key) ? null : row);
    if (row.noteMirror && row.reminderSourceKey) {
      const key = row.reminderSourceKey;
      mirrors.set(key, mirrors.has(key) ? null : row);
    }
  }
  const merged = new Map<AgendaEntry, AgendaEntry>();
  const hidden = new Set<AgendaEntry>();
  for (const [key, plan] of mirrors) {
    const note = notes.get(key);
    if (!note || !plan || plan.at !== note.at) continue;
    hidden.add(plan);
    const shared=note.linkedTask?.plan&&'planId' in plan&&note.linkedTask.plan===plan.planId&&note.linkedTask.project===plan.projectId;
    merged.set(note, {...note, mirroredPlanKey:plan.key,
      ...(shared&&{title:plan.title,taskUpdate:plan.taskUpdate??note.taskUpdate,subproject:plan.subproject,
        source:plan.source,dayEnd:plan.dayEnd??note.dayEnd,planReservation:plan.reservedMinutes??0,reservedMinutes:plan.reservedMinutes??note.reservedMinutes}),
      progress:mergeScheduleProgress(note.progress, plan.progress?.filter(point=>!note.progress?.some(item=>item.id===point.id)))});
  }
  return hidden.size ? entries.filter(row => !hidden.has(row)).map(row => merged.get(row) ?? row) : entries;
}

export function scheduleEntries(notes: KnowledgeNote[], projects: Snapshot[], lookup?:ReturnType<typeof statusLookup>): AgendaEntry[] {
  projects = projects.filter(s => !s.project.deletedAt).map(visibleWork);
  const entries: AgendaEntry[] = [];
  const {ownerOf,statuses}=lookup??statusLookup(projects,notes);
  const links=linkedTasks(notes.length?projects:[],undefined,statuses);
  const matched=new Map<string,string>();
  const dayEndNotes = new Map<string,number>();
  for (const note of notes) {
    for (const todo of links.todos(note.id,Array.isArray(note.todos)?note.todos.filter(t=>!!t?.id):[])) {
      if (!todo?.id || typeof todo.text !== 'string') continue;
      const at = Date.parse(todo.dueAt);
      if (!Number.isFinite(at)) continue;
      const dayEnd = noteDueEndsDay(todo,note.updatedAt);
      const key = 'note:' + note.id + ':' + todo.id;
      if (dayEnd) dayEndNotes.set(key,at);
      const link=!todo.follows?links.resolve(note.id,todo.id):undefined;
      if(link?.archived)continue;
      const scope=associationScope(projects,todo.association);
      const independent=scope&&'task' in scope?projects.find(p=>p.project.id===scope.project)?.tasks[scope.task]:undefined;
      const appointment=link?.appointment;
      const single=link?.single;
      const origin=scope??(single?taskScope(single.snapshot,single.task):undefined);
      const join=appointment&&single&&Date.parse(appointment.reminder?.at??'')===at?appointment.id:undefined;
      if(join&&single)matched.set(JSON.stringify([single.snapshot.project.id,join]),key);
      const legacy = todo.followup;
      const history = legacy?.progress?.map(row => ({...row, id:'legacy:'+row.id})) ?? [];
      if (legacy?.note && todo.completedAt)
        history.push({id:'legacy-note:'+todo.id,text:legacy.note,at:todo.completedAt});

      entries.push({ ...(dayEnd && {dayEnd:true}), key, noteId: note.id, todoId: todo.id, ...(todo.reservedMinutes&&{reservedMinutes:todo.reservedMinutes}),
        ...(todo.follows && {followup: true, linkedId: todo.id, progressId: todo.follows.progressId,
          parentKey: (todo.follows.legacy ? 'followup:' : 'note:') + note.id + ':' + todo.follows.parentId}),
        title: todo.scheduleTitle ?? todo.text, source: origin?[origin.projectName,origin.subprojectName].filter(Boolean).join(' / '):note.title || '未命名笔记',
        ...(origin?.subprojectName&&{subproject:origin.subprojectName}),
        ...(todo.association&&{association:todo.association,...((!scope||link)&&{unavailable:true as const})}),
        ...(todo.sourceNoteId&&{sourceNoteId:todo.sourceNoteId}),
        ...(!link&&!note.archivedAt&&canFilePersonalProgress(todo)&&{canFileProgress:true as const}),
        at, done:link?link.done:!!todo.completedAt, completedAt:link?link.completedAt:todo.completedAt,
        ...(!link && todo.progress?.length && {activity:'进行中'}),
        ...(link?.single?{linkedTask:{project:link.single.snapshot.project.id,task:link.single.task.id,plan:join},
          taskUpdate:{status:link.status,text:link.single.task.manualClosure?.note??'',artifactId:link.single.artifactId}}:link?{splitStatus:link.status}:{}),
        progress: mergeScheduleProgress(todo.progress,[...history,...(independent&&!link?writtenProgress(independent).filter(p=>p.origin!=='reply'):links.progress(note.id,todo.id)).map(agendaProgress)]) });
    }
  }
  for (const project of projects) {
    if (project.project.deletedAt) continue;
    let agentProgress:ReturnType<typeof agentScheduleProgress>|undefined;
    const resolvePlan=planRoots(project);
    const rootCounts=new Map<string,number>();
    for(const plan of project.plans)if(plan.taskId&&!plan.workItemId&&!plan.follows&&!plan.cancelled)
      rootCounts.set(plan.taskId,1+(rootCounts.get(plan.taskId)??0));
    const parents = new Set(project.plans.flatMap(plan => plan.follows && !plan.cancelled ? [plan.follows.parentId] : []));
    for (const plan of project.plans) {
      if (plan.cancelled || project.collaboration?.tasks[resolvePlan(plan)?.taskId??'']?.archived || (plan.taskId && (project.collaboration?.tasks[plan.taskId]?.archived || needsSplitReview(project,project.tasks[plan.taskId])))) continue;
      let at: number;
      try { at = taskScheduleAt(project,plan); }
      catch { continue; } // One obsolete time, including a skipped DST hour, cannot hide other items.
      if (!Number.isFinite(at)) continue;
      const task = plan.taskId ? project.tasks[plan.taskId] : undefined;
      const parentId=resolvePlan(plan)?.taskId;
      const parent=parentId?project.tasks[parentId]:undefined;
      const scope=parent && taskScope(project,parent);
      const linkedTask=task&&!plan.workItemId&&!plan.follows&&(plan.id===task.schedulePlanId||!task.schedulePlanId&&rootCounts.get(task.id)===1)
        ? {project:project.project.id,task:task.id}:undefined;
      const additions=parent?writtenProgress(parent)
        .filter(point=>point.origin!=='reply' || linkedTask?.task===parent.id).map(agendaProgress):[];
      const view=linkedTask ? statuses(project).get(linkedTask.task) : undefined;
      const current=view && isAgentTaskPlan(project,plan) ? view.state.root : undefined;
      if(current)agentProgress??=agentScheduleProgress(project.collaboration);
      const record = task && project.collaboration?.tasks[task.id];
      const closed=task&&!plan.workItemId&&!plan.follows?task.manualClosure:undefined;
      const cancelled = isDiscarded(closed)||!closed && task?.schedulePlanId===plan.id && !current?.accepted && (record?.archived || record?.status === 'cancelled');
      const repair = current && !cancelled ? view?.repair : undefined;
      // The journal remains authoritative if the original session is no longer available.
      const legacyDone=!!current && !current.query?.confirmed && !current.pending && !current.needsUpdate && !current.returned &&
        !cancelled && (!!record?.legacyCompletion || !!task?.completion && (!record || record.status==='done' && !current.artifactId));
      const status = closed ? (isDiscarded(closed)?'已废止':'已完成') : plan.completedAt || legacyDone ? '已完成' : cancelled ? '已取消'
        : view ? view.label
        : !plan.taskId && (plan.progress?.length || plan.manualStartedAt) ? '进行中' : undefined;
      const fact = closed ? closed.note??'' : plan.completedAt ? plan.outcomeText ?? '' : current?.query ? current.query.text : cancelled ? task?.manualClosure?.note ?? '' : repair?.reason || record?.blockReason || '';
      const item = plan.taskId && plan.workItemId ? project.orchestrations?.[plan.taskId]?.items[plan.workItemId] : undefined;
      if (plan.taskId && !task || plan.workItemId && !item || item?.status === 'cancelled') continue;
      const completion = closed?.at ?? plan.completedAt ?? current?.query?.confirmedAt ?? (legacyDone ? task?.completion?.at : current ? current.accepted && project.collaboration?.reviews.find(review=>review.submissionId===record?.latestSubmissionId && review.verdict==='accepted')?.at || undefined : (item ? item.completedAt : task?.completion?.at));
      // A legacy completion recorded only as HH:mm has no reliable calendar day.
      const completedAt = completion && /^\d{4}-\d\d-\d\dT/.test(completion) && Number.isFinite(Date.parse(completion)) ? completion : undefined;
      const reminder = plan.timing === 'immediate' ? (task ? taskReminder(project,task,plan) : plan.reminder) : undefined;
      const shared=matched.get(JSON.stringify([project.project.id,plan.id]));
      const sourceKey = shared??(reminder?.source === 'note' ? reminder.sourceKey : undefined);
      // Require the persisted source AND unique task ownership. A renamed, rescheduled,
      // delegated or independently worked appointment must keep its own controls.
      let noteMirror = !!shared;
      if (!shared && sourceKey && task?.owner === 'me' && task.schedulePlanId === plan.id && !current &&
        !plan.workItemId && !plan.follows && !parents.has(plan.id) && !plan.minutes && !plan.calendarEvent &&
        !plan.scheduleTitle && !plan.scheduleDayEndAt && !plan.progress?.length && !plan.outcomeText &&
        !plan.manualStartedAt && !plan.manualActual?.length && !plan.actual?.length && !cancelled && !plan.completedAt) {
        const ref = task.inputs?.find(input => {
          const src = input.noteSource;
          return src?.todoId && 'note:' + src.noteId + ':' + src.todoId === sourceKey;
        })?.noteSource;
        if (ref?.todoId) {
          const owner = ownerOf(ref.noteId,ref.todoId);
          noteMirror = owner?.project === project.project.id && owner.task === task.id;
        }
      }
      const defaultTitle=task?.schedulePlanId===plan.id&&!plan.workItemId ? task.title :
        current ? plan.title : item?.title ?? task?.title ?? plan.title;
      const dayEnd = Date.parse(plan.scheduleDayEndAt ?? '') === at || (sourceKey && dayEndNotes.get(sourceKey) === at);
      entries.push({ ...(linkedTask&&{linkedTask}), ...(noteMirror && {noteMirror:true as const}), ...(dayEnd && {dayEnd:true}), key: 'plan:' + project.project.id + ':' + plan.id, projectId: project.project.id, planId: plan.id, taskId: plan.taskId,
        ...(plan.follows && {followup: true, linkedId: plan.id, progressId: plan.follows.progressId, parentKey: 'plan:'+project.project.id+':'+plan.follows.parentId}),
        ...(plan.reservedMinutes!==undefined&&{reservedMinutes:plan.reservedMinutes}), ...(plan.calendarEvent && {calendarEvent:plan.calendarEvent}),
        title:progressPlanTitle(plan,task,defaultTitle), source: scope?pathLabel(scope):project.project.name, ...(scope?.subprojectName && {subproject:scope.subprojectName}), at, ...(plan.timing && {timing:plan.timing}),
        ...(reminder && reminder.source !== 'default' && {remindAt:at,timeSource:reminder.source,reminderSourceKey:sourceKey}),
        ...(plan.timing==='immediate' && task?.firstExecutionAt && {startedAt:Date.parse(task.firstExecutionAt)}), ...(plan.follows || !plan.minutes ? {} : { end: at + plan.minutes * 60000 }),
        ...(current && plan.timing === 'immediate' && task && {createdAt: Date.parse(task.createdAt)}),
        ...(!current && !closed && status && {activity:status}),
        ...((current||closed) && status && {taskUpdate:{status,text:fact.split(/[。！？\n]/u)[0].slice(0,80),artifactId:current && !closed && !repair && (current.pending || current.accepted) ? current.artifactId : undefined}}),
        ...(cancelled && {cancelled: true as const}), done: !!closed || !!plan.completedAt || (current ? (current.accepted || !!current.query?.confirmed || legacyDone) : planFinished(plan, project)), completedAt, progress: mergeScheduleProgress(plan.progress, [...additions,...(current && task ? agentProgress?.get(task.id)??[] : [])]) });
    }
  }
  return combineNoteAppointments(entries).sort((a, b) => Number(a.done) - Number(b.done) || a.at - b.at || a.key.localeCompare(b.key));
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
