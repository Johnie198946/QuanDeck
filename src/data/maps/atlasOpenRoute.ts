import {desktopHost} from '../../integration/desktop';
import {atlasPlaces} from './atlasPlaces';
import {kansaiTransitReference} from './atlasKansaiTransit';
import type {AtlasRouteInput} from './confirmedRoute';
import type {LonLat} from './atlasProjection';
import {routeShape} from './networkGeometry';
import type {AtlasGeography} from './routeAtlasTypes';
export interface ArtGrounding {
  points:(LonLat|undefined)[];
  regions:string[];
  names:string[];
  tracks:AtlasGeography['tracks'];
}

async function openData(url:string) {
  const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('公开地理服务暂不可用');
  return response.json();
}
async function browserPlace(name:string):Promise<{coordinate:LonLat;region?:string;label?:string}|null>{
  const url=new URL('https://photon.komoot.io/api/');url.searchParams.set('q',name);url.searchParams.set('limit','1');
  const result=(await openData(url.href)).features?.[0];
  if(result?.geometry?.coordinates?.length!==2)return null;
  return {coordinate:result.geometry.coordinates,label:result.properties?.name,region:[result.properties?.city,result.properties?.state,result.properties?.country].filter(Boolean).join(', ')};
}
export async function browserTrack(from:LonLat,to:LonLat,mode:string,service?:string):Promise<LonLat[]>{
  if(['rail','bus','ferry','transit'].includes(mode)){
    const {publicTransitShape}=await import('../../../desktop/app/public-transit-shape.mjs');
    return publicTransitShape(from,to,mode,service);
  }
  if(!['driving','walking','cycling'].includes(mode))return [];
  const profile=mode==='driving'?'car':mode==='walking'?'foot':'bike';
  const hosts=['https://routing.openstreetmap.de/routed-'+profile+'/route/v1/'+(mode==='driving'?'driving':profile)+'/'];
  if(mode==='driving')hosts.push('https://router.project-osrm.org/route/v1/driving/');
  for(const host of hosts){
    try{const result=await openData(host+[from,to].map(c=>c.join(',')).join(';')+'?overview=full&geometries=geojson');
      const path=result.routes?.[0]?.geometry?.coordinates;
      if(result.code==='Ok'&&routeShape(path,from,to))return path;
    }catch{/* Next service uses the same OSM transport profile. */}
  }
  return [];
}
/** Uses the verified position only for a local identity check. The returned drawing data is independently sourced. */
export function consistentAtlasPosition(candidate:LonLat,reference?:LonLat,regional=false){
  if(candidate.some(n=>!Number.isFinite(n))||Math.abs(candidate[0])>180||Math.abs(candidate[1])>85.052)return false;
  if(!reference)return true;
  const rad=Math.PI/180,deltaLat=(candidate[1]-reference[1])*rad,deltaLon=(candidate[0]-reference[0])*rad;
  const hav=Math.sin(deltaLat/2)**2+Math.cos(candidate[1]*rad)*Math.cos(reference[1]*rad)*Math.sin(deltaLon/2)**2;
  const km=12742*Math.asin(Math.min(1,Math.sqrt(hav)));
  return km<=(regional?25:5);
}
export async function independentGrounding(route:AtlasRouteInput):Promise<ArtGrounding> {
  const host=desktopHost();
  const catalog=route.stops.map(stop=>atlasPlaces.find(place=>place.id===stop.id.split('#')[0]||place.label===stop.label||place.aliases.includes(stop.label)));
  const locations=await Promise.all(route.stops.map(async (stop,i)=>{
    const original=stop.originPoint;
    const local=catalog[i];
    const name=local?.label||original?.label||stop.label;
    const googleSource=!!stop.placeId||!!stop.googleName||/google\.|goo\.gl/i.test(stop.source??'');
    const region=original?.region||local?.region||(!googleSource?stop.region:'')||'';
    const known:LonLat|undefined=stop.lon!==undefined&&stop.lat!==undefined?[stop.lon,stop.lat]:undefined;
    const regional=stop.kind==='city'||stop.kind==='district';
    const guide=stop.travelGuide?.anchor;
    if(guide && consistentAtlasPosition([guide.lon,guide.lat],known,regional))
      return {coordinate:[guide.lon,guide.lat] as LonLat,label:guide.label,region};
    const coords=original?.lat!==undefined&&original.lon!==undefined?original:local??(!original&&!googleSource?stop:undefined);
    if(coords?.lat!==undefined&&coords.lon!==undefined){
      const candidate:LonLat=[coords.lon,coords.lat];
      if(consistentAtlasPosition(candidate,known,regional))return {coordinate:candidate,label:name,region};
    }
    // The search gets the original name and an authored or catalogued region. Google address, ID and GPS stay local.
    const term=[original?.label||name,region].filter(Boolean).join(', ');
    const found=await (host?.atlasArtPlace?host.atlasArtPlace(term):browserPlace(term)).catch(()=>null);
    if(!found||!consistentAtlasPosition(found.coordinate,known,regional)||googleSource&&!found.label)
      return {coordinate:undefined,label:name,region:''};
    return {coordinate:found.coordinate,label:found.label||name,region:found.region||region};
  }));
  const runs=route.legs.map((leg,index)=>[leg,...leg.alternatives??[]].map(service=>
    kansaiTransitReference(locations[index].coordinate,locations[index+1].coordinate,service,catalog[index]?.id,catalog[index+1]?.id)));
  const primary=(legIndex:number)=>route.legs[legIndex]?.alternatives?.length?undefined:runs[legIndex]?.[0];
  const tracks=(await Promise.all(route.legs.flatMap((leg,index)=>[leg,...leg.alternatives??[]].map(async(service,option)=>{
    const run=runs[index][option];
    if(run)return {leg:index,option,points:run.points,source:'osm-transit' as const,publicService:{
      name:run.service,relation:run.relation,version:run.version,boarding:run.boarding,alighting:run.alighting
    }};
    // A district is an area. A walk after alighting starts at the actual platform.
    const from=(service.mode==='walking'&&primary(index-1)?.alight)||locations[index].coordinate;
    const to=(service.mode==='walking'&&primary(index+1)?.board)||locations[index+1].coordinate;
    if(!from||!to)return;
    if(service.mode==='flight')return {leg:index,option,points:[from,to],source:'schematic' as const};
    const transit=['rail','bus','transit','ferry'].includes(service.mode);
    const rides=[...new Set(service.google?.steps.filter(step=>step.service&&step.mode!=='walking').map(step=>step.service!.normalize('NFKC').trim()))];
    // A transfer itinerary has no single line serving both ends. Some public summaries
    // combine two bus numbers in one text field without identifying the transfer stop.
    if(transit&&(rides.length>1||service.mode==='bus'&&new Set(rides[0]?.match(/\d+/g)).size>1))
      return {leg:index,option,points:[] as LonLat[],source:'schematic' as const};
    const serviceName=transit&&rides.length===1?rides[0]:service.label;
    if(service.mode==='rail'){
      const {kyotoRailAlignment}=await import('../../../desktop/app/kyoto-rail-reference.mjs');
      const rail=kyotoRailAlignment(from,to,serviceName);
      if(routeShape(rail,from,to))return {leg:index,option,points:rail,source:'mlit' as const};
    }
    const mode=service.mode==='taxi'?'driving':service.mode;
    const points=await (host?.atlasArtTrack?host.atlasArtTrack({from,to,mode,service:serviceName}):browserTrack(from,to,mode,serviceName)).catch(()=>[]);
    if(routeShape(points,from,to))return {leg:index,option,points,source:transit?'osm-transit' as const:'osrm' as const};
    return {leg:index,option,points:[] as LonLat[],source:'schematic' as const};
  })))).filter((entry):entry is NonNullable<typeof entry>=>!!entry);
  const points=locations.map((p,i)=>route.stops[i].kind==='district'
    ? primary(i-1)?.alight??primary(i)?.board??p.coordinate : p.coordinate);
  return {points,regions:[...new Set(locations.map(p=>p.region).filter(Boolean))],names:locations.map(p=>p.label),tracks};
}
