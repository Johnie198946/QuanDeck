import {useState} from 'react';
import './trip-overview-map.css';
import {tripItemPlaces,type TripItem} from '../../src/data/tripPlan';
import {PlaceMap,isOnLocalMap} from './map/PlaceMap';
import {PlaceMapLinks} from './PlaceMapLinks';
import {Icon} from '../../src/components/ui/Icon';

export function TripMap({items,onCloseOverview}:{items:TripItem[];onCloseOverview?:()=>void}) {
  const [selectedId,setSelectedId]=useState('');
  const located=items.flatMap(item=>tripItemPlaces(item).map(point=>({id:JSON.stringify([item.id,point.lat,point.lon]),point})));
  const index=Math.max(0,located.findIndex(row=>row.id===selectedId));
  const stops=located.map(row=>row.point),selected=stops[index];
  const close=onCloseOverview && <button className="qtrip-map-close" type="button" aria-label="返回行程" onClick={onCloseOverview}><Icon name="close" size={18}/></button>;
  if(!selected)return <div className="qtrip-map-empty">{close}<Icon name="pin" size={24}/><p>在行程条目中添加地点，即可查看地图。</p></div>;
  const local=stops.every(isOnLocalMap);
  return <section className="qtrip-map qr-place-view" aria-label="行程地图">
    {close}
    <div className="qr-place-panel">
      <PlaceMap selected={selected} stops={stops} stopIndex={index} local={local} frameStops onSelect={n=>setSelectedId(located[n].id)}/>
      <div className="qr-map-source">{local&&<><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · </>}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>
    </div>
    <div className="qtrip-map-select"><label><Icon name="pin" size={16}/><select aria-label="地图地点" value={located[index].id} onChange={e=>setSelectedId(e.target.value)}>{located.map(({id,point},i)=><option key={id} value={id}>{i+1}. {point.label}</option>)}</select></label><PlaceMapLinks place={selected}/></div>
  </section>;
}
