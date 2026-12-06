import { useReadingDetail } from '../../../ui/workbench/ReadingDetailContext';
import { useContext, useState } from 'react';
import { GoogleNoteMap } from '../../../ui/workbench/map/GoogleNoteMap';
import { SplitRouteContext } from '../../../ui/workbench/map/SplitRouteContext';
import { mapForTravelRoute } from '../../../ui/workbench/map/documentMapRoutes';
import { travelMapsUrl, type TravelRoute, type TravelStop } from '../../data/travelRoute';
import { Icon, type IconName } from '../ui/Icon';
import { NoteTimetable } from './NoteTimetable';
import './travel-route.css';

const icons:Record<TravelStop['kind'],IconName>={
  place:'pin',restaurant:'fork-knife',hotel:'bed',cafe:'coffee',airport:'plane',station:'train',attraction:'star',
};

function Capsule({stop}:{stop:TravelStop}) {
  const [failed,setFailed]=useState(false);
  return <span className="qd-travel-capsule">
    <span className="qd-travel-photo">{stop.photo && !failed && <img alt="" src={stop.photo.url} loading="lazy"
      referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}</span>
    <Icon name={icons[stop.kind]} size={13}/><span>{stop.label}</span>
  </span>;
}

export function TravelRouteFigure({route}:{route:TravelRoute}) {
  const reading=useReadingDetail();
  const split=useContext(SplitRouteContext);
  function viewStop(stop:TravelStop) {
    setSelection(stop.id);
    const index=route.stops.indexOf(stop);
    if(split)split.openPlace(stop,mapRoute,index);
    else reading?.open({kind:'place',place:stop,readOnly:true,mapRoute,stopIndex:index});
  }
  const [selection,setSelection]=useState(route.stops[0].id);
  const selected=route.stops.find(stop=>stop.id===selection) ?? route.stops[0];

  const byId=new Map(route.stops.map(stop=>[stop.id,stop]));
  const mapRoute=mapForTravelRoute(route);
  const legs=mapRoute.legs!;
  const leg=route.legs.find(item=>item.from===selected.id) ?? route.legs.find(item=>item.to===selected.id);
  const from=leg ? byId.get(leg.from)! : selected;
  const to=leg && byId.get(leg.to);
  if (legs.length && legs.every((part,i)=>i===0 || legs[i-1].to===part.from)) {
    const destination=route.stops[legs.at(-1)!.to];
    return <section aria-label={route.title}><NoteTimetable title={route.title} subtitle={route.subtitle} tips={route.tips} photo={destination.photo}
      onStop={point=>viewStop(point as TravelStop)}
      onMap={split ? ()=>split.openMap(mapRoute,route.stops.indexOf(selected)) : undefined}
      map={!split && <div className="qd-travel-map"><GoogleNoteMap route={mapRoute} selected={route.stops.indexOf(selected)}
        onSelect={index=>viewStop(route.stops[index])}/></div>}
      legs={legs.map((part,i)=>({from:route.stops[part.from],to:route.stops[part.to],mode:part.mode,departure:part.departure,
        timetable:route.legs[i].timetable,label:route.legs[i].label,source:route.legs[i].source}))}/></section>;
  }
  return <section className="qd-travel-route" aria-label={route.title}>
    <h4>{route.title}</h4>
    {!split && <div className="qd-travel-map" aria-label="路线停靠点地图">
      <GoogleNoteMap route={mapRoute} selected={route.stops.indexOf(selected)} onSelect={index=>viewStop(route.stops[index])}/>
    </div>}
    <div className="qd-travel-stops">{route.stops.map(stop=><button type="button" key={stop.id} aria-pressed={selected.id===stop.id}
      onClick={()=>viewStop(stop)}><Capsule stop={stop}/></button>)}</div>
    <div className="qd-travel-selected">
      {split && <button type="button" className="qd-link" onClick={()=>split.openMap(mapRoute,route.stops.indexOf(selected))}><Icon name="map" size={14}/> 查看行程地图</button>}
      {!split && <label>查看地点 <select value={selected.id} onChange={event=>{const stop=byId.get(event.target.value);if(stop)viewStop(stop);}}>
        {route.stops.map(stop=><option key={stop.id} value={stop.id}>{stop.label}</option>)}
      </select></label>}
      {leg && to
        ? <a href={travelMapsUrl(from,to,leg.mode)} target="_blank" rel="noreferrer">在 Google Maps 查看本段路线</a>
        : <a href={travelMapsUrl(selected)} target="_blank" rel="noreferrer">在 Google Maps 查看地点</a>}
      {selected.photo && <a href={selected.photo.source} target="_blank" rel="noreferrer">{selected.photo.credit}</a>}
    </div>
    {legs.map((leg,i)=><NoteTimetable key={i} legs={[{from:route.stops[leg.from],to:route.stops[leg.to],mode:leg.mode,
      departure:leg.departure,timetable:route.legs[i].timetable,source:route.legs[i].source}]}/>)}
    <details><summary>逐段查看路线</summary><ol>{route.legs.map((leg,index)=>{
      const from=byId.get(leg.from)!,to=byId.get(leg.to)!;
      return <li key={index}><a href={travelMapsUrl(from,to,leg.mode)} target="_blank" rel="noreferrer">{from.label} → {to.label}</a>
        {leg.label && <span> · {leg.label}</span>}
        {leg.departure && <time dateTime={leg.departure}> · {leg.departure.replace('T',' ')}</time>}
        {leg.source && <> · <a href={leg.source} target="_blank" rel="noreferrer">线路来源</a></>}</li>;
    })}</ol></details>
  </section>;
}
