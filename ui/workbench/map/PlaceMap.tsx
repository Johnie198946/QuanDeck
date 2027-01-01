import { effectsReduced, useReducedEffects } from '../../../src/components/ui/useReducedEffects';
import { LoadingDots } from '../../../src/components/ui/LoadingDots';
import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import type {GoogleNotePoint} from '../../../src/data/noteMap';
import {mapLineStyle} from '../../../desktop/app/trip-map-link.mjs';
import {travelIcons} from '../../../src/data/maps/transportShapes';
import { Icon } from '../../../src/components/ui/Icon';
import type {PublicPath} from '../../../src/data/maps/publicTrip';
import { hasPoint, type LocatedStop, type ReadingStop } from '../../../src/data/maps/readingPlace';
import streets from '../reading-shanghai-map.svg';
import './place-map.css';
import {groupTripPins,placeTripLabels,watchTripControls,type TripControlBox} from './tripLabels';
import {attachTripBase,importInsets,type BaseSource} from './tripBasemap';

// The bundled OpenFreeMap drawing covers precisely tile 13720/6694 at zoom 14.
const tileOrigin = L.point(13720 * 256, 6694 * 256);
const localBounds = L.latLngBounds(
  L.CRS.EPSG3857.pointToLatLng(tileOrigin, 14),
  L.CRS.EPSG3857.pointToLatLng(tileOrigin.add([256,256]), 14),
);
export function isOnLocalMap(place: LocatedStop) {
  return localBounds.contains([place.lat,place.lon]);
}

