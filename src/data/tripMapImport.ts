import {mapLink,mapLineStyle,type LineStyle,type MapMode,type MapStop} from '../../desktop/app/trip-map-link.mjs';
import type {GoogleNoteLeg,GoogleNotePoint,GoogleNoteRoute,RailwayTrack} from './noteMap';
import type {Studio} from './travelStudio';
import type {PlaceDetails} from './tripPlaceCapture';
import {railSource,type TripPin,type PublicPath} from './maps/publicTrip';

type MapSource={url:string;provider:'google'|'amap';checkedAt:string;notice?:string;verification?:'available'|'waiting'};
export type MapStation={name:string;time?:string;platform?:string;lat?:number;lon?:number;rail?:boolean};
export type MapStep={
  style?:LineStyle;
  first?:string;last?:string;interval?:string;instructions?:string[];
  mode:MapMode|'bus'|'rail'|'ferry';from?:MapStation;to?:MapStation;service?:string;
  duration?:string;distance?:string;number?:string;serviceCode?:string;source?:string;count?:string;stops:MapStation[];
  coordinates?:[number,number][];railway?:RailwayTrack;railwayFrom?:MapStation;
};
export type MapOption={
  mode:MapMode;eta:string;via?:string;frequency?:string;distance?:string;date?:string;walking?:string;tag?:string;
  departure?:string;arrival?:string;fare?:string;fareBasis?:string;tolls?:string;taxi?:string;steps:MapStep[];
};
export type NearbyPlace={name:string;rating?:number;lat?:number;lon?:number;url?:string;image?:string};
export type MapRoutePreview=MapSource&{
  kind:'route';stops:MapStop[];mode:MapMode;options:MapOption[];nearby:NearbyPlace[];heading?:string;themes?:string[];
};
export type MapPlacePreview=MapSource&{
  verifiedPoi?:string;
  kind:'place';candidates?:Array<NearbyPlace&{url:string;category?:string;sponsored?:boolean}>;fields:PlaceDetails&{category?:string};photoKey?:string;photoCount?:number;
};
export type MapPreview=MapRoutePreview|MapPlacePreview;
export type SavedMapRoute=MapRoutePreview&{selected:number;version:string};
export const mapProvider=(source:MapSource)=>source.provider==='google'?'Google Maps':'高德地图';
export const routeTitle=(route:Pick<MapRoutePreview,'stops'>)=>route.stops.map(s=>s.label).join(' → ');
export const routePrice=(o:MapOption)=>o.mode==='driving'&&o.tolls?'过路费 '+o.tolls:
  o.fare||(o.mode==='transit'?'票价未提供':o.distance);
export function alternateTwoWheeler(route:MapRoutePreview){
  if(route.provider!=='amap'||!['motorcycling','bicycling'].includes(route.mode))return;
  const link=mapLink(route.url);
  if(link?.kind!=='route'||link.mode!==route.mode)return;
  const url=new URL(link.url);
  if(!/^\/(?:ssr\/)?dir\/?$/.test(url.pathname)||!['3','4'].includes(url.searchParams.get('type')||''))return;
  const motorcycle=route.mode==='motorcycling';
  url.searchParams.set('type',motorcycle?'3':'4');
  // A different tab is a separate query, never a relabelled set of legs.
  url.searchParams.set('policy','0');
  return {label:motorcycle?'改查自行车':'改查摩托车',url:url.href};
}
export function endpointsOnly(route:MapRoutePreview){
  if(route.provider!=='amap'||route.options.length||route.stops.length!==2)return false;
  const input=mapLink(route.url);
  return input?.kind==='route'&&input.mode===route.mode&&input.stops.length===2&&input.stops.every((s,i)=>
    !!s.gcj&&s.lat===route.stops[i].lat&&s.lon===route.stops[i].lon&&s.label===route.stops[i].label);
}

