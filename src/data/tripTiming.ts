import {dayTiming,durationText,fitsWindow,timeHints,timingOn,referenceTrip,type TimedStop,
  type TimingAlert,type TimingResult} from '../../desktop/app/travel-timing.mjs';
import {availableTime,boardingMargin} from './studioSchedule';
import {onward} from './studioConnections';
import {fixedReason,reviewDay,serviceSlot,visitGap,type DayReview,type TimeChoice} from './dayReflow';
import {clockLabel,clockMinutes,pendingArrival,travelDay} from './travelTime';
import type {TripDay,TripItem,TripPlan} from './tripPlan';
import type {StudioPlace} from './travelStudio';
import {timingEndpoint as where,type VenueTiming} from './tripAtlas';

export type {TimingResult,TimingAlert};
export {durationText,timeHints,timingOn};
const at=(r:TripItem)=>clockMinutes(r.visitTime?.start||'');
const end=(r:TripItem)=>at(r)+(r.visitTime?.minutes||0);
const visit=(r:TripItem)=>!r.flight&&(!r.journey||r.journey.mode==='visit')&&r.category!=='transport';

// An offered duration is a starting point, never a change to an existing
// reservation or a claim about the traveller's actual walking speed.
export function suggestedStay(timing?:VenueTiming){
  const span=timingOn(timing)?.visit;
  if(span)return Math.round((span.low+span.high)/2);
}

// Exact activity labels only. Keep the field editable so that adding a
// restaurant or hotel name resumes the usual place search in the same box.
export function serviceLabel(value:string){
  return /^(?:早[餐饭]|午[餐饭]|晚[餐饭膳]|用餐|办理入住|入住|退房|(?:酒店|旅馆|民宿)(?:入住|退房)|入住(?:酒店|旅馆|民宿)|check[- ]?in)$/i.test(value.trim());
}

export {selectedConnection,selectionTime} from './tripAtlas';

export function visitChoices(choices:TimeChoice[],timing:VenueTiming|undefined,date:string,
  draft?:{day?:TripDay;item:TripItem;places:StudioPlace[]}){
  const info=timingOn(timing,date);
  return choices.filter(c=>{
    if(!fitsWindow(info,clockMinutes(c.start),c.minutes))return false;
    if(!draft)return true;
    const {day,item,places}=draft;
    const {main}=previewTimes(day,item,c.start,c.minutes,{shifts:c.shifts,issues:[]},places,date);
    return main?.level!=='late'&&main?.code!=='departure';
  });
}

export function initialVisitTime(day:TripDay|undefined,item:TripItem|undefined,minutes:number,
  timing:VenueTiming|undefined,date:string,accept?:(start:string)=>boolean,places:StudioPlace[]=[]){
  const info=timingOn(timing,date);
  if(!item||!visit(item))return availableTime(day,item,minutes,accept);
  const rows=day?.items.filter(r=>r.id!==item.id&&r.visitTime).sort((a,b)=>at(a)-at(b))??[];
  const point=places.find(p=>p.key===item.journey?.placeKey);
  // Enforce the sourced travel floor for one-click moves. Adjacent
  // transport already occupies its own block and must not be counted twice.
  const stops=rows.map(r=>{
    const p=point&&!r.reviewAddress&&visit(r)&&places.find(p=>p.key===r.journey?.placeKey);
    const inbound=p&&point?referenceTrip(where(p),where(point))?.minutes:0;
    const outbound=p&&point?referenceTrip(where(point),where(p))?.minutes:0;
    return {at:at(r),end:end(r),before:Math.max(inbound||0,boardingMargin(r,item)),
      after:Math.max(outbound||0,boardingMargin(item,r,true))};
  });
  const slot=availableTime(day,item,minutes,time=>{
    const start=clockMinutes(time);
    if(!fitsWindow(info,start,minutes))return false;
    const index=stops.findIndex(r=>r.at>=start);
    const after=stops[index],before=index<0?stops.at(-1):stops[index-1];
    return (!before||before.end+before.before<=start)&&(!after||start+minutes+after.after<=after.at)&&
      (!accept||accept(time));
  });
  // Keep the clock editable in a full or closed day. Surface the reason in
  // the same preview and allow the traveller to leave this stop untimed.
  // A drag writes a plan directly, so a rejected slot may never be
  // substituted there. Only a pending, fully editable form can preview one.
  return slot||(!accept?availableTime(day,item,minutes):'');
}

