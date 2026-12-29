import {scheduleEntries} from './agendaSchedule';
import {scheduleDate} from './scheduleOccurrence';
import {occurrenceResolver, whenLabel} from './projections/progressTargets';
import {ownerForTodo, planRoots, taskScope} from './projections/projectProgress';
import {progressPlanTitle} from './taskDisplayTitle';
import {dateInZone} from './timeline';
import {isAnalysisNoteId} from './projectAnalysisIdentity';
import {scheduleNoteDate} from './projections/noteWork';
import type {KnowledgeNote, NoteChange} from './knowledgeNotes';
import type {legacyNoteSources} from './noteTaskSource';
import type {ScheduleProgress} from './scheduleProgress';
import type {Snapshot} from './types';
import type {ReportFact} from './workReport';

export function reportableNote(note: KnowledgeNote) {
  return !note.archivedAt && !('projectAnalysisChat' in note) && !isAnalysisNoteId(note.id);
}

// A saved creation is evidence even if the first surviving edit was
// made a different day. Its title can be opened without quoting later text.
export function noteCreatedOn(note:KnowledgeNote,start:string,end:string,zone:string) {
  if (scheduleNoteDate(note.id)) return;
  const ms=Date.parse(note.createdAt);
  if (!Number.isFinite(ms)) return;
  const date=dateInZone(ms,zone);
  return date>=start && date<=end ? date : undefined;
}

// An automatic checkbox backing line is already covered by the agenda.
// User edits in the same document remain evidence, including later revisions.
export function mirrorsTodo(note: KnowledgeNote, change: NoteChange) {
  if (!scheduleNoteDate(note.id) || change.field!=='正文' || change.before.trim()) return false;
  return !!note.todos?.some(todo=>todo.createdAt===change.at &&
    [todo.scheduleLine,todo.text].some(line=>line?.trim()===change.after.trim()));
}

type Event = Omit<ReportFact, 'date'> & {
  at: string;
  weeklyId: string;
  weeklyKind: 'progress' | 'todoCompleted' | 'milestone' | 'todoCreated' | 'scheduled' | 'outcome';
};
type Source = Pick<ReportFact, 'title'|'note'|'todoId'|'project'|'projectName'|'task'|'taskTitle'|'item'|'planId'>;

function pointFields(point: ScheduleProgress) {
  return {
    ...(point.nextStep && {nextSteps:[point.nextStep]}),
    ...(point.correctsProgressId && {correction:true}),
    ...(point.scheduledFor && {rescheduledFor:point.scheduledFor}),
  };
}

/** Keep original event clocks. The calendar may merge a reminder into a task or
 * move it, but neither operation moves a journal entry or creates a second one. */
