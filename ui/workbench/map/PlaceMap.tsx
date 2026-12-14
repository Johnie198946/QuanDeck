import { LoadingDots } from '../../../src/components/ui/LoadingDots';
import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Icon } from '../../../src/components/ui/Icon';
import { usePreferences } from '../../../src/state/preferences';
import type { ReadingPlace, ReadingStop } from '../../../src/data/maps/readingPlace';
import streets from '../reading-shanghai-map.svg';
import './place-map.css';

type Located = ReadingStop & {lat:number; lon:number};

export function hasPoint(place: ReadingPlace): place is Located {
  return typeof place.lat === 'number' && typeof place.lon === 'number' &&
    Number.isFinite(place.lat) && Number.isFinite(place.lon) && Math.abs(place.lat) <= 90 && Math.abs(place.lon) <= 180;
}

// The bundled OpenFreeMap drawing covers precisely tile 13720/6694 at zoom 14.
const tileOrigin = L.point(13720 * 256, 6694 * 256);
const localBounds = L.latLngBounds(
  L.CRS.EPSG3857.pointToLatLng(tileOrigin, 14),
  L.CRS.EPSG3857.pointToLatLng(tileOrigin.add([256,256]), 14),
);
export function isOnLocalMap(place: Located) {
  return localBounds.contains([place.lat,place.lon]);
}