function toStops(items:TripItem[],places:StudioPlace[]):TimedStop[]{
  const known=new Map(places.map(p=>[p.key,p]));
  return items.map((r,i)=>{
    const j=r.journey;
    const p=visit(r)&&j?.placeKey?known.get(j.placeKey):undefined;
    const location=p?.key||j?.placeKey||r.map?.from?.placeId;
    return {id:r.id,title:r.title,detail:[r.body,r.travelerNote].filter(Boolean).join('。'),
      mode:j?.mode,category:r.category,at:r.visitTime?.start,length:r.visitTime?.minutes,
      pending:pendingArrival(r),margin:boardingMargin(items[i-1],r),goal:boardingMargin(items[i-1],r,true),
      reference:!!r.reviewTime||!!j&&j.mode!=='visit'&&j.basis!=='dated'&&!r.confirmedBooking,
      place:location,name:p?.name,country:p?.region.split('·')[0],timing:p&&!r.reviewAddress?p.profile.timing:undefined};
  });
}

export function timelineFor(items:TripItem[],places:StudioPlace[],date='',nextDay?:TripDay,priorDay?:TripDay):TimingResult{
  // A generic meal/check-in doesn't give us a new point of departure.
  // Keep the last known intercity reference until a ride, named stay,
  // booking or location actually breaks that pair.
  const before=priorDay?.items??[];
  let i=before.length-1;
  while(i>=0){
    const stop=before[i];
    if(!visit(stop)||!stop.visitTime||!serviceLabel(stop.title)||stop.journey?.placeKey||
      stop.map||stop.place||stop.confirmedBooking||stop.reviewAddress||stop.reviewTime)break;
    i--;
  }
  const prior=i>=0?toStops([before[i]],places)[0]:undefined;
  if(prior&&i<before.length-1)prior.viaService=true;
  const summary=dayTiming(toStops(items,places),date,undefined,prior);
  // Existing connection logic includes walks and tickets between two
  // different rides. Prefer its net margin over the final adjacent gap.
  for(const [index,row] of items.entries()){
    const link=onward({id:'',title:'',items},index);
    if(!link||!link.tight&&link.slack>=0||items[index+1]?.id===link.nextId)continue;
    const next=items.find(r=>r.id===link.nextId);
    if(!next)continue;
    const existing=summary.alerts.findIndex(a=>a.code==='connect'&&a.id===link.nextId);
    if(existing!==-1)summary.alerts.splice(existing,1);
    const late=link.slack<0;
    const alert:TimingAlert={id:next.id,code:'connect',level:late?'late':'tight',from:row.id,
      text:next.visitTime!.start+' '+next.title+' · 算上中途安排和换乘，'+(late?'还差 ':'仅余 ')+Math.abs(link.slack)+' 分钟。',delta:-link.slack};
    summary.alerts.splice(late?0:summary.alerts.filter(a=>a.level==='late').length,0,alert);
  }
  const last=summary.blocks.at(-1),next=nextDay?.items[0];
  if(last?.kind==='hotel'&&items.at(-1)?.id===last.id&&next?.visitTime&&!pendingArrival(next)&&
    next.journey?.mode!=='flight'&&Number.isFinite(at(next))){
    const rest=1440-last.end+at(next);
    if(rest>=0)summary.alerts.push({id:last.id,code:'overnight',level:'note',
      text:'入住安排结束到次日 '+next.visitTime.start+' '+next.title+' 间隔 '+durationText(rest)+'，另留退房和去程时间。'});
  }
  return summary;
}

// Use the actual proposed shifts, including intermediate meals, for the live
// preview. Never mutate the open note or infer an arrival from a flight marker.
export function previewTimes(day:TripDay|undefined,draft:TripItem,start:string,length:number,
  impact:Pick<DayReview,'shifts'|'issues'|'slot'|'crossings'>,places:StudioPlace[],date:string,next?:TripDay,prior?:TripDay){
  const shifts=new Map(impact.shifts.map(s=>[s.id,s]));
  const rows=(day?.items||[]).filter(r=>r.id!==draft.id).map(r=>{
    const shift=shifts.get(r.id);
    return shift?{...r,visitTime:{start:shift.to,minutes:shift.minutes}}:r;
  });
  const visitTime={start:impact.slot?.start??start,minutes:impact.slot?.minutes??length};
  rows.push({...draft,visitTime});
  // Walking minutes entered by the user occupy part of the original slot.
  // Project the same legs as rescheduleDay, without allocating persisted IDs.
  const walks=new Set<string>();
  for(const c of impact.crossings||[]){
    if(!impact.slot||!c.minutes)continue;
    const id=draft.id+':'+c.direction;
    const from=c.from.point.label,to=c.to.point.label;
    walks.add(id);
    rows.push({id,title:'步行 · '+from+' → '+to,body:'',images:[],
      journey:{mode:'walk',basis:'plan',from,to,turn:c.to.turn,placeKey:c.to.key,end:'',fare:'',backup:'',sources:[]},
      visitTime:{start:c.direction==='arriveWalk'?start:impact.slot.end,minutes:c.minutes}});
  }
  rows.sort((a,b)=>(a.visitTime?at(a):1440)-(b.visitTime?at(b):1440));
  const result=timelineFor(rows,places,date,next,prior);
  const relevant=(a:TimingAlert)=>a.id===draft.id||a.from===draft.id||shifts.has(a.id)||!!a.from&&shifts.has(a.from);
  const main=result.alerts.find(a=>relevant(a)||walks.has(a.id)||!!a.from&&walks.has(a.from));
  const before=day?.items.find(r=>r.id===draft.id)?.visitTime;
  const delta=visitTime.minutes-(before?.minutes??0);
  const message=impact.issues[0]||main?.text;
  // Do not ask for a single walking duration across an intercity rail
  // transfer. Keep unrelated walks and every value already entered.
  const crossings=impact.crossings?.filter(c=>c.minutes!==0||!result.alerts.some(a=>
    a.path?.legs.some(l=>l.mode!=='walk')&&(c.direction==='arriveWalk'?a.id:a.from)===draft.id));
  return {result,message,main,delta,crossings};
}

