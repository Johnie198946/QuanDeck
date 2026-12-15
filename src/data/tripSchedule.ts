import {nextDate} from './timeline';
import {MAX_TRIP_DAYS, newTripDay, tripCardStops, type TripItem, type TripPlan, type TripSchedule} from './tripPlan';

const dayFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',weekday:'short',timeZone:'UTC'});
export function tripDayLabel(plan:TripPlan,index:number,guideStart?:string) {
  const start=plan.schedule?.startDate ?? (plan.schedule?.dateSource==='cleared' ? undefined : guideStart);
  if(!start)return 'Day '+(index+1);
  const date=new Date(start+'T12:00:00Z');
  if(!Number.isFinite(date.getTime()))return 'Day '+(index+1);
  date.setUTCDate(date.getUTCDate()+index);
  return 'Day '+(index+1)+' · '+dayFormat.format(date);
}

type Point = ReturnType<typeof tripCardStops>[number];
export type SchedulingPoints=ReadonlyMap<string,Point[]>;
const dailyBudget=360;
interface Visit { start?:Point; end?:Point; minutes:number }

// Use the upper end of a stated visit time. Defaults and transfer estimates are
// planning allowances, never timetable entries or confirmed driving times.
function durationMinutes(item:TripItem, route:boolean) {
  if(item.visitTime)return item.visitTime.minutes;
  const text=(item.title+' '+item.body).replace(/[*_]/g,'').normalize('NFKC');
  if(/留(?:出)?一整天|单独.{0,4}一天|全天游览|一日游/.test(text))return 360;
  const durations=[...text.matchAll(/(?:建议(?:停留|预留|留|游玩)?|预留|留出|停留|游览约|耗时约?|车程约?|路况顺畅时约|用时约?|约需|约)\s*(\d+(?:\.\d+)?)\s*(?:(?:~|～|至|到|–|—|-)\s*(\d+(?:\.\d+)?)\s*)?(小时|分鐘|分钟)(?:\s*(\d+)\s*分(?:钟|鐘)?)?/gu)];
  if(durations.length)return Math.max(...durations.map(m=>Number(m[2]??m[1])*(m[3]==='小时'?60:1)+Number(m[4]??0)));
  if(/半天|半日/.test(text))return 210;
  return route?90:100;
}
const samePlace=(a:Point,b:Point)=>Boolean(a.placeId && a.placeId===b.placeId) || (!!a.label && a.label.trim().toLowerCase()===b.label.trim().toLowerCase());
function transfer(a?:Point,b?:Point):number {
  if(!a || !b)return 35;
  if(samePlace(a,b))return 0;
  if(a.lat==null || a.lon==null || b.lat==null || b.lon==null)return 35;
  const rad=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2;
  const km=12742*Math.asin(Math.sqrt(Math.min(1,h)));
  return km<0.25?4:Math.ceil(10+km*1.7);
}

function visitLookup(resolved?:SchedulingPoints) {
  const visits=new Map<string,Visit>();
  return (item:TripItem):Visit=>{
    let result=visits.get(item.id);
    if(!result) {
      const points=resolved?.get(item.id)??tripCardStops(item);
      result={start:points[0],end:points.at(-1),minutes:durationMinutes(item,points.length>1)};
      visits.set(item.id,result);
    }
    return result;
  };
}

