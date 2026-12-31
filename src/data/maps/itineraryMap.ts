import {travelHub} from '../../../desktop/app/travel-route-policy.mjs';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import {isLocalOnly} from '../chat/privacy';
import {flightCity} from '../flightAirports';
import {airportCode} from './airportReference';
import {hashText} from '../contentHash';
import {type GoogleNoteLeg,type GoogleNotePoint,type GoogleNoteRoute,type ItineraryNode} from '../noteMap';
import {localTripOnly,serviceZone} from '../tripTimetable';
import {instant} from '../timeline';
import {travelDay} from '../travelTime';
import type {Studio,StudioPlace} from '../travelStudio';
import type {TripDay,TripItem,TripPlan} from '../tripPlan';
import {areaPoint} from './areaReference';
import {scheduledTransit} from './atlasKansaiTransit';
import {sameMapPlace} from './replyMapLayers';
import type {dailyJourney} from './studioRoute';

type Sequence=ReturnType<typeof dailyJourney>;
export type RouteOptions={start?:string;zone?:string;localOnly?:true;driving?:boolean};
export function routeOptions(plan?:TripPlan,studio?:Studio):RouteOptions{
  const restricted=plan?.mapLocalOnly||studio&&[studio.seed,...(studio.turns??[]).filter(t=>!t.dismissed).map(t=>t.question)]
    .some(text=>typeof text==='string'&&(isLocalOnly(text)||localTripOnly(text)));
  return {start:plan?.schedule?.startDate,zone:serviceZone(studio?.trip?.destination??''),
    ...restricted&&{localOnly:true},driving:studio?.trip?.where?.roadTrip};
}

