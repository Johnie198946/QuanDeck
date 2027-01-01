import {referenceTrip,stopKind,timingOn,durationText} from '../../desktop/app/travel-timing.mjs';
import {routeAudit} from '../../desktop/app/travel-route-policy.mjs';
import {fixedReason,reviewDay} from './dayReflow';
import {onward} from './studioConnections';
import {boardingWindow,canLeaveTimeOpen,isBoardingWait,platformChange} from './studioSchedule';
import {clockMinutes,clockLabel,pendingArrival,travelDay} from './travelTime';
import {timingEndpoint} from './tripAtlas';
import {distanceKm} from './tripCatalog';
import {initialVisitTime,suggestedStay,timelineFor} from './tripTiming';
import {visitDetour} from './visitLinks';
import type {StudioPlace,Studio} from './travelStudio';
import type {TripDay,TripItem,TripPlan} from './tripPlan';
import type {ServiceCheck} from './tripTimetable';

export type PaceAction={id:string;to?:number;start?:string};
export type PaceNotice={issue:'connection'|'time'|'route'|'crowded'|'removed';urgent?:boolean;reason:string;id:string;action?:PaceAction};
export type DayPace={main:string[];notice?:PaceNotice};
export type TripPace={selection:string;days:DayPace[];first:number};

// A service can arrive after the local assessment. Reuse the existing day
// marker and guidance, never add a global toast or write to the itinerary.
export function withServiceNotices(pace:TripPace,plan:TripPlan,services:ReadonlyMap<string,ServiceCheck>){
  if(!services.size)return pace;
  let changed=false;
  const days=pace.days.map((day,i):DayPace=>{
    if(day.notice?.urgent||day.notice?.issue==='connection')return day;
    const stop=plan.days[i]?.items.find(t=>services.get(t.id)?.status==='tight');
    if(!stop)return day;
    changed=true;
    const ride=stop.journey&&stop.journey.mode!=='visit';
    const reason=ride?'「'+stop.title+'」到达后很难接上下一站，建议换班次或调整后面的时间。':
      '去「'+stop.title+'」的时间有点紧，看看两站之间的路程，或者把这一站往后挪。';
    return {...day,notice:{id:stop.id,issue:ride?'connection':'time',reason,urgent:true}};
  });
  return changed?{...pace,days,first:days.findIndex(d=>d.notice?.urgent)}:pace;
}
const play=(item:TripItem)=>!item.flight&&stopKind(item.journey?.mode,item.category,item.title)==='visit'&&
  !isBoardingWait(item)&&!platformChange(item)&&!/(?:值机|取票|寄存|[取寄领拿]行李|换乘|入境|过关|安检|购买车票|机动时间|站内步行)/.test(item.title);
const point=(p:TripItem,byKey:Map<string,StudioPlace>)=>p.reviewAddress?undefined:byKey.get(p.journey?.placeKey||'');
const stay=(i:TripItem,places:Map<string,StudioPlace>)=>Math.max(i.visitTime?.minutes||0,suggestedStay(point(i,places)?.profile.timing)||0);
const protectedVisit=(p:TripItem)=>!!fixedReason(p)||p.journey?.bookingOption!=null||!!p.travelerNote?.match(/必去|一定要|不能删|不要动|最想去|重点|主景点/);

function ranked(day:TripDay,byKey:Map<string,StudioPlace>,favorites:Set<string>,pinned:Set<string>){
  return day.items.filter(play).map(item=>{
    const key=item.journey?.placeKey,place=point(item,byKey);
    const duration=stay(item,byKey);
    const subject=!!day.title&&(day.title.includes(place?.name||item.title));
    const priority=pinned.has(item.id)||protectedVisit(item);
    const score=(priority?2000:0)+(key&&favorites.has(key)?600:0)+(subject?90:0)+Math.min(360,duration);
    return {item,score,duration,priority};
  }).sort((a,b)=>b.score-a.score);
}

