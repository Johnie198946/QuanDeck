import {hashText} from './contentHash';
import type {TripItem,TripPlan,VisitCategory} from './tripPlan';
import type {TravelOutcome} from './travelOutcome';

export interface GuideMark {title:string; category?:VisitCategory; estimated?:boolean; start?:string; minutes?:number}
export interface GuideVisit {
  item:TripItem; index:number; estimated?:boolean; start?:string; minutes?:number; detail:string;
}

// Older editions can have start times only. New editions must get both endpoints from the Agent.
function clock(raw:string):Pick<GuideMark,'start'|'minutes'> {
  const value=raw.normalize('NFKC').trim();
  const parts=/^([01]?\d|2[0-3]):([0-5]\d)(?:\s*(?:[-~～—–−]|至|到)\s*(次日\s*)?([01]?\d|2[0-3]|24):([0-5]\d))?$/.exec(value);
  if(!parts)return {};
  const start=parts[1].padStart(2,'0')+':'+parts[2];
  if(!parts[4] || (parts[4]==='24' && parts[5]!=='00'))return {start};
  const duration=(Number(parts[4])-Number(parts[1]))*60+Number(parts[5])-Number(parts[2]);
  const minutes=duration+(parts[3] || duration<0 ? 1440 : 0);
  return minutes>0 && minutes<=1440 ? {start,minutes} : {start};
}

function label(text:string) {
  return text.replace(/\[S\d+\]/g,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/[*_\x60#]/g,'').replace(/\s+/g,' ').trim().slice(0,100);
}

export function guideMark(title:string,time=''):GuideMark {
  const timing=clock(time);
  const name=label(title);
  const period=!timing.start ? label(time) : '';
  return {title:name && period ? (period+' · '+name).slice(0,120) : name,...timing};
}

const normalized=(title:string)=>label(title).normalize('NFKC').toLowerCase().replace(/\s/g,'');

// Keep generated slots in the official note. A user adjustment promotes just that slot
// to a normal trip item. Stable ids let an edit win even after moving it to another day.
export function guideCalendarVisits(plan:TripPlan,travel?:TravelOutcome):GuideVisit[] {
  if(!travel)return [];
  const result:GuideVisit[]=[];
  const existing=new Set([...plan.ideas,...plan.days.flatMap(day=>day.items)].map(item=>item.id));
  const dayIndex=new Map(plan.days.map((day,i)=>[day.id,i]));
  for(const row of travel.days){
    const index=row.dayId ? dayIndex.get(row.dayId) : row.day-1;
    if(index===undefined || !plan.days[index])continue;
    const group=plan.days[index];
    const counts=new Map<string,number>();
    // Earlier saved guides did not store marks. Make the day available without reparsing its prose.
    const marks=row.marks?.length ? row.marks : [guideMark(group.title || 'Day '+(index+1)+' · 行程详情')];
    for(const mark of marks){
      const key=normalized(mark.title);
      if(!key)continue;
      const n=counts.get(key)??0;
      counts.set(key,n+1);
      const id='guide-'+hashText(JSON.stringify([group.id,key,n])).slice(0,24);
      if(existing.has(id) || group.items.some(item=>normalized(item.title)===key))continue;
      const {start,minutes,title}=mark;
      const item:TripItem={id,title,category:mark.category,body:'',images:[],...(start && minutes ? {visitTime:{start,minutes}}:{})};
      result.push({item,index,start,minutes,estimated:mark.estimated,detail:row.text});
    }
  }
  return result;
}

// Enforce the same calendar standard for Agent connections without JSON Schema
// support. Only validate new replies. Existing notes remain readable as saved.
export function incompleteCalendarDays(output:unknown):number[] {
  const answer=output as {template?:string;travel?:{days?:unknown}};
  const days=answer?.travel?.days;
  if(answer?.template!=='travel' || !Array.isArray(days))return [];
  return days.flatMap(day=>{
    if(!Number.isInteger(day?.day))return [];
    const active=[day.activities,day.food,day.stay,day.transport].some(value=>typeof value==='string' && value.trim());
    if(!Array.isArray(day.steps) || !day.steps.length)return active ? [day.day] : [];
    const incomplete=day.steps.some((step:{time?:string;timing?:string})=>
      typeof step?.time!=='string' || !clock(step.time).minutes ||
      (step.timing!=='provided' && step.timing!=='estimated'));
    return incomplete ? [day.day] : [];
  });
}
