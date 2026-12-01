import { useState } from 'react';
import { Icon } from '../../src/components/ui/Icon';
import { PlaceMapLinks } from './PlaceMapLinks';
import { useReadingDetail } from './ReadingDetailContext';
import { providerMapUrl, type ReadingPlace, type SavedItinerary } from './readingPlace';
import { PlaceMap, hasPoint, isOnLocalMap } from './map/PlaceMap';

const noStops: SavedItinerary['stops'] = [];
export function ReadingPlacePanel({place, itinerary, stopIndex=0}: {
  place?:ReadingPlace; itinerary?:SavedItinerary; stopIndex?:number;
}) {
  const [loadedKey,setLoadedKey] = useState('');
  const context = useReadingDetail();
  if (!place) return <p className="qr-reading-empty">这篇笔记尚未记录地点。</p>;
  const stops = itinerary?.stops ?? noStops;
  const selected = stops[stopIndex];
  const point = hasPoint(place) ? place : undefined;
  const local = !!point && isOnLocalMap(point);
  const key = point ? point.lat+','+point.lon : '';
  const ready = point && (local || loadedKey===key);
  function select(index:number) {
    if (index!==stopIndex && stops[index]) context?.open({kind:'place',place:stops[index],itinerary,stopIndex:index});
  }
  return <section className="qr-place-view" aria-label="地点地图与详情">
    {ready ? <div className={'qr-place-panel '+(local?'qr-local-map':'qr-linked-map')}>
      <PlaceMap selected={point} stops={stops} local={local} stopIndex={stopIndex} onSelect={select}/>
      <div className="qr-map-source">
        {local && <><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · </>}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
      </div>
    </div> : <div className="qr-place-prompt">
      <Icon name="pin" size={28}/>
      {point ? <button type="button" className="qr-primary-action" onClick={()=>setLoadedKey(key)}>载入此坐标的地图</button> : <p>此地点尚无地图坐标</p>}
    </div>}
    <div className="qr-place-inspector">
      <div className="qr-place-inspector-head">
        <div aria-live="polite" aria-atomic="true">
          {stops.length>1 && <small>第 {stopIndex+1} 站 · 共 {stops.length} 站</small>}
          <h3>{place.label}</h3>
        </div>
        {stops.length>1 && <div className="qr-place-step" role="group" aria-label="切换地点">
          <button type="button" aria-label="上一个地点" title="上一个地点" disabled={stopIndex===0} onClick={()=>select(stopIndex-1)}><Icon name="chevron-left" size={16}/></button>
          <button type="button" aria-label="下一个地点" title="下一个地点" disabled={stopIndex>=stops.length-1} onClick={()=>select(stopIndex+1)}><Icon name="chevron-right" size={16}/></button>
        </div>}
      </div>
      {(place.address || selected?.kind==='via' || !!selected?.days) && <p>{[place.address, selected?.kind==='via'?'经停':selected?.days?'停留 '+selected.days+' 天':''].filter(Boolean).join(' · ')}</p>}
      <PlaceMapLinks place={place}/>
      {place.url && !point && ![providerMapUrl('google',place),providerMapUrl('amap',place)].includes(place.url) &&
        <a href={place.url} target="_blank" rel="noreferrer">打开原始地图链接</a>}
    </div>
  </section>;
}