// Distance is only a tie-breaker for suggested order, never a source for a
// transport time. Emit opaque inventory numbers, never coordinates or pins.
export function nearbyOrder(places:StudioPlace[]){
  const n=places.length;
  if(n<3||n>36||places.some(p=>p.point.personalPin))return;
  const endpoints=places.map(timingEndpoint);
  const matrix=endpoints.map((from,i)=>endpoints.map((to,j)=>i===j?0:referenceTrip(from,to)?.minutes));
  const timed=matrix.every(row=>row.every(Number.isFinite));
  const cost=timed?matrix.map(row=>row.map(Number)):places.map(a=>places.map(b=>distanceKm(a,b)));
  if(!cost.every(row=>row.every(Number.isFinite)))return;
  // A local walking cluster can use proximity. Do not promote a geometric
  // shortcut across a region, a mountain range or an incomplete transit graph.
  if(!timed&&(!places[0].region||places.some(p=>p.region!==places[0].region)||
      cost.some(row=>row.some(km=>km>25))||matrix.some(row=>row.some(minutes=>minutes!=null&&minutes>0))))return;
  const original=places.map((_,i)=>i);
  const length=(path:number[])=>path.slice(1).reduce((total,index,i)=>total+cost[path[i]][index],0);
  // Keep the first pick as an anchor. Never mutate the user's selection
  // order or use this hint to override a fixed date, hotel or reservation.
  const remaining=original.slice(1),order=[0];
  while(remaining.length){
    const row=cost[order.at(-1)!];
    const next=remaining.reduce((a,b)=>row[b]<row[a]?b:a);
    order.push(next);remaining.splice(remaining.indexOf(next),1);
  }
  let best=length(order)<length(original)?order:original,score=length(best);
  for(let pass=0;pass<3;pass++){
    let improved=false;
    for(let a=1;a<n-1;a++)for(let b=a+1;b<n;b++){
      const alt=[...best.slice(0,a),...best.slice(a,b+1).reverse(),...best.slice(b+1)];
      const sum=length(alt);
      if(sum<score-0.01){best=alt;score=sum;improved=true}
    }
    if(!improved)break;
  }
  return {timed,order:best,shorter:score<length(original)-0.1};
}

export function paceHint(places:StudioPlace[]){
  const route=nearbyOrder(places);
  const stays=places.flatMap((p,i)=>{
    const t=timingOn(p.profile.timing);
    return t?.visit?['p'+(i+1)+' '+t.visit.low+'–'+t.visit.high+' 分钟']:[];
  });
  return [route&&'可参考顺序 '+route.order.map(i=>'p'+(i+1)).join(' → ')+
    (route.timed?'（参考路程时长，仍需核对当天班次）':'（仅按地理位置，实际交通优先）'),
    stays.length?'建议停留 '+stays.join('、'):''].filter(Boolean).join('\n');
}

function selectionNotice(picks:StudioPlace[],count?:number){
  if(!picks.length)return '';
  const stays=picks.map(p=>suggestedStay(p.profile.timing)||0);
  const total=stays.reduce((a,b)=>a+b,0);
  if(count&&(total>count*480||picks.length>5*count||stays.filter(t=>t>=90).length>2*count)){
    const detail=total>count*480?'光游玩就约需 '+durationText(total)+'，还没算路程。':'';
    return detail+count+' 天去 '+picks.length+' 处会有点赶。每天挑一两处慢慢玩，其余留作顺路备选。';
  }
  if(picks.length>=3&&picks.length<=36){
    const route=nearbyOrder(picks);
    if(route?.shorter&&picks.length<=5)return '少走回头路，可以先看这条线  '+route.order.map(i=>picks[i].name).join(' → ');
  }
  return '已记下 '+picks.length+' 处想去的地方'+(stays.every(Boolean)?'，游玩约需 '+durationText(total):'')+'。';
}

