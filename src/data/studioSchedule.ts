import type {TripDay,TripItem,TripPlan} from './tripPlan';
import {clockLabel,clockMinutes,journeyMode,modeName,type JourneyMode,type RailOffer} from './travelStudio';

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
export function availableTime(day:TripDay|undefined,item:TripItem|undefined,minutes:number,accept:(start:string)=>boolean=()=>true){
  if(!Number.isInteger(minutes)||minutes<=0||minutes>1439)return '';
  const before=item?.visitTime?.start;
  if(before&&clockMinutes(before)+minutes<1440&&!overlaps(day,item.id,before,minutes).length&&accept(before))return before;
  for(const gap of [10,0])for(let i=540;i+minutes<=1260;i+=5){
    const start=clockLabel(i);
    if(!overlaps(day,item?.id,start,minutes,gap).length&&accept(start))return start;
  }
  return '';
}

// A wait at the boarding point is already part of the transfer margin.
// Keep combined stops conservative when their non-waiting time isn't known.
const waitAtStop=/候车|候車|等车|等車|候機|候机|进站|登机|检票|站台|月台|换乘|換乘|改札|ホーム|值机|乘车|上车|(?:等候|等待|等)(?:预约的?|酒店|旅馆|温泉|车站|门口|免费|专用){0,2}(?:班车|司机|的士|巴士|公交|接驳|接送|接车|接站|出租|タクシー|列车|火车)/;
const otherWork=/办理预约|电话预约|确认预约|预订|买票|购票|取票|取车票|退房|入住|寄存|行李|托运|吃|餐|咖啡|拍摄|拍车|摄影|收器材|收拾|步行|换站|下山|观景|温泉浴|泡汤|购物|打卡|入境|通关/;
export function isBoardingWait(item:TripItem){
  return item.journey?.mode==='visit'&&waitAtStop.test(item.title)&&!otherWork.test(item.title);
}

// Scheduling margins are planning hints. Exiting a train on foot is not
// another departure. Check-in, the platform and through services are distinct.
export function boardingMargin(before?:TripItem,after?:TripItem){
  const from=before?.journey?.mode,to=after?.journey?.mode;
  if(!before||!after||!from||!to||to==='walk'||to==='visit'||to==='bike')return 0;
  if(from===to&&/同车直通|无需换车|无需下车|直通运转/.test(after.body))return 0;
  const prep=isBoardingWait(before);
  if(from==='flight'||to==='flight')return prep&&/候机|值机|登机/.test(before.title)?0:90;
  const margin=to==='car'||!['walk','bike','visit'].includes(from)?15:10;
  return prep?Math.max(0,margin-(before.visitTime?.minutes||0)):margin;
}
export function rideConflict(day:TripDay,item:TripItem,ride:RailOffer){
  const events=day.items,at=events.findIndex(t=>t.id===item.id);
  const before=events[at-1],after=events[at+1];
  const dep=clockMinutes(ride.dep),arr=clockMinutes(ride.arr);
  if(at<0||!(dep<arr))return '时刻待核';
  const prev=before?.visitTime,next=after?.visitTime;
  const min=boardingMargin(before,item),buffer=boardingMargin(item,after);
  if(before&&!prev||after&&!next)return '相邻时间待核';
  if(prev&&dep-clockMinutes(prev.start)-prev.minutes<min)return min?'上一项后不足 '+min+' 分钟':'出发早于上一项结束';
  if(next&&clockMinutes(next.start)-arr<buffer)return buffer?'下一段换乘不足 '+buffer+' 分钟':'到达晚于下一项';
  return overlaps(day,item.id,ride.dep,arr-dep).length?'与已有安排重叠':'';
}

// Moving an event invalidates any date-bound fare and the link to the quote.
// Retain the original reply in Sources for comparison.
export function invalidateService(item:TripItem){
  const j=item.journey;
  if(!j)return;
  if(j.personalFare)j.priorFare={...j.personalFare};
  j.basis='plan';delete j.original;delete j.personalFare;delete j.chosenService;
  if(j.mode!=='visit'){
    if(j.fare)j.fare='调整后需重新询价';
    if(j.backup)j.backup='原备选在来源中，需按新时间核对';
    if(j.sources.length)j.sources=j.sources.filter(([,name])=>!/^Yahoo! 路線|^JR 东日本 ·/.test(name));
  }
}
export function reviseRide(item:TripItem,method:JourneyMode,origin:string,target:string){
  const from=origin.trim(),to=target.trim(),j=item.journey;
  if(!j||method==='visit'||!from||!to)throw Error('请填写出发地和目的地。');
  if(!item.title.trim())item.title=modeName[method]+' · '+from+' → '+to;
  if(from===j.from&&to===j.to&&method===j.mode)return;
  invalidateService(item);
  const src=from===j.from&&item.map?.from||{label:from},dest=to===j.to&&item.map?.to||{label:to};
  if(to!==j.to){delete j.placeKey;item.images=[]}
  Object.assign(j,{mode:method,from,to,sources:[],backup:'',fare:''});
  delete item.routeAtlas;
  const mode=journeyMode(method);
  item.map={from:src,to:dest,stops:[src,dest],mode,legs:[{from:0,to:1,mode,label:item.title,
    ...(method==='train'?{transitMode:'RAIL' as const}:method==='bus'?{transitMode:'BUS' as const}:{})}]};
}
export function scheduleEntry(plan:TripPlan,item:TripItem,day:number,start:string,duration:number,explicitFare=false) {
  const min=clockMinutes(start),target=plan.days[day];
  if(!Number.isInteger(duration)||duration<1||!Number.isFinite(min)||min+duration>=1440)throw Error('请设置当天之内的有效起止时间。');
  if(!target)throw Error('请选择行程日期。');
  if(overlaps(target,item.id,start,duration).length)throw Error('这个时段已有安排，请换时间或日期。');
  const old=target.items.find(t=>t.id===item.id);
  const sameTime=old?.visitTime?.start===start&&old?.visitTime?.minutes===duration;
  const sameLocation=item.journey&&item.journey.mode!=='visit'?
    old?.journey?.mode===item.journey.mode&&old.journey.from===item.journey.from&&old.journey.to===item.journey.to:
    old?.title===item.title;
  const changedTime=!sameTime||!sameLocation;
  const journey=item.journey&&{...item.journey,end:clockLabel(min+duration),
    ...(changedTime?{original:undefined,basis:'plan' as const}:{})};
  const moved={...item,visitTime:{start,minutes:duration},journey};
  const existing=plan.days.some(d=>d.items.some(row=>row.id===item.id));
  if(changedTime&&(item.journey?.original||existing))invalidateService(moved);
  if(journey&&item.journey?.personalFare&&(!existing||!changedTime||explicitFare)){
    journey.personalFare=item.journey.personalFare;delete journey.priorFare;
    const {amount,currency,unit}=journey.personalFare;
    journey.fare=currency+' '+amount.toLocaleString()+' / '+(unit==='car'?'车':'人')+' · 自填';
  }
  for(const d of plan.days)if(d.items.some(t=>t.id===item.id)){
    d.items=d.items.filter(t=>t.id!==item.id);
    if(changedTime)delete d.routeCard;
  }
  target.items.push(moved);
  if(changedTime)delete target.routeCard;
  target.items.sort((a,b)=>(a.visitTime?.start||'99').localeCompare(b.visitTime?.start||'99'));
}
