import {LoadingState} from '../../src/components/ui/LoadingState';
import {placeIcon} from '../../src/data/maps/placeSymbol';
import {lazy,Suspense,useContext,useMemo,useState} from 'react';
import './trip-overview-map.css';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {routeOptions} from '../../src/data/maps/itineraryMap';
import {tripMapOverview,dayMapRoute,dailyJourney} from '../../src/data/maps/studioRoute';
import type {Studio,StudioPlace} from '../../src/data/travelStudio';
import type {TripItem,TripPlan} from '../../src/data/tripPlan';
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
    <div className="qtrip-map-select"><label><Icon name={placeIcon(selected.kind,selected.label)} size={16}/><select aria-label="地图地点" value={keys[index]} onChange={e=>select(nodes[e.currentTarget.selectedIndex].stop)}>{nodes.map((node,i)=><option key={keys[node.stop]} value={keys[node.stop]}>{i+1}. {nodeLabel(route,node)}</option>)}</select></label><PlaceMapLinks place={selected}/></div>
  </section>;
}

const none:StudioPlace[]=[];
// A reply links to the live plan. Neither chat stores its own map or a
// second editable schedule. Project chat can switch dates in place.
export function PlanRouteMaps({plan,studio,places=none,owner,mapOverview,mapDay}:{
  plan:TripPlan;studio?:Studio;places?:StudioPlace[];owner:string;mapOverview?:()=>void;mapDay?:(index:number)=>void
}){
  const [focus,setFocus]=useState<string>();
  const options=useMemo(()=>routeOptions(plan,studio),[plan,studio]);
  const overview=useMemo(()=>tripMapOverview(plan.days,places,options),[plan,places,options]);
  const nodes=overview?.itinerary?.nodes;
  if(!nodes?.length)return null;
  const i=plan.days.findIndex(d=>d.id===focus);
  const day=plan.days[i],items=day?.items??plan.days.flatMap(d=>d.items);
  const route=day?dayMapRoute(items,i,options,dailyJourney(items,places)):overview;
  return <section className="qds-daily qds-route-receipt" aria-label="当前行程路线图">
    <div className="qds-section-head">
      <strong>{day?'D'+(i+1)+' 路线图':'全程路线图'}</strong>
      {mapOverview?<button type="button" className="qds-text" onClick={mapOverview}>展开地图<Icon name="expand" size={14}/></button>:
        day&&<button type="button" className="qpc-text-action" onClick={()=>setFocus(undefined)}>返回全程</button>}
    </div>
    <div className="qds-map"><TripMap key={day?.id??'overview'} owner={owner} items={route?items:[]} defer scopeRoute={route}/></div>
    <div className="qds-ribbon" role="group" aria-label="每日路线图">
      {plan.days.map((d,k)=>{
        const label=nodes.filter(n=>n.day===k).map(n=>n.label).join(' → ');
        return label&&<span key={d.id}><button type="button" aria-label={'D'+(k+1)+' 路线图 · '+label}
          aria-pressed={mapDay?undefined:k===i} onClick={()=>mapDay?mapDay(k):setFocus(k===i?undefined:d.id)}><b>D{k+1}</b>{label}</button></span>;
      })}
    </div>
  </section>;
}