const timeAt=(minutes:number)=>minutes<0?'前一天 '+clockLabel(1440+minutes):clockLabel(minutes);
export function connectionNotice(day:TripDay):PaceNotice|undefined{
  const alerts:PaceNotice[]=[];
  for(const [i,item] of day.items.entries()){
    const prev=day.items[i-1],at=item.visitTime;
    if(!at||!prev?.visitTime||pendingArrival(prev))continue;
    const rule=boardingWindow(prev,item);
    if(!rule.important)continue;
    const dep=clockMinutes(at.start),gap=dep-clockMinutes(prev.visitTime.start)-prev.visitTime.minutes;
    // Compare both the adjacent gap and the full chain. An explicitly timed
    // station walk cannot borrow idle time from before the walk.
    let ready=gap+rule.credit;
    for(let j=i-1;j>=0;j--){
      const before=day.items[j];
      if(!before.visitTime)break;
      if(!['train','bus','boat','flight','car'].includes(before.journey?.mode||''))continue;
      const link=onward(day,j);
      if(link?.nextId===item.id)ready=Math.min(ready,link.interval-link.work);
      break;
    }
    if(!Number.isFinite(ready)||ready>=30)continue;
    const urgent=ready<15,station=item.journey?.from;
    const spare=ready<0?'已重叠 '+(-ready)+' 分钟':'只剩 '+ready+' 分钟';
    const deadline='建议 '+timeAt(dep-30)+' 到'+(station||'站')+'，最迟 '+timeAt(dep-15)+'。';
    alerts.push({issue:'connection',id:item.id,urgent,reason:at.start+' '+item.title+'，'+spare+'。'+deadline+
      (urgent?'不足 15 分钟，请提前出发或改乘下一班。':'请提前留足 30 分钟。')});
  }
  return alerts.find(a=>a.urgent)??alerts[0];
}

function connected(day:TripDay,item:TripItem){
  const i=day.items.indexOf(item);
  return [day.items[i-1],day.items[i+1]].some(r=>r&&(r.flight||r.category==='transport'||r.journey&&r.journey.mode!=='visit'));
}

// A one-tap move must not retime the rest of the trip. Offer it only for
// known neighbouring stops or an empty day, preserving the whole visit.
function nextSlot(plan:TripPlan,i:number,item:TripItem,places:StudioPlace[],byKey:Map<string,StudioPlace>):PaceAction|undefined{
  const to=i+1,target=plan.days[to],place=point(item,byKey);
  if(!target||!place||!play(item)||target.items.some(r=>!play(r)||protectedVisit(r)))return;
  if(target.items.length>=2||target.items.some(r=>{
    const p=point(r,byKey);
    return !p||p.key===place.key||!(distanceKm(place,p)<=3);
  }))return;
  const date=travelDay(plan.schedule?.startDate,to),timing=place.profile.timing;
  const session=timingOn(timing,date);
  if(session?.closed||session?.unresolved)return;
  if(!item.visitTime){
    if(canLeaveTimeOpen(item)&&target.items.every(r=>!r.visitTime))return {id:item.id,to};
    return;
  }
  // Without a transit time, avoid inserting an invented connection on
  // another day. Even adjacent sites can have inconvenient entrances.
  if(target.items.some(r=>!r.visitTime))return;
  const minutes=item.visitTime.minutes;
  if(session?.visit&&minutes<session.visit.low)return;
  const start=initialVisitTime(target,item,minutes,timing,date,time=>{
    const check=reviewDay(plan,item,to,time,minutes,false);
    if(check.issues.length||check.shifts.length)return false;
    for(const r of target.items){
      const p=point(r,byKey)!;
      const first=time<r.visitTime!.start;
      const route=referenceTrip(timingEndpoint(first?place:p),timingEndpoint(first?p:place));
      if(!route||route.timed)return false;
    }
    return true;
  },places);
  if(start)return {id:item.id,to,start};
}

const highlights=(visits:ReturnType<typeof ranked>)=>visits.slice(0,2)
  .filter((v,j)=>!j||v.priority||!v.duration||v.duration>=45).map(v=>v.item.id);

export function tripHighlights(plan:TripPlan,places:StudioPlace[],favorites:string[]){
  const byKey=new Map(places.map(p=>[p.key,p])),selected=new Set(favorites),pinned=new Set(plan.schedule?.priorityIds);
  return plan.days.map(day=>highlights(ranked(day,byKey,selected,pinned)));
}

