import {railStationQuery} from '../../../desktop/app/rail-stop-name.mjs';
import {travelHub} from '../../../desktop/app/travel-route-policy.mjs';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import {scheduledTransit} from './atlasKansaiTransit';
import type {MapBridge} from '../../integration/mapBridge';
import {routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute,type RailwayTrack} from '../noteMap';
import {railSource,routeShape,usableOpenPoint,railSections,validSections} from './publicTrip';

type Lookup=NonNullable<MapBridge['itineraryRail']>;
type Query=Parameters<Lookup>[0][number];
type RecordSet=NonNullable<Awaited<ReturnType<Lookup>>>;
type Pair={index:number;from:number;to:number;query:Query};
const position=(p:GoogleNotePoint):[number,number]|undefined=>usableOpenPoint(p)?[p.lon,p.lat]:undefined;
const eligible=(p:GoogleNotePoint)=>p&&!p.personalPin&&!p.placeId&&(!p.address||usableOpenPoint(p))&&
  (!p.openSource&&p.lon==null&&p.lat==null||usableOpenPoint(p)&&p.lon>122&&p.lon<154&&p.lat>24&&p.lat<46)&&
  /[駅站]$/u.test(p.label)&&!!railStationQuery(p.label)?.plain;
function japanese(label:string){
  return label.endsWith('駅')||!!travelHub(label)||destinationArea(label.slice(0,-1))?.country==='日本';
}
export function stationPairs(route:GoogleNoteRoute):Pair[]{
  if(!route.itinerary||route.itinerary.localOnly)return [];
  const stops=routeStops(route);
  return routeLegs(route).flatMap((l,index)=>{
    const a=stops[l.from],b=stops[l.to];
    if(l.googleOnly||l.crossing||l.mode!=='transit'||l.transitMode!=='RAIL'||l.railway||railSections.has(l)||
      !eligible(a)||!eligible(b)||scheduledTransit(l,a,b)||!route.itinerary?.japanRail&&(!japanese(a.label)||!japanese(b.label)))return [];
    const hint=l.label||'';
    const service=/新[幹干][線线]|shinkansen/iu.test(hint)?'新幹線':/JR|ＪＲ/iu.test(hint)?'JR':'';
    const query:Query=[a.label,b.label,service];
    return [{index,from:l.from,to:l.to,query}];
  });
}

// The published N02 geometry is immutable. Keep a small in-memory window of
// verified station pairs so day changes and export can reuse the same line.
// Never cache an itinerary, address, unverified lookup or failed match.
const verified=new Map<string,RecordSet>();
function pairKey(pair:Pair,stops:GoogleNotePoint[]){
  return JSON.stringify([pair.query,position(stops[pair.from]),position(stops[pair.to])]);
}
export function cachedRail(route:GoogleNoteRoute){
  if(!verified.size)return route;
  const stops=routeStops(route);
  const pairs:Pair[]=[],tracks:RecordSet['tracks']=[],partial:NonNullable<RecordSet['partial']>=[];
  const points=new Map<string,RecordSet['points'][number]>();
  for(const pair of stationPairs(route)){
    const data=verified.get(pairKey(pair,stops));
    if(!data)continue;
    for(const p of data.points)points.set(p.name,p);
    if(data.tracks[0])tracks.push({...data.tracks[0],k:pairs.length});
    else if(data.partial?.[0])partial.push({...data.partial[0],k:pairs.length});
    pairs.push(pair);
  }
  return pairs.length?apply(route,pairs,{tracks,partial,points:[...points.values()]},false):route;
}

// Only an unambiguous public station may replace a missing display point.
// Never convert a rail endpoint into a city, venue, hotel or user pin.
function apply(route:GoogleNoteRoute,pairs:Pair[],data:RecordSet,remember=true){
  const stops=routeStops(route).slice(),legs=routeLegs(route).slice();
  const place=(index:number)=>{
    const p=stops[index];
    if(usableOpenPoint(p))return;
    const matches=data.points.filter(t=>t.name===p.label&&t.reference===railSource);
    if(matches.length!==1)return;
    const xy=matches[0].xy;
    if(!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite)||
      xy[0]<122||xy[0]>154||xy[1]<24||xy[1]>46)return;
    stops[index]={...p,kind:'station',openSource:railSource,lon:xy[0],lat:xy[1]};
  };
  pairs.forEach(({index,from,to,query},k)=>{
    place(from);place(to);
    const a=position(stops[from]),b=position(stops[to]);
    if(!a||!b)return;
    const same=(t:{k:number;edition:string;labels:string[]})=>t.k===k&&t.edition==='N02-25'&&
      t.labels?.[0]===query[0]&&t.labels[1]===query[1];
    const matches=data.tracks.filter(same);
    const partial=Array.isArray(data.partial)?data.partial.filter(same):[];
    if(matches.length+partial.length!==1)return;
    const entry:RecordSet={points:[],tracks:[]};
    const record={k:0,labels:query.slice(0,2)};
    if(matches.length){
      const {points,line,company,edition}=matches[0];
      if(!line||!company||!routeShape(points,a,b)||points.length>640||
        points.some(([x,y])=>x<120||x>154||y<20||y>47))return;
      const railway:RailwayTrack={points,line,company,edition};
      legs[index]={...legs[index],railway};
      entry.tracks.push({...railway,...record});
    }else{
      const {pieces,line,company,edition}=partial[0];
      if(!line||!company||!validSections(pieces,a,b))return;
      legs[index]={...legs[index]};
      railSections.set(legs[index],{pieces,line,company,edition});
      entry.partial=[{pieces,line,company,edition,...record}];
    }
    if(remember){
      const key=pairKey(pairs[k],routeStops(route));
      const stations=[from,to].flatMap(i=>{
        const {label,openSource}=stops[i];
        return openSource===railSource?[{name:label,xy:position(stops[i])!,reference:railSource}]:[];
      });
      if(verified.size>=120)verified.delete(verified.keys().next().value!);
      verified.set(key,{...entry,points:stations});
    }
  });
  return {...route,from:stops[0],stops,legs};
}

export async function resolveRail(route:GoogleNoteRoute,lookup:Lookup,active=()=>true){
  const pairs=stationPairs(route);
  let result=route;
  for(let i=0;i<pairs.length&&active();i+=48){
    const batch=pairs.slice(i,i+48);
    const data=await lookup(batch.map(p=>p.query)).catch(()=>undefined);
    if(!active())return route;
    if(data&&Array.isArray(data.points)&&Array.isArray(data.tracks))result=apply(result,batch,data);
  }
  return result;
}
