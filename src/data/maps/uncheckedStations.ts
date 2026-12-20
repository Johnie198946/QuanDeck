import type {GoogleNotePoint} from '../noteMap';
import type {TripPlan} from '../tripPlan';
import type {Studio} from '../travelStudio';
import {mayPin,personalStops,pinMode,setStationPin,type StationRecord} from './personalPin';

// Older drafts can pre-date the station layer. Evaluate against the actual
// edited itinerary, never against a place suggestion or the original index.
export function uncheckedStations(plan:TripPlan){
  const pending=new Map<string,Map<number,GoogleNotePoint>>();
  for(const [day,d] of plan.days.entries()){
    for(const item of d.items){
      const j=item.journey;
      if(!item.map||j?.mode!=='train')continue;
      const via=j.chosenService&&j.replacement?.offer.change;
      const middle=via&&item.map.stops?.[1]?.label===via.station+'駅'?item.map.stops[1]:undefined;
      for(const p of [item.map.from,middle,item.map.to]){
        if(!p||!mayPin(p)||p.address||p.personalPin||(p!==middle&&p.label!==j.from&&p.label!==j.to)||
          pending.get(p.label)?.has(day)||pinMode(personalStops(d.items,p),p)!=='rail')continue;
        const days=pending.get(p.label)??new Map<number,GoogleNotePoint>();
        days.set(day,p);
        pending.set(p.label,days);
      }
    }
  }
  return pending;
}

export function applyStations(plan:TripPlan,s:Studio,records:StationRecord[]){
  const pending=uncheckedStations(plan);
  if(!records.length||records.length>32||new Set(records.map(r=>r.label)).size!==records.length||
    records.some(r=>!pending.has(r.label)||!r.lines?.length||!Number.isFinite(r.lat)||!Number.isFinite(r.lon)||
      r.lat<24||r.lat>46||r.lon<122||r.lon>154))throw Error('车站已变化，请重新核对。');
  const changed=new Set(records.flatMap(r=>[...pending.get(r.label)!.keys()]));
  const days=structuredClone(plan.days.filter((_,i)=>changed.has(i)));
  for(const record of records){
    for(const [i,point] of pending.get(record.label)!)setStationPin(plan,s,i,point,record);
  }
  s.lastAdjustment={revision:plan.revision+1,turn:s.activePlanId,planning:s.planning,days};
}
