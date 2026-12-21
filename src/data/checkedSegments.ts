import {completeAnswer,reviewTargets,advisoryFor} from './segmentSummary';
import {clockMinutes,travelDay} from './travelTime';
import type {CheckedConnection,JourneyRow,StudioResult,StudioShape,StudioTurn} from './travelStudio';
import type {TripPlan} from './tripPlan';
import {checkedService} from './studioBudget';
import {rideConflict} from './studioSchedule';

type DraftDay=StudioShape['days'][number];
export type SegmentReview={i:number;items:{k:number;start:string;end:string}[]};
const dayKey=(d?:DraftDay)=>JSON.stringify([d?.base,d?.food,d?.events.map(row=>row.slice(0,8))]);
const advisory=/^复核建议调整第 [\d、]+ 天。已保留/;

// A route check is allowed to add references after acceptance, but an id
// in a replacement route must never redirect an existing citation.
function withReferences(saved:StudioShape,latest:StudioShape){
  const sources=new Map(saved.sources.map(r=>[r[0],r]));
  const conflicts=new Set<string>();
  for(const source of latest.sources){
    const before=sources.get(source[0]);
    if(!before)sources.set(source[0],source);
    else if(before[2]!==source[2])conflicts.add(source[0]);
  }
  const safe=(ids:string)=>!ids.split(',').some(id=>conflicts.has(id.trim()));
  const profiles=new Map(saved.profiles.map(p=>[p.id,p]));
  const places=saved.places.map(row=>{
    const newer=latest.places.find(p=>p[0]===row[0]);
    if(!newer||![1,2,3,6].every(n=>row[n]===newer[n])||!safe(newer[5]))return row;
    const profile=latest.profiles.find(p=>p.id===row[0]),prev=profiles.get(row[0]);
    if(!profile||!prev||!safe(profile.sources)||prev.address&&prev.address!==profile.address)return row;
    profiles.set(row[0],{...profile,photos:profile.photos.length?profile.photos:prev.photos});
    return newer;
  });
  return {sources:Array.from(sources.values()),places,profiles:Array.from(profiles.values())};
}
function sameStop(a:JourneyRow|undefined,b:JourneyRow|undefined){
  return !!(a&&b&&a[2]===b[2]&&a[4]===b[4]&&a[5]===b[5]&&a[7]===b[7]&&
    (a[2]==='visit'?a[3]===b[3]:a[4]&&a[5]));
}

