import {mapLink,mapLineStyle,type LineStyle,type MapMode,type MapStop} from '../../desktop/app/trip-map-link.mjs';
import type {GoogleNoteLeg,GoogleNotePoint,GoogleNoteRoute,RailwayTrack} from './noteMap';
import type {Studio} from './travelStudio';
import type {PlaceDetails} from './tripPlaceCapture';
import {railSource} from './maps/publicTrip';

type MapSource={url:string;provider:'google'|'amap';checkedAt:string;notice?:string};
export type MapStation={name:string;time?:string;platform?:string;lat?:number;lon?:number;rail?:boolean};
export type MapStep={
  style?:LineStyle;
  mode:MapMode|'bus'|'rail'|'ferry';from?:MapStation;to?:MapStation;service?:string;
  duration?:string;distance?:string;number?:string;serviceCode?:string;source?:string;count?:string;stops:MapStation[];
  coordinates?:[number,number][];railway?:RailwayTrack;railwayFrom?:MapStation;
};
export type MapOption={
  mode:MapMode;eta:string;via?:string;frequency?:string;distance?:string;date?:string;
  departure?:string;arrival?:string;fare?:string;fareBasis?:string;steps:MapStep[];
};
export type NearbyPlace={name:string;rating?:number;lat?:number;lon?:number;url?:string;image?:string};
export type MapRoutePreview=MapSource&{
  kind:'route';stops:MapStop[];mode:MapMode;options:MapOption[];nearby:NearbyPlace[];heading?:string;
};
export type MapPlacePreview=MapSource&{
  kind:'place';candidates?:Array<NearbyPlace&{url:string;category?:string;sponsored?:boolean}>;fields:PlaceDetails&{category?:string};photoKey?:string;photoCount?:number;
};
export type MapPreview=MapRoutePreview|MapPlacePreview;
export type SavedMapRoute=MapRoutePreview&{selected:number;version:string};
export const mapProvider=(source:MapSource)=>source.provider==='google'?'Google Maps':'高德地图';
export const routeTitle=(route:Pick<MapRoutePreview,'stops'>)=>route.stops.map(s=>s.label).join(' → ');

const mapStop=({label,address,placeId,lat,lon}:MapStop):GoogleNotePoint=>({label,address,placeId,lat,lon});
function station(stop:MapStation):GoogleNotePoint{
  const {name:label,lat,lon,rail}=stop;
  return {label,lat,lon,...rail&&lat!=null&&lon!=null&&{openSource:railSource},kind:'车站'};
}
export function importedRoute(route:MapRoutePreview,index:number):GoogleNoteRoute{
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
        arrival?station(arrival):undefined;
      if(!point)continue;
      const transitMode=step.mode==='rail'?'RAIL':step.mode==='bus'?'BUS':undefined;
      const mode=step.mode==='rail'||step.mode==='bus'||step.mode==='ferry'?'transit':step.mode;
      const label=[step.service,step.number].filter(Boolean).join(' · ');
      const style=mapLineStyle(step.mode,step.style);
      // If a provider gives two distinct platforms without a walk step,
      // preserve both, without inventing a ride between them.
      if(i>0&&step.from&&steps[i-1].to&&step.from.name!==steps[i-1].to?.name){
        legs.push({from:stops.length-1,to:stops.length,mode:'walking',label:'换乘',style:mapLineStyle('walking')});
        stops.push(station(step.from));
      }
      if(step.railwayFrom){
        legs.push({from:stops.length-1,to:stops.length,mode,label,transitMode,style});
        stops.push(station(step.railwayFrom));
      }
      legs.push({from:stops.length-1,to:stops.length,mode,label,transitMode,style,
        railway:step.railway,coordinates:step.railway?.points||step.coordinates});
      stops.push(point);
    }
  }else if(chosen){
    for(let i=1;i<stops.length;i++)legs.push({from:i-1,to:i,mode:route.mode,label:chosen.via,style:mapLineStyle(route.mode)});
  }
  return {from:stops[0],to:stops.at(-1),stops,legs,mode:route.mode,showSequence:true};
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
  if(!Number.isInteger(selected)||!route.options[selected]||route.stops.length<2)
    throw Error('请选择可用的路线方案。');
  const {provider,checkedAt,url,mode,options,heading}=route;
  const nearby=route.nearby.map(({name,rating,lat,lon,url})=>({
    name,rating,lat,lon,url:mapLink(url)?.kind==='place'?url:undefined,
  }));
  const stops=route.stops.map(p=>({...mapStop(p),approximate:p.approximate}));
  const saved=structuredClone(options);
  for(const option of saved)for(const step of option.steps)step.style=mapLineStyle(step.mode,step.style);
  const item:SavedMapRoute={kind:'route',url,provider,mode,checkedAt,stops,options:saved,
    nearby,heading,selected,version:crypto.randomUUID()};
  studio.mapRoutes=[item,...rest];
}