function dayMinutes(items:TripItem[],visit:(item:TripItem)=>Visit) {
  return items.reduce((sum,item,i)=>
    sum+visit(item).minutes+(i?transfer(visit(items[i-1]).end,visit(item).start):0),0);
}
export function schedulePendingIdeas(plan:TripPlan,resolved?:SchedulingPoints):TripPlan {
  if(!plan.schedule?.dayCount || !plan.ideas.length)return plan;
  const held=new Set(plan.schedule.heldIdeaIds);
  const visit=visitLookup(resolved);
  const days=plan.days.map(day=>({...day,items:[...day.items]}));
  const used=days.map(day=>dayMinutes(day.items,visit));
  const added=new Set<string>();
  for(const item of plan.ideas) {
    if(held.has(item.id))continue;
    const candidate=visit(item);
    let best:{day:number;slot:number;score:number;load:number}|undefined;
    for(let d=0;d<days.length;d++){
      const rows=days[d].items;
      for(let i=0;i<=rows.length;i++) {
        const before=i>0?visit(rows[i-1]):undefined, after=i<rows.length?visit(rows[i]):undefined;
        const inbound=before?transfer(before.end,candidate.start):0;
        const outbound=after?transfer(candidate.end,after.start):0;
        const delta=inbound+outbound-(before&&after?transfer(before.end,after.start):0);
        const load=used[d]+candidate.minutes+delta;
        if(load>dailyBudget)continue;
        // Prefer a known onward connection and short detour. Balance otherwise
        // comparable days and retain the wishlist order on ties.
        const connects=Boolean(before?.end && candidate.start && samePlace(before.end,candidate.start)) ||
          Boolean(after?.start && candidate.end && samePlace(after.start,candidate.end));
        const newDayAllowance=(before||after)?0:50;
        const score=delta+used[d]*0.18+newDayAllowance-(connects?90:0)+(rows.length-i)*0.05;
        if(!best || score<best.score)best={day:d,slot:i,score,load};
      }
    }
    if(best) {
      days[best.day].items.splice(best.slot,0,item);
      used[best.day]=best.load;added.add(item.id);
    }
  }
  if(!added.size)return plan;
  return {...plan,days,ideas:plan.ideas.filter(item=>!added.has(item.id)),
    schedule:{...plan.schedule,priorityIds:[...new Set([...(plan.schedule.priorityIds??[]),...plan.ideas.map(item=>item.id)])],
      automaticIds:[...new Set([...plan.schedule.automaticIds,...added])]}};
}

// Extend at either edge without shifting any existing visit to a different calendar day.
export function extendTripDates(plan:TripPlan,from:string,to:string):TripPlan {
  const schedule=plan.schedule;
  if(!schedule?.startDate||!schedule.dayCount)throw Error('请先设置旅行日期。');
  const oldStart=schedule.startDate,oldEnd=nextDate(oldStart,plan.days.length-1);
  const start=from<oldStart?from:oldStart,end=to>oldEnd?to:oldEnd;
  const daySpan=(a:string,b:string)=>(Date.parse(b)-Date.parse(a))/86400000;
  const leading=daySpan(start,oldStart),total=daySpan(start,end)+1;
  if(!Number.isInteger(total)||total>MAX_TRIP_DAYS)throw Error('行程最多支持 '+MAX_TRIP_DAYS+' 天。');
  if(!leading&&total===plan.days.length)return plan;
  const days=[...Array.from({length:leading},()=>newTripDay()),...plan.days];
  const archived=new Map((schedule.savedDayTitles??[]).map(day=>[day.index+leading,{...day,index:day.index+leading}]));
  while(days.length<total) {
    const restored=archived.get(days.length);
    archived.delete(days.length);
    days.push(restored?{id:restored.id,title:restored.title,items:[]}:newTripDay());
  }
  return {...plan,days,schedule:{...schedule,startDate:start,dateSource:undefined,dayCount:total,savedDayTitles:[...archived.values()]}};
}

export function setTripLength(plan:TripPlan,dayCount:number|undefined,resolved?:SchedulingPoints):TripPlan {
  if(dayCount!==undefined && (!Number.isInteger(dayCount)||dayCount<1||dayCount>MAX_TRIP_DAYS))throw Error('旅行天数须在 1 到 '+MAX_TRIP_DAYS+' 天之间。');
  if(dayCount===plan.schedule?.dayCount)return plan;
  const automatic=new Set(plan.schedule?.automaticIds);
  const held=new Set(plan.schedule?.heldIdeaIds);
  const restored:TripItem[]=[];
  const size=dayCount??plan.days.length;
  const savedDayTitles=new Map((plan.schedule?.savedDayTitles??[]).map(day=>[day.index,day]));
  const days=plan.days.flatMap((day,i)=>{
    if(i>=size && day.title)savedDayTitles.set(i,{index:i,id:day.id,title:day.title});
    const keep:TripItem[]=[];
    for(const item of day.items) {
      if(automatic.has(item.id))restored.push(item);
      else if(i>=size){restored.push(item);held.add(item.id);}
      else keep.push(item);
    }
    return i<size?[{...day,items:keep}]:[];
  });
  while(days.length<size) {
    const old=savedDayTitles.get(days.length);
    days.push(old?{id:old.id,title:old.title,items:[]}:newTripDay());
  }
  for(let i=0;i<days.length;i++)savedDayTitles.delete(i);
  const ideas=[...restored,...plan.ideas];
  const order=new Map((plan.schedule?.dayCount ? plan.schedule.priorityIds??[] : []).map((id,i)=>[id,i]));
  ideas.sort((a,b)=>(order.get(a.id)??Number.MAX_SAFE_INTEGER)-(order.get(b.id)??Number.MAX_SAFE_INTEGER));
  const schedule:TripSchedule={...plan.schedule,dayCount,automaticIds:[],heldIdeaIds:[...held],
    priorityIds:ideas.map(item=>item.id),savedDayTitles:[...savedDayTitles.values()]};
  return schedulePendingIdeas({...plan,days,ideas,schedule},resolved);
}

