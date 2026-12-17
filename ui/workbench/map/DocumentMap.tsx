import {ReadingMapActions} from './ReadingMapActions';
import {routeStops} from '../../../src/data/noteMap';
import {useLayoutEffect,useMemo,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../../src/integration/desktop';
import {RouteMap} from '../TaskResultRouteMap';
import {chosenRoute,lastNoteMapView,pruneNoteMaps,rememberRoute} from './noteMapSession';
import {GoogleNoteMap} from './GoogleNoteMap';
import type {ReadingLocation} from '../../../src/data/maps/readingPlace';
import {mapRequest,type DocumentMapRoute} from '../../../src/data/maps/documentMapRoutes';

import {documentMapOptions} from '../../../src/data/maps/replyMapLayers';

const noPlaces:GoogleNotePoint[]=[];
const noRoutes:GoogleNoteRoute[]=[];
interface Props {
  replyPlaces?:readonly GoogleNotePoint[];
  replyRoutes?:readonly GoogleNoteRoute[];
  noteId:string;
  routes:DocumentMapRoute[];
  readingKey?:string;
  focusRoute?:GoogleNoteRoute;
  focusStop?:number;
  cameraRevision?:number;
  onPlace:(place:GoogleNotePoint,route:GoogleNoteRoute,index:number,location?:ReadingLocation)=>void;
}

export function DocumentMap({noteId,routes,readingKey,focusRoute,focusStop,cameraRevision,onPlace,replyPlaces=noPlaces,replyRoutes=noRoutes}:Props) {
  const options=useMemo(()=>documentMapOptions(routes,focusRoute,replyPlaces,replyRoutes),[routes,focusRoute,replyPlaces,replyRoutes]);
  const requestedKey=focusRoute && mapRequest(focusRoute);
  const focusKey=requestedKey&&JSON.stringify([requestedKey,cameraRevision]);
  const initial=focusKey && options.find(row=>row.key===requestedKey || row.originalKey===requestedKey)?.key;
  const directed=!!readingKey||cameraRevision!==undefined||focusStop!==undefined;
  const [choice,setChoice]=useState<{key:string;focus?:string}>(()=>{
    const explicit=!directed && chosenRoute(noteId,options);
    const previous=!focusRoute && lastNoteMapView(noteId);
    return {key:explicit || (previous ? previous.routeKey : initial ?? ''),focus:focusKey};
  });
  const selectedRoute=choice.focus===focusKey ? choice.key : initial;
  useLayoutEffect(()=>{
    if(choice.focus!==focusKey)setChoice({key:initial??'',focus:focusKey});
    if(directed)rememberRoute(noteId);
  },[noteId,directed,focusKey,choice.focus,initial]);
  useLayoutEffect(()=>{
    pruneNoteMaps(noteId,new Set(options.map(row=>row.key)));
  },[noteId,options]);
  const current=options.find(row=>row.key===selectedRoute) ?? options[0];
  if(!current)return <p className="qr-reading-empty">这篇笔记尚未记录地点或路线。</p>;
  const route=current.route;
  const view={noteId,routeKey:current.key};
  const stops=routeStops(route);
  const targeted=current.key===initial && focusStop!==undefined && !!stops[focusStop];
  const selected=targeted?focusStop:0;
  const cameraMode=cameraRevision===undefined?undefined:targeted?'stop':'overview';
  return <section className="qr-document-map" data-public-route={!!current.variants || undefined} aria-label="行程地图">
    {options.length>1 && <label className="qr-document-route" title={current.title}>
      <Icon name="map" size={15}/><span aria-hidden="true">路线 {options.indexOf(current)+1}/{options.length}</span>
      <Icon name="chevron-down" size={14}/>
      <select aria-label="选择路线" value={current.key} onChange={event=>{
        rememberRoute(noteId,event.target.value);
        setChoice({key:event.target.value,focus:focusKey});
      }}>
        {options.map((row,index)=><option key={row.key} value={row.key}>{index+1}. {row.title}</option>)}
      </select></label>}
    <div className="qr-document-map-canvas">
      {current.variants ? <RouteMap noteMapView={view} key={current.key} routes={current.variants} onPlace={(index,place)=>onPlace(place,route,index)}/> :
        <GoogleNoteMap view={view} route={route} selected={selected} cameraMode={cameraMode} cameraRevision={cameraRevision}
          onSelect={(index,resolved)=>{
            const location=current.location;
            const saved=location?.itinerary?.stops ?? (location?.place?[location.place]:[]);
            onPlace({...stops[index],...resolved},route,index,saved[index]?.label===stops[index].label ? location : undefined);
          }}/>}
    </div>
    {!current.variants&&<ReadingMapActions route={route} title={current.title}/>}
  </section>;
}
