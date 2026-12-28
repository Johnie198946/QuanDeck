import type {ReadingPlace} from './readingPlace';
import {destinationStop,stopRole,stopRoles,undecided,type DestinationStop,type TripWherePlan} from './tripWhere';
import {areaPoint,isAreaPoint} from './areaReference';
import {catalogPhoto,visiblePlacePhotos} from './placeMedia';
import type {TripPlan} from '../tripPlan';
import type {TripBrief} from '../tripBrief';
import {selectedPlace} from '../tripEdits';
import {recommendationPoint,type StudioPlace} from '../travelStudio';
import type {GoogleNoteRoute} from '../noteMap';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';

// Labels shown in a picker may differ from the provider's local name.
// Keep a reference to the existing trip record, including edited locations.
export function pickerPlace(p:StudioPlace):ReadingPlace{
  const point=recommendationPoint(p);
  const cover=visiblePlacePhotos(p).find(t=>catalogPhoto(t));
  return {label:p.name,placeKey:p.key,locationType:point.kind||p.kind,
    address:p.profile.address||point.address||p.region,placeId:point.placeId,
    lat:point.lat,lon:point.lon,personalPin:point.personalPin,openSource:point.openSource,
    ...cover&&{catalogPhoto:catalogPhoto(cover)}};
}

export function currentDestination(stop:DestinationStop,places:StudioPlace[]){
  const place=places.find(p=>p.key===stop.placeKey);
  return place?destinationStop({...pickerPlace(place),label:stop.label},stop):stop;
}

export function listedDestinations(brief?:TripBrief):TripWherePlan|undefined{
  if(brief?.where?.stops.length){
    // A previous release saved some area choices as bare names. Recover
    // their type only for the map. Leave pins and provider results alone.
    const stops=brief.where.stops.map(stop=>{
      if(stop.locationType||stop.placeKey||stop.placeId||stop.openSource||stop.personalPin||stop.lat!=null||stop.lon!=null)return stop;
      const area=destinationArea(stop.label);
      if(!area||stop.address&&stop.address!==area.country)return stop;
      return {...stop,locationType:area.city===area.country?'国家':'地区',address:area.country};
    });
    return {...brief.where,stops};
  }
  const label=brief?.destination?.trim();
  // Old free-form preferences stay intact. A sentence isn't a search term.
  if(!label||label===undecided)return;
  const area=destinationArea(label);
  if(area)return {stops:[{label,locationType:area.country===area.city?'国家':'地区',address:area.country}],roadTrip:false};
}

// This is strictly a projection. Choosing a destination or viewing its route
// never creates an activity, changes a day or makes a booking.
export function destinationMap(where:TripWherePlan|undefined,places:StudioPlace[],plan?:TripPlan){
  const planned=new Set(plan?.days.flatMap(d=>d.items.flatMap(item=>item.journey?.mode==='visit'?[item.journey.placeKey]:[])));
  const available=places.slice();
  const entries=(where?.stops||[]).flatMap(raw=>{
    const stop=currentDestination(raw,places);
    try{
      const place=available.find(p=>p.key===stop.placeKey)??selectedPlace(stop,stop.address||'',available,stop.personalPin?'direct':
        stop.placeKey?'local':stop.placeId?'online':stop.openSource?'atlas':'local');
      if(!available.includes(place))available.push(place);
      const located=areaPoint({...recommendationPoint(place),kind:stop.locationType||place.point.kind},true);
      const point={...located,...planned.has(place.key)&&{planned:true as const},kind:isAreaPoint(located)?'区域参考':located.kind||place.kind};
      const role=stopRoles[stopRole(stop)]+(isAreaPoint(point)?' · 区域参考':'');
      return [{place,point,stop,when:role+(stop.days?' '+stop.days+' 天':'')}];
    }catch{return []}
  });
  const stops=entries.map(row=>row.point);
  const driving=!!where?.roadTrip&&entries.length>1&&entries.length===where.stops.length;
  const route:GoogleNoteRoute|undefined=stops.length?{
    from:stops[0],...driving&&{to:stops.at(-1)},mode:driving?'driving':'transit',stops,showSequence:true,
    legs:driving?stops.slice(1).map((_,i)=>({from:i,to:i+1,mode:'driving'})):[],
  }:undefined;
  return {entries,route};
}
