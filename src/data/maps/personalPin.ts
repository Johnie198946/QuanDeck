import {lookupStop} from '../nextDeparture';
import {railStationQuery} from '../../../desktop/app/rail-stop-name.mjs';
import type {GoogleNotePoint} from '../noteMap';
import type {Studio} from '../travelStudio';
import type {TripItem,TripPlan} from '../tripPlan';
import {railSource,usableOpenPoint} from './pointSources';

export function readPersonalPin(input:string){
  const match=input.normalize('NFKC').trim()
    .match(/^([+\-−]?\d{1,2}\.\d{1,10})(?:\s*[,、]\s*|\s+)([+\-−]?\d{1,3}\.\d{1,10})$/);
  if(!match)return;
  const lat=Number(match[1].replace('−','-')),lon=Number(match[2].replace('−','-'));
  if(Math.abs(lat)>85.05||Math.abs(lon)>180||(!lat&&!lon))return;
  return {lat,lon};
}
export function mayPin(point:GoogleNotePoint){
  return !!point.label.trim()&&!point.placeId&&!point.openSource&&
    (point.personalPin===true||point.lat==null&&point.lon==null);
}
function refers(p:GoogleNotePoint|undefined,which:GoogleNotePoint){
  return p&&p.label===which.label&&p.address===which.address&&p.lat===which.lat&&p.lon===which.lon&&
    p.personalPin===which.personalPin&&mayPin(p);
}
export function personalStops(items:TripItem[],point:GoogleNotePoint){
  if(!mayPin(point))return [];
  return items.filter(t=>t.map&&[t.map.from,t.map.to,...t.map.stops||[]].some(p=>refers(p,point)));
}
// Show the distance to the nearest independently located stop on the same
// walk. A swapped coordinate can be in range but on another continent.
export function nearestWalk(items:TripItem[],pair:{lat:number;lon:number}){
  const radians=Math.PI/180;
  const lengths=items.flatMap(item=>item.map?.mode==='walking'?[item.map.from,item.map.to].flatMap(p=>{
    if(!p||!usableOpenPoint(p))return [];
    const a=Math.sin((pair.lat-p.lat)*radians/2)**2+Math.cos(p.lat*radians)*Math.cos(pair.lat*radians)*Math.sin((pair.lon-p.lon)*radians/2)**2;
    return [{label:p.label,km:12742*Math.asin(Math.min(1,Math.sqrt(a)))}];
  }):[]);
  return lengths.sort((a,b)=>a.km-b.km)[0];
}
export interface StationRecord{label:string;lat:number;lon:number;lines:string[]}
// Keep the itinerary's label as its identity. Only the lookup may use a
// more precise station name, based on the actual journeys being confirmed.
export function mapStationName(label:string,targets:TripItem[]){
  const stop=lookupStop(label);
  const trains=targets.filter(t=>t.journey?.mode==='train');
  if(!trains.length)return label;
  if(stop!==label){
    if(/[站駅]$/.test(label))return stop;
    // An airport terminal is not a rail station. Match only the confirmed
    // train leg, never a flight, a walk or an undated terminal suggestion.
    if(trains.length===targets.length&&trains.every(({journey:j})=>j?.chosenService&&
      (j.from===label||j.to===label)&&j.replacement?.from===j.from&&j.replacement.to===j.to))return stop;
    return label;
  }
  const lines=new Set(trains.map(({journey:j})=>{
    const via=j?.chosenService&&j.replacement?.offer.change;
    if(!via||via.station+'駅'!==label)return;
    return [via.second,via.first].map(s=>s.match(/^JR([一-鿿々ヶぁ-んァ-ヶー]{1,20}線)$/u)?.[1]).find(Boolean);
  }));
  const [line]=lines;
  return lines.size===1&&line?'JR'+label+'（'+line+'）':label;
}
export function pinMode(targets:TripItem[],point:GoogleNotePoint){
  if(!targets.length||targets.some(t=>t.confirmedBooking||t.timeLocked||t.routeAtlas||t.routeDraft))return;
  if(targets.every(t=>!t.journey||t.journey.mode==='walk'||t.journey.mode==='visit'))return 'personal';
  if(!point.personalPin&&!point.address&&(railStationQuery(point.label)||railStationQuery(mapStationName(point.label,targets)))&&
    targets.every(t=>t.journey&&['walk','visit','train'].includes(t.journey.mode)))return 'rail';
}
// Only an explicit map editor action calls this. Coordinates in a model
// response cannot establish personalPin, venueRecord or openSource.
export function setPersonalPin(plan:TripPlan,s:Studio,day:number,point:GoogleNotePoint,input:string|null){
  return writePoint(plan,s,day,point,input);
}
export function setStationPin(plan:TripPlan,s:Studio,day:number,point:GoogleNotePoint,record:StationRecord){
  if(!record||record.label!==point.label||!record.lines?.length||
    !(record.lat>=24&&record.lat<=46&&record.lon>=122&&record.lon<=154))
    throw Error('无法确认车站位置，请核对站名。');
  return writePoint(plan,s,day,point,'',record);
}
function writePoint(plan:TripPlan,s:Studio,day:number,point:GoogleNotePoint,input:string|null,station?:StationRecord){
  const current=plan.days[day];
  const targets=current&&personalStops(current.items,point);
  if(!targets?.length||!point.personalPin&&input===null)throw Error('这个地点已更改，请重新在地图上选择。');
  const pair=station||(input===null?undefined:readPersonalPin(input));
  if(!pair&&input!==null)throw Error('请输入十进制度数，纬度在前，经度在后。');
  if(pinMode(targets,point)!==(station?'rail':'personal'))
    throw Error('已锁定的安排、班次和预订不能一起修改。');
  const replace=(p:GoogleNotePoint)=>{
    if(!refers(p,point))return p;
    const next={...p};
    if(station)return {...next,lat:station.lat,lon:station.lon,openSource:railSource,kind:'station'};
    if(pair){Object.assign(next,pair);next.personalPin=true}
    else {delete next.lat;delete next.lon;delete next.personalPin}
    return next;
  };
  s.lastAdjustment={revision:plan.revision+1,turn:s.activePlanId,planning:s.planning,days:[structuredClone(current)]};
  for(const t of targets){
    const map=t.map!;
    t.map={...map,from:replace(map.from),to:map.to&&replace(map.to),stops:map.stops?.map(replace),
      legs:station?map.legs:map.legs?.map(l=>({...l,coordinates:undefined,railway:undefined}))};
  }
  delete current.routeCard;
}

// A stop can have a different user-selected viewpoint on different days.
// Only use a single unambiguous pin for the general place link.
export function visitPin(plan:TripPlan|undefined,point:GoogleNotePoint){
  const candidates=plan?.days.flatMap(d=>d.items.flatMap(t=>{
    if(t.journey?.mode!=='visit')return [];
    const p=t.map?.from;
    return p&&p.label===point.label&&p.address===point.address?[p]:[];
  }));
  if(!candidates?.length)return;
  const pin=candidates[0];
  if(pin.personalPin&&candidates.every(p=>p.personalPin&&p.lat===pin.lat&&p.lon===pin.lon))return pin;
}
