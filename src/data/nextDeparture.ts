import {validTrainStop} from '../../desktop/app/rail-stop-name.mjs';
import type {TripItem} from './tripPlan';
import type {RailOffer} from './travelStudio';
import {clockMinutes} from './travelTime';

export type DepartureSearch={
  from:string;to:string;day:string;after:string;kind:'skyliner'|'bullet'|'express'|'regular';
};
export type MissedRide=DepartureSearch&{id:string};
export type ChangeRide=MissedRide&{offer:RailOffer};

// Keep confirmed seats and protected times intact. The host only receives
// station names, calendar day, minimum departure time and the train family.
export function transferSearch(item:TripItem,day:string,after:string):MissedRide|undefined{
  const j=item.journey;
  if(!day||!j||j.mode!=='train'||item.timeLocked||item.confirmedBooking||item.flight||
    /已买票|已预订|已预约|已订票|已购票|已出票|不可改签/.test(item.title+item.body)||
    ![j.from,j.to].every(validTrainStop))return;
  // A generated title can be a destination. Accept an explicit named train
  // at the start of the note, never a fallback mentioned later in the text.
  const liner=/skyliner|スカイライナー|京成天际线/i.test(item.title)||
    /^(?:乘坐?|搭乘)?(?:京成 *)?(?:skyliner|スカイライナー|京成天际线) *\d{1,4} *[号號]/i.test(item.body||'');
  const kind=liner?'skyliner':
    /新幹線|新干线|shinkansen/i.test(item.title)?'bullet':/特急/.test(item.title)?'express':'regular';
  return {id:item.id,from:j.from,to:j.to,day,after,kind};
}

export const searchKey=(q:MissedRide)=>JSON.stringify([q.id,q.from,q.to,q.kind,q.after,q.day]);
export function sameRequest(q:MissedRide,choice?:ChangeRide){
  if(!choice||searchKey(q)!==searchKey(choice))return;
  const {offer}=choice;
  if(!(clockMinutes(offer.dep)>=clockMinutes(q.after)&&clockMinutes(offer.dep)<clockMinutes(offer.arr))||
    ![offer.url,offer.tariff||offer.url].every(url=>/^https:\/\/(?:www\.keisei\.co\.jp|transit\.yahoo\.co\.jp)\//.test(url)))return;
  if(offer.fare!=null&&(!Number.isSafeInteger(offer.fare)||offer.fare<1||offer.fare>100000))return;
  if(offer.icFare!=null&&(!Number.isSafeInteger(offer.icFare)||offer.icFare<1||!offer.fare||offer.icFare>offer.fare))return;
  return choice;
}

export function applyChange(row:TripItem,change:ChangeRide){
  const j=row.journey!,v=change.offer;
  const name=v.train||v.line||'参考班次';
  j.chosenService=true;
  j.basis='reference';
  j.replacement={day:change.day,from:j.from,to:j.to,offer:v};
  if(j.personalFare)j.priorFare=j.personalFare;
  delete j.personalFare;
  j.fare=v.fare?'JPY '+(v.icFare&&v.icFare!==v.fare?v.icFare+'–':'')+v.fare+' / 人 · 单程':'票价待查';
  j.backup='后续班次待查';
  j.sources=[['ride',name+' · '+(v.timetable||'时刻表'),v.url]];
  if(v.tariff&&v.tariff!==v.url)j.sources.push(['cost','票价来源',v.tariff]);
  if(!j.customTitle)row.title=name+' · '+j.from+' → '+j.to;
  const description=[v.timetable||'参考班次',v.platform&&'出发站台 '+v.platform,v.out&&'到达站台 '+v.out,
    '临行前核对运行公告和实际票价。'].filter(Boolean).join(' · ');
  if(!j.customDetail){row.body=description;delete row.reviewTime}
  else row.reviewTime=true;
  if(row.map?.legs?.length===1){
    const leg=row.map.legs[0];
    leg.label=row.title;
    if(leg.railway&&!v.line?.includes(leg.railway.line))delete leg.railway;
  }
}

// A day change or a manual change to either endpoint voids the reference.
export function pickedDeparture(item:TripItem,day:string){
  const j=item.journey,r=j?.replacement,t=item.visitTime;
  if(!j?.chosenService||!t||!r||j.mode!=='train'||r.day!==day||r.from!==j.from||r.to!==j.to||
    t.start!==r.offer.dep||j.end!==r.offer.arr||clockMinutes(r.offer.arr)-clockMinutes(t.start)!==t.minutes)return;
  return r.offer;
}
