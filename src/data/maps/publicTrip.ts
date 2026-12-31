import {flightPins} from './airportReference';
import {scheduledTransit} from './scheduledTransit';
import {isAreaPoint} from './areaReference';
import {desktopHost} from '../../integration/desktop';
import {routeLegs,routeStops,mapNodes,nodeLabel,type RailSections,type GoogleNoteLeg,type GoogleNotePoint,type GoogleNoteRoute} from '../noteMap';
import type {LonLat} from './atlasProjection';
import {meters,routeShape} from './networkGeometry';
export {routeShape} from './networkGeometry';
import {mapLineStyle,type LineStyle} from '../../../desktop/app/trip-map-link.mjs';

export const railSource='https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
export const railCredit='国土交通省「国土数値情報（鉄道）2025」加工';
export const railLicence='https://creativecommons.org/licenses/by/4.0/';
// Discontinuous evidence is display-only and never serialized into a plan.
export const railSections=new WeakMap<GoogleNoteLeg,RailSections>();
export interface PublicPath {relation?:number;partial?:true;localOnly?:boolean;railway?:string;points:LonLat[];mode:string;schematic:boolean;leg:number;style?:LineStyle}
export interface PathRequest {
  leg:number;from:LonLat;to:LonLat;mode:string;style?:LineStyle;
}
export interface TripPin {label:string;lat:number;lon:number;visits:number[]}
export const associationRecord=(source?:string)=>!!source&&/^https:\/\/www\.japan47go\.travel\/ja\/detail\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(source);
export const lodgingRecord=(source?:string)=>!!source&&/^https:\/\/travel\.rakuten\.co\.jp\/HOTEL\/[1-9]\d{1,7}\/rtmap\.html$/.test(source);
export function venueSource(p:GoogleNotePoint){
  if(!p.venueRecord||p.placeId||!p.address||!p.openSource||!/^https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[a-z0-9_.%/-]*)?$/i.test(p.openSource))return;
  const domain=p.openSource.slice(8).split('/')[0];
  if(!/(?:^|\.)(?:google|maps|googleapis|googleusercontent|goo\.gl|apple|amap|baidu)(?:\.|$)/i.test(domain))return p.openSource;
}
export function usableOpenPoint(p:GoogleNotePoint):p is GoogleNotePoint&{lat:number;lon:number}{
  return !!p.openSource&&!p.placeId&&(p.openSource===railSource||
    ((associationRecord(p.openSource)||lodgingRecord(p.openSource)||venueSource(p))&&p.lat!>=24&&p.lat!<=46&&p.lon!>=122&&p.lon!<=154)||/^https:\/\/(?:www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$|(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/)/.test(p.openSource))
    &&Number.isFinite(p.lat)&&Math.abs(p.lat!)<=85.05&&Number.isFinite(p.lon)&&Math.abs(p.lon!)<=180;
}
export function usableTripPoint(p:GoogleNotePoint):p is GoogleNotePoint&{lat:number;lon:number}{
  return usableOpenPoint(p)||p.personalPin===true&&!p.openSource&&!p.placeId&&
    Number.isFinite(p.lat)&&Math.abs(p.lat!)<=85.05&&Number.isFinite(p.lon)&&Math.abs(p.lon!)<=180;
}
// Route requests are never a drawable layer. Only a checked network shape
// or a recorded flight can populate paths, including while a lookup is pending.
export function validSections(pieces:RailSections['pieces'],a:LonLat,b:LonLat){
  return Array.isArray(pieces)&&pieces.length>0&&pieces.length<=20&&
    pieces.every((p,i)=>Array.isArray(p)&&p.length<=640&&routeShape(p,!i?a:undefined,i===pieces.length-1?b:undefined)&&
      p.every(([x,y])=>x>120&&x<154&&y>20&&y<47)&&(!i||meters(pieces[i-1].at(-1)!,p[0])<1500))&&
    pieces.reduce((n,p)=>n+p.length,0)<=640;
}
// Keep verified open-data geometry in memory only. Offline readers and exports
// may reuse the same ordered endpoints and mode without a second network call.
const tracks=new Map<string,{job:Promise<LonLat[]>;verified?:LonLat[]}>();
const trackKey=(from:LonLat,to:LonLat,mode:string)=>JSON.stringify([from,to,mode]);
export function publicTripLayers(route:GoogleNoteRoute,readCached=false){
  const stops=routeStops(route),airports=flightPins(route);
  const pins:TripPin[]=[],missing:number[]=[],paths:PublicPath[]=[],requests:PathRequest[]=[];
  const nodes=mapNodes(route);
  const hubs=new Map<string,TripPin[]>();
  for(const node of nodes){
    const index=node.stop,point=stops[index];
    const p=airports.get(index)??(point&&usableTripPoint(point)?point:undefined);
    if(!p){missing.push(index);continue}
    // Only the overview label is shared across nearby stops in the same
    // named hub. The itinerary and every directions request retain each
    // original location. Never move the anchor to a computed centre.
    const hub=route.itinerary?.view==='overview'&&node.hub&&!point.personalPin;
    const nearby=hub?hubs.get(node.label)??[]:[];
    const same=pins.find(v=>p.lat===v.lat&&p.lon===v.lon)??
      nearby.find(v=>meters([v.lon,v.lat],[p.lon,p.lat])<15000);
    const pin=same??{label:nodeLabel(route,node),lat:p.lat,lon:p.lon,visits:[] as number[]};
    pin.visits.push(index);
    if(!same)pins.push(pin);
    if(hub&&!nearby.includes(pin))hubs.set(node.label,[...nearby,pin]);
  }
  if(route.itinerary?.view==='overview'){
    const byIndex=new Map(nodes.map(node=>[node.stop,node]));
    for(const pin of pins){
      if(pin.visits.length===1)continue;
      const grouped=new Map<string,Set<number>>();
      for(const at of pin.visits){
        const {label,day}=byIndex.get(at)!;
        if(!grouped.has(label))grouped.set(label,new Set());
        grouped.get(label)!.add(day+1);
      }
      pin.label=[...grouped].map(([label,days])=>{
        const values=[...days];
        const span=values.length>2&&values.at(-1)!-values[0]===values.length-1?
          'D'+values[0]+'–D'+values.at(-1):values.map(day=>'D'+day).join('、');
        return span+' · '+label;
      }).join(' / ');
    }
  }
  for(const [leg,l] of routeLegs(route).entries()){
    const a=stops[l.from],b=stops[l.to];
    if(!a||!b||l.googleOnly)continue;
    const start=airports.get(l.from)??(usableTripPoint(a)?a:undefined);
    const end=airports.get(l.to)??(usableTripPoint(b)?b:undefined);
    if(!start||!end||start.lon===end.lon&&start.lat===end.lat)continue;
    const mode=l.crossing??(l.mode==='bicycling'?'cycling':l.transitMode==='RAIL'?'rail':l.transitMode==='BUS'?'bus':l.mode);
    const from:LonLat=[start.lon,start.lat],to:LonLat=[end.lon,end.lat];
    if(mode==='flight'){
      paths.push({leg,mode,points:[from,to],schematic:true,localOnly:true});
      continue;
    }
    if(airports.has(l.from)||airports.has(l.to)||a.personalPin||b.personalPin||isAreaPoint(a)||isAreaPoint(b))continue;
    const track=l.railway;
    const style=l.style&&mapLineStyle(mode,l.style);
    const run=route.itinerary&&scheduledTransit(l,a,b);
    if(run&&routeShape(run.points,from,to)){
      paths.push({leg,mode,points:run.points,relation:run.relation,schematic:false,style});
      continue;
    }
    if(mode==='rail'&&l.mode==='transit'&&track?.edition==='N02-25'&&routeShape(track.points,from,to)&&
      track.points.length<=640&&track.points.every(p=>p[0]>120&&p[0]<154&&p[1]>20&&p[1]<47)){
      paths.push({leg,mode,points:track.points,railway:track.line,schematic:false,style});
    }else if(!route.itinerary?.localOnly){
      const points=readCached&&tracks.get(trackKey(from,to,mode))?.verified;
      if(points)paths.push({leg,mode,points,style,schematic:false});
      else{
        const sections=mode==='rail'&&railSections.get(l);
        if(sections&&validSections(sections.pieces,from,to))for(const points of sections.pieces)
          paths.push({leg,mode,points,railway:sections.line,partial:true,schematic:false,style});
        requests.push({leg,mode,from,to,style});
      }
    }
  }
  return {pins,missing,paths,requests};
}

// Keep only the camera bounds different. A flight over a distant region
// must never collapse the plan or remove a leg from the map.
export function groundPins(route:GoogleNoteRoute,pins:TripPin[]):number[] {
  if(!route.itinerary||pins.length<3)return [];
  const legs=routeLegs(route);
  if(!legs.some(leg=>leg.crossing==='flight'))return [];
  const surface=new Set(legs.flatMap(leg=>leg.crossing==='flight'?[]:[leg.from,leg.to]));
  const airOnly=new Set(legs.flatMap(leg=>leg.crossing==='flight'?[leg.from,leg.to]:[]).filter(i=>!surface.has(i)));
  const ground=pins.flatMap((pin,i)=>pin.visits.some(v=>!airOnly.has(v))?[i]:[]);
  return ground.length>1&&ground.length<pins.length?ground:[];
}

export async function publicPath(request:PathRequest):Promise<PublicPath|undefined>{
  const {from,to,mode,leg,style}=request;
  if(!['driving','walking','cycling','rail','bus','transit','ferry'].includes(mode))return;
  const key=trackKey(from,to,mode);
  let found=tracks.get(key);
  if(!found){
    const lookup=desktopHost()?.atlasArtTrack;
    const job=lookup?lookup({from,to,mode}):import('./atlasOpenRoute').then(m=>m.browserTrack(from,to,mode));
    found={job:job.catch(()=>[])};
    if(tracks.size>=120)tracks.delete(tracks.keys().next().value!);
    tracks.set(key,found);
  }
  const result=await found.job;
  const radius=mode==='walking'||mode==='cycling'?150:mode==='driving'?300:650;
  if(!routeShape(result,from,to,radius)){
    if(tracks.get(key)===found)tracks.delete(key);
    return;
  }
  found.verified=result;
  return {leg,mode,style,points:result,schematic:false};
}

// A hotel shown twice is still one marker. Keep the missing stop and
// both visits visible even when we cannot yet draw a path between them.
export function singlePinJourney(route:GoogleNoteRoute){
  if(!route.showSequence||!route.legs?.length||routeStops(route).some(p=>p.placeId))return false;
  const {pins,missing,paths}=publicTripLayers(route);
  return pins.length===1&&missing.length>0&&!paths.length;
}

// Without coordinates only the recorded stop order is known. Do not infer a
// connection between days, a distance, a travel mode or the shape of a road.
export function stopSequence(route:GoogleNoteRoute){
  if(!route.showSequence)return [];
  const legs=new Map(routeLegs(route).filter(l=>l.to===l.from+1).map(l=>[l.to,l]));
  return mapNodes(route).map(node=>{
    const index=node.stop,label=nodeLabel(route,node);
    const leg=legs.get(index);
    const via=!index||!leg||leg.suggested?'':leg.crossing==='flight'?'航班':leg.crossing==='ferry'?'轮船':leg.mode==='walking'?'步行':leg.mode==='driving'?'驾车':
      leg.mode==='bicycling'?'骑行':leg.transitMode==='BUS'?'公交':leg.transitMode==='RAIL'?'铁路':'公共交通';
    return {index,label,via};
  });
}
