import type {TripDay,TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes} from './travelStudio';

// A train arriving at a station is not a booked visit to that station.
export function plannedVisits(plan?:TripPlan,placeKey?:string){
  if(!placeKey||!plan)return [];
  return plan.days.flatMap((d,day)=>d.items
    .filter(t=>t.journey?.mode==='visit'&&t.journey.placeKey===placeKey)
    .map(item=>({day,item})));
}

// Arriving on a route is useful context even when the stop has no dedicated visit.
export function routeArrival(plan?:TripPlan,placeKey?:string,preferred?:number){
  if(!plan||!placeKey)return;
  const arrivals=plan.days.flatMap((d,day)=>d.items.flatMap(item=>{
    if(item.journey?.mode==='visit'||item.journey?.placeKey!==placeKey)return [];
    const time=item.visitTime;
    const min=time?clockMinutes(time.start)+time.minutes:NaN;
    return [{item,day,at:Number.isFinite(min)&&min<1440?clockLabel(min):''}];
  }));
  return arrivals.find(r=>r.day===preferred)??arrivals[0];
}

export function overlaps(day:TripDay|undefined,id:string|undefined,start:string,minutes:number,gap=0) {
  const from=clockMinutes(start),end=from+minutes;
  return (day?.items??[]).filter(v=>v.id!==id&&v.visitTime&&
    clockMinutes(v.visitTime.start)<end+gap&&clockMinutes(v.visitTime.start)+v.visitTime.minutes>from-gap);
}

// Intentionally return no suggestion when a day is full. A gap is a time
// suggestion, never a claim that an attraction is open or transport runs.
export function availableTime(day:TripDay|undefined,item:TripItem|undefined,minutes:number){
  if(!Number.isInteger(minutes)||minutes<=0||minutes>1439)return '';
  const before=item?.visitTime?.start;
  if(before&&clockMinutes(before)+minutes<1440&&!overlaps(day,item.id,before,minutes).length)return before;
  for(const gap of [10,0])for(let i=540;i+minutes<=1260;i+=5){
    const start=clockLabel(i);
    if(!overlaps(day,item?.id,start,minutes,gap).length)return start;
  }
  return '';
}

export function scheduleEntry(plan:TripPlan,item:TripItem,day:number,start:string,duration:number) {
  const min=clockMinutes(start),target=plan.days[day];
  if(!Number.isInteger(duration)||duration<1||!Number.isFinite(min)||min+duration>=1440)throw Error('请设置当天之内的有效起止时间。');
  if(!target)throw Error('请选择行程日期。');
  if(overlaps(target,item.id,start,duration).length)throw Error('这个时段已有安排，请换时间或日期。');
  const old=target.items.find(t=>t.id===item.id);
  const sameTime=old?.visitTime?.start===start&&old?.visitTime?.minutes===duration;
  const sameLocation=old?.title===item.title;
  const changedTime=!sameTime||!sameLocation;
  const journey=item.journey&&{...item.journey,end:clockLabel(min+duration),
    ...(changedTime?{original:undefined,basis:'plan' as const}:{})};
  const moved={...item,visitTime:{start,minutes:duration},journey};
  for(const d of plan.days)if(d.items.some(t=>t.id===item.id)){
    d.items=d.items.filter(t=>t.id!==item.id);
    if(changedTime)delete d.routeCard;
  }
  target.items.push(moved);
  if(changedTime)delete target.routeCard;
  target.items.sort((a,b)=>(a.visitTime?.start||'99').localeCompare(b.visitTime?.start||'99'));
}
