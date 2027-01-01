import {currentOutline} from './tripOutline';
import {isLocalOnly,hasSecret} from './chat/privacy';
import {intentText} from './requestRouting';
import {editContext} from './tripEdits';
import {unscheduledIdeas} from './projections/tripInputs';
import {activeTripSeed,sameTripRequest,tripMemory,tripTurns,tripUserInput} from './tripContinuity';
import {connectTrip,directCityPlan,inSection,tripSection,type TripSection} from './tripPlanScope';
import {tripBrief} from './tripBrief';
import {paceHint} from './tripPace';
import {cityOrder} from './tripCityBlocks';
import {clockLabel,clockMinutes} from './travelTime';
import {studioPlaces,type Studio,type StudioTurn,type TravelSource,type TravelPlaceRow} from './travelStudio';
import type {KnowledgeNote} from './knowledgeNotes';

export type CheckState='waiting'|'running'|'done'|'partial'|'skipped';
export interface PlanningProgress {
  total:number; selected:number; scheduled:number; fixed:number; sourced:number;
  flexible:boolean; sample:boolean; area:string; companions:string; picks?:string[];
  ownStay?:boolean; ownMeals?:boolean;
  sources:CheckState; route:CheckState; costs:CheckState;
  omitted?:string[];
  omittedLabels?:string[];
  section?:TripSection;
  phase?:'daily'|'connect';
  warnings?:string[];
  corrections?:import('./checkedSegments').SegmentReview[];
}

// A stopped generation can reuse its own committed days. A new question,
// changed scope, or a manual edit must start with a fresh proposal instead.
export function resumablePlan(note:KnowledgeNote,id:string){
  const {studio:s,projectTripPlan:plan}=note;
  const t=s?.turns.at(-1),r=t?.candidates;
  if(!s||s.kind!=='travel'||!plan||!s.planning||s.generated||s.localGuide||s.activePlanId!==id||
     !t||t.id!==id||t.mode!=='plan'||!t.applied||!t.fillItinerary||!t.filledDays||t.result||t.dismissed||
     !sameTripRequest(s,t)||t.planRevision!==plan.revision||t.previous?.body!==note.body||t.previous.title!==note.title||
     JSON.stringify(t.selectedKeys)!==JSON.stringify(s.favorites)||!r?.planning||r.requestId!==t.id||
     r.mode!=='plan'||r.noteId!==note.id||r.revision!==note.revision||
     !r.sourceIds.includes(note.id+'@'+note.revision)||r.shape.days.length!==t.filledDays||
     t.filledDays>=plan.days.length||r.planning.total!==plan.days.length||
     (plan.schedule?.startDate??'')!==r.shape.start)return;
  return r;
}

function chosen(studio:Studio){
  const all=studioPlaces(studio);
  return studio.favorites.flatMap(key=>all.find(p=>p.key===key)??[]);
}

export function itinerarySelection(studio:Studio,destination:string,section?:TripSection){
  return chosen(studio).filter(p=>!section||section.area===destination||inSection(p,section.area));
}

function tripHistory(studio:Studio,turn?:StudioTurn){
  const earlier=tripTurns(studio).filter(v=>v.id!==turn?.id&&sameTripRequest(studio,v)).map(v=>v.question);
  return [activeTripSeed(studio),...earlier];
}
export function bindPlanScope(note:KnowledgeNote,t:StudioTurn){
  const {studio,projectTripPlan:plan}=note;
  if(studio?.kind!=='travel'||t.mode!=='plan'||!tripUserInput(studio,t)||!sameTripRequest(studio,t))return;
  t.planSection=tripSection(t.question,tripBrief(studio,plan),chosen(studio),plan,tripHistory(studio,t));
  if(t.planSection){
    t.fillItinerary=!!t.fillItinerary&&directCityPlan(t.question,t.planSection);
    return;
  }
  // Keep approved days by identity through a subsequent whole-trip preview.
  // A fresh replan or explicit final routing request may propose a new order.
  if(!plan||connectTrip(t.question)||/重新(?:安排|规划|排)|重排|推倒重来|打乱|重新来/.test(t.question))return;
  const active=studio.turns.find(v=>v.id===studio.activePlanId&&v.applied&&sameTripRequest(studio,v));
  if(!active||!plan.days.some(d=>!d.items.length))return;
  const adopted=new Map(studio.turns.flatMap(v=>v.applied&&v.planSection&&sameTripRequest(studio,v)?
    [[v.id,v.planSection] as const]:[]));
  const keep=plan.days.filter((d,i)=>{
    const part=adopted.get(active.retainedOrigins?.[i]??active.id);
    return d.items.length&&part&&i+1>=part.first&&i<part.first-1+part.days;
  });
  if(keep.length){t.keptDayIds=keep.map(d=>d.id);t.fillItinerary=false}
}

