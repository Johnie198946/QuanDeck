import type { GoogleNoteRoute } from '../../src/integration/desktop';
import { Icon } from '../../src/components/ui/Icon';
import { useReadingDetail } from './ReadingDetailContext';
import { providerMapUrl, type ReadingPlace, type SavedItinerary } from './readingPlace';
import { GoogleNoteMap } from './map/GoogleNoteMap';

import { PlaceGuidePanel } from './PlaceGuidePanel';

const noStops: SavedItinerary['stops'] = [];
export function ReadingPlacePanel({place, itinerary, mapRoute, stopIndex=0, presentation='guide', readOnly=false}: {
  place?:ReadingPlace; itinerary?:SavedItinerary; mapRoute?:GoogleNoteRoute; stopIndex?:number; presentation?:'guide'|'map'; readOnly?:boolean;
}) {
  const context = useReadingDetail();
  if (!place) return <p className="qr-reading-empty">这篇笔记尚未记录地点。</p>;
  const noteStops = itinerary?.stops ?? noStops;
  const selected = noteStops[stopIndex];
  const defaultMode = itinerary?.roadTrip ? 'driving' : 'walking';
  const route:GoogleNoteRoute = mapRoute ?? {
    from:noteStops[0] ?? place, stops:noteStops, mode:defaultMode,
    legs:noteStops.slice(1).map((_,i)=>({from:i,to:i+1,mode:noteStops[i].travelMode ?? defaultMode})),
  };
  const stops = route.stops ?? [];
  const legs = route.legs ?? [];
  const leg = legs.find(row=>row.from===stopIndex) ?? legs.find(row=>row.to===stopIndex);
  const from = leg && stops[leg.from];
  const to = leg && stops[leg.to];
  const mode = leg?.mode ?? route.mode;
  const directions = new URL('https://www.google.com/maps/dir/');
  const query = (p:ReadingPlace) => p.lat!==undefined && p.lon!==undefined ? p.lat+','+p.lon : [p.label,p.address].filter(Boolean).join(' ');
  if(from && to) directions.search=new URLSearchParams({api:'1',origin:query(from),destination:query(to),
    travelmode:mode}).toString();
  function select(index:number) {
    const point=stops[index] ?? place;
    if (point)context?.open({kind:'place',place:point,itinerary,mapRoute,stopIndex:index,readOnly,presentation:'guide'});
  }
  if(presentation==='guide')return <PlaceGuidePanel key={JSON.stringify([place.label,place.address,place.lat,place.lon,place.placeId])} place={place}
    onMap={()=>context?.open({kind:'place',place,itinerary,mapRoute,stopIndex,readOnly,presentation:'map'})}
    onEdit={readOnly?undefined:el=>context?.configurePlace(el)} hasRoute={legs.length>0}/>;
  return <section className="qr-place-view"  data-route={legs.length?true:undefined} aria-label="地点地图与详情">
    <div className="qr-place-panel">
      <GoogleNoteMap route={route} selected={stopIndex} onSelect={select}/>
    </div>
    <div className="qr-place-inspector">
      <div className="qr-place-inspector-head">
        <div aria-live="polite" aria-atomic="true">
          {stops.length>1 && <small>第 {stopIndex+1} 站 · 共 {stops.length} 站</small>}

        </div>
        {stops.length>1 && <div className="qr-place-step" role="group" aria-label="切换地点">
          <button type="button" aria-label="上一个地点" title="上一个地点" disabled={stopIndex===0} onClick={()=>select(stopIndex-1)}><Icon name="chevron-left" size={16}/></button>
          <button type="button" aria-label="下一个地点" title="下一个地点" disabled={stopIndex>=stops.length-1} onClick={()=>select(stopIndex+1)}><Icon name="chevron-right" size={16}/></button>
        </div>}
      </div>
      {(place.address || selected?.kind==='via' || !!selected?.days) && <p>{[place.address, selected?.kind==='via'?'经停':selected?.days?'停留 '+selected.days+' 天':''].filter(Boolean).join(' · ')}</p>}
      <div className="qr-place-map-links">
        <button className="qr-map-edit" type="button" onClick={()=>select(stopIndex)}>地点攻略</button>
        {!readOnly && <button className="qr-map-edit" type="button" onClick={e=>context?.configurePlace(e.currentTarget)}>编辑地点</button>}
        <a href={providerMapUrl('google',place)} target="_blank" rel="noreferrer">Google 地图<Icon name="external" size={12}/></a>
        {from && to && <a href={directions.href} target="_blank" rel="noreferrer" title={from.label+' → '+to.label}>{{driving:'驾车路线',walking:'步行路线',transit:'公共交通路线',bicycling:'骑行路线'}[mode]}<Icon name="external" size={12}/></a>}
      </div>

    </div>
  </section>;
}
