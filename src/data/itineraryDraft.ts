import {tripBrief} from './tripBrief';
import {clockLabel,clockMinutes} from './travelTime';
import {studioPlaces,type TravelSource,type TravelPlaceRow,type StudioResult,type StudioTurn} from './travelStudio';
import type {KnowledgeNote} from './knowledgeNotes';

export type CheckState='waiting'|'running'|'done'|'partial'|'skipped';
export interface PlanningProgress {
  total:number; selected:number; scheduled:number; fixed:number; sourced:number;
  flexible:boolean; sample:boolean; area:string; companions:string; picks?:string[];
  ownStay?:boolean; ownMeals?:boolean;
  sources:CheckState; route:CheckState; costs:CheckState;
  omitted?:string[];
}

// Scope the first model call to this trip. Never send the album, map cache,
// full note body or an unrelated conversation along with the selected stops.
export function itineraryBrief(note:KnowledgeNote,reference?:string){
  const {studio,projectTripPlan:plan}=note;
  if(!studio)return;
  const trip=tripBrief(studio,plan);
  const all=studioPlaces(studio);
  const places:TravelPlaceRow[]=[],sources:TravelSource[]=[];
  const selected=studio.favorites.flatMap(key=>all.find(p=>p.key===key)??[]);
  const profiles=selected.map((p,index)=>{
    const id='p'+(index+1);
    const refs=p.sources.slice(0,3).map(([,title,url])=>{
      let match=sources.find(row=>row[2]===url);
      if(!match){match=['m'+(sources.length+1),title,url];sources.push(match)}
      return match[0];
    }).join(',');
    places.push([id,p.name,p.region,p.kind,p.summary,refs,p.local,null,null,'','']);
    const {hours,transport,address,fee,booking,tips}=p.profile;
    return {id,sources:refs,...refs&&{hours,transport,address,fee,booking,tips}};
  });
  const scheduled=(plan?.days||[]).flatMap((day,i)=>day.items.map(t=>{
    const time=t.visitTime,j=t.journey;
    return [i+1,time?.start||'',time?clockLabel(clockMinutes(time.start)+time.minutes):'',
      j?.mode||'visit',t.title,j?.from||'',j?.to||'',t.confirmedBooking?'已确认':t.timeLocked?'锁定':'手排'];
  }));
  const travel=studio.turns.slice(0,-1).filter(t=>!t.error&&!t.stopped&&!t.workspace&&!t.work&&!t.channel&&
    (t.result||t.candidates)&&t.question!==studio.seed&&t.mode!=='write'&&t.mode!=='note');
  const notes=[!studio.format&&studio.seed,plan?.preface,...travel.slice(-4).map(t=>t.question.slice(0,200)),
    ...studio.clips.slice(-4).map(c=>[c.title,c.body].join(' ').slice(0,200))].filter(Boolean).join('\n').slice(0,2000);
  return {trip,places,profiles,sources,scheduled,notes:reference||notes};
}

// The author may accept the whole draft while checks are running. A proposed
// change to a time or endpoint then remains advisory. Indexed evidence from a
// different version must never attach to the item now occupying that slot.
export function checkedDraft(turn:StudioTurn,update:StudioResult){
  const prior=turn.candidates;
  if(!turn.applied||!prior?.planning||!update.planning)return update;
  const changed=new Set<number>();
  const key=(day:StudioResult['shape']['days'][number])=>JSON.stringify([
    day?.base,day?.food,day?.events.map(e=>e.slice(0,8))]);
  prior.shape.days.forEach((d,i)=>{
    if(prior.shape.start!==update.shape.start||key(d)!==key(update.shape.days[i]))changed.add(i);
  });
  if(!changed.size)return update;
  const stable=(row:{i:number})=>!changed.has(row.i);
  const ground=update.ground,budget=update.budget;
  const warning='复核建议调整第 '+Array.from(changed,i=>i+1).join('、')+' 天。已保留采用的时段，请重新核对衔接和费用。';
  return {...update,planning:{...update.planning,route:'partial' as const,costs:'partial' as const},
    shape:{...prior.shape,check:[...prior.shape.check,warning]},
    review:prior.review&&{...prior.review,reply:update.review?.reply,reason:warning},
    ground:ground&&{...ground,connections:ground.connections?.filter(stable),tracks:ground.tracks?.filter(stable),
      rail:ground.rail.filter(stable),windows:ground.windows.filter(stable)},
    budget:budget&&{prices:budget.prices.filter(stable),missing:budget.missing.filter(stable),
      passes:budget.passes.filter(p=>p.rides.every(([i])=>!changed.has(i)))}};
}
