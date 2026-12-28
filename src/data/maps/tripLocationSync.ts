import type {Studio,StudioPlace} from '../travelStudio';
import {recommendationPoint} from '../travelStudio';
import {routeStops,type GoogleNotePoint} from '../noteMap';
import type {TripItem,TripPlan} from '../tripPlan';
import {samePoint} from '../tripEdits';
import {fixedReason} from '../dayReflow';
import {invalidateService} from '../studioSchedule';
import {isAreaPoint,areaReference} from './areaReference';
import {destinationStop,type DestinationStop} from './tripWhere';
import {visiblePlacePhotos} from './placeMedia';
import {pickerPlace} from './tripDestinations';

function refersTo(stop:DestinationStop,place:StudioPlace){
  if(stop.placeKey)return stop.placeKey===place.key;
  const prior=recommendationPoint(place);
  if(stop.personalPin!==prior.personalPin)return false;
  if(samePoint(stop,prior))return true;
  const area=!stop.placeId&&!stop.openSource&&stop.lat==null&&areaReference(stop.label);
  return !!area&&isAreaPoint(prior)&&area.source===prior.openSource&&(!stop.address||stop.address===area.country);
}

// A return visit has the same place but its own role and duration. Keep
// both occurrences and the chosen spelling, including an English alias.
export function linkDestination(studio:Studio,next:StudioPlace,prior=next){
  const where=studio.trip?.where;
  if(!where||prior.key!==next.key)return;
  where.stops=where.stops.map(stop=>{
    if(!refersTo(stop,prior))return stop;
    return destinationStop({...pickerPlace(next),label:stop.label},stop);
  });
}

function sameLocation(a:GoogleNotePoint,b:GoogleNotePoint){
  return a.label===b.label&&a.address===b.address&&a.placeId===b.placeId&&a.personalPin===b.personalPin&&
    a.lat===b.lat&&a.lon===b.lon&&a.openSource===b.openSource;
}
function editable(item:TripItem){
  return !fixedReason(item)&&!item.routeAtlas&&!item.routeDraft&&!item.place;
}

// Only replace an image if it was supplied by this exact place. A user's
// attachment, another card's photograph and a manually selected cover stay.
function refreshImages(item:TripItem,before:StudioPlace,after:StudioPlace){
  const urls=new Set(before.profile.photos.map(p=>p.url));
  const photos=visiblePlacePhotos(after);
  const retained=item.images.filter(image=>image.file||!image.url||!urls.has(image.url));
  const images=[...retained,...photos.filter(p=>!retained.some(i=>i.url===p.url)).map(p=>({url:p.url,name:p.caption}))];
  if(JSON.stringify(images)===JSON.stringify(item.images))return false;
  item.images=images;
  return true;
}

// A place edit is a single note transaction. Walk, bike and drive legs are
// only eligible when adjacent to the linked visit and sharing its old pin.
// A scheduled rail service, a personal viewpoint or a confirmed booking
// remains independent, even if it has the same display name.
export function refreshScheduledPlace(plan:TripPlan|undefined,before:StudioPlace,after:StudioPlace){
  if(!plan||before.key!==after.key)return false;
  const prior=recommendationPoint(before),next=recommendationPoint(after);
  const moved=!sameLocation(prior,next);
  const photosChanged=JSON.stringify([before.profile.photos,before.capture?.album?.cover,before.capture?.album?.hidden])!==
    JSON.stringify([after.profile.photos,after.capture?.album?.cover,after.capture?.album?.hidden]);
  if(!moved&&!photosChanged)return false;
  const refers=(p:GoogleNotePoint)=>sameLocation(p,prior)||p.personalPin===prior.personalPin&&
    p.openSource===prior.openSource&&samePoint(p,prior)&&p.lat===prior.lat&&p.lon===prior.lon;
  let changed=false;
  for(const day of [...plan.days,{items:plan.ideas,routeCard:undefined}]){
    const visited=new Set<number>();
    day.items.forEach((item,i)=>{
      const j=item.journey;
      if(!j||j.mode!=='visit'||j.placeKey!==before.key||!editable(item))return;
      if(item.map&&(routeStops(item.map).length!==1||!refers(item.map.from)))return;
      if(photosChanged&&refreshImages(item,before,after))changed=true;
      if(!moved)return;
      item.map={from:next,stops:[next],mode:item.map?.mode||'walking'};
      if(prior.lat!=null||prior.placeId||prior.address)item.reviewAddress=true;
      visited.add(i);
      changed=true;
    });
    if(!visited.size||day.items===plan.ideas)continue;
    delete day.routeCard;
    day.items.forEach((item,i)=>{
      const map=item.map,j=item.journey;
      if(!map||!j||!['walk','bike','car'].includes(j.mode)||!editable(item))return;
      const points=routeStops(map);
      if(points.length<2)return;
      const start=visited.has(i-1)&&refers(points[0]);
      const end=visited.has(i+1)&&refers(points.at(-1)!);
      if(!start&&!end)return;
      if(start)j.from=next.label;
      if(end)j.to=next.label;
      const stops=points.slice();
      if(start)stops[0]=next;
      if(end)stops[stops.length-1]=next;
      const legs=map.legs?.map(leg=>start&&leg.from===0||end&&leg.to===points.length-1?
        {...leg,coordinates:undefined,railway:undefined,label:undefined}:leg);
      invalidateService(item);
      item.map={...map,from:stops[0],to:stops.at(-1),stops,legs};
      item.reviewAddress=true;
    });
  }
  if(changed)plan.revision++;
  return changed;
}
