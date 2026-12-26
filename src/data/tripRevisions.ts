import {mentionsTripDay} from './tripContinuity';
import type {Studio,StudioResult,StudioTurn} from './travelStudio';
import type {TripPlan} from './tripPlan';

// Scope only an explicit day instruction in the author's message. The
// provider still receives the complete question and can plan connections
// across days. The preview and the write use the same local boundary.
export function retainedDays(plan:TripPlan|undefined,turn:StudioTurn){
  const keep=new Set<number>();
  if(!plan||plan.days.length<2||turn.mode!=='plan'||turn.filledDays||turn.reference)return keep;
  const q=turn.question.normalize('NFKC').replace(/[「“《"][^」”》"]*[」”》"]/gu,'').replace(/\s+/g,'');
  const days=plan.days.map((_,i)=>i);
  const day=(text:string)=>days.find(i=>mentionsTripDay(text,i,''));
  const only=Array.from(q.matchAll(/(?<!不|非)(?:只|仅)(?:需要?|想|要)?(?:调整|重排|修改|改动|改|换|重新安排|重新排|更新|替换)((?:第[一二三四五六七八九十两\d]+天|D\d+))(?![到至和与跟及、\-–~或\d])/giu));
  if(only.length===1){
    const target=day(only[0][1]);
    if(target!=null)for(const i of days)if(i!==target)keep.add(i);
  }
  for(const match of q.matchAll(/(第[一二三四五六七八九十两\d]+天|D\d+)(?:的?(?:行程|安排|日程|路线))?(?:完全|全部|都|请|先)?(?:不动|不变|别动|不要动|不用改|不改|保持原样|保持不变|原样保留)(?=[,。!;、]|$)/giu)){
    const i=day(match[1]);
    if(i!=null)keep.add(i);
  }
  return keep;
}

// Persist only the original receipt ID for each untouched day. Following
// edits reuse that ID directly, without nesting plans or copying replies.
export function retainedOrigins(studio:Studio,keep:ReadonlySet<number>){
  const prior=studio.turns.find(t=>t.id===studio.activePlanId&&t.applied);
  if(!prior||!keep.size)return;
  return Object.fromEntries([...keep].map(i=>[i,prior.retainedOrigins?.[i]??prior.id]));
}

// Read-only projection. A quote is indexed by its original receipt, day and
// row. A new estimate for an unused suggestion must never price another stop.
export function withDayReceipts(result:StudioResult,studio:Studio,origins?:Record<number,string>){
  if(!origins)return result;
  const byDay=new Map<number,StudioResult>();
  for(const [key,id] of Object.entries(origins)){
    const i=Number(key);
    const t=studio.turns.find(t=>t.id===id&&t.applied&&t.mode==='plan');
    const r=t?.result??t?.candidates;
    if(r&&r.requestId===id&&r.noteId===result.noteId&&r.shape.start===result.shape.start&&r.shape.days[i]&&result.shape.days[i])
      byDay.set(i,r);
  }
  if(!byDay.size)return result;
  const budget={
    prices:result.budget?.prices.filter(v=>!byDay.has(v.i))??[],
    missing:result.budget?.missing.filter(v=>!byDay.has(v.i))??[],
    passes:result.budget?.passes.filter(p=>p.rides.every(([i])=>!byDay.has(i)))??[],
  };
  for(const [i,r] of byDay){
    if(!r.budget)continue;
    budget.prices.push(...r.budget.prices.filter(v=>v.i===i));
    budget.missing.push(...r.budget.missing.filter(v=>v.i===i));
  }
  return {...result,byDay,budget};
}