// Explicit date assignments and ordering win over subsequent automatic planning.
export function respectManualTripEdits(previous:TripPlan,next:TripPlan):TripPlan {
  const schedule=previous.schedule;
  if(!schedule?.dayCount || next.schedule!==schedule)return next;
  const automatic=new Set(schedule.automaticIds),held=new Set(schedule.heldIdeaIds);
  const nowIdeas=new Set(next.ideas.map(item=>item.id));
  const presentDays=new Map(next.days.map(day=>[day.id,day]));
  for(const old of previous.days) {
    const remaining=presentDays.get(old.id)?.items??[];
    const at=new Map(remaining.map((item,i)=>[item.id,i]));
    const order=old.items.flatMap(item=>at.has(item.id)?[at.get(item.id)!]:[]);
    const rearranged=order.some((index,i)=>i>0 && index<order[i-1]);
    for(const item of old.items) {
      const updated=remaining[at.get(item.id)??-1];
      if(rearranged || !updated || updated.title!==item.title || updated.body!==item.body ||
        updated.place!==item.place || updated.map!==item.map || updated.visitTime!==item.visitTime)automatic.delete(item.id);
      if(nowIdeas.has(item.id))held.add(item.id);
    }
  }
  const released:TripItem[]=[];
  const visit=visitLookup();
  const days=next.days.map(day=>{
    const prior=previous.days.find(row=>row.id===day.id);
    if(prior?.items===day.items || dayMinutes(day.items,visit)<=dailyBudget)return day;
    const items=[...day.items];
    for(let i=items.length-1;i>=0 && dayMinutes(items,visit)>dailyBudget;i--){
      if(!automatic.delete(items[i].id))continue;
      released.unshift(...items.splice(i,1));
    }
    return items.length===day.items.length?day:{...day,items};
  });
  const ideas=[...next.ideas,...released];
  // Replace the wishlist slots in the saved priority sequence in the new drag order.
  const currentIds=new Set([...next.ideas,...next.days.flatMap(day=>day.items)].map(item=>item.id));
  const ranks=(schedule.priorityIds??[]).filter(id=>currentIds.has(id));
  const queued=next.ideas.map(item=>item.id);
  let slot=0;
  const priorityIds=ranks.map(id=>nowIdeas.has(id)?queued[slot++]:id).concat(queued.slice(slot));
  return {...next,days,ideas,schedule:{...schedule,priorityIds,dayCount:days.length,
    automaticIds:[...automatic],heldIdeaIds:[...held].filter(id=>nowIdeas.has(id))}};
}

// A calendar mark is the visit itself in its destination day. Keeping its time on
// the visit lets the dates follow the trip when the user changes their departure.
export function placeCalendarVisit(plan:TripPlan,date:string,item:TripItem,dayIndex=0):TripPlan {
  const start=plan.schedule?.startDate ?? nextDate(date,-dayIndex);
  const target=plan.days.find((_,index)=>nextDate(start,index)===date);
  if(!target)throw Error('请选择行程范围内的日期。');
  const visits=target.items.filter(row=>row.id!==item.id);
  const original=target.items.findIndex(row=>row.id===item.id);
  const later=visits.findIndex(row=>row.visitTime && item.visitTime && row.visitTime.start>item.visitTime.start);
  const staysInOrder=original>=0 && visits.every((row,i)=>!row.visitTime || !item.visitTime ||
    (i<original ? row.visitTime.start<=item.visitTime.start : row.visitTime.start>=item.visitTime.start));
  const insert=staysInOrder ? original : later<0 ? visits.length : later;
  visits.splice(insert,0,item);
  const moved={...plan,ideas:plan.ideas.filter(row=>row.id!==item.id),days:plan.days.map(day=>day.id===target.id
    ? {...day,items:visits} : day.items.some(row=>row.id===item.id) ? {...day,items:day.items.filter(row=>row.id!==item.id)} : day)};
  if(plan.schedule?.startDate)return moved;
  const placed=respectManualTripEdits(plan,moved);
  return {...placed,schedule:{automaticIds:[],heldIdeaIds:[],...placed.schedule,startDate:start,dateSource:undefined}};
}
