import {agendaStatus,type AgendaEntry} from '../agendaSchedule';
import {scheduleDate} from '../scheduleOccurrence';
import {dateInZone,timeInZone} from '../timeline';
import type {Snapshot} from '../types';
import {occurrenceResolver} from './progressTargets';
import {associationScope} from './projectProgress';
import type {BoardCard} from './homeBoardData';

/** A reservation belongs to the original appointment. Never persist this
 * interval back as an additional booking or an inferred task deadline. */
export function bookedEntry(entry:AgendaEntry){
  if(entry.end!=null||!entry.reservedMinutes||entry.dayEnd)return entry;
  return {...entry,end:entry.at+entry.reservedMinutes*60_000};
}

export type ProjectAppointment=ReturnType<typeof projectAgenda>[number];

/** The calendar, not a task card, owns each occurrence. A reminder that was
 * transferred to a task is already merged by scheduleEntries. */
export function projectAgenda(projects:Snapshot[],entries:readonly AgendaEntry[],zone?:string){
  const byId=new Map(projects.filter(p=>!p.project.deletedAt).map(p=>[p.project.id,p]));
  const resolve=occurrenceResolver(projects,zone);
  const seen=new Set<string>();
  const rows=entries.flatMap(entry=>{
    if(entry.cancelled||entry.unavailable||entry.splitStatus||!Number.isFinite(entry.at)||
      entry.timing==='immediate'&&!entry.timeSource&&!entry.reservedMinutes)return [];
    const occurrence=resolve(entry);
    const {slot}=occurrence;
    const snapshot=slot.projectId&&byId.get(slot.projectId);
    if(!snapshot||seen.has(entry.key))return [];
    const scope=associationScope([snapshot],{projectId:snapshot.project.id,taskId:slot.taskId,subprojectId:slot.subprojectId});
    if(!scope||slot.taskId&&snapshot.collaboration?.tasks[slot.taskId]?.archived)return [];
    seen.add(entry.key);
    const timeZone=zone||snapshot.project.timeZone||'Asia/Shanghai';
    const date=scheduleDate(entry,timeZone);
    const end=bookedEntry(entry).end;
    const until=end&&end>entry.at?(dateInZone(end,timeZone)!==date?'次日 ':'')+timeInZone(end,timeZone):undefined;
    const time=entry.dayEnd?'全天':timeInZone(entry.at,timeZone)+(until?' – '+until:'');
    return [{...occurrence,date,time,projectId:snapshot.project.id,group:scope.subprojectName,
      taskTitle:'taskTitle' in scope?scope.taskTitle:undefined,status:agendaStatus(entry)}];
  });
  return rows.sort((a,b)=>a.date.localeCompare(b.date)||Number(!!b.entry.dayEnd)-Number(!!a.entry.dayEnd)||
    a.slot.at-b.slot.at||a.slot.key.localeCompare(b.slot.key));
}

export function agendaPreview(rows:ProjectAppointment[],today:string,limit=4){
  const current=rows.filter(row=>row.date===today);
  const next=rows.filter(row=>row.date>today&&!row.entry.done);
  const past=rows.filter(row=>row.date<today).reverse();
  return [...current.filter(row=>!row.entry.done),...current.filter(row=>row.entry.done),...next,...past].slice(0,limit);
}

/** Calendar-only rows are render inputs for the Gantt, never passed to desk,
 * task counts, assignment, drag actions or project memory. */
export function ganttCalendarCards(project:Snapshot['project'],cards:readonly BoardCard[],rows:readonly ProjectAppointment[]):BoardCard[]{
  const placed=new Set(cards.flatMap(card=>card.schedule?.map(entry=>entry.key)??[]));
  return rows.flatMap(({entry,projectId,group,slot})=>{
    if(project.id!==projectId||slot.taskId||placed.has(entry.key))return [];
    return [{key:entry.key,projectId,project:project.name,subproject:group,title:entry.title,
      at:new Date(entry.at).toISOString(),owners:['me'],ownerName:'我',schedule:[entry],
      state:entry.done?'done':entry.activity?'running':'pending',progress:[],steps:[],sources:[],results:[]} satisfies BoardCard];
  });
}