// Keep the most recent unadopted proposal for each area as reference only.
// Applied days are read from the editable schedule, including later changes.
function priorSections(note:KnowledgeNote,request:StudioTurn){
  const s=note.studio!,seen=new Set<string>();
  return [...s.turns.slice(0,s.turns.indexOf(request))].reverse().flatMap(t=>{
    const part=t.planSection,r=t.result;
    if(!part||!tripUserInput(s,t)||!sameTripRequest(s,t)||t.error||t.applied||part.blocked||!r||
      r.mode!=='plan'||r.unstructured||r.noteId!==note.id||r.revision!==note.revision||r.requestId!==t.id||
      r.shape.days.length!==part.days||r.review?.left.some(v=>v.level>=40)||
      t.basedOnPlan!==(note.projectTripPlan?.revision??0)||JSON.stringify(s.favorites)!==JSON.stringify(t.selectedKeys))return [];
    const key=part.suggested?part.area:part.first+'-'+part.days;
    if(seen.has(key))return [];
    seen.add(key);
    return [{area:part.area,...!part.suggested&&{first:part.first},days:r.shape.days.map(d=>[d.name,d.base,
      ...d.events.filter(e=>e[2]==='visit').map(e=>e[5]||e[3])])}];
  }).reverse();
}

// Scope the first model call to this trip. Never send the album, map cache,
// full note body or an unrelated conversation along with the selected stops.
export function itineraryBrief(note:KnowledgeNote,reference?:string,resume?:string,requestId?:string){
  const {studio,projectTripPlan:plan}=note;
  if(!studio)return;
  const trip=tripBrief(studio,plan);
  const turn=requestId?studio.turns.find(t=>t.id===requestId):studio.turns.at(-1);
  const current=turn?.mode==='plan'&&sameTripRequest(studio,turn)&&tripUserInput(studio,turn)?turn:undefined;
  const section=current?.planSection;
  const connect=current&&connectTrip(current.question);
  const sections=current&&!section?priorSections(note,current):[];
  const places:TravelPlaceRow[]=[],sources:TravelSource[]=[];
  const selected=itinerarySelection(studio,trip.destination,section);
  const blocks=!section&&!connect?cityOrder(trip,selected,plan,[...tripHistory(studio,current),current?.question||'']).blocks:undefined;
  const kept=plan?.days.flatMap((d,i)=>current?.keptDayIds?.includes(d.id)?[i+1]:[]);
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
  const drafted=new Set(studio.turns.filter(t=>t.mode==='plan'&&t.applied).map(t=>t.id));
  const scheduled=(plan?.days||[]).flatMap((day,i)=>day.items.map(t=>{
    const time=t.visitTime,j=t.journey;
    const existing=j?.original&&drafted.has(j.turn)&&!t.userEdited;
    const protection=[t.confirmedBooking&&'已确认',t.timeLocked&&'锁定'].filter(Boolean).join('且');
    return [i+1,time?.start||'',time?clockLabel(clockMinutes(time.start)+time.minutes):'',
      j?.mode||'visit',t.title,j?.from||'',j?.to||'',protection||(existing?'原行程':'手排')];
  }));
  // An explicit request may refer to the immediately preceding, validated
  // outline. Pass only its public stop names by day, never old instructions,
  // locations, prices or an implied selection of the entire catalogue.
  const pending=studio.turns.at(-1),priorTurn=studio.turns.at(-2);
  const named=(!requestId||pending?.id===requestId)&&pending?.mode==='plan'&&sameTripRequest(studio,pending)&&!pending.reference&&
    /(?:按|照|沿用|根据)(?:照)?(?:这条|这个|刚才|上一版|上面|刚刚)(?:的)?(?:路线|规划|方案|行程)/u.test(intentText(pending.question));
  const outline=named&&priorTurn&&!priorTurn.memoryOmitted&&!priorTurn.workspace&&!priorTurn.reference&&
    !priorTurn.stopped&&!priorTurn.error&&!isLocalOnly(priorTurn.question)&&!hasSecret(priorTurn.question)&&
    currentOutline({...studio,turns:studio.turns.slice(0,-1)});
  const sequence=outline&&outline.id===priorTurn?.id&&outline.days.map((d,i)=>
    [i+1,...d.places.map(p=>p.name).filter(name=>!hasSecret(name)&&!isLocalOnly(name)&&!/[<>@\n\r]|https?:\/\//iu.test(name))]);
  const notes=[sequence&&'本轮指明的上次路线（逐日地点，仅作参考，按本轮更正调整）'+JSON.stringify(sequence),!studio.format&&activeTripSeed(studio).slice(0,950),paceHint(selected),!section&&unscheduledIdeas(studio,plan),plan?.preface?.slice(0,480),editContext(plan),tripMemory(studio),
    ...studio.work?.refs.slice(0,6).map(r=>[r.title,r.label,r.text].join(' · ').slice(0,360))??[],
    ...studio.clips.slice(-4).map(c=>[c.title,c.body].join(' ').slice(0,200))].filter(Boolean).join('\n').slice(0,8000);
  const prior=resume?resumablePlan(note,resume):undefined;
  if(resume&&!prior)throw Error('行程已更改，请核对后再排。');
  return {trip,places,profiles,sources,scheduled,notes:reference||notes,...section&&{section},...connect&&{connect:true},
    ...blocks&&{blocks},...kept?.length&&{kept},...sections.length&&{sections},...prior&&{resumeDays:prior.shape.days}};
}

export {checkedDraft} from './checkedSegments';
