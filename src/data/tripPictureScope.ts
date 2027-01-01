import {placeSources} from '../../desktop/app/travel-sources.mjs';
import {withCatalogPhotos} from './tripBundledPhotos';
import {isLocalOnly} from './chat/privacy';
import {studioPlaces,subjectCover,type Studio,type StudioPlace} from './travelStudio';
import type {TripPlan} from './tripPlan';

function offline(text?:string){
  return !!text&&(isLocalOnly(text)||placeSources(text).localOnly);
}

// Never let a restriction on one reply silently disappear in another view
// (album, plan, saved list or handbook). Keep this projection out of storage.
export function tripPictureScope(studio:Studio|undefined,plan:TripPlan|undefined,places:StudioPlace[]){
  const local=!!plan?.mapLocalOnly||offline(studio?.seed);
  const turns=new Set(studio?.turns?.filter(t=>!t.dismissed&&offline(t.question)).map(t=>t.id));
  const restricted=(p:StudioPlace)=>local||p.profile.localPicturesOnly||turns.has(p.turn);
  const blocked=new Set<string>();
  if(!local)for(const p of places)if(restricted(p)){
    for(const photo of p.profile.photos)blocked.add(photo.url);
    for(const photo of p.profile.photoLinks??[])blocked.add(photo.url);
  }
  return {
    local,
    onlyLocal:(url:string)=>local||blocked.has(url),
    view:(p:StudioPlace):StudioPlace=>!p.profile.localPicturesOnly&&restricted(p)?
      {...p,profile:{...p.profile,localPicturesOnly:true}}:p,
  };
}

// The two library views mount before a studio context exists.
export function directoryCover(studio:Studio,plan?:TripPlan){
  const places=studioPlaces(studio).map(withCatalogPhotos);
  const selected=new Set([...studio.favorites,...plan?.days.flatMap(d=>d.items.map(v=>v.journey?.placeKey).filter(Boolean))??[]]);
  const choice=subjectCover(selected.size?places.filter(p=>selected.has(p.key)):places,studio.seed,plan);
  if(!choice)return;
  const scope=tripPictureScope(studio,plan,places);
  const photos=[choice.photo,...choice.place.profile.photos.filter(p=>p.url!==choice.photo.url)];
  return {photos,name:choice.place.name,local:photos.some(p=>scope.onlyLocal(p.url))};
}