const mapStop=({label,address,placeId,lat,lon}:MapStop):GoogleNotePoint=>({label,address,placeId,lat,lon});
function station(stop:MapStation,service?:MapStep['mode']):GoogleNotePoint{
  const {name:label,lat,lon,rail}=stop;
  // A walking leg may name the next platform. Only assign a type from
  // that service, never infer a train from the existence of a stop.
  const kind=rail||service==='rail'?'车站':service==='bus'?'公交站':service==='ferry'?'码头':undefined;
  return {label,lat,lon,...rail&&lat!=null&&lon!=null&&{openSource:railSource},kind};
}
export function importedRoute(route:Pick<MapRoutePreview,'stops'|'mode'|'options'|'provider'>,index:number):GoogleNoteRoute{
  // The generic map container has four base modes. AMap always renders
  // its own local geometry and vehicle style, without a directions call.
  const roadMode=(mode:MapMode)=>mode==='motorcycling'?'driving':mode;
  const chosen=route.options[index];
  const stops=route.stops.map(mapStop),legs:GoogleNoteLeg[]=[];
  const steps=chosen?.steps||[];
  // Walk instructions often omit both endpoints. Use the adjacent boarding
  // platforms and preserve the order of the original transfers.
  if(steps.length&&stops.length===2){
    const end=stops[1];
    stops.length=1;
    if(steps[0].from?.rail)stops[0]={...station(steps[0].from),label:stops[0].label};
    for(const [i,step] of steps.entries()){
      const next=steps[i+1];
      const terminal=i===steps.length-1;
      const arrival=step.to||next?.from;
      const point=terminal?step.to?.rail?{...station(step.to),label:end.label}:end:
        arrival?station(arrival,step.mode==='walking'?next?.mode:step.mode):route.provider==='amap'&&step.coordinates?.length?
          {label:'换乘点',lon:step.coordinates.at(-1)![0],lat:step.coordinates.at(-1)![1]}:undefined;
      if(!point)continue;
      if(route.provider==='amap'&&!terminal&&point.lat==null&&step.coordinates?.length){
        [point.lon,point.lat]=step.coordinates.at(-1)!;
      }
      const transitMode=step.mode==='rail'?'RAIL':step.mode==='bus'?'BUS':undefined;
      const mode=step.mode==='rail'||step.mode==='bus'||step.mode==='ferry'?'transit':roadMode(step.mode);
      const label=[step.service,step.number].filter(Boolean).join(' · ');
      const style=mapLineStyle(step.mode,step.style);
      // If a provider gives two distinct platforms without a walk step,
      // preserve both, without inventing a ride between them.
      if(i>0&&step.from&&steps[i-1].to&&step.from.name!==steps[i-1].to?.name){
        legs.push({from:stops.length-1,to:stops.length,mode:'walking',label:'换乘',style:mapLineStyle('walking')});
        stops.push(station(step.from,step.mode));
      }
      if(step.railwayFrom){
        legs.push({from:stops.length-1,to:stops.length,mode,label,transitMode,style});
        stops.push(station(step.railwayFrom,step.mode));
      }
      legs.push({from:stops.length-1,to:stops.length,mode,label,transitMode,style,
        railway:step.railway,coordinates:step.railway?.points||step.coordinates});
      stops.push(point);
    }
  }else if(chosen){
    for(let i=1;i<stops.length;i++)legs.push({from:i-1,to:i,mode:roadMode(route.mode),label:chosen.via,style:mapLineStyle(route.mode)});
  }
  return {from:stops[0],to:stops.at(-1),stops,legs,mode:roadMode(route.mode),showSequence:true};
}

// Only for an explicit AMap preview. Neither an open-data claim nor a
// directions request. The provider's already-converted geometry stays local.
export function amapLayers(route:GoogleNoteRoute){
  const stops=route.stops||[],pins:TripPin[]=[],missing:number[]=[],paths:PublicPath[]=[];
  const valid=(x?:number,y?:number)=>Number.isFinite(x)&&Math.abs(x!)<=180&&Number.isFinite(y)&&Math.abs(y!)<=85.05;
  for(const [index,p] of stops.entries()){
    if(p.placeId||p.openSource||!valid(p.lon,p.lat)){missing.push(index);continue}
    const existing=pins.find(row=>row.lon===p.lon&&row.lat===p.lat);
    if(existing)existing.visits.push(index);
    else pins.push({label:p.label,lon:p.lon!,lat:p.lat!,visits:[index]});
  }
  for(const [leg,l] of (route.legs||[]).entries()){
    const a=pins.find(p=>p.visits.includes(l.from)),b=pins.find(p=>p.visits.includes(l.to));
    if(!a||!b||a===b||l.googleOnly)continue;
    const mode=l.transitMode==='RAIL'?'rail':l.transitMode==='BUS'?'bus':l.style?.vehicle==='ferry'?'ferry':
      l.style?.vehicle==='motorcycle'?'motorcycling':l.mode;
    const style=mapLineStyle(mode,{...l.style,icon:l.style?.icon?.startsWith('https://ssr-next.amap.com/')?l.style.icon:undefined});
    const line=l.coordinates;
    const near=(p:[number,number],q:TripPin)=>Math.hypot(p[0]-q.lon,p[1]-q.lat)<.015;
    const track=line&&line.length>=2&&line.length<=501&&line.every(p=>Array.isArray(p)&&p.length===2&&valid(...p))&&
      near(line[0],a)&&near(line.at(-1)!,b);
    paths.push({leg,mode,style,localOnly:true,schematic:!track,points:track?line:[[a.lon,a.lat],[b.lon,b.lat]]});
  }
  return {pins,missing,paths};
}

