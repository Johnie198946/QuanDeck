import {clean,hasSecret,isLocalOnly} from '../chat/privacy';
import type {Studio} from '../travelStudio';
import type {TripItem,TripPlan} from '../tripPlan';
import {activeTripFields,privateTripText} from '../tripContinuity';

// User-entered fields exist even if no model has ever answered. Project only
// the saved values. Never copy the manuscript, attachments or personal pins.
function share(text?:string) {
  if(!text || isLocalOnly(text) || hasSecret(text) || privateTripText(text))return;
  const value=clean(text);
  return value && value.length<=180 ? value : undefined;
}

export function visibleTripItem(plan:TripPlan,item:TripItem) {
  return !item.flight&&!item.place?.personalPin&&!item.map?.from?.personalPin&&!item.map?.to?.personalPin&&
    (!item.sourceId||!plan.hiddenSourceIds?.includes(item.sourceId));
}

export function tripInputs(studio:Studio|undefined,plan?:TripPlan) {
  const current=studio?.kind==='travel' && activeTripFields(studio) ? studio : undefined;
  const info=current?.trip;
  const start=plan?.schedule?.dateSource==='cleared' ? undefined :
    plan?.schedule?.startDate || current?.dates?.start || info?.start;
  const conditions=info || current?.dates ? {
    destination:share(info?.destination),companions:share(info?.companions),
    when:!start && plan?.schedule?.dateSource!=='cleared' ? share(info?.when) : undefined,
    start,days:plan?.days.length || current?.dates?.days || info?.days,
    revision:current?.briefRevision??0,
  } : undefined;
  const ideas=plan?.ideas.flatMap(item=>{
    // Source-backed items are covered by the collection/favorites projection.
    const title=visibleTripItem(plan,item)&&!item.sourceId&&share(item.title);
    return title?[title]:[];
  })??[];
  const fixed=plan?.days.flatMap((day,i)=>day.items.flatMap(item=>{
    if(!visibleTripItem(plan,item)||!item.timeLocked&&!item.confirmedBooking)return [];
    return [{day:i+1,itemId:item.id,title:share(item.title),start:item.visitTime?.start,minutes:item.visitTime?.minutes,
      locked:!!item.timeLocked,booked:!!item.confirmedBooking}];
  }))??[];
  if(!conditions&&!ideas.length&&!fixed.length)return;
  return {conditions,planRevision:plan?.revision,
    ...ideas.length&&{ideas:ideas.slice(0,48),ideaCount:ideas.length},...fixed.length&&{fixed}};
}

export function unscheduledIdeas(studio:Studio,plan?:TripPlan){
  if(!plan?.ideas.length)return '';
  const inputs=tripInputs(studio,plan);
  if(!inputs?.ideas)return '';
  let remaining=1200;
  const selected=inputs.ideas.filter(title=>{
    if(title.length>remaining)return false;
    remaining-=title.length+3;
    return true;
  });
  const omitted=(inputs.ideaCount??0)-selected.length;
  return '手动加入的想去清单（尚未安排或预订，仅作参考）'+JSON.stringify(selected)+
    (omitted>0?'，另有 '+omitted+' 项未列出':'');
}
