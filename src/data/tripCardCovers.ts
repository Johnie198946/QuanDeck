import {nameIdentity} from '../../desktop/app/travel-place-names.mjs';
import type {StudioPlace,TravelPhotoRef} from './travelStudio';
import type {AtlasRow} from './tripAtlas';
import {catalogPhoto} from './maps/placeMedia';
import {areaOf} from '../../desktop/app/travel-query.mjs';

export function closeToPhoto(place:StudioPlace,x:number,y:number,meters=130){
  const {lon,lat}=place.point;
  return typeof lon==='number'&&typeof lat==='number'&&
    Math.hypot((lon-x)*Math.cos(y*Math.PI/180),lat-y)*111320<=meters;
}

export function protectedCover(place:StudioPlace){
  return !!(place.point.personalPin||place.point.placeId||place.profile.mapMarker||place.capture?.pin||
    place.capture?.fields.includes('address')||place.capture?.title||place.capture?.album?.hidden.length||
    place.capture?.album?.photos.length||place.capture?.album?.cover);
}

// This key is scoped to one mounted trip. No note data or cover is written
// to storage, to a chat receipt, or to a different trip with a similar name.
function coverKey(p:StudioPlace){
  return JSON.stringify([p.key,p.turn,p.profile.id,p.name,p.local,p.region,p.kind,
    p.point.openSource,p.point.lon,p.point.lat,p.profile.address]);
}
export function catalogCardCover(place:StudioPlace,row:AtlasRow){
  const photo=catalogPhoto(row.photo);
  if(!photo||protectedCover(place)||place.profile.localPicturesOnly||row.localPicturesOnly||
    place.profile.photos.length||place.profile.photoLinks?.length||!row.point||
    !closeToPhoto(place,row.point[0],row.point[1]))return;
  const city=areaOf(place.region);
  if(!city||city!==areaOf(row.region)||!row.region.includes(city))return;
  const ref=place.point.openSource;
  if(ref?ref!==row.source:!place.sources.some(s=>s[2]===row.source))return;
  const labels=[row.name,row.local].filter(Boolean).map(s=>nameIdentity(s,row.region));
  if(!labels.includes(nameIdentity(place.name,place.region))||
    place.local&&!labels.includes(nameIdentity(place.local,place.region)))return;
  return [coverKey(place),photo] as const;
}
export function createCardCovers(){
  const known=new Map<string,TravelPhotoRef>();
  const failures=new Map<string,Set<(source:string)=>void>>();
  return {
    // A detail sheet can succeed after a thumbnail timed out. Notify only
    // failed views of this exact place in the mounted trip. No photo, URL
    // or permission to look up another source survives the notification.
    watchFailure(place:StudioPlace,receive:(source:string)=>void){
      if(place.profile.localPicturesOnly||place.point.personalPin)return;
      const key=coverKey(place);
      const listeners=failures.get(key)??new Set<(source:string)=>void>();
      failures.set(key,listeners);
      listeners.add(receive);
      return ()=>{
        listeners.delete(receive);
        if(!listeners.size)failures.delete(key);
      };
    },
    decoded(place:StudioPlace,source:string){
      if(place.profile.localPicturesOnly||place.point.personalPin)return;
      failures.get(coverKey(place))?.forEach(receive=>receive(source));
    },
    include(entries?:ReadonlyMap<string,TravelPhotoRef>){
      if(!entries)return;
      for(const [key,photo] of entries)known.set(key,photo);
      while(known.size>120)known.delete(known.keys().next().value!);
    },
    get(place:StudioPlace){
      if(!known.size||place.profile.localPicturesOnly||protectedCover(place))return;
      return known.get(coverKey(place));
    }
  };
}
