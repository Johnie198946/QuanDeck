import {routeLegs, routeStops} from '../../src/data/noteMap';
import {RouteNavigation} from './RouteNavigation';
import {stopRoles,stopRole} from '../../src/data/maps/tripWhere';
import {mapForLocation} from '../../src/data/maps/documentMapRoutes';
import {travelMapsUrl} from '../../src/data/travelRoute';
import type { GoogleNotePoint, GoogleNoteRoute } from '../../src/integration/desktop';
import { Icon } from '../../src/components/ui/Icon';
import { useReadingDetail } from './ReadingDetailContext';
import { providerMapUrl, type ReadingPlace, type SavedItinerary } from '../../src/data/maps/readingPlace';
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
  const route=mapRoute??mapForLocation({place,itinerary})??{from:place,mode:'walking' as const};
  const stops = routeStops(route);
  const legs = routeLegs(route);
  const leg = legs.find(row=>row.from===stopIndex) ?? legs.find(row=>row.to===stopIndex);
  const from = leg && stops[leg.from];
  const to = leg && stops[leg.to];
  const mode = leg?.mode ?? route.mode;
  function select(index:number,resolved?:GoogleNotePoint) {
    const point=resolved ?? stops[index] ?? place;
    if (point)context?.open({kind:'place',place:point,itinerary,mapRoute,stopIndex:index,readOnly,presentation:'guide'});
  }
  if(presentation==='guide')return <PlaceGuidePanel key={JSON.stringify([place.label,place.address,place.lat,place.lon,place.placeId])} place={place}
    onEdit={readOnly?undefined:el=>context?.configurePlace(el)}/>;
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
      {(place.address || selected?.kind==='via' || !!selected?.days) && <p>{[place.address, selected?.kind==='via'?stopRoles[stopRole(selected)]:selected?.days?'停留 '+selected.days+' 天':''].filter(Boolean).join(' · ')}</p>}
      <div className="qr-place-map-links">
        <button className="qr-map-edit" type="button" onClick={()=>select(stopIndex)}>地点攻略</button>
        {!readOnly && <button className="qr-map-edit" type="button" onClick={e=>context?.configurePlace(e.currentTarget)}>编辑地点</button>}
        <a href={providerMapUrl('google',place)} target="_blank" rel="noreferrer">Google 地图<Icon name="external" size={12}/></a>
        {stops.length>2&&legs.length===stops.length-1&&legs.every((l,i)=>l.from===i&&l.to===i+1&&l.mode==='driving')&&
          <RouteNavigation stops={stops} mode="driving" label="全程导航" className="qr-route-nav"/>}
        {from && to && <a href={travelMapsUrl(from,to,mode)} target="_blank" rel="noreferrer" title={from.label+' → '+to.label}>{{driving:'驾车路线',walking:'步行路线',transit:'公共交通路线',bicycling:'骑行路线'}[mode]}<Icon name="external" size={12}/></a>}
      </div>

    </div>
  </section>;
}