// Display names never become waypoints. For example an airport keeps its own
// coordinates while its city appears on the overview. Only use whole names.
const clean=(v:string)=>v.normalize('NFKC').trim();
function city(value?:string,allowOther=false){
  if(!value)return;
  const name=clean(value);
  if(!name||name.length>40||/[\n\r<>@/→]|待定|未定|待查|附近|出发地|目的地|未确认|酒店|车站|机场|住宿|^[\d-]+$/u.test(name))return;
  const hub=travelHub(name);
  if(hub)return hub;
  const area=destinationArea(name);
  if(area&&area.city!==area.country)return area.city.replace(/^飞驒高山$/u,'高山');
  if(area&&area.city===area.country&&area.city!=='新加坡')return;
  return allowOther&&/^[\p{L}\p{M} ·・'-]+$/u.test(name)?name:undefined;
}
function locality(point:GoogleNotePoint,place?:StudioPlace){
  const name=clean(point.label);
  const airport=name.replace(/\s*(?:第?\s*\d+\s*(?:航站楼|航站樓|ターミナル)|T\d+|Terminal\s*\d+)\s*$/iu,'');
  const code=airportCode(airport);
  if(code)return flightCity(code);
  const explicit=city(point.locality,true)?.replace(/郷$/u,'乡');
  if(explicit)return explicit;
  const station=name.replace(/^(?:JR|ＪＲ)\s*/iu,'').replace(/(?:火车站|車站|车站|駅|站| station|バスセンター|巴士总站)$/iu,'');
  const named=city(station,/(?:村|乡|郷|町|镇|鎮)$/u.test(station))?.replace(/郷$/u,'乡');
  if(named)return named;
  const region=place?.region||point.address||'';
  const parts=region.split(/[，,·・\s]/u).filter(Boolean);
  const exact=parts.map(s=>city(s)).filter(Boolean);
  if(exact.length===1)return exact[0];
  const municipality=region.match(/(?:^|[県县府]|東京都)([\p{Script=Han}ヶ]{2,8}市)/u)?.[1];
  if(municipality)return city(municipality,true)?.replace(/市$/u,'');
  if(place?.region&&parts.length===1)return city(place.region,true);
  if(/^(?:city|locality|城市|镇|乡村|村庄)$/iu.test(point.kind||''))return city(name,true);
}

function hubs(sequence:Sequence,places:StudioPlace[],index:number,offset:number){
  const {stops,activities,modes}=sequence;
  const result:ItineraryNode[]=[];
  let rank=0;
  for(const [i,point] of stops.entries()){
    const key=activities[i][0]?.journey?.placeKey;
    const place=key?places.find(p=>p.key===key&&sameMapPlace(point,p.point)):undefined;
    const area=locality(point,place);
    const flight=modes[i-1]==='flight'||modes[i]==='flight';
    const ride=(m?:string)=>m==='train'||m==='bus'||m==='boat'||m==='car';
    const change=ride(modes[i-1])&&ride(modes[i]);
    const visit=activities[i].some(t=>t.category!=='food'&&t.category!=='other');
    // A neighbourhood stop with no region is not a new city. Keep the day's
    // anchors, explicit transfers and the turn-around of a return excursion.
    if(!area&&!flight&&!change&&i>0&&i!==stops.length-1&&
      !(visit&&(ride(modes[i-1])||ride(modes[i]))))continue;
    const label=area||point.label;
    const previous=result.at(-1);
    const known=Number.isFinite(point.lat)&&Number.isFinite(point.lon);
    const airport=flight&&!!airportCode(point.label)&&!point.placeId&&!point.personalPin&&!point.address;
    const weight=(flight?8:change?4:visit?2:0)+(known||airport?16:0);
    if(previous&&previous.label===label&&(area||sameMapPlace(point,stops[previous.stop-offset]))){
      if(weight>rank){previous.stop=offset+i;rank=weight}
      continue;
    }
    result.push({stop:offset+i,day:index,label,...area&&{hub:true as const}});
    rank=weight;
  }
  return result;
}

function dayParts(items:TripItem[],sequence:Sequence,index:number,options:RouteOptions){
  const date=travelDay(options.start,index);
  const byId=new Map(items.map(t=>[t.id,t]));
  const stops=sequence.stops.map(p=>areaPoint(p,true));
  const legs=sequence.movements.map(l=>{
    const item=byId.get(sequence.visitIds[l.to]);
    const leg:GoogleNoteLeg=l.suggested&&options.driving?{...l,mode:'driving'}:{...l};
    if(!leg.crossing&&leg.mode==='transit'&&!leg.suggested&&!leg.departure&&date&&options.zone&&item?.visitTime){
      try{leg.departure=instant(item.visitTime.start,date,options.zone).replace('.000Z','Z')}catch{/* Keep an undated line. */}
    }
    const run=scheduledTransit(leg,stops[leg.from],stops[leg.to]);
    if(run){
      const openSource='https://www.openstreetmap.org/relation/'+run.relation;
      for(const [index,[lon,lat]] of [[leg.from,run.board],[leg.to,run.alight]] as const){
        const point=stops[index];
        if(point.lat==null&&point.lon==null)stops[index]={...point,lon,lat,openSource};
      }
    }
    return leg;
  });
  const version=hashText(JSON.stringify([date,items.map(t=>[t.id,t.visitTime,t.journey?.mode,t.journey?.from,t.journey?.to])]));
  return {stops,legs,version};
}

export function dayDrawing(items:TripItem[],sequence:Sequence,index:number,options:RouteOptions):GoogleNoteRoute|undefined{
  if(!sequence.route)return;
  const {stops,legs,version}=dayParts(items,sequence,index,options);
  return {...sequence.route,from:stops[0],stops,legs,itinerary:{view:'day',version,localOnly:options.localOnly,...options.zone==='Asia/Tokyo'&&{japanRail:true}}};
}

export function overviewDrawing(days:TripDay[],paths:Sequence[],places:StudioPlace[],options:RouteOptions):GoogleNoteRoute|undefined{
  const stops:GoogleNotePoint[]=[],legs:GoogleNoteLeg[]=[],nodes:ItineraryNode[]=[],versions:string[]=[];
  // Never issue a directions query between two display labels. Retain the
  // actual sublegs on either side of every hidden stop and every day boundary.
  for(const [i,day] of days.entries()){
    const path=paths[i];
    const offset=stops.length;
    const part=dayParts(day.items,path,i,options);
    versions.push(part.version);
    nodes.push(...hubs(path,places,i,offset));
    stops.push(...part.stops);
    legs.push(...part.legs.map(l=>({...l,from:l.from+offset,to:l.to+offset})));
  }
  if(stops.length)return {from:stops[0],mode:'transit',showSequence:true,stops,legs,
    itinerary:{view:'overview',nodes,version:hashText(versions.join('/')),localOnly:options.localOnly,...options.zone==='Asia/Tokyo'&&{japanRail:true}}};
}