export function nearbyLink(p:NearbyPlace,route:MapRoutePreview){
  const link=mapLink(p.url);
  if(link?.kind==='place'&&link.provider===route.provider)return link.url;
  const dest=route.stops.at(-1)!;
  const label=encodeURIComponent(p.name);
  if(route.provider==='amap')return 'https://uri.amap.com/search?keyword='+label;
  // Bias the search towards the destination. Its camera centre must never
  // be saved as the nearby venue's pin.
  if(dest.lat!=null&&dest.lon!=null)return 'https://www.google.com/maps/search/'+label+'/@'+dest.lat+','+dest.lon+',14z';
  return 'https://www.google.com/maps/search/?api=1&query='+label;
}

export function nearbyCategory(name:string,route:MapRoutePreview){
  const source=mapLink(route.url);
  if(source?.provider!=='amap'||source.kind!=='route'||!route.themes?.includes(name))return;
  const end=source.stops.at(-1);
  if(!end?.gcj)return;
  const [longitude,latitude]=end.gcj.split(',');
  const query=new URLSearchParams({keyword:name,center:longitude+','+latitude,radius:'2000',callnative:'0'});
  return 'https://uri.amap.com/search?'+query;
}

// A preview is never a plan revision or a favorite. Store only the selected
// comparison and its provenance, with no expiring CDN links or session state.
export function changeMapRoute(studio:Studio,expected:Pick<Studio,'briefRevision'|'membershipRevision'>,
  route:MapRoutePreview,selected:number|null,version?:string){
  if(studio.kind!=='travel'||(studio.briefRevision??0)!==(expected.briefRevision??0)||
     (studio.membershipRevision??0)!==(expected.membershipRevision??0))
    throw Error('旅行已变更，请重新打开路线。');
  const link=mapLink(route.url);
  if(!link||link.kind!=='route'||link.provider!==route.provider||link.url!==route.url)
    throw Error('请重新粘贴一条公开路线。');
  const rows=studio.mapRoutes||[];
  const previous=rows.find(r=>r.url===route.url);
  if(previous?.version!==version)throw Error('路线已更新，请重新打开。');
  const rest=rows.filter(s=>s.url!==route.url);
  if(selected===null){
    if(!previous)throw Error('路线已移除。');
    if(rest.length)studio.mapRoutes=rest;else delete studio.mapRoutes;
    return;
  }
  const bookmark=selected===0&&endpointsOnly(route);
  if(bookmark&&previous?.options.length)throw Error('未读到新方案，已保留之前的路线。');
  if(!Number.isInteger(selected)||!route.options[selected]&&!bookmark||route.stops.length<2)
    throw Error('请选择可用的路线方案。');
  const {provider,checkedAt,url,mode,options,heading}=route;
  const nearby=route.nearby.map(({name,rating,lat,lon,url})=>({
    name,rating,lat,lon,url:mapLink(url)?.kind==='place'?url:undefined,
  }));
  const stops=route.stops.map(p=>({...mapStop(p),approximate:p.approximate}));
  const saved=structuredClone(options);
  for(const option of saved)for(const step of option.steps)step.style=mapLineStyle(step.mode,step.style);
  const item:SavedMapRoute={kind:'route',url,provider,mode,checkedAt,stops,options:saved,
    nearby,heading,selected,...route.themes?.length&&{themes:[...route.themes]},
    ...bookmark&&{notice:'只保存了起终点和高德原链接，可重新查询方案。'},version:crypto.randomUUID()};
  studio.mapRoutes=[item,...rest];
}