// An early acceptance freezes the trip. Keep evidence about unchanged
// services and offer verified alternatives for the same stops, without
// counting an unchosen alternative as the traveller's service or fare.
export function checkedDraft(turn:StudioTurn,incoming:StudioResult):StudioResult{
  const prior=turn.candidates;
  let update=completeAnswer(incoming);
  if(!turn.applied||!prior?.planning)return update;
  const planning=update.planning;
  if(!planning)return prior;
  if(prior.requestId!==update.requestId||turn.id!==update.requestId||prior.noteId!==update.noteId||
     prior.revision!==update.revision||prior.mode!=='plan'||update.mode!=='plan')return prior;
  const shape=prior.shape,next=update.shape;
  // Appending a bound segment is not a route correction. Never let a replay
  // shorten the receipt, move its dates or change a day already written.
  if(turn.fillItinerary){
    if(prior.planning.total!==planning.total||next.days.length<shape.days.length||
      next.days.length>planning.total)return prior;
    // A resumed run uses new provider request IDs. Preserve the earlier
    // receipts exactly once, including after another stop and resume.
    const ids=new Set(update.stats.map(s=>s.requestId));
    const earlier=prior.stats.filter(s=>!ids.has(s.requestId));
    if(earlier.length)update={...update,stats:[...earlier,...update.stats]};
    if(turn.filledDays){
      if(shape.start!==next.start||shape.days.slice(0,turn.filledDays).some((day,i)=>
        day.name!==next.days[i].name||day.tip!==next.days[i].tip||dayKey(day)!==dayKey(next.days[i])))return prior;
      return update;
    }
  }
  const datesUnchanged=shape.start===next.start&&shape.days.length===next.days.length;
  const corrections:SegmentReview[]=[];
  shape.days.forEach((d,i)=>{
    const fresh=next.days[i];
    if(datesUnchanged&&dayKey(d)===dayKey(fresh))return;
    const items=datesUnchanged?d.events.flatMap((a,k)=>{
      const b=fresh.events[k];
      if(!sameStop(a,b)||a[0]===b[0]&&a[1]===b[1]||!(clockMinutes(b[1])>clockMinutes(b[0])))return [];
      return [{k,start:b[0],end:b[1]}];
    }):[];
    corrections.push({i,items});
  });
  if(!corrections.length)return update;
  const changed=new Set(corrections.map(c=>c.i));
  const stable=({i}:{i:number})=>!changed.has(i)&&i>=0&&i<shape.days.length;
  const exact=({i,k}:{i:number;k:number})=>{
    if(stable({i}))return true;
    if(i<0||i>=shape.days.length||k<0||k>=shape.days[i].events.length)return false;
    const a=shape.days[i]?.events[k],b=next.days[i]?.events[k];
    return datesUnchanged&&!!a&&!!b&&JSON.stringify(a.slice(0,8))===JSON.stringify(b.slice(0,8));
  };
  // Daily charges are indexed by night or meal, independent of a train's
  // position. A changed overnight base invalidates the night, not the day.
  const cost=(p:{i:number;k:number;category:string})=>{
    if(p.k>=0)return exact(p);
    if(!datesUnchanged||!shape.days[p.i]||!next.days[p.i])return false;
    const before=shape.days[p.i],after=next.days[p.i];
    return p.category==='stay'?before.base===after.base&&before.food===after.food:
      p.category==='meal'&&before.food===after.food&&before.base===after.base&&
        before.events.length===after.events.length&&before.events.every((e,k)=>
          e[2]===after.events[k][2]&&e[4]===after.events[k][4]&&e[5]===after.events[k][5]&&
          (e[2]!=='visit'||exact({i:p.i,k})));
  };
  const {ground,budget}=update;
  const connections=ground?.connections?.flatMap((row):CheckedConnection[]=>{
    if(exact(row))return [row];
    const {i,k,selected,options}=row;
    const a=shape.days[i]?.events[k],b=next.days[i]?.events[k];
    if(!datesUnchanged||!shape.start||row.day!==travelDay(shape.start,i)||
      !sameStop(a,b)||a[2]!=='train'||!selected||selected.dep!==b[0]||selected.arr!==b[1]||
      !options.some(o=>o.dep===selected.dep&&o.arr===selected.arr&&o.url===selected.url))return [];
    return [{...row,before:[a[0],a[1]],selected:undefined,changed:false}];
  });
  const warning=advisoryFor(corrections);
  const check=Array.from(new Set([...shape.check.filter(t=>!advisory.test(t)),warning]));
  const review=prior.review||update.review;
  const priorIssues=prior.review?.left||update.review?.issues||[];
  const remaining=[...priorIssues.filter(p=>changed.has(p.day-1)),...(update.review?.left||priorIssues).filter(p=>!changed.has(p.day-1))];
  const checked={...update,planning:{...planning,omitted:prior.planning.omitted,corrections,route:'partial' as const,costs:'partial' as const},
    shape:{...shape,...withReferences(shape,next),check},
    review:review&&{...review,done:false,left:remaining,changed:review.changed.filter(d=>!changed.has(d-1)),
      reply:update.review?.reply,reason:warning},
    ground:ground&&{...ground,connections,tracks:ground.tracks?.filter(exact),
      rail:ground.rail.filter(exact),windows:ground.windows.filter(exact)},
    budget:budget&&{prices:budget.prices.filter(cost),missing:budget.missing.filter(cost),
      passes:budget.passes.filter(p=>p.rides.every(([i,k])=>exact({i,k})))}};
  return completeAnswer(checked);
}

export function reviewRows(plan:TripPlan,result:StudioResult){
  return reviewTargets(plan,result).map(({i,day,changes})=>({
    i,day,changes:changes.map(({item,start,end,finish,original,visit,j})=>{
      const modified=visit.start!==original[0]||finish!==original[1]||j.customDetail||j.customTitle||
        !!j.personalFare||!!j.chosenService||!!j.replacement;
      const service=checkedService(item,i,plan,result);
      const options=service?.options.filter(o=>o.dep===start&&o.arr===end&&/^https:\/\//.test(o.url));
      const offer=options?.length===1?options[0]:undefined;
      const why=item.timeLocked||item.confirmedBooking?'已锁定或已预订':modified?'已手动修改，保留当前安排':
        offer?rideConflict(day,item,offer):'';
      return {item,start,end,before:visit.start+'–'+finish,offer,why};
    })
  }));
}
