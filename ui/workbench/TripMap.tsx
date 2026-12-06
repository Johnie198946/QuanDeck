import {useState} from 'react';
import './trip-overview-map.css';
import {tripItemPlaces,type TripItem} from '../../src/data/tripPlan';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import {PlaceMapLinks} from './PlaceMapLinks';
import {Icon} from '../../src/components/ui/Icon';

export function TripMap({items,routeItems=items,onCloseOverview}:{items:TripItem[];routeItems?:TripItem[];onCloseOverview?:()=>void}) {
  const [selectedId,setSelectedId]=useState('');
  const located=items.flatMap(item=>tripItemPlaces(item).map(point=>({id:JSON.stringify([item.id,point.lat,point.lon]),itemId:item.id,point})));
  const index=Math.max(0,located.findIndex(row=>row.id===selectedId));
  const stops=located.map(row=>row.point),selected=stops[index];
  const itineraryIds=new Set(routeItems.map(item=>item.id));
  const routeStops=located.map((row,i)=>itineraryIds.has(row.itemId)?i:-1).filter(i=>i>=0);
  const legs=routeStops.slice(1).flatMap((to,i)=>{
    const from=routeStops[i];
    return stops[from].lat!==stops[to].lat || stops[from].lon!==stops[to].lon?[{from,to,mode:'transit' as const}]:[];
  });
  const close=onCloseOverview && <button data-qd-dismiss className="qtrip-map-close" type="button" aria-label="返回行程" onClick={onCloseOverview}><Icon name="close" size={18}/></button>;
  if(!selected)return <div className="qtrip-map-empty">{close}<Icon name="pin" size={24}/><p>在行程条目中添加地点，即可查看地图。</p></div>;
  return <section className="qtrip-map qr-place-view" aria-label="行程地图">
    {close}
    <div className="qr-place-panel">
      <GoogleNoteMap route={{from:stops[0],mode:'transit',stops,legs}} selected={index} onSelect={n=>setSelectedId(located[n].id)}/>
    </div>
    <div className="qtrip-map-select"><label><Icon name="pin" size={16}/><select aria-label="地图地点" value={located[index].id} onChange={e=>setSelectedId(e.target.value)}>{located.map(({id,point},i)=><option key={id} value={id}>{i+1}. {point.label}</option>)}</select></label><PlaceMapLinks place={selected}/></div>
  </section>;
}
