import {factTime} from './reportReview';
import type {ReportFact} from './workReport';
import type {WeeklyFact} from './weeklyWorkFacts';

export const recordTypes = {
  progress: ['手写进展','条'],
  agenda: ['日程待办','项'],
  tasks: ['项目任务','项'],
  notes: ['帮你记','篇'],
  all: ['全部记录','条'],
} as const;
export type RecordType = keyof typeof recordTypes;

export function writtenUpdate(row: ReportFact) {
  if (row.privateMemo || row.kind !== 'progress' || row.action || row.manual || row.discarded) return false;
  return row.progressSource === 'home' || row.progressSource === 'note' || row.progressSource === 'project'
    || row.progressSource === 'schedule' || row.progressSource === 'todo' || !!row.todoId;
}

const taskKey = (r:ReportFact) => r.project && r.task && !r.task.startsWith('planning:') ?
  JSON.stringify([r.project,r.task]) : undefined;
const appointmentKey = (r:ReportFact) => r.note && r.todoId ? JSON.stringify(['todo',r.note,r.todoId])
  : r.planId && r.project ? JSON.stringify(['plan',r.project,r.planId]) : undefined;

export function recordText(row: ReportFact) {
  const {before,after} = row as Partial<WeeklyFact>;
  return row.detail || after || (before ? '删除了部分内容' : '');
}

export function recordExcerpt(row:ReportFact, showSteps = true) {
  const stepLines = showSteps ? row.nextSteps?.filter(step=>!row.detail.includes('下一步 · '+step))
    .map(step=>'下一步 · '+step) ?? [] : [];
  const at = Date.parse(row.rescheduledFor??'');
  return [row.detail,...stepLines,Number.isFinite(at) && '调整至 '+new Date(at).toLocaleString('zh-CN')].filter(Boolean).join('\n');
}

export function recordMatches(row:ReportFact, query:string) {
  if (!query) return true;
  const {before,after} = row as Partial<WeeklyFact>;
  return [row.title,row.projectName,row.subprojectName,row.taskTitle,row.detail,before,after,
    ...(row.nextSteps??[]),...(row.unresolved??[])].some(text=>text?.toLocaleLowerCase().includes(query));
}

export type RecordGroup = {id:string; rows:ReportFact[]};
type Index = Record<RecordType, RecordGroup[]>;

/** A person can write several updates on one appointment. A task may have
 * multiple appointments too. Count each tab by its own source identity. */
export type ReadNote = (note:string,date:string)=>string|undefined;
export function reportRecords(rows:ReportFact[], day='', search='', readNote?:ReadNote): Index {
  const query=search.trim().toLocaleLowerCase();
  const selected=rows.filter(r=>!r.privateMemo && (!day||r.date===day))
    .sort((a,b)=>factTime(b)-factTime(a));
  const index:Index={progress:[],agenda:[],tasks:[],notes:[],all:[]};
  const groups = new Map<string,RecordGroup>();
  function add(section:RecordType, key:string|undefined, row:ReportFact) {
    if (!key) return;
    const id=section+':'+key;
    let group=groups.get(id);
    if (!group) {
      group={id,rows:[]};
      groups.set(id,group);
      index[section].push(group);
    }
    group.rows.push(row);
  }
  const checkedNotes=new Set<string>();
  for (const row of selected) {
    // Search the latest available body once per note. A match in the text
    // does not turn every intermediate autosave into a hit.
    const note=row.kind==='note' ? row.note : undefined;
    const latest=note && !checkedNotes.has(note);
    if (note) checkedNotes.add(note);
    if (!recordMatches(row,query) && !(note && latest && readNote?.(note,row.date)?.toLocaleLowerCase().includes(query))) continue;
    // The weekly diff groups edit visits. Other periods store individual
    // splices. One note per day keeps the visible count comparable.
    add('all',note ? JSON.stringify(['note',row.date,note]) : row.id,row);
    if (writtenUpdate(row)) add('progress',row.id,row);
    add('agenda',appointmentKey(row),row);
    if (row.kind!=='schedule') add('tasks',taskKey(row),row);
    if (row.kind==='note') add('notes',row.note,row);
  }
  return index;
}

/** This list is for navigation only. Do not append siblings to the citations
 * of a summary, chart or frozen claim. Unrelated same-name rows stay apart. */
export function relatedRecords(selected:ReportFact, pool:ReportFact[]) {
  const appointment=appointmentKey(selected), task=taskKey(selected);
  return pool.filter(other=>{
    if (other.privateMemo || other.id===selected.id) return false;
    if (appointment) {
      if (appointment===appointmentKey(other)) return true;
      return !!selected.planId && !!task && task===taskKey(other) && !appointmentKey(other) && selected.item===other.item;
    }
    if (task) return task===taskKey(other) && (!selected.item || selected.item===other.item);
    return selected.kind==='note' && other.kind==='note' && !!selected.note && selected.note===other.note;
  }).sort((a,b)=>Number(writtenUpdate(b))-Number(writtenUpdate(a)) || factTime(b)-factTime(a));
}

export function recordSummary(rows:ReportFact[]) {
  const {progress,agenda,notes}=reportRecords(rows);
  return [progress.length && '手写进展 '+progress.length+' 条',agenda.length && '涉及日程待办 '+agenda.length+' 项',
    notes.length && '帮你记 '+notes.length+' 篇'].filter(Boolean).join('，');
}
