import {isAreaPoint} from './areaReference';
import {desktopHost} from '../../integration/desktop';
import {routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute} from '../noteMap';
import type {LonLat} from './atlasProjection';
import {mapLineStyle,type LineStyle} from '../../../desktop/app/trip-map-link.mjs';

export const railSource='https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
export const railCredit='国土交通省「国土数値情報（鉄道）2025」加工';
export const railLicence='https://creativecommons.org/licenses/by/4.0/';
export interface PublicPath {localOnly?:boolean;railway?:string;points:LonLat[];mode:string;schematic:boolean;leg:number;style?:LineStyle}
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
// An ordered list keeps the return visit. The marker at the original location
// describes both visits so it cannot cover another marker in the same spot.
export function publicTripLayers(route:GoogleNoteRoute){
  const stops=routeStops(route);
  const pins:TripPin[]=[],missing:number[]=[],paths:PublicPath[]=[];
  for(const [index,p] of stops.entries()){
    if(!usableTripPoint(p)){missing.push(index);continue}
    const same=pins.find(v=>p.lat===v.lat&&p.lon===v.lon);
    if(same)same.visits.push(index);
    else pins.push({label:p.label,lat:p.lat,lon:p.lon,visits:[index]});
  }
  for(const [leg,l] of routeLegs(route).entries()){
    const a=stops[l.from],b=stops[l.to];
    if(!a||!b||l.googleOnly||!usableTripPoint(a)||!usableTripPoint(b)||a.lon===b.lon&&a.lat===b.lat)continue;
    const mode=l.mode==='bicycling'?'cycling':l.transitMode==='RAIL'?'rail':l.transitMode==='BUS'?'bus':l.mode;
    const track=l.railway;
    const joins=(p:LonLat,q:GoogleNotePoint)=>Math.hypot((p[0]-q.lon!)*Math.cos(p[1]*Math.PI/180),p[1]-q.lat!)<.006;
    if(a.personalPin||b.personalPin||isAreaPoint(a)||isAreaPoint(b)){
      paths.push({leg,mode,points:[[a.lon,a.lat],[b.lon,b.lat]],schematic:true,localOnly:true});
    }else if(mode==='rail'&&l.mode==='transit'&&track?.edition==='N02-25'&&Array.isArray(track.points)&&track.points.length>=2&&
        track.points.length<=640&&track.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>120&&p[0]<154&&p[1]>20&&p[1]<47)&&
        joins(track.points[0],a)&&joins(track.points.at(-1)!,b)){
      paths.push({leg,mode,points:track.points,railway:track.line,schematic:false});
    }else paths.push({leg,mode,points:[[a.lon,a.lat],[b.lon,b.lat]],schematic:true});
    if(l.style)paths.at(-1)!.style=mapLineStyle(mode,l.style);
  }
  return {pins,missing,paths};
}
const tracks=new Map<string,Promise<LonLat[]>>();
const close=(a:LonLat,b:LonLat)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.014;
export async function publicPath(path:PublicPath):Promise<PublicPath>{
  const lookup=desktopHost()?.atlasArtTrack;
  if(path.localOnly||!path.schematic||!lookup||path.mode==='transit')return path;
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
  return routeStops(route).map(({label},index)=>{
    const leg=legs.get(index);
    const via=!index||!leg?'':leg.mode==='walking'?'步行':leg.mode==='driving'?'驾车':
      leg.mode==='bicycling'?'骑行':leg.transitMode==='BUS'?'公交':leg.transitMode==='RAIL'?'铁路':'公共交通';
    return {index,label,via};
  });
}
