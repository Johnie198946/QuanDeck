import type {GoogleNotePoint} from '../noteMap';
import type {TripPlan} from '../tripPlan';
import {resultPlaces,type StudioResult} from '../travelStudio';
import {transferEvidence} from './transferEvidence';
import {suspectWalkSources} from './walkEvidence';
import {usableOpenPoint} from './publicTrip';

const norm=(value?:string)=>value?.normalize('NFKC').replace(/\s+/g,'').toLowerCase()||'';

// A traveller may adopt a schedule before place research has finished.
// Apply only newly sourced coordinates to that exact draft. A route may
// already contain a manual edit, a reservation or a stop at a different branch.
export function settledPlan(plan:TripPlan,result?:StudioResult):TripPlan{
 if(!result?.ground||!result.shape.days.length)return plan;
 const points=resultPlaces(result).map(p=>p.point).filter(usableOpenPoint);
 const {locate,trackFor}=transferEvidence(result);
 const suspect=suspectWalkSources(result);
 function resolve(point:GoogleNotePoint){
   if(!point?.label||point.placeId||point.personalPin)return point;
   if(point.openSource&&suspect.has(point.openSource)&&result?.ground?.points?.some(p=>
       p.reference===point.openSource&&p.name===point.label&&p.xy?.[0]===point.lon&&p.xy?.[1]===point.lat)){
     const next={...point};
     delete next.openSource;delete next.lon;delete next.lat;
     return next;
   }
   if(point.openSource||point.lat!=null||point.lon!=null)return point;
   if(!point.address)return locate(point);
   const matches=points.filter(p=>norm(point.label)===norm(p.label)&&norm(point.address)===norm(p.address));
   if(matches.length!==1)return point;
   const {lat,lon,openSource,venueRecord}=matches[0];
   return {...point,lat,lon,openSource,...(venueRecord&&{venueRecord})};
 }
 let changed=false;
 const days=plan.days.map(day=>{
   let updated=false;
   const items=day.items.map(item=>{
     const map=item.map;
     if(item.journey?.turn!==result.requestId||!map||item.routeAtlas||item.routeDraft)return item;
     const from=resolve(map.from),to=map.to&&resolve(map.to),stops=map.stops?.map(resolve);
     const railway=trackFor(item);
     if(!railway&&from===map.from&&to===map.to&&!stops?.some((stop,i)=>stop!==map.stops![i]))return item;
     updated=changed=true;
     return {...item,map:{...map,from,...(to&&{to}),...(stops&&{stops}),...(railway&&{legs:[{...map.legs![0],railway}]})}};
   });
   return updated?{...day,items}:day;
 });
 return changed?{...plan,days}:plan;
}