type Props = {
  selected: Located; stops: ReadingStop[]; stopIndex: number; local: boolean; frameStops?: boolean; onSelect: (index: number) => void;
};
export function PlaceMap({selected, stops, stopIndex, local, frameStops = false, onSelect}: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const instance = useRef<L.Map | null>(null);
  const markers = useRef(new Map<number, L.Marker>());
  const [limits, setLimits] = useState({minus: false, plus: false});
  const [tileStatus, setTileStatus] = useState<'ready'|'loading'|'failed'>('ready');
  const initialSelection = useRef<string | undefined>(undefined);
  const { preferences: { avatar } } = usePreferences();
  const source = stops.length ? stops : [selected];
  // The editor re-parses the stored Markdown on selection. Keep the same map
  // and keyboard focus when that returns an equivalent set of places.
  const markerData = JSON.stringify(source.map(({label, lat, lon}) => [label, lat, lon]));
  const getSource = useEffectEvent(() => source);
  const getCenter = useEffectEvent(() => L.latLng(selected.lat, selected.lon));
  const select = useEffectEvent((index: number) => onSelect(index));
  const arrange = useEffectEvent(() => {
    const map = instance.current;
    if (!map) return;
    const viewport = map.getSize();
    const entries = [...markers.current].map(([index,marker])=>({
      index, marker, el:marker.getElement(), point:map.latLngToContainerPoint(marker.getLatLng()),
    }));
    const occupied = entries.map(({point})=>L.bounds(point.subtract([16,16]),point.add([16,16])));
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
    const map = L.map(canvas.current, {
      zoomControl: false, attributionControl: false, zoomSnap: local ? 0 : 1, zoomDelta: local ? 0.5 : 1,
      minZoom: 2, maxZoom: local ? 20 : 19, maxBoundsViscosity: 1, scrollWheelZoom: false,
      zoomAnimation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    instance.current = map;
    setTileStatus(local ? 'ready' : 'loading');
    initialSelection.current = undefined;
    if (local) {
      L.imageOverlay(streets, localBounds, {alt:'', interactive:false}).addTo(map);
      map.setMaxBounds(localBounds);
    } else {
      const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19,keepBuffer:0});
      let loaded = false;
      layer.on('loading', () => { loaded = false; });
      layer.on('tileload', () => { loaded = true; setTileStatus('ready'); });
      layer.on('load', () => setTileStatus(loaded ? 'ready' : 'failed'));
      layer.addTo(map);
    }
    const positions = getSource().filter(hasPoint).map(stop => L.latLng(stop.lat, stop.lon));
    const bounds = L.latLngBounds(positions);
    const frameAll = frameStops && positions.length > 1 && !bounds.getNorthEast().equals(bounds.getSouthWest());
    let adjusted = false;
    const host = canvas.current.parentElement!;
    const manual = () => { adjusted = true; };
    host.addEventListener('pointerdown', manual);
    host.addEventListener('keydown', manual);
    map.setView(getCenter(), local ? 17 : 15, {animate:false});
    const updateSize = () => {
      map.invalidateSize({animate:false});
      const size = map.getSize();
      if (!size.x || !size.y) return;
      if (local) {
        const min = map.getBoundsZoom(localBounds, true);
        if (!Number.isFinite(min)) return;
        map.setMinZoom(min);
        if (adjusted) map.panInsideBounds(localBounds,{animate:false});
        else if (!frameAll) map.setView(getCenter(), Math.min(19, min+0.9), {animate:false});
      }
      if (!adjusted && frameAll) {
        map.fitBounds(bounds, { padding:[Math.min(42,size.x/8), Math.min(42,size.y/8)], maxZoom:17, animate:false });
      } else if (!adjusted && !local) map.panTo(getCenter(),{animate:false});
    };
    const updateZoom = () => setLimits({
      minus: map.getZoom() <= map.getMinZoom()+0.0001, plus: map.getZoom() >= map.getMaxZoom()-0.0001,
    });
    const observer = new ResizeObserver(() => { updateSize(); updateZoom(); });
    observer.observe(canvas.current);
    map.on('zoomend zoomlevelschange', updateZoom);
    updateSize();
    updateZoom();
    getSource().forEach((stop,index) => {
      if (!hasPoint(stop) || (local && !isOnLocalMap(stop))) return;
      const pin = document.createElement('span'), label = document.createElement('span');
      pin.className='qr-map-pin-face'; pin.textContent=String(index+1);
      if (avatar && getSource().length === 1) {
        const image = document.createElement('img');
        image.src = avatar; image.alt = '';
        pin.replaceChildren(image);
      }
      label.className='qr-map-name'; label.textContent=stop.label;
      const content=document.createElement('span');
      content.setAttribute('aria-hidden','true'); content.append(pin,label);
      const marker = L.marker([stop.lat,stop.lon], {
        title:stop.label, alt:stop.label, keyboard:true,
        icon:L.divIcon({html:content, className:'qr-map-marker', iconSize:[34,34], iconAnchor:[17,17]}),
      }).addTo(map);
      markers.current.set(index,marker);
      marker.getElement()?.setAttribute('aria-label', '第 '+(index+1)+' 站，'+stop.label);
      marker.on('click', () => select(index));
      marker.getElement()?.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          select(index);
        }
      });
    });
    map.on('move zoomend resize viewreset', arrange);
    arrange();
    return () => {
      observer.disconnect();
      host.removeEventListener('pointerdown', manual);
      host.removeEventListener('keydown', manual);
      markers.current.clear();
      map.remove();
      instance.current = null;
    };
  }, [local, markerData, avatar, frameStops]);
  useLayoutEffect(() => {
    const key = [selected.lat,selected.lon,stopIndex].join(',');
    if (initialSelection.current !== undefined && initialSelection.current !== key) {
      instance.current?.panTo([selected.lat,selected.lon], {animate:false});
    }
    initialSelection.current = key;
    arrange();
  }, [selected.lat,selected.lon,stopIndex,markerData,local,avatar,frameStops]);
  return <>
    <div ref={canvas} className="qr-map-canvas" data-frame-stops={frameStops || undefined} role="group" aria-label={selected.label+'周边地图'}/>
    {tileStatus !== 'ready' && <span role="status" className="qr-map-unavailable">{tileStatus === 'loading' ? <><LoadingDots/>正在载入地图底图…</> : '底图暂时无法载入，地点仍可查看'}</span>}
    <div className="qr-map-zoom" role="group" aria-label="地图工具">
      <button type="button" aria-label="回到选中地点" title="回到选中地点" onClick={()=>instance.current?.panTo([selected.lat,selected.lon],{animate:false})}><Icon name="pin" size={16}/></button>
      <button type="button" aria-label="放大地图" title="放大地图" disabled={limits.plus} onClick={()=>instance.current?.zoomIn()}><Icon name="plus" size={16}/></button>
      <button type="button" aria-label="缩小地图" title="缩小地图" disabled={limits.minus} onClick={()=>instance.current?.zoomOut()}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></button>
    </div>
  </>;
}
