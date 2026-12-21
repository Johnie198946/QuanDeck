import {mentionedDay} from '../noteTodoDue';
import {pendingCondition,progressChange,type ProgressChange} from '../progressSemantics';
import {dateInZone} from '../timeline';
import type {WorkScope} from '../workNote';
import type {ProgressChoice} from './progressSuggestions';

export type ContinuityClock={now:number;zone:string};
type Recent=NonNullable<ProgressChoice['recent']>;
type Pending=ReturnType<typeof pendingCondition>;

// Memoize within this projection only. An edit, deletion, account change or a
// new snapshot produces new points. Never cache a user query or a decision.
const evidence=new WeakMap<Recent,Map<ProgressChange['change'],Pending>>();
function condition(point:Recent,change:ProgressChange['change']){
  let facts=evidence.get(point);
  if(!facts){facts=new Map();evidence.set(point,facts)}
  if(!facts.has(change))facts.set(change,pendingCondition(point.text,change));
  return facts.get(change);
}

const dayMs=86400000;
function support(query:ProgressChange,point:Recent,age:number,zone:string){
  const prior=condition(point,query.change);
  if(!prior)return;
  if(query.role&&prior.role&&query.role!==prior.role)return;
  if(query.activity&&prior.activity&&query.activity!==prior.activity)return;
  const person=!!query.role&&query.role===prior.role;
  const action=!!query.activity&&query.activity===prior.activity;
  // A bare pronoun can answer a specific recent request, e.g. waiting for
  // approval. A calendar date by itself cannot identify the work.
  const recentReply=prior.waiting&&!query.role&&!query.activity&&query.reference&&prior.role&&age<=dayMs;
  if(!person&&!action&&!recentReply)return;
  const expected=query.day&&mentionedDay(prior.clause,dateInZone(point.at,zone));
  if(expected&&expected!==query.day)return;
  if(!prior.waiting&&!expected&&!(action&&query.reference&&age<=dayMs))return;
  if(!person&&!expected&&age>dayMs)return;
  const score=Number(prior.waiting)+Number(person)*2+Number(action)*2+Number(!!expected)*3;
  const reason=prior.waiting?query.change.reason:expected?'与上次预计的日期一致':'与上次要做的事相关';
  return {score,reason,excerpt:prior.clause};
}

/** Both Home and project recall compare dates at the time of each message.
 * A later read must not move a promise into a different calendar week. */
export function continuationMatcher(text:string,change:ProgressChange['change'],clock?:ContinuityClock){
  const now=clock?.now??Date.now(),zone=clock?.zone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  const query=progressChange(text,change,dateInZone(now,zone));
  return (point:Recent)=>{
    const age=now-point.at;
    if(Number.isFinite(age)&&age>=0&&age<=7*dayMs)return support(query,point,age,zone);
  };
}

/** Score all eligible recent updates before limiting the visible list. The
 * scheduled date is deliberately not used as a proxy for a promised date. */
export function continuingProgress(choices:ProgressChoice[],text:string,change:ProgressChange['change'],
  owner?:WorkScope,clock?:ContinuityClock){
  const matchPoint=continuationMatcher(text,change,clock);
  const matches:{choice:ProgressChoice;score:number;at:number}[]=[];
  for(const row of choices){
    const point=row.recent;
    if(!point||row.task?.done||row.agenda?.done)continue;
    if(owner&&(point.scope?.project!==owner.project||owner.sub&&point.scope.sub!==owner.sub))continue;
    const match=matchPoint(point);
    if(!match)continue;
    const {score,reason,excerpt:evidenceText}=match;
    matches.push({choice:{...row,reason,evidenceText},score,at:point.at});
  }
  return matches.sort((a,b)=>b.score-a.score||b.at-a.at).map(v=>v.choice);
}