function dayPace(plan:TripPlan,i:number,places:StudioPlace[],byKey:Map<string,StudioPlace>,favorites:Set<string>,before?:TripDay):DayPace{
  const day=plan.days[i],pinned=new Set(plan.schedule?.priorityIds);
  const visits=ranked(day,byKey,favorites,pinned);
  const main=highlights(visits);
  const connection=connectionNotice(day);
  if(connection)return {main,notice:connection};
  const removed=before?.items.find(item=>!plan.days.some(d=>d.items.some(t=>t.id===item.id))&&
    (item.category==='transport'||item.journey&&item.journey.mode!=='visit'||connected(before,item)));
  if(removed)return {main,notice:{id:removed.id,issue:'removed',reason:'去掉「'+removed.title+'」后，前后两站的交通需要重新衔接。'}};
  if(!day.items.length)return {main};
  const date=travelDay(plan.schedule?.startDate,i);
  const timing=timelineFor(day.items,places,date,plan.days[i+1],plan.days[i-1]);
  const alert=timing.alerts.find(a=>a.level==='late')??timing.alerts.find(a=>a.code==='short'||a.code==='connect');
  const minutes=visits.reduce((t,v)=>t+v.duration,0);
  const crowded=visits.length>5||minutes>480||visits.filter(v=>v.duration>=90).length>2;
  const problem=alert||crowded;
  if(!problem){
    for(const [k,row] of day.items.entries()){
      const reason=visitDetour(day.items[k-1],row,day.items[k+1]);
      if(reason)return {main,notice:{issue:'route',id:row.id,reason}};
    }
    return {main};
  }
  const candidate=visits.slice().reverse().find(v=>!main.includes(v.item.id)&&!v.priority&&!connected(day,v.item)&&
    (!alert||v.item.id===alert.id||v.item.id===alert.from));
  const item=candidate?.item;
  const issue=alert?'time':'crowded';
  const lead=alert?.text??(minutes>480?'光游玩就约需 '+durationText(minutes)+'，还没算交通。':
    '今天有 '+visits.length+' 处，给「'+visits[0].item.title+'」多留些时间。');
  if(!item)return {main,notice:{id:alert?.id??main[0],issue,urgent:alert?.level==='late',reason:lead+
    (crowded?'建议另选一天去次要地点。':'')}};
  const action=nextSlot(plan,i,item,places,byKey)??{id:item.id};
  const reason=lead+(action.to!=null?'「'+item.title+'」可以挪到第 '+(action.to+1)+' 天。':'建议今天先不去「'+item.title+'」。');
  return {main,notice:{id:item.id,issue,urgent:alert?.level==='late',reason,action}};
}

export function assessTrip(plan:TripPlan|undefined,places:StudioPlace[],studio:Pick<Studio,'favorites'|'lastAdjustment'|'activePlanId'|'planning'>,count?:number):TripPace{
  const byKey=new Map(places.map(p=>[p.key,p])),favorites=new Set(studio.favorites);
  const saved=studio.lastAdjustment;
  const before=saved&&saved.revision===plan?.revision&&saved.turn===studio.activePlanId&&saved.planning===studio.planning?saved.days:undefined;
  const days=plan?.days.map((day,i)=>dayPace(plan,i,places,byKey,favorites,before?.find(d=>d.id===day.id)))??[];
  if(plan){
    const route=plan.days.map(day=>({events:day.items.map(item=>{
      const {journey:j,visitTime:t}=item;
      const end=t&&!pendingArrival(item)?clockMinutes(t.start)+t.minutes:0;
      return [t?.start||'',end>0&&end<1440?clockLabel(end):'',item.flight?'flight':j?.mode||'visit',
        item.title,j?.from||'',j?.to||'',item.body||''];
    })}));
    for(const issue of routeAudit(route)){
      const day=days[issue.day-1],items=plan.days[issue.day-1]?.items;
      const item=items?.find(t=>t.journey&&t.journey.mode!=='visit');
      if(day&&!day.notice&&item)day.notice={issue:'route',id:item.id,reason:issue.why};
    }
  }
  const urgent=days.findIndex(d=>d.notice?.urgent);
  return {selection:selectionNotice(studio.favorites.flatMap(k=>byKey.get(k)??[]),count??plan?.days.length),
    days,first:urgent>=0?urgent:days.findIndex(d=>d.notice)};
}
