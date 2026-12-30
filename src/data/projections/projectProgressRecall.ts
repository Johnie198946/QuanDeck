import {clamp} from '../chat/privacy';
import {contextSearchTerms} from '../collaboration';
import {progressIdentity,type MemoryProgress} from '../projectMemoryFacts';
import type {agentProjectRecords} from '../projectRelayMemory';
import {continuationSignal} from '../progressSemantics';
import {continuationMatcher} from './progressContinuity';
import {constraintReview,sameStatement} from './conversationMemory';
import {whenLabel} from './progressTargets';

type Ledger=ReturnType<typeof agentProjectRecords>['ledger'];
type Stream={task?:string;sub?:string;title:string;done:boolean;point:MemoryProgress;prior?:MemoryProgress};

/** Input is one task or the independent appointments in one project, after
 * eliminating corrections and ordering by record time. */
export function progressStreams<T extends MemoryProgress>(points:T[]){
  const streams=new Map<string,{key:string;point:T;prior?:T}>();
  for(const point of points){
    const key=point.planId||point.todoId?progressIdentity(point,''):'task';
    const latest=streams.get(key);
    if(!latest)streams.set(key,{key,point});
    else latest.prior??=point;
  }
  return [...streams.values()];
}

export function previousContext(point:MemoryProgress,prior?:MemoryProgress,zone?:string){
  const signal=prior&&continuationSignal(point.text);
  if(!prior||!signal)return;
  const match=continuationMatcher(point.text,signal,{
    now:Date.parse(point.at),zone:zone??Intl.DateTimeFormat().resolvedOptions().timeZone,
  })({at:Date.parse(prior.at),text:prior.text.slice(-240)});
  if(match)return {id:prior.id,at:prior.at,text:prior.text.length<=180?prior.text:clamp(match.excerpt,180)};
}

/** Only the scoped, current relay can supply evidence. Group a task's direct
 * updates together and keep each of its appointments separate. Never join
 * on a title, calendar day or a name found in the user's prose. */
export function projectProgressRecall(ledger:Ledger,focus:{sub?:string;query?:string;task?:string;rootOnly?:boolean;noteId?:string}={},
  zone?:string,confirmed:string[]=[]){
  const allows=(sub?:string)=>focus.sub?sub===focus.sub:!focus.rootOnly||!sub;
  const streams:Stream[]=[];
  for(const task of ledger.tasks){
    if(!('progress' in task)||!task.progress?.length||task.archived||task.state==='cancelled')continue;
    if(!allows(task.subproject?.id)||focus.task&&task.key!==focus.task)continue;
    for(const pair of progressStreams(task.progress))
      streams.push({task:task.key,sub:task.subproject?.id,title:task.title,done:task.settled,...pair});
  }
  if(!focus.task)for(const {point,prior} of progressStreams(ledger.agendaProgress??[])){
    if(!allows(point.sub))continue;
    streams.push({sub:point.sub,title:point.title,done:point.done,point,prior});
  }

  // Never truncate the task list before filtering scope or ranking progress.
  // Keep the newest facts plus older ones relevant to this question.
  const latest=streams.sort((a,b)=>Date.parse(b.point.at)-Date.parse(a.point.at));
  const terms=latest.length>8&&focus.query?contextSearchTerms(focus.query.slice(0,600)).slice(0,64):[];
  const ranked=latest.map((row,index)=>{
    // For an elliptical reply the topic may exist only in the preceding
    // update. Rank on the same validated context that the reader will see.
    const previous=terms.length&&row.prior?.text.toLowerCase();
    const prior=previous&&terms.some(t=>previous.includes(t))
      ? previousContext(row.point,row.prior,zone) : undefined;
    const text=terms.length?[row.title,row.point.text,row.point.nextStep,prior?.text].join(' ').toLowerCase():'';
    const weight=focus.noteId&&row.point.noteId===focus.noteId?Infinity:index<2?100:terms.reduce((n,t)=>n+Number(text.includes(t)),0);
    return {row,index,weight};
  });
  const selected=ranked.sort((a,b)=>b.weight-a.weight||a.index-b.index).slice(0,8).sort((a,b)=>a.index-b.index);
  const conversations=(ledger.notebook.conversations??[]).filter(r=>!r.sub||allows(r.sub));
  const review=constraintReview(conversations,confirmed);
  return selected.map(({row:{title,sub,done,task,point,prior}})=>{
    const same=conversations.find(r=>r.sub===sub&&(!r.tasks?.length||task&&r.tasks.includes(task))&&sameStatement(r.request,point.text));
    const scheduled=point.scheduledAt&&whenLabel({at:Date.parse(point.scheduledAt),dayEnd:point.dayEnd},zone);
    return {task,sub,title:clamp(title,96),done,at:point.at,scheduledAt:point.scheduledAt,dayEnd:point.dayEnd,
      scheduled,review:review(point.text,sub)||undefined,
      sameRequest:same&&{noteId:same.noteId,turnId:same.turnId},
      source:{id:point.id,plan:point.planId,todo:point.todoId,note:point.noteId,origin:point.origin},
      text:clamp(point.text,360),nextStep:!done&&point.nextStep?clamp(point.nextStep,140):undefined,
      prior:previousContext(point,prior,zone)};
  });
}
