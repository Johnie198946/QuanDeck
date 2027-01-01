import type {GoogleNotePoint} from '../noteMap';
import type {TripPlan} from '../tripPlan';
import {resultPlaces,type StudioResult} from '../travelStudio';
import {transferEvidence} from './transferEvidence';
import {suspectWalkSources} from './walkEvidence';
import {usableOpenPoint} from './pointSources';

const norm=(value?:string)=>value?.normalize('NFKC').replace(/\s+/g,'').toLowerCase()||'';

// A traveller may adopt a schedule before place research has finished.
// Apply only newly sourced coordinates to that exact draft. A route may
// already contain a manual edit, a reservation or a stop at a different branch.
export function settledPlan(plan:TripPlan,result?:StudioResult):TripPlan{
 if(!result?.ground||!result.shape.days.length)return plan;
 const points=resultPlaces(result).map(p=>p.point).filter(usableOpenPoint);
 const {locate,trackFor}=transferEvidence(result);
 const suspect=suspectWalkSources(result);
 // A station is not the airport terminal or the nearby attraction. Match
 // late bus, flight and walk evidence to the exact original activity.
 function resolve(point:GoogleNotePoint,original?:string[]){
   if(!point?.label||point.placeId||point.personalPin)return point;
   if(point.openSource&&suspect.has(point.openSource)&&result?.ground?.points?.some(p=>
       p.reference===point.openSource&&p.name===point.label&&p.xy?.[0]===point.lon&&p.xy?.[1]===point.lat)){
     const next={...point};
     delete next.openSource;delete next.lon;delete next.lat;
     return next;
   }
   if(point.openSource||point.lat!=null||point.lon!=null)return point;
   if(!point.address){
     const found=locate(point);
     if(found!==point||!original||!original.some(name=>norm(name)===norm(point.label)))return found;
     const exact=result?.ground?.points?.filter(p=>!p.id&&!suspect.has(p.reference)&&Array.isArray(p.xy)&&
        norm(p.name)===norm(point.label)&&(!p.labels?.length||p.labels.some(name=>norm(name)===norm(point.label))));
     if(exact?.length!==1)return point;
     const [hit]=exact;
     const pin={...point,lon:hit.xy[0],lat:hit.xy[1],openSource:hit.reference,...hit.busArea&&{kind:'公交站区'}};
     return usableOpenPoint(pin)?pin:point;
   }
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
     const j=item.journey;
     const row=j.original&&result.shape.days[j.original[0]]?.events[j.original[1]];
     const original=row&&row[2]===j.mode&&row[4]===j.from&&row[5]===j.to&&!j.chosenService?[row[4],row[5]]:undefined;
     const match=(point:GoogleNotePoint)=>resolve(point,original);
     const from=match(map.from),to=map.to&&match(map.to),stops=map.stops?.map(match);
     const railway=trackFor(item);
     if(!railway&&from===map.from&&to===map.to&&!stops?.some((stop,i)=>stop!==map.stops![i]))return item;
     updated=changed=true;
     return {...item,map:{...map,from,...(to&&{to}),...(stops&&{stops}),...(railway&&{legs:[{...map.legs![0],railway}]})}};
   });
   return updated?{...day,items}:day;
 });
 return changed?{...plan,days}:plan;
}
