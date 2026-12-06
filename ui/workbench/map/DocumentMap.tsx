import {useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../../src/integration/desktop';
import {RouteMap} from '../TaskResultRouteMap';
import {GoogleNoteMap} from './GoogleNoteMap';
import type {ReadingLocation} from '../readingPlace';
import {mapRequest,type DocumentMapRoute} from './documentMapRoutes';

interface Props {
  routes:DocumentMapRoute[];
  focusRoute?:GoogleNoteRoute;
  focusStop?:number;
  onPlace:(place:GoogleNotePoint,route:GoogleNoteRoute,index:number,location?:ReadingLocation)=>void;
}

export function DocumentMap({routes,focusRoute,focusStop=0,onPlace}:Props) {
  const initial=focusRoute && mapRequest(focusRoute);
  const [choice,setChoice]=useState<{key:string;focus?:GoogleNoteRoute}>();
  const selectedRoute=choice?.focus===focusRoute ? choice?.key ?? initial : initial;
  const options=routes.map(row=>({...row,key:mapRequest(row.route)}));
  if(focusRoute && initial && !options.some(row=>row.key===initial)) {
    options.push({title:focusRoute.from.label,route:focusRoute,key:initial});
  }
  const current=options.find(row=>row.key===selectedRoute) ?? options[0];
  if(!current)return <p className="qr-reading-empty">这篇笔记尚未记录地点或路线。</p>;
  const route=current.route;
  const stops=route.stops?.length ? route.stops : route.to ? [route.from,route.to] : [route.from];
  const selected=current.key===initial && stops[focusStop]?focusStop:0;
  return <section className="qr-document-map" data-public-route={!!current.variants || undefined} aria-label="行程地图">
    {options.length>1 && <label className="qr-document-route"><Icon name="map" size={15}/>选择路线
      <select value={current.key} onChange={event=>setChoice({key:event.target.value,focus:focusRoute})}>
        {options.map((row,index)=><option key={row.key} value={row.key}>{index+1}. {row.title}</option>)}
      </select></label>}
    <div className="qr-document-map-canvas">
      {current.variants ? <RouteMap key={current.key} routes={current.variants}/> :
        <GoogleNoteMap route={route} selected={selected}
          onSelect={index=>onPlace(stops[index],route,index,current.location)}/>}
    </div>
  </section>;
}