type Props = {
  mapPage?:boolean;overview?:boolean;ground?:number[];
  zooms?:(number|undefined)[];cameraMode?:'overview'|'stop';cameraRevision?:number;
  details?:GoogleNotePoint[];ordered?:boolean;numbers?:number[][];paths?:PublicPath[];onBase?:(source:BaseSource)=>void;night?:boolean;
  selected: LocatedStop; stops: ReadingStop[]; stopIndex: number; local: boolean; frameStops?: boolean; onSelect: (index: number) => void;
};
// A map with floating day tabs and a bottom place card has a smaller safe
// viewport. Use the same insets on first fit, resize and "all stops".
function routeInsets(map:L.Map) {
  const style=getComputedStyle(map.getContainer()),size=map.getSize();
  const value=(name:string)=>Number.parseFloat(style.getPropertyValue(name))||42;
  const x=Math.min(value('--route-edge'),size.x/5);
  if(map.getContainer().matches('[data-night]')&&map.getContainer().closest('.qds-map[data-import=route][data-compare]'))
    return importInsets(size);
  return {paddingTopLeft:L.point(x,Math.min(value('--route-top'),size.y*.25)),
    paddingBottomRight:L.point(x,Math.min(value('--route-bottom'),size.y*.36))};
}
function withLineBounds(bounds:L.LatLngBounds,paths?:PublicPath[]){
  for(const path of paths||[])if(!path.schematic){
    for(const [lon,lat] of path.points)bounds.extend([lat,lon]);
  }
  return bounds;
}
export function PlaceMap({selected, stops, stopIndex, local, frameStops = false, onSelect,details,ordered,numbers,paths,onBase,night=false,zooms,cameraMode,cameraRevision,mapPage=false,overview,ground}: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const reduced=useReducedEffects();
  const zoomTarget=useRef<number|undefined>(undefined);
  const instance = useRef<L.Map | null>(null);
  const markers = useRef(new Map<number, L.Marker>());
  const [limits, setLimits] = useState({minus: false, plus: false});
  const [tileStatus, setTileStatus] = useState<'ready'|'loading'|'failed'>('ready');
  const initialSelection = useRef<{key:string;markers:string} | undefined>(undefined);
  const adjusted=useRef(false);
  const controls=useRef<TripControlBox[]>([]);
  const vehicles=useRef<L.LatLng[]>([]);
  const selectedZoom=zooms?.[stopIndex];
  const source = stops.length ? stops : [selected];
  // The editor re-parses the stored Markdown on selection. Keep the same map
  // and keyboard focus when that returns an equivalent set of places.
  const sequence=ordered??source.length>1;
  const faces=source.map((stop,i)=>{
    const info=details?.[i],tier=info?.priceTier;
    return {glyph:placeIcon(info?.kind||stop.locationType,overview&&info?.label||stop.label),planned:!sequence&&!!info?.planned,
      price:!sequence&&tier!=null&&Number.isInteger(tier)&&tier>=0&&tier<=4?(tier?'¥'.repeat(tier):'免费'):''};
  });
  const markerData = JSON.stringify(source.map(({label, lat, lon},i) => [label,lat,lon,numbers?.[i],sequence,faces[i],zooms?.[i]]));
  const getSource = useEffectEvent(() => source);
  const fitOverview=useEffectEvent((map:L.Map)=>showAll(map));
  const reportSource=useEffectEvent((source:BaseSource)=>onBase?.(source));
  const numbered=!!numbers;
  // The night preview uses integer native frames. On a tiled itinerary a
  // full zoom step can collapse an entire group of towns into one pin.
  const fineZoom=overview!==undefined&&!night;
  const frameMany=useEffectEvent(()=>{
    const rows=source.filter(hasPoint);
    return frameStops&&rows.length>1&&rows.some(row=>row.lat!==rows[0].lat||row.lon!==rows[0].lon);
  });
  function frameZoom(map:L.Map){
    const {x,y}=map.getSize();
    return selectedZoom&&selectedZoom<=7&&Math.min(x,y)<380?Math.max(2,selectedZoom-1):selectedZoom;
  }
  function frame(map:L.Map,bounds:L.LatLngBounds,maxZoom:number,animate:boolean){
    const options={...routeInsets(map),maxZoom,animate};
    if(mapPage&&animate)map.flyToBounds(bounds,{...options,duration:.48});
    else map.fitBounds(bounds,options);
  }
  function moveTo(map:L.Map,center:L.LatLngExpression,zoom:number,animate:boolean){
    if(mapPage&&animate)map.flyTo(center,zoom,{duration:.42});
    else map.setView(center,zoom,{animate,duration:.36});
  }
  function zoomBy(step:number){
    const map=instance.current;
    if(!map)return;
    if(!mapPage){map.zoomIn(step*(map.options.zoomDelta??1));return}
    adjusted.current=true;
    // Successive button presses retarget the flight from its current frame.
    const zoom=Math.min(map.getMaxZoom(),Math.max(map.getMinZoom(),(zoomTarget.current??map.getZoom())+step));
    zoomTarget.current=zoom;
    map.flyTo(map.getCenter(),zoom,{animate:!effectsReduced(),duration:.3});
  }
  function showAll(map:L.Map,animate=false){
    adjusted.current=false;
    const bounds=withLineBounds(L.latLngBounds(source.filter(hasPoint).map(s=>L.latLng(s.lat,s.lon))),paths);
    if(!bounds.isValid())return;
    if(bounds.getNorthEast().equals(bounds.getSouthWest())){
      moveTo(map,bounds.getCenter(),frameZoom(map)??15,animate);return;
    }
    frame(map,bounds,17,animate);
  }
  // Use the existing cluster interaction. A distant flight may compress
  // the land stops into several clusters, so frame the whole local route
  // first. A second activation zooms in on the remaining close stops.
  const expandGroup=useEffectEvent((map:L.Map,member:number[],at:L.LatLng)=>{
    adjusted.current=true;
    if(ground?.length&&member.every(i=>ground.includes(i))){
      const bounds=withLineBounds(L.latLngBounds(ground.map(i=>source[i]).filter(hasPoint).map(p=>L.latLng(p.lat,p.lon))),paths);
      const inset=routeInsets(map);
      if(bounds.isValid()&&map.getBoundsZoom(bounds,false,inset.paddingTopLeft.add(inset.paddingBottomRight))>map.getZoom()+0.5){
        frame(map,bounds,16,!effectsReduced());return;
      }
    }
    moveTo(map,at,Math.min(map.getZoom()+4,map.getMaxZoom()),!effectsReduced());
  });
  const getCenter = useEffectEvent(() => L.latLng(selected.lat, selected.lon));
  const select = useEffectEvent((index: number) => onSelect(index));
  const arrange = useEffectEvent(() => {
    const map = instance.current;
    if (!map) return;
    const viewport = map.getSize();
    let entries = [...markers.current].map(([index,marker])=>({
      index, marker, el:marker.getElement(), point:map.latLngToContainerPoint(marker.getLatLng()),
    }));
    // Keep itinerary pins on the track during zoom and drag. The date
    // and stop names are available from the itinerary and marker titles.
    if(mapPage){
      groupTripPins(entries,viewport,stopIndex,true,true);
      return;
    }
    if(numbers&&map.getContainer().closest('.qds-atlas')){
      const protectedAreas=vehicles.current.map<TripControlBox>(center=>{
        const {x,y}=map.latLngToContainerPoint(center);
        return [x-14,y-14,x+14,y+14];
      });
      placeTripLabels(entries,viewport,stopIndex,!!overview||!sequence,[...controls.current,...protectedAreas]);
      return;
    }
    if(overview){
      entries=groupTripPins(entries,viewport,stopIndex,true).map(({pin})=>pin);
    }else if(numbers){
      const parked:L.Point[]=[];
      for(const entry of entries){
        const {point,el}=entry;
        if(!el)continue;
        const direction=point.x>viewport.x/2?-1:1;
        const shifts=[[0,0],[0,-40],[0,40],[44*direction,0],[-44*direction,0],
          [44*direction,-40],[44*direction,40],[-44*direction,-40],[-44*direction,40]];
        const [x,y]=shifts.find(([dx,dy])=>{
          const a=point.x+dx,b=point.y+dy;
          return a>=19&&a<=viewport.x-20&&b>=19&&b<=viewport.y-19&&
            parked.every(p=>Math.abs(p.x-a)>39||Math.abs(p.y-b)>37);
        })||[0,0];
        entry.point=point.add([x,y]);parked.push(entry.point);
        el.style.marginLeft=(x-17)+'px';el.style.marginTop=(y-17)+'px';
        el.dataset.shifted=String(!!(x||y));
        el.style.setProperty('--qr-lead-angle',Math.atan2(-y,-x)+'rad');
        el.style.setProperty('--qr-lead-length',Math.hypot(x,y)+'px');
      }
    }
    const occupied = entries.map(({point})=>L.bounds(point.subtract([16,16]),point.add([16,16])));
    for(const [x1,y1,x2,y2] of controls.current)occupied.push(L.bounds([x1,y1],[x2,y2]));
    for(const center of vehicles.current){
      const point=map.latLngToContainerPoint(center);
      occupied.push(L.bounds(point.subtract([14,14]),point.add([14,14])));
    }
    // Reserve space for the selected label before laying out other stop names.
    entries.sort((a,b)=>Number(b.index === stopIndex) - Number(a.index === stopIndex));
    for (const {index,marker,el,point} of entries) {
      if (!el) continue;
      const active = index === stopIndex;
      const {x,y} = point;
      const available = {right:viewport.x-x-23, left:x-23};
      const preferred = available.right < 110 && available.left > available.right ? 'left' : 'right';
      let side: 'right'|'left' = preferred;
      let showName = false;
      if (frameStops && x >= 0 && x <= viewport.x && y >= 14 && y <= viewport.y-14) {
        const label = el.querySelector<HTMLElement>('.qr-map-name');
        const naturalWidth = Math.min(190, (label?.scrollWidth || 0) + 2);
        for (const choice of [preferred, preferred === 'left' ? 'right' : 'left'] as const) {
          if (available[choice] < Math.min(64, naturalWidth)) continue;
          const labelWidth = Math.min(naturalWidth, available[choice]);
          const left = choice === 'right' ? x+21 : x-21-labelWidth;
          const rect = L.bounds([left-2,y-15], [left+labelWidth+2,y+15]);
          if (occupied.some(other=>other.intersects(rect))) continue;
          occupied.push(rect);
          side=choice; showName=true; break;
        }
      }
      el.dataset.nameSide = side;
      el.dataset.showName = String(showName);
      el.dataset.current = String(active);
      el.setAttribute('aria-pressed', String(active));
      el.style.setProperty('--qr-name-width', Math.max(28,Math.min(190,available[side]))+'px');
      marker.setZIndexOffset(active ? 1000 : 0);
    }
  });
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const surface=canvas.current;
    const map = L.map(surface, {
      zoomControl: false, attributionControl: false, zoomSnap: local ? 0 : fineZoom ? 0.25 : 1, zoomDelta: local ? 0.5 : 1,
      minZoom: 2, maxZoom: local ? 20 : 19, maxBoundsViscosity: 1,
      scrollWheelZoom:mapPage,
      ...mapPage&&{inertia:!effectsReduced(),inertiaDeceleration:2900,inertiaMaxSpeed:560,easeLinearity:.32,wheelPxPerZoomLevel:86},
      zoomAnimation: !effectsReduced(),
    });
    instance.current = map;
    setTileStatus(local ? 'ready' : 'loading');
    initialSelection.current = undefined;
    if (local) {
      L.imageOverlay(streets, localBounds, {alt:'', interactive:false}).addTo(map);
      map.setMaxBounds(localBounds);
    }
    adjusted.current=cameraMode==='stop'&&stopIndex>=0;
    const host = canvas.current.parentElement!;
    const manual = () => { adjusted.current = true; };
    // Leaflet follows the pointer while dragging. A trackpad can also
    // send horizontal wheel deltas with its own momentum after release.
    const wheel=(event:WheelEvent)=>{
      manual();
      zoomTarget.current=undefined;
      if(event.ctrlKey||Math.abs(event.deltaX)<=Math.abs(event.deltaY))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const scale=event.deltaMode===1?16:event.deltaMode===2?map.getSize().x:1;
      map.stop();
      map.panBy([event.deltaX*scale,event.deltaY*scale],{animate:false});
    };
    if(mapPage)surface.addEventListener('wheel',wheel,{capture:true,passive:false});
    host.addEventListener('pointerdown', manual);
    host.addEventListener('keydown', manual);
    if(frameMany()&&!adjusted.current)fitOverview(map);
    else map.setView(getCenter(), local ? 17 : frameZoom(map)??15, {animate:false});
    const updateSize = () => {
      map.invalidateSize({animate:false});
      const size = map.getSize();
      if (!size.x || !size.y) return;
      if (local) {
        const min = map.getBoundsZoom(localBounds, true);
        if (!Number.isFinite(min)) return;
        map.setMinZoom(min);
        if (adjusted.current) map.panInsideBounds(localBounds,{animate:false});
        else if (!frameMany()) map.setView(getCenter(), Math.min(19, min+0.9), {animate:false});
      }
      if (!adjusted.current && frameMany())fitOverview(map);
      else if (!adjusted.current && !local) map.panTo(getCenter(),{animate:false});
    };
    const updateZoom = () => setLimits({
      minus: map.getZoom() <= map.getMinZoom()+0.0001, plus: map.getZoom() >= map.getMaxZoom()-0.0001,
    });
    const observer = new ResizeObserver(() => { updateSize(); updateZoom(); });
    observer.observe(canvas.current);
    // The floating route sheet can fold without resizing the canvas.
    const sheet=canvas.current.closest('.qds-map[data-import]');
    const layout=new MutationObserver(()=>{
      if(!adjusted.current&&frameMany())fitOverview(map);
    });
    if(sheet)layout.observe(sheet,{attributes:true,attributeFilter:['data-compare']});
    map.on('zoomend zoomlevelschange', updateZoom);
    map.on('zoomend dragstart',()=>{zoomTarget.current=undefined});
    updateSize();
    updateZoom();
    const cancelBase=local?undefined:attachTripBase(map,numbered,night,reportSource,setTileStatus);
    map.on('move zoomend resize viewreset', arrange);
    const unwatch=numbered&&!mapPage?watchTripControls(map.getContainer(),boxes=>{controls.current=boxes;arrange()}):undefined;
    return () => {
      cancelBase?.();
      unwatch?.();
      controls.current=[];
      observer.disconnect();
      layout.disconnect();
      zoomTarget.current=undefined;
      surface.removeEventListener('wheel',wheel,true);
      host.removeEventListener('pointerdown', manual);
      host.removeEventListener('keydown', manual);
      map.remove();
      instance.current = null;
    };
  }, [local, numbered, night, frameStops, fineZoom, mapPage]);
  useLayoutEffect(()=>{
    if(mapPage&&instance.current)instance.current.options.inertia=!reduced;
  },[mapPage,reduced]);
  // An import first knows its endpoints, then receives the selected route.
  // Rebuild only the markers while preserving the map, its tiles and camera.
  useLayoutEffect(()=>{
    const map=instance.current;
    if(!map)return;
    const atlas=canvas.current?.closest('.qds-atlas');
    getSource().forEach((stop,index) => {
      if (!hasPoint(stop) || (local && !isOnLocalMap(stop))) return;
      const pin = document.createElement('span');
      const visits=numbers?.[index]?.join('·')||String(index+1);
      const {glyph,price,planned}=faces[index];
      pin.className='qr-map-pin-face';pin.dataset.glyph=glyph;
      pin.append(travelIcons.place(glyph));
      const content=document.createElement('span');
      content.setAttribute('aria-hidden','true');content.append(pin);
      if(price&&atlas){
        const tier=document.createElement('small');
        tier.className='qr-pin-price';tier.textContent=price;content.append(tier);
      }
      if(!mapPage){
        const label=document.createElement('span');
        label.className='qr-map-name';label.textContent=stop.label;
        content.append(label);
      }
      if(sequence)content.dataset.order=visits;
      if(!mapPage&&(sequence||planned)){
        const badge=document.createElement('span');
        badge.className='qr-map-badge';
        badge.textContent=planned?'✓':visits.length>6?visits.split('·')[0]+'…':visits;
        if(planned)badge.dataset.planned='true';
        content.append(badge);
      }
      const marker = L.marker([stop.lat,stop.lon], {
        title:stop.label, alt:stop.label, keyboard:true,
        icon:L.divIcon({html:content, className:'qr-map-marker', iconSize:[34,34], iconAnchor:[17,17]}),
      }).addTo(map);
      markers.current.set(index,marker);
      // Leaflet owns the projected anchor. The glyph provides selection feedback.
      if(atlas)marker.getElement()?.setAttribute('data-qd-press','off');
      if(mapPage)marker.getElement()?.setAttribute('data-dot','true');
      marker.getElement()?.setAttribute('aria-label', (sequence?'第 '+visits.replace(/·/g,'、')+' 站，':'')+stop.label);
      const activate=()=>{
        if(marker.getElement()?.dataset.cluster){
          const members=marker.getElement()?.dataset.members?.split(',').map(Number)??[];
          if(map.getZoom()>=map.getMaxZoom()||members.every(i=>markers.current.get(i)?.getLatLng().equals(marker.getLatLng()))){
            if(members.length>1){select(members[(members.indexOf(index)+1)%members.length]);return}
          }else{
            if(mapPage)expandGroup(map,members,marker.getLatLng());
            else map.setView(marker.getLatLng(),Math.min(map.getZoom()+4,map.getMaxZoom()),{animate:false});
            return;
          }
        }
        select(index);
      };
      marker.on('click',activate);
      marker.getElement()?.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          activate();
        }
      });
    });
    arrange();
    return ()=>{
      for(const pin of markers.current.values())pin.remove();
      markers.current.clear();
    };
  }, [local, numbered, night, markerData, frameStops, mapPage]);
  useLayoutEffect(() => {
    const key = [selected.lat,selected.lon,stopIndex,cameraMode,cameraRevision].join(',');
    const previous=initialSelection.current;
    const map=instance.current;
    if (map&&previous&&(previous.markers!==markerData||previous.key!==key)) {
      const animate=!effectsReduced();
      if(cameraMode==='overview'||!cameraMode&&frameMany()&&previous.markers!==markerData)showAll(map,animate);
      else if(numbers&&stopIndex>=0){
        adjusted.current=true;
        moveTo(map,[selected.lat,selected.lon],frameZoom(map)??Math.max(14,map.getZoom()),animate);
      }else map.panTo([selected.lat,selected.lon], {animate:false});
    }
    initialSelection.current = {key,markers:markerData};
    arrange();
  }, [selected.lat,selected.lon,stopIndex,markerData,local,frameStops,cameraMode,cameraRevision,selectedZoom]);
  useLayoutEffect(()=>{
    const map=instance.current;
    if(!map)return;
    if(!paths?.length){arrange();return;}
    const group=L.layerGroup().addTo(map);
    for(const path of paths){
      if(path.mode!=='flight'&&(path.schematic||path.points.length<3))continue;
      const points=path.points.map(([lon,lat])=>L.latLng(lat,lon));
      if(points.some((p,i)=>i&&Math.abs(p.lng-points[i-1].lng)>180))continue;
      const thin=path.mode==='flight';
      const style=path.style&&mapLineStyle(path.mode,path.style);
      const dashArray=thin?'4 7':style?.vehicle==='walking'?'2 6':undefined;
      L.polyline(points,{weight:thin?6:8,color:'#fff',opacity:.9,interactive:false,smoothFactor:0,dashArray}).addTo(group);
      const line=L.polyline(points,{weight:thin?3:5,color:style?.color||(thin?'#b65328':path.mode==='walking'?'#25796a':'#3f63bc'),
        opacity:thin ? .83 : 1,interactive:false,smoothFactor:0,dashArray}).addTo(group);
      if(style&&points.length>=2&&paths.length<=20){
        const icon=L.divIcon({html:travelIcons.lineBadge(style),className:'qtrip-vehicle',iconSize:[26,26]});
        const center=line.getCenter();
        vehicles.current.push(center);
        L.marker(center,{icon,interactive:false,keyboard:false,zIndexOffset:500}).addTo(group);
      }
    }
    if(!adjusted.current&&cameraMode!=='stop'&&frameStops)fitOverview(map);
    arrange();
    return ()=>{vehicles.current=[];group.remove()};
  },[paths,local,numbered,night,markerData,frameStops]);
  return <>
    <div ref={canvas} className="qr-map-canvas" data-night={night||undefined} data-frame-stops={frameStops || undefined} role="group" aria-label={selected.label+'周边地图'}/>
    {tileStatus !== 'ready' && !(night&&tileStatus==='loading') && <span role="status" className="qr-map-unavailable">{tileStatus === 'loading' ? <><LoadingDots/>正在载入地图底图…</> : '底图暂时无法载入，地点仍可查看'}</span>}
    <div className="qr-map-zoom" data-fit-stops={numbers&&stops.length>1||undefined} role="group" aria-label="地图工具">
      {numbers&&stops.length>1&&<button type="button" aria-label="查看全部站点" title="查看全部站点" onClick={()=>{
        const map=instance.current;
        if(map)showAll(map,!effectsReduced());
      }}><Icon name="expand" size={15}/></button>}
      {!mapPage&&!!ground?.length&&<button type="button" className="qr-fit-ground" aria-label="放大地面行程" title="放大地面行程" onClick={()=>{
        const map=instance.current;
        if(!map)return;
        const bounds=withLineBounds(L.latLngBounds(ground.map(i=>source[i]).filter(hasPoint).map(p=>L.latLng(p.lat,p.lon))),paths);
        if(!bounds.isValid())return;
        adjusted.current=true;
        map.fitBounds(bounds,{...routeInsets(map),maxZoom:16,animate:!effectsReduced()});
      }}>地面</button>}
      <button type="button" aria-label="回到选中地点" title="回到选中地点" onClick={()=>{
        const map=instance.current;
        if(map)map.panTo([selected.lat,selected.lon],{animate:mapPage&&!effectsReduced(),duration:.35});
      }}><Icon name="map-pin" size={16}/></button>
      <button type="button" aria-label="放大地图" title="放大地图" disabled={limits.plus} onClick={()=>zoomBy(1)}><Icon name="plus" size={16}/></button>
      <button type="button" aria-label="缩小地图" title="缩小地图" disabled={limits.minus} onClick={()=>zoomBy(-1)}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></button>
    </div>
  </>;
}
