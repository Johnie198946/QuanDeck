import {useState} from 'react';
import './trip-overview-map.css';
import type {TripItem} from '../../src/data/tripPlan';
import {tripMapData} from '../../src/data/maps/tripMapData';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../src/data/noteMap';
import {sameMapPlace} from '../../src/data/maps/replyMapLayers';
import {mapRequest} from '../../src/data/maps/documentMapRoutes';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import {PlaceMapLinks} from './PlaceMapLinks';
import {Icon} from '../../src/components/ui/Icon';

export function TripMap({items,days,scopeRoute,camera,onFocus,onCloseOverview}:{
  items:TripItem[];days?:TripItem[][];scopeRoute?:GoogleNoteRoute;camera?:{point?:GoogleNotePoint;revision:number};
  onFocus?:(point:GoogleNotePoint)=>void;onCloseOverview?:()=>void;
}) {
  const [selectedKey,setSelectedKey]=useState('');
  const route=scopeRoute ?? tripMapData(items,days);
  const stops=route?.stops ?? [];
  const keys=stops.map(point=>JSON.stringify([point.placeId,point.label,point.address,point.lat,point.lon]));
  const focusPoint=camera?.point;
  const focusIndex=focusPoint ? stops.findIndex(point=>sameMapPlace(point,focusPoint)) : -1;
  const index=camera ? Math.max(0,focusIndex) : Math.max(0,keys.indexOf(selectedKey));
  function select(i:number) {
    if(!stops[i])return;
    if(onFocus)onFocus(stops[i]);
    else setSelectedKey(keys[i]);
  }
  const selected=stops[index];
  const close=onCloseOverview && <button data-qd-dismiss className="qtrip-map-close" type="button" aria-label="返回行程" onClick={onCloseOverview}><Icon name="close" size={18}/></button>;
  if(!route || !selected)return <div className="qtrip-map-empty">{close}<Icon name="pin" size={24}/><p>在行程条目中添加地点，即可查看地图。</p></div>;
  return <section className="qtrip-map qr-place-view" aria-label="行程地图">
    {close}
    <div className="qr-place-panel">
      <GoogleNoteMap view={{noteId:'trip:'+JSON.stringify(items.map(item=>item.id)),routeKey:mapRequest(route)}} route={route} selected={index} onSelect={select}
        cameraMode={camera && (focusIndex>=0?'stop':'overview')} cameraRevision={camera?.revision}/>
    </div>
    <div className="qtrip-map-select"><label><Icon name="pin" size={16}/><select aria-label="地图地点" value={keys[index]} onChange={e=>select(e.currentTarget.selectedIndex)}>{stops.map((point,i)=><option key={keys[i]} value={keys[i]}>{i+1}. {point.label}</option>)}</select></label><PlaceMapLinks place={selected}/></div>
  </section>;
}
