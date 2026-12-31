import {placeIcon} from '../../src/components/ui/TravelStopLabel';
import {routeShape} from '../../src/data/maps/networkGeometry';
import {StaticMapCard,useStaticMap} from './map/StaticMapCard';
import {TravelCardActions} from './TravelCardActions';
import {ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useReadingDetail} from './ReadingDetailContext';
import {mapRequest} from '../../src/data/maps/documentMapRoutes';
import {useContext, useEffect, useMemo, useState, useRef} from 'react';
import {hasDirections,atlasDisplayMode,atlasModeNames,atlasNoteMap,type AtlasLeg,type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import {Icon} from '../../src/components/ui/Icon';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import './directions-card.css';

const mode=(leg:AtlasLeg)=>atlasModeNames[atlasDisplayMode(leg)];
const distance=(meters:number)=>meters<1000 ? meters+' 米' : Number((meters/1000).toFixed(2))+' 公里';

export function DirectionsCard({route}:{route:AtlasRouteInput}) {
  const [selected,select]=useState(0);
  const detail=useReadingDetail(), note=useContext(ReceiptNote);
  const [interactive,showMap]=useState<boolean>();
  const {stops,legs}=route;
  const map=useMemo(()=>atlasNoteMap(route),[route]);
  const segments=map.legs!.map(({from})=>{
    const leg=legs[from];
    return {caption:leg.minutes===undefined?'':mode(leg)+' '+leg.minutes+' 分钟',coordinates:leg.coordinates};
  });
  const preview=map.stops!.filter(stop=>stop.lat!==undefined && stop.lon!==undefined).length>1 || segments.some(s=>s.coordinates);
  const missing=segments.some(s=>!routeShape(s.coordinates));
  const walking=legs.filter(leg=>leg.mode==='walking');
  const walkTime=walking.length && walking.every(l=>l.minutes!==undefined)
    ? walking.reduce((total,l)=>total+l.minutes!,0) : undefined;
  const walkDistance=walking.length && walking.every(l=>l.distanceMeters!==undefined)
    ? walking.reduce((total,l)=>total+l.distanceMeters!,0) : undefined;
  const google=route.provider==='google';
  const canSwitch=route.provider!=='amap' && !!segments.length;
  const routeKey=mapRequest(map);
  const snapshot=useStaticMap(map);
  const detailed=hasDirections(route);
  const root=useRef<HTMLElement>(null);
  const watch=detail?.routeReader?.watch;
  const active=!!root.current && detail?.routeReader?.active?.node===root.current;
  useEffect(()=>{
    if(canSwitch && root.current && (detailed||root.current.closest('.qnr-inline-receipt')))return watch?.(root.current,map);
  },[canSwitch,watch,routeKey,detailed]);
  const live=!!interactive;
  const view=note && {noteId:note.id,routeKey,inline:true};
  const showFull=(source:HTMLElement,index?:number)=>detail?.open({
    kind:'place',presentation:'map',routeOnly:true,readOnly:true,mapRoute:map,place:map.stops?.[index??0],stopIndex:index,
  },source);
  return <section ref={root} className="qr-directions" data-reading-route={active||undefined} aria-label={route.title}>
    <div className="qr-directions-heading">
      <strong><Icon name="map" size={16}/>{route.title}</strong>
      {(walkTime!==undefined || walkDistance!==undefined) && <span>{walking.length>1?'步行共':'步行'} {[
        walkTime!==undefined ? walkTime+' 分钟' : '',walkDistance!==undefined ? distance(walkDistance) : ''
      ].filter(Boolean).join(' · ')}</span>}
    </div>
    {live?<div className="qr-directions-map" data-live>
      <GoogleNoteMap view={view} route={map} selected={selected} onSelect={select}/>
    </div>:<StaticMapCard snapshot={snapshot} segments={segments} selected={selected} onSelect={index=>{
      select(index);
      if(detail&&canSwitch&&root.current)showFull(root.current,index);
    }} notice={missing?'缺少轨迹的区间仅标站点':'路线走向'}/>}
    <ol aria-label="逐段路线" className="qr-directions-legs">
      {stops.map((stop,i)=>{
        const leg=legs[i];
        const line=leg?.label || (leg&&mode(leg));
        return <li key={stop.id} data-walking={leg?.mode==='walking'||undefined}>
          {canSwitch || preview || snapshot.points ? <button type="button" aria-pressed={selected===i} onClick={e=>{
            select(i);
            if(detail && canSwitch)showFull(e.currentTarget,i);
          }}>
            <span>{i+1}</span><Icon name={placeIcon(stop.kind,stop.label)} size={16}/>{stop.label}
          </button> : <strong><span>{i+1}</span><Icon name={placeIcon(stop.kind,stop.label)} size={16}/>{stop.label}</strong>}
          {leg && <div>
            <span>{line}</span>
            {leg.minutes!==undefined && <b>{leg.minutes} 分钟</b>}
            {leg.distanceMeters!==undefined && <span>{distance(leg.distanceMeters)}</span>}
            {leg.detail && <small>{leg.detail}</small>}
          </div>}
        </li>;
      })}
    </ol>
    <div className="qr-directions-actions">
      <TravelCardActions card={{...route,kind:'route'}} map={snapshot.route}/>
      {route.sourceUrl && <a data-external-map href={route.sourceUrl} target="_blank" rel="noreferrer">
        {google?'Google Maps':'高德地图'}<Icon name="external" size={13}/>
      </a>}
      {route.checkedAt && <time dateTime={route.checkedAt}>{route.checkedAt.slice(0,10)}</time>}
      {canSwitch && (detail ? <button type="button" className="qr-directions-open" onClick={e=>showFull(e.currentTarget)}>
        <Icon name="map" size={15}/>查看路线
      </button> : <button type="button" aria-pressed={!!live} onClick={()=>showMap(!live)}>
        {live?(preview?'返回示意图':'收起地图'):'打开交互地图'}
      </button>)}
    </div>
  </section>;
}
