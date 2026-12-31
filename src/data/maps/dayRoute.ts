import {routeStops} from '../noteMap';
import type {TripDay,TripItem} from '../tripPlan';
import {atlasStopForName, inferAtlasRoute, type AtlasRouteInput, type AtlasStop, type AtlasLeg} from './confirmedRoute';
import type {AtlasArtwork} from './routeAtlasTypes';
import {tripItemMap} from './tripMapData';
import {sameMapPlace} from './replyMapLayers';

export interface DayRouteCard {
  signature:string;
  route:AtlasRouteInput;
  artwork?:AtlasArtwork;
  status:'pending'|'ready'|'error';
  issue?:string;
}

function itemItinerary(item:TripItem):{stops:AtlasStop[];legs:AtlasLeg[]} {
  if(item.routeAtlas)return item.routeAtlas.route;
  const map=tripItemMap(item);
  const explicit=inferAtlasRoute(item.title,item.body,map);
  if(explicit)return explicit;
  // The place picker and archived map links keep the place identity even without coordinates.
  const points=map ? routeStops(map) : [];
  if(!points.length) {
    const title=item.title.trim();
    const named=atlasStopForName(title,item.id);
    if(named.motif || (title.length<100 && /(?:神社|公园|公園|酒店|饭店|餐厅|旅馆|车站|駅|站|机场|空港|博物馆|寺|Station|Airport|Museum|Hotel)$/iu.test(title)))return {stops:[named],legs:[]};
  }
  return {stops:points.map((point,i)=>({...atlasStopForName(point.label,String(i)),...point})),legs:[]};
}

/** Collect ordered visits from this day alone. A separate item can repeat a stop later in a loop. */
export function scheduledDayRoute(day:TripDay):DayRouteCard|undefined {
  const stops:AtlasStop[]=[],legs:AtlasLeg[]=[];
  let visits=0;
  for(const item of day.items) {
    const visit=itemItinerary(item);
    if(!visit.stops.length)continue;
    visits++;
    visit.stops.forEach((point,i)=>{
      const previous=stops.at(-1);
      if(previous && i===0 && sameMapPlace(previous,point))return;
      const stop={...point,id:'visit-'+(stops.length+1)};
      if(previous)legs.push({...((i>0 && visit.legs[i-1]) || {mode:'transit' as const}),from:previous.id,to:stop.id});
      stops.push(stop);
    });
  }
  if(visits<2 || stops.length<2)return;
  const route={title:stops[0].label+' → '+stops.at(-1)!.label,stops,legs};
  const signature=JSON.stringify([stops.map(s=>[s.label,s.placeId,s.lat,s.lon,s.kind,s.landmark,s.motif,s.address,s.openSource,s.personalPin,s.catalogPhoto?.url]),legs.map(l=>[l.mode,l.label,l.minutes,l.alternatives?.map(a=>[a.mode,a.label])])]);
  return {signature,route,status:'pending'};
}

export function reconcileDayRoutes(days:TripDay[],previous:TripDay[]):TripDay[] {
  const current=new Map(previous.map(day=>[day.id,day.routeCard]));
  return days.map(day=>{
    // Retain matching legacy illustrations as attachments only. New maps are
    // derived from the live plan and never enqueue a second background writer.
    const saved=current.get(day.id);
    const routeCard=saved?.status==='ready'&&saved.signature===scheduledDayRoute(day)?.signature?saved:undefined;
    return {...day,routeCard};
  });
}
