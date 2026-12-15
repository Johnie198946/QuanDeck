import {useMemo, useState} from 'react';
import {atlasDisplayMode,atlasModeNames,atlasNoteMap,type AtlasLeg,type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import {Icon} from '../../src/components/ui/Icon';
import {RouteOutline} from './map/RouteOutline';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import './directions-card.css';

const mode=(leg:AtlasLeg)=>atlasModeNames[atlasDisplayMode(leg)];
const distance=(meters:number)=>meters<1000 ? meters+' 米' : Number((meters/1000).toFixed(2))+' 公里';

export function DirectionsCard({route}:{route:AtlasRouteInput}) {
  const [selected,select]=useState(0);
  const [interactive,showMap]=useState(false);
  const {stops,legs}=route;
  const map=useMemo(()=>atlasNoteMap(route),[route]);
  const segments=map.legs!.map(({from})=>{
    const leg=legs[from];
    return {caption:leg.minutes===undefined?'':mode(leg)+' '+leg.minutes+' 分钟',coordinates:leg.coordinates};
  });
  const preview=stops.filter(stop=>stop.lat!==undefined && stop.lon!==undefined).length>1 || segments.some(s=>s.coordinates);
  const schematic=segments.some(s=>(s.coordinates?.length??0)<=2);
  const walking=legs.filter(leg=>leg.mode==='walking');
  const walkTime=walking.length && walking.every(l=>l.minutes!==undefined)
    ? walking.reduce((total,l)=>total+l.minutes!,0) : undefined;
  const walkDistance=walking.length && walking.every(l=>l.distanceMeters!==undefined)
    ? walking.reduce((total,l)=>total+l.distanceMeters!,0) : undefined;
  const google=route.provider==='google';
  const canSwitch=google && !!segments.length;
  return <section className="qr-directions" aria-label={route.title}>
    <div className="qr-directions-heading">
      <strong><Icon name="map" size={16}/>{route.title}</strong>
      {(walkTime!==undefined || walkDistance!==undefined) && <span>{walking.length>1?'步行共':'步行'} {[
        walkTime!==undefined ? walkTime+' 分钟' : '',walkDistance!==undefined ? distance(walkDistance) : ''
      ].filter(Boolean).join(' · ')}</span>}
    </div>
    {(preview||interactive) && <div className="qr-directions-map">
      {interactive ? <GoogleNoteMap route={map} selected={selected} onSelect={select}/> :
        <RouteOutline route={map} segments={segments} showPhotos={false} selected={selected} onSelect={select}
          notice={schematic?'站点连线示意 · 非导航路径':'路线示意'}/>}
    </div>}
    <ol aria-label="逐段路线" className="qr-directions-legs">
      {stops.map((stop,i)=>{
        const leg=legs[i];
        const line=leg?.label || (leg&&mode(leg));
        return <li key={stop.id} data-walking={leg?.mode==='walking'||undefined}>
          {preview || interactive ? <button type="button" aria-pressed={selected===i} onClick={()=>select(i)}>
            <span>{i+1}</span>{stop.label}
          </button> : <strong><span>{i+1}</span>{stop.label}</strong>}
          {leg && <div>
            <span>{line}</span>
            {leg.minutes!==undefined && <b>{leg.minutes} 分钟</b>}
            {leg.distanceMeters!==undefined && <span>{distance(leg.distanceMeters)}</span>}
            {leg.detail && <small>{leg.detail}</small>}
          </div>}
        </li>;
      })}
    </ol>
    {(route.sourceUrl||canSwitch) && <div className="qr-directions-actions">
      {route.sourceUrl && <a href={route.sourceUrl} target="_blank" rel="noreferrer">
        {google?'Google Maps':'高德地图'}<Icon name="external" size={13}/>
      </a>}
      {route.checkedAt && <time dateTime={route.checkedAt}>{route.checkedAt.slice(0,10)}</time>}
      {canSwitch && <button type="button" aria-pressed={interactive} onClick={()=>showMap(!interactive)}>
        {interactive?(preview?'返回示意图':'收起地图'):'打开交互地图'}
      </button>}
    </div>}
  </section>;
}
