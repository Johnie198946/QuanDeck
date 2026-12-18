import {desktopHost} from '../../integration/desktop';
import {routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute} from '../noteMap';
import type {LonLat} from './atlasProjection';

export interface PublicPath {points:LonLat[];mode:string;schematic:boolean;leg:number}
export interface TripPin {label:string;lat:number;lon:number;visits:number[]}
export function usableOpenPoint(p:GoogleNotePoint):p is GoogleNotePoint&{lat:number;lon:number}{
  return !!p.openSource&&!p.placeId&&/^https:\/\/(?:www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$|(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/)/.test(p.openSource)
    &&Number.isFinite(p.lat)&&Math.abs(p.lat!)<=85.05&&Number.isFinite(p.lon)&&Math.abs(p.lon!)<=180;
}
// An ordered list keeps the return visit. The marker at the original location
// describes both visits so it cannot cover another marker in the same spot.
export function publicTripLayers(route:GoogleNoteRoute){
  const stops=routeStops(route);
  const pins:TripPin[]=[],missing:number[]=[],paths:PublicPath[]=[];
  for(const [index,p] of stops.entries()){
    if(!usableOpenPoint(p)){missing.push(index);continue}
    const same=pins.find(v=>p.lat===v.lat&&p.lon===v.lon);
    if(same)same.visits.push(index);
    else pins.push({label:p.label,lat:p.lat,lon:p.lon,visits:[index]});
  }
  for(const [leg,l] of routeLegs(route).entries()){
    const a=stops[l.from],b=stops[l.to];
    if(!a||!b||l.googleOnly||!usableOpenPoint(a)||!usableOpenPoint(b)||a.lon===b.lon&&a.lat===b.lat)continue;
    const mode=l.mode==='bicycling'?'cycling':l.transitMode==='RAIL'?'rail':l.transitMode==='BUS'?'bus':l.mode;
    paths.push({leg,mode,points:[[a.lon,a.lat],[b.lon,b.lat]],schematic:true});
  }
  return {pins,missing,paths};
}
const tracks=new Map<string,Promise<LonLat[]>>();
const close=(a:LonLat,b:LonLat)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.014;
export async function publicPath(path:PublicPath):Promise<PublicPath>{
  const lookup=desktopHost()?.atlasArtTrack;
  if(!lookup||path.mode==='transit')return path;
  const [from,to]=path.points;
  const mode=path.mode;
  const key=JSON.stringify([from,to,mode]);
  let found=tracks.get(key);
  if(!found){
    found=lookup({from,to,mode}).catch(()=>[]);
    if(tracks.size>120)tracks.delete(tracks.keys().next().value!);
    tracks.set(key,found);
  }
  const result=await found;
  if(!result?.length){tracks.delete(key);return path}
  if(result.length<3||result.length>40000||!result.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)&&Math.abs(pair[0])<=180&&Math.abs(pair[1])<86)||
     !close(from,result[0])||!close(to,result[result.length-1]))return path;
  return {...path,points:result,schematic:false};
}

// Without coordinates only the recorded stop order is known. Do not infer a
// connection between days, a distance, a travel mode or the shape of a road.
export function stopSequence(route:GoogleNoteRoute){
  if(!route.showSequence)return [];
  const legs=new Map(routeLegs(route).filter(l=>l.to===l.from+1).map(l=>[l.to,l]));
  return routeStops(route).map(({label},index)=>{
    const leg=legs.get(index);
    const via=!index||!leg?'':leg.mode==='walking'?'步行':leg.mode==='driving'?'驾车':
      leg.mode==='bicycling'?'骑行':leg.transitMode==='BUS'?'公交':leg.transitMode==='RAIL'?'铁路':'公共交通';
    return {index,label,via};
  });
}
