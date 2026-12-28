import {directionPoint,isAreaPoint} from './areaReference';
import {atlasPlaces} from './atlasPlaces';
import {desktopHost} from '../../integration/desktop';
import type {MapBridge} from '../../integration/mapBridge';
import {locateGoogleNoteStop,searchGoogleNotePlaces} from '../../integration/googlePlacesFrame';
import type {PlaceSearchResult} from '../noteMap';
import type {JourneyReply} from '../noteTimetable';
import {atlasMapMode,validateAtlasRoute,type AtlasMode,type AtlasRouteInput,type AtlasService,type AtlasStop,type GoogleAtlasLeg,type GoogleAtlasStep} from './confirmedRoute';

const coordinatesOf = (points?:number[][]):[number,number][] => points?.length && points.every(p=>
  p.length>=2 && Number.isFinite(p[0]) && Math.abs(p[0])<=180 && Number.isFinite(p[1]) && Math.abs(p[1])<=90)
  ? points.map(([x,y])=>[x,y]) : [];
const normalized = (name:string) => name.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const hasPoint = (p:{lat?:number;lon?:number}) => Number.isFinite(p.lat) && Number.isFinite(p.lon);
function mapsQuery(p:AtlasStop) {
  return !p.placeId && hasPoint(p) && !isAreaPoint(p) ? p.lat+','+p.lon : p.googleName || p.label;
}
function directionUrl(from:AtlasStop,to:AtlasStop,mode:AtlasMode) {
  const url=new URL('https://www.google.com/maps/dir/');
  url.search=new URLSearchParams({api:'1',origin:mapsQuery(from),destination:mapsQuery(to),travelmode:atlasMapMode(mode)}).toString();
  if(from.placeId)url.searchParams.set('origin_place_id',from.placeId);
  if(to.placeId)url.searchParams.set('destination_place_id',to.placeId);
  return url.href;
}

function nearestNamedPlace(stop:AtlasStop,places:PlaceSearchResult[]) {
  const valid=places.filter(hasPoint);
  if(stop.placeId)return valid.find(p=>p.placeId===stop.placeId);
  if(hasPoint(stop)){
    const cos=Math.cos(stop.lat!*Math.PI/180);
    const ranked=valid.map(place=>({place,distance:111320*Math.hypot(place.lat!-stop.lat!,((place.lon!-stop.lon!+540)%360-180)*cos)}))
      .sort((a,b)=>a.distance-b.distance);
    const tolerance=stop.kind==='city'?15000:stop.kind==='airport'?2000:130;
    const metres=ranked[0]?.distance;
    if(metres<tolerance && (stop.kind!=='city' || normalized(stop.label)===normalized(ranked[0].place.label).replace(/[市]$/u,'')) && (!ranked[1] || ranked[1].distance>metres+(metres<=20?12:100)))return ranked[0].place;
  }
  const name=normalized(stop.label);
  const same=valid.filter(p=>normalized(p.label)===name);
  if(same.length===1 && !hasPoint(stop))return same[0];
  // Public Maps redirects a fully qualified query to a single named place. An ambiguous
  // search list is never promoted just because Google placed a result at the top.
  if(!hasPoint(stop) && valid.length===1 && !stop.placeId)return valid[0];
  // A city page can expose a verified city name/URL without a single marker coordinate.
  if(stop.kind==='city' && places.length===1 && normalized(places[0].label)===normalized(stop.label))return places[0];
}

