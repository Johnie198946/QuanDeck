import {contextSearchTerms} from '../collaboration';
import {supersededProgress,writingExcerpt} from '../projectMemoryFacts';
import type {buildProjectRelayMemory} from '../projectRelayMemory';

type Task=ReturnType<typeof buildProjectRelayMemory>['ledger']['tasks'][number];

/** Other tasks can supply public evidence, never their private inputs or instructions.
 * Keep the full title/status index. Spend the excerpt budget on recent and
 * relevant roots, without treating schedule links as execution dependencies. */
export function dispatchHistory(rows:Task[],focus:Task,query:string){
  const terms=contextSearchTerms(query.slice(0,600)).slice(0,64);
  const candidates=rows.flatMap(row=>{
    if(row.scope!=='reference'||row.workItemId||row.taskId===focus.taskId||row.archived||row.manualClosure||
      row.recordedOutcome==='cancelled'||row.state==='needs_revalidation'||row.requiresRevalidation)return [];
    const replaced=supersededProgress(row.progress??[]);
    const latest=row.progress?.find(p=>!replaced(p)&&p.origin!=='reply');
    const progress=writingExcerpt(latest?.text,200);
    const reply=row.publicReply;
    const excerpt=writingExcerpt(reply?.excerpt,240,'details');
    if(!progress&&!excerpt)return [];
    const history={
      progress:progress&&latest?{id:latest.id,at:latest.at,origin:latest.origin,text:progress}:undefined,
      reply:excerpt&&reply?{roundId:reply.roundId,runId:reply.runId,at:reply.at,hash:reply.hash,confirmed:reply.confirmed,excerpt}:undefined,
    };
    const text=[row.title,progress,excerpt].join(' ').toLowerCase();
    const score=terms.reduce((n,term)=>n+Number(text.includes(term)),0);
    const at=Math.max(Date.parse(latest?.at||'')||0,Date.parse(reply?.at||'')||0);
    return [{key:row.key,history,score,at}];
  });
  candidates.sort((a,b)=>b.at-a.at);
  const ranked=[...candidates.slice(0,2),...candidates.slice(2).sort((a,b)=>b.score-a.score)];
  return new Map(ranked.slice(0,8).map(row=>[row.key,row.history]));
}
