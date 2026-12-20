import type {Citation} from './catalog';
import {distinct} from './evidenceText';
import {nextDate} from '../timeline';

/** Compare inclusive calendar dates. An update timestamp is never a departure date. */
export function planOverlaps(rows:Citation[]){
  const dated=distinct(rows.filter(r=>r.itinerary?.dated&&r.itinerary.days>0&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&
    Number.isFinite(Date.parse(r.date))),r=>r.note||r.id).sort((a,b)=>a.date.localeCompare(b.date));
  const overlaps:{first:Citation;second:Citation;span:string}[]=[];
  const last=(r:Citation)=>nextDate(r.date,r.itinerary!.days-1);
  for(const [i,first] of dated.entries()){
    const end=last(first);
    for(const second of dated.slice(i+1)){
      if(second.date>end)break;
      const through=last(second)<end?last(second):end;
      overlaps.push({first,second,span:second.date+(second.date===through?'':' 至 '+through)});
    }
  }
  return overlaps;
}

/** Place groups are for comparison only. A booking or a time stays on its original row. */
export function placeSets(saved:Citation[],sameDestination=false){
  const key=(r:Citation)=>r.venueGroup||JSON.stringify([sameDestination?undefined:r.note,r.region,r.title.trim().normalize('NFKC').toLowerCase()]);
  const groups=new Map<string,Citation[]>();
  for(const r of saved){
    const k=key(r);
    groups.set(k,[...groups.get(k)||[],r]);
  }
  const sources=(r:Citation)=>groups.get(key(r))||[r];
  const uncertain=(r:Citation)=>sources(r).length>1&&sources(r).some(s=>s.addressUnclear);
  const planned=distinct(saved.filter(r=>r.visit),r=>JSON.stringify([r.note,key(r),r.visit])).sort((a,b)=>a.visit!.day-b.visit!.day||
    (a.visit!.start||'').localeCompare(b.visit!.start||''));
  const choices=distinct(saved.filter(r=>!sources(r).some(s=>s.visit)),key);
  const regions=[...new Set(saved.map(r=>r.region||''))].filter(s=>s.length>=2).sort((a,b)=>a.length-b.length);
  const area=(r:Citation)=>regions.find(k=>r.region?.startsWith(k))||r.region||'';
  return {planned,choices,sources,uncertain,area};
}

/** Apply a new destination only to the proposal. Never borrow dates, party
 * size or booking status across two different plans for the same place. */
export function planSelection(rows:Citation[],destination:string){
  const plans=rows.filter(r=>r.itinerary);
  const saved=rows.filter(r=>r.status==='想去');
  const templates=plans.filter(r=>r.destination||!destination&&saved.some(v=>v.note===r.note));
  const plan=templates.sort((a,b)=>Number(!!b.itinerary!.upcoming)-Number(!!a.itinerary!.upcoming)||
    (a.itinerary!.upcoming?a.date.localeCompare(b.date):0)||
    Number(b.itinerary!.dated)-Number(a.itinerary!.dated)||b.itinerary!.days-a.itinerary!.days)[0];
  const place=destination||plan?.itinerary?.destination;
  const linked=plans.filter(r=>r===plan||r.destination||place&&(r.itinerary?.destination===place||r.title.includes(place)));
  const selected=plan?saved.filter(r=>linked.some(v=>v.note===r.note)):destination?[]:saved.filter(r=>r.note===saved[0].note);
  const old=plans.filter(r=>!linked.includes(r));
  return {plans,saved,plan,place,linked,selected,old,...placeSets(selected,true)};
}