async function resolveStop(stop:AtlasStop,host:MapBridge,hasGuideAnchor=false):Promise<AtlasStop> {
  const originPoint=stop.originPoint || (stop.placeId || /google\./i.test(stop.source || '')
    ? {label:stop.label} : {label:stop.label,lat:stop.lat,lon:stop.lon,region:stop.region});
  const base={...stop,originPoint};
  if(stop.personalPin && hasPoint(stop))return base;
  const resolved={...base,openSource:undefined,personalPin:undefined};
  if(stop.placeId && hasPoint(stop))return resolved;
  if(host.googleNoteMapFrame && typeof document!=='undefined'){
    try{
      const point=await locateGoogleNoteStop(host.googleNoteMapFrame,stop.searchName ? {...stop,label:stop.searchName} : stop,new AbortController().signal);
      // Preserve the selected provider identity. A nearby spelling match in another country must never replace it.
      const samePlace=!stop.placeId || point?.placeId===stop.placeId;
      const nearAnchor=(!hasGuideAnchor&&!stop.openSource) || (point && hasPoint(point) &&
        Math.hypot(point.lat!-stop.lat!,(point.lon!-stop.lon!)*Math.cos(stop.lat!*Math.PI/180))<.015);
      if(point?.placeId && samePlace && nearAnchor)return {...resolved,...point,label:stop.label,googleName:point.label || stop.label};
    }catch{/* A browser-key restriction or offline Places API can still allow public Google Maps. */}
  }
  const query=(stop.searchName || [stop.label,stop.address || stop.region].filter(Boolean).join(', ')).slice(0,200);
  const providers=[host.googleNoteMapFrame && typeof document!=='undefined' ?
    ()=>searchGoogleNotePlaces(host.googleNoteMapFrame!,query,new AbortController().signal,()=>{},true) : undefined,
    host.searchNotePlace ? ()=>host.searchNotePlace!('google',query) : undefined,
    host.searchEgoNotePlaces ? ()=>host.searchEgoNotePlaces!(query) : undefined];
  for(const search of providers) {
    if(!search)continue;
    try{
      const match=nearestNamedPlace(stop,await search());
      if(match)return {...resolved,lat:match.lat ?? stop.lat,lon:match.lon ?? stop.lon,placeId:match.placeId,googleName:match.label,address:match.address || stop.address};
    }catch{/* Remaining providers can still resolve this same stop. */}
  }
  return base;
}

// Public Maps may offer a different train, or combine a requested train with a bus.
// A named service is confirmed only when every motorized step belongs to it.
function matchesTransitChoice(choice:AtlasService, steps: {mode?:string;service?:string}[]) {
  const rides=steps.filter(step=>step.mode && step.mode!=='walking');
  const label=choice.label?.normalize('NFKC') ?? '';
  const bus=choice.mode==='bus' && label.match(/(?:^|[^0-9])(\d+)(?:\s*(?:[号號路番]|系[統统])|$)/)?.[1];
  const rail=choice.mode==='rail' && (
    /京[阪坂]|keihan/i.test(label) ? /京[阪坂]|鴨東|鸭东|keihan|(?:^|[^a-z])[oō]t[oō] line/i :
    /叡山|睿山|eizan/i.test(label) ? /叡山|睿山|叡電|鞍馬線|鞍马线|eizan|kurama line/i : undefined);
  if (!bus && !rail) return rides.some(step=>step.mode===choice.mode);
  return rides.length>0 && rides.every(step=>{
    const service=step.service?.normalize('NFKC') || '';
    return step.mode===choice.mode && (rail ? rail.test(service) : service.match(/\d+/)?.[0]===bus);
  });
}

function readRoute(reply:JourneyReply,choice:AtlasService):Partial<GoogleAtlasLeg>|undefined {
  if(reply.source!=='Google Maps')return;
  const requested=choice.mode;
  const byDefault=[...reply.routes].sort((a,b)=>Number(!!b.routeLabels?.includes('DEFAULT_ROUTE'))-Number(!!a.routeLabels?.includes('DEFAULT_ROUTE')));
  for(const option of byDefault){
    const steps:GoogleAtlasStep[]=(option.legs || []).flatMap(l=>l.steps || []).map(s=>{
      const vehicle=s.transitDetails?.transitLine?.vehicle?.type || '';
      const line=s.transitDetails?.transitLine;
      const service=[...new Set([line?.nameShort,line?.name].filter(Boolean))].join(' · ') || undefined;
      const mode:AtlasMode=s.travelMode==='WALK'?'walking':s.travelMode==='DRIVE'?'driving':s.travelMode==='BICYCLE'?'cycling':
        vehicle.includes('BUS')?'bus':vehicle==='FERRY'?'ferry':/RAIL|TRAIN|TRAM|SUBWAY|METRO|MONORAIL|FUNICULAR/.test(vehicle)?'rail':'transit';
      const coordinates=coordinatesOf(s.polyline?.geoJsonLinestring?.coordinates);
      return {text:s.navigationInstruction?.instructions || service || '',mode,service,...(coordinates.length>1 && {coordinates})};
    });
    if(['rail','bus','ferry'].includes(requested) && !matchesTransitChoice(choice,steps))continue;
    const coordinates=coordinatesOf(option.polyline?.geoJsonLinestring?.coordinates);
    const duration=option.duration && /^(\d+(?:\.\d+)?)s$/.exec(option.duration);
    if(coordinates.length>1)return {coordinates,steps,status:'verified',distanceMeters:option.distanceMeters,
      durationSeconds:duration ? Number(duration[1]) : undefined};
  }
}