export function reportAgenda(projects:Snapshot[], notes:KnowledgeNote[], legacy:ReturnType<typeof legacyNoteSources>,
  start:string, end:string, zone:string) {
  const events: Event[] = [];
  const owner = ownerForTodo(projects, legacy, notes);
  const byProject = new Map(projects.map(s=>[s.project.id,s]));
  const resolve = occurrenceResolver(projects,zone);
  const eligible = notes.filter(reportableNote);
  const mirrors = new Map<string,{note:string;todoId:string}>();
  const noteIndex = new Map(eligible.map(n=>[n.id,n]));
  const date = (at?:string) => {
    const ms=Date.parse(at??'');
    return Number.isFinite(ms) ? dateInZone(ms,zone) : '';
  };

  // One occurrence from the same calendar as Home. A scheduled time alone
  // never implies execution, completion, or a change to the underlying note.
  for (const entry of scheduleEntries(eligible,projects)) {
    if (entry.cancelled || entry.unavailable || entry.timing==='immediate' && !entry.timeSource) continue;
    const {slot,workItemId} = resolve(entry);
    const snapshot = slot.projectId ? byProject.get(slot.projectId) : undefined;
    const task = slot.taskId ? snapshot?.tasks[slot.taskId] : undefined;
    const scope = snapshot && task ? taskScope(snapshot,task) : snapshot && {project:snapshot.project.id,projectName:snapshot.project.name};
    const source:Source = {title:slot.title,...scope,item:workItemId,planId:slot.planId,note:slot.noteId,todoId:slot.todoId};
    if (slot.projectId && slot.planId && slot.noteId && slot.todoId) {
      mirrors.set(JSON.stringify([slot.projectId,slot.planId]), {note:slot.noteId,todoId:slot.todoId});
    }
    const day = scheduleDate(entry,zone);
    if (day < start || day > end) continue;
    const todo = slot.noteId && noteIndex.get(slot.noteId)?.todos?.find(t=>t.id===slot.todoId);
    if (todo && date(todo.createdAt)>day) continue;
    const id = JSON.stringify(['calendar',entry.key,day]);
    events.push({...source,id,weeklyId:id,kind:'schedule',weeklyKind:'scheduled',action:'scheduled',
      at:new Date(entry.at - (entry.dayEnd?1:0)).toISOString(), detail:'计划时间 · '+whenLabel(slot,zone),
      ...(entry.dayEnd && {allDay:true})});
  }
  for (const snapshot of projects) {
    const project = snapshot.project.id;
    const root = planRoots(snapshot);
    for (const plan of snapshot.plans) {
      if (!plan.progress?.length && !plan.completedAt) continue;
      const parent = root(plan);
      const task = parent?.taskId ? snapshot.tasks[parent.taskId] : undefined;
      if (plan.taskId && !task || task?.id.startsWith('planning:')) continue;
      const source:Source = {project,projectName:snapshot.project.name,...(task && taskScope(snapshot,task)),
        title:progressPlanTitle(plan,task), planId:plan.id, item:parent?.workItemId,
        ...mirrors.get(JSON.stringify([project,plan.id]))};
      for (const point of plan.progress ?? []) {
        const weeklyId = 'plan-progress:'+plan.id+':'+point.id;
        events.push({...source, id:project+':'+weeklyId, weeklyId, weeklyKind:'progress',
          kind:'progress', progressSource:'schedule', at:point.at, detail:point.text,
          ...(!source.note && point.progressOrigin?.noteId && {note:point.progressOrigin.noteId}), ...pointFields(point)});
      }
      if (plan.completedAt) events.push({...source, id:project+':plan-finish:'+plan.id,
        weeklyId:'plan-milestone:'+plan.id, weeklyKind:'milestone', at:plan.completedAt,
        kind:'progress',action:'outcome',detail:plan.outcomeText?.trim() || '已完成日程事项'});
    }
  }
  for (const note of eligible) {
    const ids = new Set(note.todos?.map(todo=>todo.id)), reused = new Set<string>();
    for (const todo of note.todos??[]) for (const point of todo.progress??[]) {
      if (ids.has(point.id)) reused.add(point.id);
      ids.add(point.id);
    }
    for (const todo of note.todos??[]) {
      const scope = owner(note.id,todo.id);
      const source:Source = {note:note.id,todoId:todo.id,title:todo.scheduleTitle||todo.text,...scope};
      const key = note.id+':'+todo.id;
      if (todo.createdAt) events.push({...source, id:'todo-created:'+key,weeklyId:'todo-created:'+key,
        weeklyKind:'todoCreated', kind:'schedule',action:'todoCreated',at:todo.createdAt,detail:'新建日程待办'});
      const record = (point:ScheduleProgress, followup=false) => {
        // Existing editions refer to the old IDs. Only disambiguate collisions.
        const suffix = followup || reused.has(point.id)
          ? JSON.stringify([note.id,todo.id,followup,point.id]) : note.id+':'+point.id;
        events.push({...source,...(followup && {title:todo.followup?.scheduleTitle||source.title}),
          id:'todo:'+suffix,weeklyId:'note-todo:'+suffix,weeklyKind:'progress',kind:'progress',
          progressSource:'todo',at:point.at,detail:point.text,...pointFields(point)});
      };
      for (const point of todo.progress??[]) record(point);
      for (const point of todo.followup?.progress??[]) record(point,true);
      if (todo.followup?.note && todo.completedAt) record({id:'legacy-note:'+todo.id,at:todo.completedAt,text:todo.followup.note},true);
      if (todo.outcome?.text.trim()) events.push({...source, id:'todo-result:'+key, weeklyId:'todo-result:'+key,
        weeklyKind:'outcome',kind:'progress',action:'outcome',at:todo.outcome.at,detail:todo.outcome.text});
      if (todo.completedAt) events.push({...source,id:'todo:'+key,weeklyId:'note-todo-done:'+key,
        weeklyKind:'todoCompleted',kind:'done',at:todo.completedAt,detail:'日程待办已完成'});
    }
  }
  return events;
}