// A single low-impact fix. Check every candidate against the existing reflow
// and fixed-time rules, including the downstream dinner or check-in. Do not
// silently move others. The editor still requires its normal save and CAS.
export function timeFix(plan:TripPlan|undefined,item:TripItem,day:number,date:string,atTime:string,duration:number,
  timing:VenueTiming|undefined,impact:DayReview,alert?:TimingAlert,places:StudioPlace[]=[]){
  const start=clockMinutes(atTime);
  if(!Number.isFinite(start)||!Number.isInteger(duration)||duration<1||start+duration>=1440||!visit(item)||
    fixedReason(item)||alert?.code==='access'||(!impact.issues.length&&alert?.level!=='late'&&alert?.code!=='departure'))return;
  const info=timingOn(timing,date);
  if(info?.closed)return;
  const rows=plan?.days[day]?.items||[];
  const prior=rows.find(r=>r.id===item.id);
  if(prior&&fixedReason(prior))return;
  // Match the same changeover floor used by dayChoices. This is just
  // room to change stops, never a verified journey duration.
  const gap=(a:TripItem,b:TripItem)=>Math.max(visitGap,boardingMargin(a,b));
  const service=serviceSlot(item,start);
  const valid=(n:number,m:number)=>{
    if(service&&(n<service.earliest||n>service.latest))return false;
    if(n<0||n+m>=1440||n===start&&m===duration||!fitsWindow(info,n,m))return false;
    if(rows.some(r=>r.id!==item.id&&r.visitTime&&
      n<end(r)+gap(r,item)&&n+m+gap(item,r)>at(r)))return false;
    const check=reviewDay(plan,item,day,clockLabel(n),m);
    if(check.issues.length||check.shifts.length)return false;
    const {main}=previewTimes(plan?.days[day],item,clockLabel(n),m,check,places,date);
    return main?.level!=='late'&&main?.code!=='departure';
  };
  const offered=(n:number,m:number)=>({start:clockLabel(n),minutes:m});
  if(info?.departures){
    const choice=info.departures.map(clockMinutes).sort((a,b)=>Math.abs(a-start)-Math.abs(b-start)).find(n=>valid(n,duration));
    if(choice!=null)return offered(choice,duration);
    return;
  }
  const slots=new Set<number>();
  if(service)slots.add(service.preferred);
  if(info?.hours){
    slots.add(clockMinutes(info.hours.open));
    slots.add(Math.min(clockMinutes(info.hours.close)-duration,clockMinutes(info.hours.last||info.hours.close)));
  }
  for(const r of rows){
    if(r.id===item.id||!r.visitTime)continue;
    slots.add(at(r)-duration-gap(item,r));
    slots.add(end(r)+gap(r,item));
  }
  const movable=[...slots].filter(n=>Math.abs(n-start)<=180).sort((a,b)=>Math.abs(a-start)-Math.abs(b-start));
  const moved=movable.find(n=>valid(n,duration));
  if(moved!=null)return offered(moved,duration);
  // Only offer a shorter stay within a publisher's stated range.
  if(info?.visit&&duration>info.visit.low&&valid(start,info.visit.low))return offered(start,info.visit.low);
}

// A different day is a preview only. Do not move existing reservations,
// switch a ride or extend the user's trip to accommodate a suggestion.
export function nextOpenDay(plan:TripPlan|undefined,item:TripItem,day:number,count:number,date:string,
  duration:number,timing:VenueTiming|undefined,alert?:TimingAlert){
  if(alert?.level!=='late'||!['access','closed','last','close','cutoff'].includes(alert.code)||
    !visit(item)||fixedReason(item)||count>60||!Number.isInteger(count))return;
  for(let target=day+1;target<count;target++){
    const next=plan?.days[target];
    if(next?.items.length)continue;
    const start=initialVisitTime(next,item,duration,timing,travelDay(date,target-day),()=>true);
    if(!start)continue;
    const check=reviewDay(plan,item,target,start,duration);
    if(!check.issues.length&&!check.shifts.length)return {day:target,start,minutes:duration};
  }
}
