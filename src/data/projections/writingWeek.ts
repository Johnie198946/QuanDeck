import type {KnowledgeNote} from '../knowledgeNotes';
import {dateInZone,dayBounds,nextDate} from '../timeline';
import type {Snapshot} from '../types';
import {weeklyWorkFacts} from '../weeklyWorkFacts';
import {reportRange} from '../workReport';
import {scopeKey,taskKey,type WorkReference} from '../workNote';
import {taskReference,type WorkDirectory} from './workWriting';

export function previousWritingWeek(now=Date.now(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone){
 const {start,end}=reportRange(nextDate(dateInZone(now,zone),-7),'week');
 return {start,end,from:dayBounds(start,zone)[0],until:dayBounds(end,zone)[1]};
}

/** Filter the existing directory by report activity. Never turn a report fact
 * (e.g. a private memo or an execution log) into a new source for the Agent. */
export function writingWeek(directory:WorkDirectory,snapshots:Snapshot[],notes:KnowledgeNote[],
 now=Date.now(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone){
 const {start,end,from,until}=previousWritingWeek(now,zone);
 const available=new Map(directory.tasks.map(task=>[task.key,task]));
 const owners=new Map(notes.map(n=>[n.id,n.studio?.work?.owner]));
 const tasks=new Set<string>(),active=new Set<string>(),noteKeys=new Set<string>();
 for(const fact of weeklyWorkFacts(snapshots,notes,undefined,start,end,zone)){
   if(fact.kind==='schedule'||fact.privateMemo||fact.discarded)continue;
   const task=fact.project&&fact.task?available.get(taskKey(fact.project,fact.task)):undefined;
   if(fact.task&&!task)continue;
   const owner=task?.owner||(fact.project?{project:fact.project}:fact.note&&owners.get(fact.note));
   if(!owner)continue;
   const id=scopeKey(owner);
   active.add(id);active.add(scopeKey({project:owner.project}));
   if(task)tasks.add(task.key);
   else if(fact.note)noteKeys.add(JSON.stringify([id,fact.note]));
 }
 const materials=new Map<string,WorkReference[]>();
 for(const key of tasks){
   const task=available.get(key)!;
   const id=scopeKey(task.owner),list=materials.get(id)||[];
   for(const point of [...task.progress].reverse()){
     const at=Date.parse(point.at);
     if(at>=from&&at<until)list.push(taskReference(task,point));
   }
   list.push(taskReference(task));
   materials.set(id,list);
 }
 return {start,end,tasks,projects:directory.projects.filter(p=>active.has(p.id)).map(p=>({...p,
   materials:[...materials.get(p.id)||[],...p.materials.filter(r=>noteKeys.has(r.key))].filter(r=>r.text),
 }))};
}