function publicDistance(value?:string){
  const match=value?.replace(/,/g,'').match(/^(\d+(?:\.\d+)?)\s*(公里|千米|米|km|mi|ft|m)$/i);
  return match ? Math.round(Number(match[1])*({km:1000,'公里':1000,'千米':1000,mi:1609.344,ft:.3048}[match[2].toLowerCase()] || 1)) : undefined;
}
function publicDuration(value:string){
  const parts=[...value.matchAll(/(\d+(?:\.\d+)?)\s*(小时|分钟|天|days?|hours?|hrs?|minutes?|mins?)/gi)];
  return parts.length ? parts.reduce((sum,[,n,unit])=>sum+Number(n)*(/^(?:天|d)/i.test(unit)?86400:/^(?:小时|h)/i.test(unit)?3600:60),0) : undefined;
}

async function verifyLeg(from:AtlasStop,to:AtlasStop,service:AtlasService,host:MapBridge):Promise<GoogleAtlasLeg>{
  const base:GoogleAtlasLeg={status:'unavailable',coordinates:[],steps:[],sourceUrl:directionUrl(from,to,service.mode),checkedAt:new Date().toISOString()};
  if(service.mode==='flight')return {...base,status:'unsupported',sourceUrl:'',issue:[from,to].some(s=>s.kind==='city')?'已按城市定位，出发、经停与到达机场待确认；Google Maps 不提供航迹。':'Google Maps 路线服务不提供航迹，机场地点单独核对。'};
  const mode=atlasMapMode(service.mode);
  let issue='Google Maps 暂未提供这段路线。';
  if(host.noteRouteChoices){
    try{
      const result=await host.noteRouteChoices({from:directionPoint(from),to:directionPoint(to),mode,googleOnly:true,
        transitMode:service.mode==='bus'?'BUS':service.mode==='rail'?'RAIL':undefined});
      if([result.geocodingResults?.origin,result.geocodingResults?.destination].some(p=>p?.geocoderStatus?.code))
        throw Error('Google 只能部分匹配地点，请从候选中确认具体站点。');
      const route=readRoute(result,service);
      if(route){
        const sourceUrl=directionUrl({...from,placeId:from.placeId || result.geocodingResults?.origin?.placeId},
          {...to,placeId:to.placeId || result.geocodingResults?.destination?.placeId},service.mode);
        const partial=result.geocodingResults?.origin?.partialMatch || result.geocodingResults?.destination?.partialMatch;
        return {...base,...route,sourceUrl,originPlaceId:from.placeId || result.geocodingResults?.origin?.placeId,
          destinationPlaceId:to.placeId || result.geocodingResults?.destination?.placeId,
          ...(partial && {issue:'Google Maps 已按匹配到的站点规划路线，导航链接使用实际返回的地点 ID。'})};
      }
      issue=result.issue || issue;
    }catch(e){if(e instanceof Error)issue=e.message;}
  }
  if(host.readGoogleAtlasSummary){
    try{
      const record=await host.readGoogleAtlasSummary({origin:mapsQuery(from),destination:mapsQuery(to),
        originPlaceId:from.placeId,destinationPlaceId:to.placeId,mode});
      const filtered=['rail','bus','ferry'].includes(service.mode);
      const primary=filtered ? record?.options.find(option=>matchesTransitChoice(service,option.rides ?? [])) : record?.options[0];
      if(primary){
        // A public route summary supplies distances and times but no geometry.
        return {...base,status:'summary',sourceUrl:record.sourceUrl,checkedAt:record.checkedAt,
          durationSeconds:publicDuration(primary.eta),distanceMeters:publicDistance(primary.length),
          steps:primary.rides?.map(ride=>({text:ride.service,service:ride.service,mode:ride.mode})) || (primary.via?[{text:primary.via}]:[]),issue:'Google Maps 已返回路线摘要，暂缺可绘制轨迹。'};
      }
    }catch(e){if(e instanceof Error)issue=e.message;}
  }
  return {...base,issue};
}

