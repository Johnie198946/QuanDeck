import type {GoogleNotePoint} from './noteMap';
import type {TripItem,TripPlan} from './tripPlan';
import {addressCandidate,streetLine} from './placeContinuity';
import {studioPlaces,type Studio,type StudioPlace} from './travelStudio';

// A place update is a revision of a particular day's stop, not a global
// search-and-replace on a name. Never move reservations or public transport.
function exact(point:GoogleNotePoint|undefined,prior:StudioPlace){
  return !!point&&!!point.address&&point.label===prior.point.label&&
    (point.address===prior.point.address||point.address===prior.profile.address);
}
function touches(item:TripItem,prior:StudioPlace){
  const map=item.map;
  return !!map&&[map.from,map.to,...map.stops||[]].some(p=>exact(p,prior));
}
function revisable(t:TripItem){
  return !t.timeLocked&&!t.confirmedBooking&&(t.journey?.mode==='visit'||t.journey?.mode==='walk');
}
// The first streamed idea may be a bare translation. Later, an itinerary
// can supply the country as region and repeat the display name as the local
// name. Reuse the scheduled card for that empty suggestion in this view
// only. Never migrate facts, images, coordinates, bookings or saved keys.
function localName(label:string) {
  return label.normalize('NFKC').replace(/[\s・]/g,'').toLowerCase()
    .replace(/スキー場$/,'滑雪场').replace(/滑雪場$/,'滑雪场')
    .replace(/湯/g,'汤').replace(/[沢澤]/g,'泽').replace(/島/g,'岛')
    .replace(/公園$/,'公园').replace(/博物館$/,'博物馆').replace(/水族館$/,'水族馆');
}

function linkedIdeas(places:StudioPlace[],reserved:Set<string>,scheduled:Set<string>) {
  const groups=new Map<string,StudioPlace[]>();
  for(const p of places){
    const key=localName(p.name);
    if(key.length<6||!/(滑雪场|公园|博物馆|水族馆)$/.test(key))continue;
    const group=groups.get(key)||[];
    group.push(p);groups.set(key,group);
  }
  const links=new Map<StudioPlace,StudioPlace>(),hide=new Set<StudioPlace>();
  for(const [key,pair] of groups){
    if(pair.length!==2)continue;
    const stop=pair.find(p=>scheduled.has(p.key)),idea=pair.find(p=>!reserved.has(p.key));
    if(!stop||!idea||idea.turn===stop.turn||idea.at>stop.at||idea.key===stop.key||
        !/^(日本|Japan)$/i.test(stop.region)||stop.kind||stop.name!==stop.local||
        !/[市町村区県县]$/.test(idea.region)||idea.name!==stop.name||
        idea.name===idea.local||localName(idea.local)!==key)continue;
    const {profile,point}=idea;
    if(idea.sources.length||profile.photos.length||profile.links?.length||profile.booking||
       profile.address||profile.ideaProof!==null||idea.pinLabel||point.lat!=null||
       point.lon!=null||point.placeId||point.personalPin||stop.point.personalPin)continue;
    const rounds=[...new Set([...(stop.rounds||[stop.turn]),...(idea.rounds||[idea.turn])])];
    links.set(stop,{...stop,rounds,earlierIdea:{key:idea.key,turn:idea.turn}});
    hide.add(idea);
  }
  return hide.size?places.filter(p=>!hide.has(p)).map(p=>links.get(p)||p):places;
}

// Keep the original result in conversation history and in any other days
// that still use it, but not as a second address in the finished handbook.
export function currentVenues(plan:TripPlan|undefined,places:StudioPlace[],keep:string[]=[]){
  if(!plan)return places;
  const used=new Set(keep),retired=new Set<string>(),scheduled=new Set<string>();
  for(const day of plan.days)for(const {journey} of day.items){
    if(journey?.placeKey){
      used.add(journey.placeKey);
      if(journey.mode==='visit')scheduled.add(journey.placeKey);
    }
    for(const key of journey?.priorVenues||[])retired.add(key);
  }
  const active=retired.size?places.filter(p=>!retired.has(p.key)||used.has(p.key)):places;
  return scheduled.size?linkedIdeas(active,used,scheduled):active;
}
export function venueUpdates(plan:TripPlan|undefined,studio:Studio,places:StudioPlace[]){
  if(!plan)return [];
  const turns=new Map(studio.turns.map((t,i)=>[t.id,i]));
  const accepted=turns.get(studio.activePlanId||'')??-1;
  const names=new Map(places.map(p=>[p.key,p]));
  return plan.days.flatMap((d,day)=>{
    const seen=new Set<string>();
    return d.items.flatMap(t=>{
      const j=t.journey;
      if(!j?.placeKey||j.mode!=='visit'||seen.has(j.placeKey))return [];
      const prior=names.get(j.placeKey);
      if(!prior||!touches(t,prior))return [];
      seen.add(prior.key);
      const after=Math.max(accepted,turns.get(prior.turn)??-1);
      const next=places.find(p=>p.key!==prior.key&&(turns.get(p.turn)??-1)>after&&
        streetLine(p.profile.address||'')&&addressCandidate(prior,p));
      if(!next)return [];
      const items=d.items.filter(i=>touches(i,prior));
      const blocked=items.some(i=>!revisable(i))||d.items.some(i=>i.journey?.placeKey===prior.key&&!touches(i,prior));
      return [{day,prior,next,items,blocked,token:JSON.stringify([d.id,prior.key,next.key,next.turn,next.profile.address])}];
    });
  });
}
export function updateVenue(plan:TripPlan,s:Studio,token:string){
  const match=venueUpdates(plan,s,studioPlaces(s)).find(v=>v.token===token);
  if(!match)throw Error('地址或日程已更新，请重新核对。');
  if(match.blocked)throw Error('涉及已锁定的安排、预订或班次，请单独核对。');
  const {day,prior,next,items}=match;
  const target=plan.days[day];
  s.lastAdjustment={revision:plan.revision+1,turn:s.activePlanId,planning:s.planning,days:[structuredClone(target)]};
  // Replace the entire endpoint including provenance. Never retain the old
  // coordinates, provider ID, route geometry or image for a different door.
  const fix=(pt:GoogleNotePoint)=>exact(pt,prior)?{...next.point,address:streetLine(next.profile.address)}:pt;
  for(const t of items){
    const map=t.map!,j=t.journey!;
    t.map={...map,from:fix(map.from),to:map.to&&fix(map.to),stops:map.stops?.map(fix),
      legs:map.legs?.map(leg=>({...leg,coordinates:undefined,railway:undefined}))};
    if(j.placeKey===prior.key){
      j.priorVenues=[...new Set([...(j.priorVenues||[]),prior.key])];
      j.placeKey=next.key;
      const oldPhotos=new Set(prior.profile.photos.map(f=>f.url));
      t.images=t.images.filter(img=>!img.url||!oldPhotos.has(img.url));
    }
    const urls=new Set(j.sources.map(v=>v[2]));
    // Preserve the service/expense reference and any personal edits.
    j.sources=[...j.sources,...next.sources.filter(v=>!urls.has(v[2])).slice(0,2)
      .map(([,title,url],k):[string,string,string]=>['venue-'+next.turn+'-'+k,title,url])];
    t.reviewAddress=true;
  }
  delete target.routeCard;
  return {day,count:items.length};
}
