import {LoadingState} from '../../src/components/ui/LoadingState';
import {placeIcon} from '../../src/data/maps/placeSymbol';
import {lazy,Suspense,useContext,useState} from 'react';
import './trip-overview-map.css';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import type {TripItem} from '../../src/data/tripPlan';
import {tripMapData} from '../../src/data/maps/tripMapData';
import {mapNodes,nodeLabel,type GoogleNotePoint,type GoogleNoteRoute} from '../../src/data/noteMap';
import {sameMapPlace} from '../../src/data/maps/replyMapLayers';
import {mapRequest} from '../../src/data/maps/documentMapRoutes';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import {PlaceMapLinks} from './PlaceMapLinks';
import {Icon} from '../../src/components/ui/Icon';

const PublicTripMap=lazy(()=>import('./map/PublicTripMap').then(m=>({default:m.PublicTripMap})));
export function TripMap({items,days,scopeRoute,camera,onFocus,onCloseOverview,owner,defer,amapPreview}:{
  amapPreview?:boolean;
  owner?:string;defer?:boolean;items:TripItem[];days?:TripItem[][];scopeRoute?:GoogleNoteRoute;camera?:{point?:GoogleNotePoint;revision:number};
  onFocus?:(point:GoogleNotePoint,resolved?:GoogleNotePoint)=>void;onCloseOverview?:()=>void;
}) {
  const note=useContext(ReceiptNote);
  const [selectedKey,setSelectedKey]=useState('');
  const route:GoogleNoteRoute|undefined=scopeRoute ?? tripMapData(items,days);
  const stops=route?.stops ?? [];
  const nodes=route?mapNodes(route):[];
  const keys=stops.map((point,i)=>JSON.stringify([point.placeId,point.label,point.address,point.lat,point.lon,i]));
  const focusPoint=camera?.point;
  const focusIndex=focusPoint ? stops.includes(focusPoint)?stops.indexOf(focusPoint):stops.findIndex(point=>sameMapPlace(point,focusPoint)) : -1;
  const requested=camera?focusIndex:keys.indexOf(selectedKey);
  const index=nodes.some(node=>node.stop===requested)?requested:nodes[0]?.stop??0;
  function select(i:number,resolved?:GoogleNotePoint) {
    if(!stops[i]||!nodes.some(node=>node.stop===i))return;
    if(onFocus)onFocus(stops[i],resolved);
    else setSelectedKey(keys[i]);
  }
  const selected=stops[index];
  const close=onCloseOverview && <button data-qd-dismiss className="qtrip-map-close" type="button" aria-label="返回行程" onClick={onCloseOverview}><Icon name="close" size={18}/></button>;
  if(!route || !selected)return <div className="qtrip-map-empty">{close}<Icon name="map-pin" size={24}/><p>在行程条目中添加地点，即可查看地图。</p></div>;
  return <section className="qtrip-map qr-place-view" aria-label="行程地图" data-itinerary={route.itinerary?.view}>
    {close}
    <div className="qr-place-panel">
      {amapPreview?<Suspense fallback={<div className="qr-place-prompt"><LoadingState>正在打开行程地图</LoadingState></div>}>
        <PublicTripMap request={mapRequest(route)} amapPreview selected={index} onSelect={select} cameraMode="overview" cameraRevision={camera?.revision}/>
      </Suspense>:<GoogleNoteMap defer={defer} view={{noteId:owner&&note?.id===owner?owner:'trip:'+JSON.stringify(items.map(item=>item.id)),inline:defer,routeKey:mapRequest(route)}} route={route} selected={index} onSelect={select}
        orderedDay={!!scopeRoute&&items.length>0&&!!camera&&(!!owner||route.mode!=='driving')} cameraMode={camera && (focusIndex>=0?'stop':'overview')} cameraRevision={camera?.revision}/>}
    </div>
    {!route.itinerary?.mapPage&&<div className="qtrip-map-select"><label><Icon name={placeIcon(selected.kind,selected.label)} size={16}/><select aria-label="地图地点" value={keys[index]} onChange={e=>select(nodes[e.currentTarget.selectedIndex].stop)}>{nodes.map((node,i)=><option key={keys[node.stop]} value={keys[node.stop]}>{i+1}. {nodeLabel(route,node)}</option>)}</select></label><PlaceMapLinks place={selected}/></div>}
  </section>;
}