async function pooled<T,R>(items:T[],work:(item:T,index:number)=>Promise<R>) {
  const result=new Array<R>(items.length);
  let index=0;
  async function next(){while(index<items.length){const i=index++;result[i]=await work(items[i],i);}}
  await Promise.all(Array.from({length:Math.min(items.length,3)},next));
  return result;
}

const inFlight=new Map<string,Promise<AtlasRouteInput>>();
/** One provider pass for a confirmed card, shared by editor, itinerary and expanded map. */
export function resolveGoogleAtlasRoute(route:AtlasRouteInput,options:{force?:boolean}={}):Promise<AtlasRouteInput>{
  validateAtlasRoute(route);
  const key=JSON.stringify([route.title,route.stops,route.legs,route.instructions,route.season]);
  const existing=inFlight.get(key);
  if(existing && !options.force)return existing;
  const task=(async()=>{
    const host:MapBridge=(typeof window!=='undefined' && desktopHost()) || {};
    // Settings status describes enrollment. The native provider decides whether a passive
    // query can use its current credential, including credentials loaded for this session.
    const locations=route.stops.map(({label,googleName,searchName,lat,lon,landmark,placeId,address})=>({label,googleName,searchName,lat,lon,landmark,placeId,address,activity:route.instructions?.split(/[。；;\n]/).find(part=>part.includes(label))}));
    const guides=await host.atlasArtGuides?.({stops:locations,season:route.season}).catch(()=>[]);
    const stops=await pooled(route.stops,(stop,index)=>{
      // Previously saved trips used the village for both a destination and its nearby bus terminal.
      const original=route.legs[index-1]?.mode==='bus' && stop.kind==='village' &&
        atlasPlaces.find(p=>p.label===stop.label && p.transitStop);
      const terminal=original && atlasPlaces.find(p=>p.id===original.transitStop);
      const anchor=guides?.[index]?.anchor;
      if(!terminal && !stop.placeId && !hasPoint(stop) && anchor) {
        const withAnchor={...stop,lat:anchor.lat,lon:anchor.lon,searchName:stop.searchName||anchor.label,source:stop.source||anchor.source};
        return resolveStop(withAnchor,host,true);
      }
      return resolveStop(terminal ? {...terminal,id:stop.id} : stop,host);
    });
    const legs=await pooled(route.legs,async(leg,i)=>{
      const verify=(service:AtlasService)=>verifyLeg(stops[i],stops[i+1],service,host);
      const google=await verify(leg);
      const alternatives=leg.alternatives && await pooled(leg.alternatives,async choice=>({...choice,google:await verify(choice)}));
      return {...leg,google,...(alternatives && {alternatives})};
    });
    const matchedStops=stops.map((stop,i)=>{
      if(stop.placeId||stop.personalPin)return stop;
      const ids=new Set([legs[i-1]?.google.destinationPlaceId,legs[i]?.google.originPlaceId].filter((id):id is string=>!!id));
      return ids.size===1 ? {...stop,placeId:[...ids][0],openSource:undefined} : stop;
    });
    return {...route,stops:matchedStops,legs};
  })();
  inFlight.set(key,task);
  const release=()=>{if(inFlight.get(key)===task)inFlight.delete(key);};
  void task.then(release,release);
  return task;
}
