import {sharedStopNote} from '../tripEdits';
import type {Source,Target} from '../chat/catalog';
import type {TripPlan} from '../tripPlan';
import type {TripBrief} from '../tripBrief';
import type {StudioPlace} from '../travelStudio';
import {sharedAddress} from '../placeContinuity';
import {clockMinutes} from '../travelTime';
import {nextDate} from '../timeline';
import {flightEvidence} from './chatCards';
import {clean,clamp} from '../chat/privacy';

type Add=(id:string,kind:Source['kind'],title:string,body:string,at?:string,other?:Partial<Source>)=>void;
type Join=(...items:(string|false|null|undefined)[])=>string;
const name=(s:string)=>s.normalize('NFKC').trim().toLowerCase();

/** Link matching local names for review, without transferring addresses, bookings or pins. */
export function savedLocations(){
  const venues=new Map<string,{id:string;place:StudioPlace}[]>();
  return (id:string,place:StudioPlace)=>{
    const label=name(place.local||place.name);
    if(label.length<3||!place.region)return {};
    const list=venues.get(label)||[];
    const region=name(place.region);
    const nearby=list.filter(p=>region.startsWith(name(p.place.region))||name(p.place.region).startsWith(region));
    const exact=nearby.find(p=>sharedAddress(place,p.place));
    if(exact)return {venueGroup:exact.id};
    if(nearby.length===1)return {venueGroup:nearby[0].id,addressUnclear:true};
    list.push({id,place});
    venues.set(label,list);
    return {venueGroup:id};
  };
}

/** Only link a saved place to an explicit visit. A favourite, a candidate and a booking are independent. */
export function visits(plan?:TripPlan){
  const places=new Map<string,NonNullable<Source['visit']>>();
  for(const [i,day] of plan?.days.entries()||[]){
    for(const [index,item] of day.items.entries()){
      const key=name(item.title);
      if(!key||places.has(key))continue;
      const time=item.visitTime,next=day.items[index+1];
      const start=time&&Number.isFinite(clockMinutes(time.start))?time.start:undefined;
      const minutes=start&&time?.minutes&&time.minutes>0&&time.minutes<=1440?time.minutes:undefined;
      const transfer=start&&minutes&&next?.visitTime&&item.category==='activity'&&next.category==='activity'?
        clockMinutes(next.visitTime.start)-clockMinutes(start)-minutes:undefined;
      const gap=transfer!==undefined&&Number.isFinite(transfer)&&transfer<=15&&transfer>=-1440?transfer:undefined;
      places.set(key,{day:i+1,start,minutes,booked:!!item.confirmedBooking,gap});
    }
  }
  return (title:string)=>places.get(name(title));
}

export function visitText(v:Source['visit']){
  if(!v)return '';
  const gap=v.gap===undefined?'':v.gap<0?'，与下一项重叠 '+(-v.gap)+' 分钟':'，距下一项间隔 '+v.gap+' 分钟';
  return '已排入第 '+v.day+' 天'+(v.start?' '+v.start:'')+(v.minutes?'，停留 '+v.minutes+' 分钟':'')+
    (v.booked?'，用户已标记预订':'')+gap;
}

export function addItinerary(plan:TripPlan,noteTitle:string,brief:TripBrief|undefined,target:Target,add:Add,join:Join,today:string){
  const start=plan.schedule?.startDate;
  const items=plan.days.flatMap(day=>day.items);
  const itinerary={days:plan.days.length,filled:plan.days.filter(day=>day.items.length>0).length,
    items:items.length,booked:items.filter(item=>item.confirmedBooking).length,
    destination:brief?.destination&&clamp(clean(brief.destination),48),dated:!!start,upcoming:!!start&&start>=today};
  const span=start&&itinerary.days?start+' 至 '+nextDate(start,itinerary.days-1):start;
  add('plan','trip',plan.title,join(span||'未定日期',brief?.companions,itinerary.filled+'/'+itinerary.days+' 天有安排',
    itinerary.items+' 项行程，'+itinerary.booked+' 项标记已预订',plan.preface),start,{target,itinerary,status:'原计划'});
  for(const [i,day] of plan.days.entries()){
    const planned=start?nextDate(start,i):undefined;
    const advice=day.advice;
    const title=join(plan.title||noteTitle,'第 '+(i+1)+' 天',day.title);
    const places=day.items.map(v=>join(v.visitTime?.start,v.title,v.visitTime?.minutes?v.visitTime.minutes+' 分钟':'',
      sharedStopNote(v),v.body,flightEvidence(v.flight),v.confirmedBooking&&'用户已标记预订'));
    add('day:'+day.id,'trip',title,join(...places,advice?.base,advice?.food,advice?.tip)||'待安排',planned,
      {target,status:places.length?'原行程':'待安排'});
  }
  const scheduled=visits(plan);
  for(const v of plan.ideas){
    const visit=scheduled(v.title);
    add('idea:'+v.id,'place',v.title,join(plan.title,visitText(visit),v.body,flightEvidence(v.flight)),undefined,{target,visit,status:'想去'});
  }
}
