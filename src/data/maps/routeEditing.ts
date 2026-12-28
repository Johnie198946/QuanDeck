import {atlasStopForName,type AtlasStop,type AtlasRouteInput,type AtlasLeg} from './confirmedRoute';
import {providerMapUrl,type ReadingPlace} from './readingPlace';
import {areaPoint} from './areaReference';
import {destinationStop} from './tripWhere';
import type {GoogleNotePoint} from '../noteMap';

// Keep an occurrence ID even if the same stop occurs more than once. Never
// promote a pasted viewport, a Places photo URL or a raw search to evidence.
export function pickedPoint(place:ReadingPlace,direct=false){
  const {label,lat,lon,address,placeId,personalPin,openSource,locationType,catalogPhoto}=destinationStop(place);
  const pin=personalPin||direct&&!place.url&&!placeId&&lat!=null;
  const point={label,...address&&{address},...placeId&&{placeId},...lat!=null&&lon!=null&&{lat,lon},
    ...pin&&{personalPin:true as const},...!pin&&openSource&&{openSource},
    ...locationType&&{kind:locationType},...!pin&&catalogPhoto&&{catalogPhoto}};
  return {...point,...areaPoint(point)};
}
export function routeStop(place:ReadingPlace,id:string,direct=false):AtlasStop{
  const point=pickedPoint(place,direct);
  const {label,lat,lon,placeId,personalPin,openSource}=point;
  const registered=atlasStopForName(label,id);
  const near=lat!=null&&lon!=null&&registered.lat!=null&&registered.lon!=null&&
    Math.hypot(lat-registered.lat,lon-registered.lon)<.015;
  const known=near||(!placeId&&lat==null&&!point.address);
  const base=known?registered:{id,label};
  const originPoint=(openSource||personalPin)?{label,lat,lon}:{label};
  const source=openSource||(!placeId&&known&&registered.source)||providerMapUrl('google',point);
  return {...base,...point,source,originPoint};
}

export function stopIdentity(stop:GoogleNotePoint){
  return JSON.stringify([stop.label,stop.placeId,stop.address,stop.lat,stop.lon,stop.openSource,stop.personalPin]);
}
function edited(route:AtlasRouteInput,stops:AtlasStop[],legs:AtlasLeg[]):AtlasRouteInput{
  // Route-level directions and timestamps belong to the old sequence.
  return {title:route.title,season:route.season,stops,legs};
}
export function reconnect(route:AtlasRouteInput,stops:AtlasStop[]):AtlasRouteInput{
  const byId=new Map(route.stops.map(s=>[s.id,stopIdentity(s)]));
  const edges=new Map(route.legs.map(l=>[l.from,l]));
  const unchanged=(s:AtlasStop)=>byId.get(s.id)===stopIdentity(s);
  const legs=stops.slice(1).map((stop,i):AtlasLeg=>{
    const from=stops[i],old=edges.get(from.id);
    if(old?.to===stop.id&&unchanged(from)&&unchanged(stop))return old;
    const mode=old?.mode??route.legs.find(l=>l.to===stop.id)?.mode??route.legs[i]?.mode??'walking';
    return {from:from.id,to:stop.id,mode};
  });
  return legs.length===route.legs.length&&legs.every((l,i)=>l===route.legs[i])?
    {...route,stops}:edited(route,stops,legs);
}

export function editService(route:AtlasRouteInput,index:number,patch:Pick<AtlasLeg,'mode'|'label'>):AtlasRouteInput{
  return edited(route,route.stops,route.legs.map((leg,i)=>i!==index?leg:{from:leg.from,to:leg.to,...patch}));
}
