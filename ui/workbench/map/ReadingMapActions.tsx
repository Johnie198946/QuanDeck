import {useMemo} from 'react';
import {TravelCardActions} from '../TravelCardActions';
import type {GoogleNoteRoute} from '../../../src/data/noteMap';
import {routeStops} from '../../../src/data/noteMap';
import {mapCardForRoute} from '../../../src/data/maps/travelCardClip';
import {useStaticMap} from './StaticMapCard';

export function ReadingMapActions({route,title,source}:{route:GoogleNoteRoute;title:string;source?:string}){
  const snapshot=useStaticMap(route);
  const stops=routeStops(snapshot.route);
  const name=title==='任务回复'?[stops[0].label,stops.length>1?'等 '+stops.length+' 个地点':''].join(''):title;
  const card=useMemo(()=>mapCardForRoute(snapshot.route,name,source),[snapshot.route,name,source]);
  return <footer className="qr-map-actions">
    <span title={name}>{name}</span>
    <TravelCardActions card={card} map={snapshot.route}/>
  </footer>;
}
