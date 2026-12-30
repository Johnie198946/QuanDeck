import type {TripDay,TripItem,TripPlan} from './tripPlan';
import {departureWindow,importantDeparture} from '../../desktop/app/travel-timing.mjs';
import {clockLabel,clockMinutes,journeyMode,modeName,type JourneyMode,type RailOffer} from './travelStudio';

// A train arriving at a station is not a booked visit to that station.
export function plannedVisits(plan?:TripPlan,placeKey?:string){
  if(!placeKey||!plan)return [];
  return plan.days.flatMap((d,day)=>d.items
    .filter(t=>t.journey?.mode==='visit'&&t.journey.placeKey===placeKey)
    .map(item=>({day,item})));
}

// A map opened from a scheduled visit keeps the day the reader came from.
// A place collection can refer to several visits, so it must offer a choice.
export function mappedVisits(plan?:TripPlan,key?:string,preferredDay?:number){
  const options=plannedVisits(plan,key);
  const days=new Set(options.map(option=>option.day));
  const focusDay=preferredDay==null?undefined:days.has(preferredDay)?preferredDay:days.size===1?options[0].day:undefined;
  return {options,focusDay,onlyDay:days.size===1?options[0].day:undefined};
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
export function platformChange(item:TripItem){
  return item.journey?.mode==='visit'&&!/候车|等车|等候/.test(item.title)&&
    (/(?:站内|站內)(?:换乘|换线|转乘|轉乘)|换站台|换月台|步行换乘|构内移动|構内乗換/.test(item.title)||
      /(?:站|駅)(?:换乘|轉乘|转乘|换线|乗換)/.test(item.title)&&
      /换乘口|[到往]站台|到达月台|前往月台|在来线转|另留|再留|完成换乘|ホームへ/.test(item.body));
}
export function isBoardingWait(item:TripItem){
  return item.journey?.mode==='visit'&&!platformChange(item)&&waitAtStop.test(item.title)&&!otherWork.test(item.title);
}

// Ticket purchase and boarding can occupy a single block. Never count
// that whole block as spare time or add the boarding margin twice. Leave
// at least fifteen minutes (or a longer stated queue) for obtaining tickets.
export function ticketWaitCredit(before:TripItem,after:TripItem){
  if(before.journey?.mode!=='visit'||!['train','bus'].includes(after.journey?.mode||'')||
     !/(?:购票|买票|取票|取车票)/.test(before.title)||!/(?:候车|等车|候車|等車)/.test(before.title)||
     otherWork.test(before.title.replace(/购票|买票|取票|取车票/g,'')))return 0;
  const max=importantDeparture(after.journey?.mode,after.title,after.body,!!after.confirmedBooking)?30:10;
  return Math.min(max,Math.max(0,(before.visitTime?.minutes||0)-ticketMinutes(before)));
}
function ticketMinutes(row:TripItem){
  const stated=[...row.body.matchAll(/(?:购票|买票|取票|进站|安检|排队|至少|预留)[^。；，\d]{0,6}(\d{1,3})\s*分钟/gu)].map(m=>Number(m[1]));
  return Math.max(15,...stated);
}

// A combined ticket + waiting block can contain flexible time, but the
// stated gate-ready time and the following departure are two distinct anchors.
export function ticketDeadline(row:TripItem){
  if(!row.visitTime||!row.journey||!['visit','walk','bike'].includes(row.journey.mode))return;
  const start=clockMinutes(row.visitTime.start),end=start+row.visitTime.minutes;
  const matches=row.body.split(/[。；;\n]/).filter(line=>!/(取消|不采用|备选|不再|错过|放弃|原计划|改为)/.test(line))
    .flatMap(line=>[...line.matchAll(/(?:^|[^\d])(\d{1,2}[:：]\d{2})\s*(?:之)?前(?:务必|必须|请)?(?:完成|办完)?(?:进站|取票|买票|检票|购票|安检|到达候车处|到站台|回检票口|到达站台|换乘)/gu),
      ...line.matchAll(/(?:最晚|最迟|不晚于)\s*(\d{1,2}[:：]\d{2})(?:前|之前)?(?:到站|抵达车站|回到车站|进站)/gu)]);
  const times=matches.map(m=>clockMinutes(m[1].replace('：',':').padStart(5,'0'))).filter(v=>v>start&&v<=end);
  if(!times.length)return;
  const at=Math.min(...times);
  // Do not compress work to an invented deadline. Only a bound that
  // originally coincided with the end of a wait can absorb a delay.
  const canTrim=at===end&&row.journey.mode==='visit'&&/候车|等车/.test(row.title)&&
    !otherWork.test(row.title.replace(/购票|买票|取票|取车票/g,''))&&!/不可缩短|固定时长|必须等候/.test(row.body);
  return {at,canTrim,byEnd:at===end,minimum:ticketMinutes(row)+10};
}

// Scheduling margins are planning hints. Exiting a train on foot is not
// another departure. Check-in, the platform and through services are distinct.
export function boardingWindow(before:TripItem|undefined,after:TripItem){
  const mode=after.journey?.mode??(after.flight?'flight':undefined);
  const waiting=before&&isBoardingWait(before)&&(mode!=='flight'||/候机|值机|登机/.test(before.title));
  const credit=!before?0:waiting?before.visitTime?.minutes:ticketWaitCredit(before,after);
  return departureWindow(before&&{mode:before.journey?.mode??(before.flight?'flight':'visit'),credit,title:before.title},
    {mode,title:after.title,detail:after.body,fixed:!!(after.confirmedBooking||after.timeLocked||after.journey?.chosenService)});
}
export function boardingMargin(before?:TripItem,after?:TripItem,preferred=false){
  if(!before||!after)return 0;
  const window=boardingWindow(before,after);
  return preferred?window.goal:window.minimum;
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
export function invalidateService(item:TripItem,keepVisitPrice=false){
  const j=item.journey;
  if(!j)return;
  const keep=j.mode==='visit'&&keepVisitPrice&&j.personalFare;
  if(j.personalFare&&!keep)j.priorFare={...j.personalFare};
  if(!keep&&!keepVisitPrice&&j.mode==='visit'&&j.fare&&j.original&&!/免费|无需|不另|自理/.test(j.fare))j.fare='调整后需重新核价';
  // A change of service invalidates the intermediate station as well as
  // the price. Preserve any independently checked endpoint pins.
  const old=j.replacement?.offer;
  if(old){
    j.sources=j.sources.filter(s=>s[2]!==old.url&&s[2]!==old.tariff);
    if(old.change){
      if(item.map?.to&&item.map.stops?.[1]?.label===old.change.station+'駅'){
        const {from,to}=item.map;
        item.map={from,to,mode:'transit',stops:[from,to],legs:[{from:0,to:1,mode:'transit',transitMode:'RAIL'}]};
      }
      if(!j.customTitle)item.title='列车 · '+j.from+' → '+j.to;
      if(!j.customDetail)item.body='班次和换乘待核。';
    }
  }
  j.basis='plan';delete j.original;delete j.personalFare;delete j.chosenService;delete j.replacement;delete j.bookingOption;
  if(keep)j.personalFare=keep;
  if(j.mode!=='visit'){
    if(j.fare)j.fare='调整后需重新询价';
    if(j.backup)j.backup='原备选在来源中，需按新时间核对';
    if(j.sources.length)j.sources=j.sources.filter(([,name])=>!/^Yahoo! 路線|^JR 东日本 ·/.test(name));
  }
}
// A previous day's matching ride is a duration reference, never a booking,
// a timetable or a fare. Suppress conflicting estimates and reversed routes.
export function priorRideTime(plan:TripPlan|undefined,day:number,mode:JourneyMode,origin:string,target:string){
  const a=origin.trim(),b=target.trim();
  if(!plan||!a||!b||a===b||!['walk','bus','car','bike'].includes(mode))return;
  let match:{day:number;minutes:number}|undefined;
  for(let i=0;i<day&&i<plan.days.length;i++){
    for(const row of plan.days[i].items){
      const leg=row.journey,minutes=row.visitTime?.minutes;
      if(!leg||leg.mode!==mode||leg.from.trim()!==a||leg.to.trim()!==b||
        !minutes||!Number.isInteger(minutes)||minutes<1||minutes>=1440||row.reviewTime)continue;
      if(match&&match.minutes!==minutes)return;
      match={day:i,minutes};
    }
  }
  return match;
}

// Absent means untouched. A manual edit explicitly clears a pin, even
// if the user then types another branch with the same display name.
export type RideEndpoints=Partial<Record<'from'|'to',NonNullable<TripItem['map']>['from']|null>>;
export function reviseRide(item:TripItem,method:JourneyMode,origin:string,target:string,points:RideEndpoints={}){
  const from=origin.trim(),to=target.trim(),j=item.journey;
  if(!j||method==='visit'||!from||!to)throw Error('请填写出发地和目的地。');
  const oldTitle=modeName[j.mode]+' · '+j.from+' → '+j.to;
  const auto=!item.title.trim()||(!j.customTitle&&item.title===oldTitle);
  if(from===j.from&&to===j.to&&method===j.mode&&points.from===undefined&&points.to===undefined){
    if(!item.title.trim())item.title=modeName[method]+' · '+from+' → '+to;
    return;
  }
  invalidateService(item);
  if(auto)item.title=modeName[method]+' · '+from+' → '+to;
  const endpoint=(field:'from'|'to',label:string)=>{
    const point=points[field]===undefined&&label===j[field]?item.map?.[field]:points[field];
    return point&&point.label===label?point:{label};
  };
  const src=endpoint('from',from),dest=endpoint('to',to);
  if(to!==j.to||points.to!==undefined){delete j.placeKey;item.images=[]}
  Object.assign(j,{mode:method,from,to,sources:[],backup:'',fare:''});
  delete item.routeAtlas;
  const mode=journeyMode(method);
  item.map={from:src,to:dest,stops:[src,dest],mode,legs:[{from:0,to:1,mode,label:item.title,
    ...(method==='train'?{transitMode:'RAIL' as const}:method==='bus'?{transitMode:'BUS' as const}:{})}]};
}
// A flexible stop belongs to a numbered day without reserving a time slot.
// Never let this path remove a known time or sidestep a booking or a lock.
export function canLeaveTimeOpen(item:TripItem){
  return !item.visitTime&&!item.timeLocked&&!item.confirmedBooking&&
    (!item.journey||item.journey.mode==='visit'&&!item.journey.end&&item.journey.bookingOption==null);
}
export function scheduleFlexibleStop(plan:TripPlan,item:TripItem,day:number){
  const target=plan.days[day];
  if(!target)throw Error('请选择行程日期。');
  const previous=plan.days.find(d=>d.items.some(t=>t.id===item.id));
  const prior=previous?.items.find(t=>t.id===item.id);
  if(!canLeaveTimeOpen(item)||prior&&!canLeaveTimeOpen(prior))
    throw Error('这项安排已有时间或预订，请在原时段调整。');
  if(previous===target){
    target.items=target.items.map(t=>t.id===item.id?item:t);
  }else{
    if(previous){
      previous.items=previous.items.filter(t=>t.id!==item.id);
      delete previous.routeCard;
    }
    target.items.push(item);
  }
  delete target.routeCard;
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
    !!old&&(item.journey?.placeKey?old.journey?.placeKey===item.journey.placeKey:old.title===item.title);
  const changedTime=!sameTime||!sameLocation;
  const journey=item.journey&&{...item.journey,end:clockLabel(min+duration)};
  const moved={...item,visitTime:{start,minutes:duration},journey};
  const existing=plan.days.some(d=>d.items.some(row=>row.id===item.id));
  if(changedTime&&(item.journey?.original||existing))invalidateService(moved,!!old&&sameLocation);
  if(journey&&item.journey?.personalFare&&(!existing||!changedTime||explicitFare||!!old&&sameLocation&&journey.mode==='visit')){
    journey.personalFare=item.journey.personalFare;delete journey.priorFare;
    const {amount,currency,unit}=journey.personalFare;
    journey.fare=currency+' '+amount.toLocaleString()+' / '+(unit==='car'?'车':unit==='room'?'间房':'人')+' · 自填';
  }
  for(const d of plan.days)if(d.items.some(t=>t.id===item.id)){
    d.items=d.items.filter(t=>t.id!==item.id);
    if(changedTime)delete d.routeCard;
  }
  target.items.push(moved);
  if(changedTime)delete target.routeCard;
  target.items.sort((a,b)=>(a.visitTime?.start||'99').localeCompare(b.visitTime?.start||'99'));
}
