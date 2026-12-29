import {useState} from 'react';
import {mapLineStyle,type LineStyle} from '../../../desktop/app/trip-map-link.mjs';
import {Icon} from '../../../src/components/ui/Icon';
import {endpointsOnly,mapProvider,routeTitle,routePrice,type MapOption,type MapStep} from '../../../src/data/tripMapImport';
import {arrivalDay} from '../../../src/data/tripRouteComparison';
import {useStudio} from './context';
import './map-import.css';

const labels={train:'列车',subway:'地铁',tram:'有轨电车',walking:'步行',bus:'公交',
  driving:'驾车',cycling:'骑行',motorcycle:'摩托车',ferry:'轮渡',transit:'公共交通'};
export function LineIcon({line}:{line:LineStyle}){
  const {vehicle,color,icon}=line;
  const [failed,fail]=useState<string>();
  const name=vehicle==='subway'||vehicle==='tram'?'train':vehicle==='transit'?'bus':vehicle;
  const label=labels[vehicle];
  return <i className="qds-line-symbol" role="img" aria-label={label} data-vehicle={vehicle}
    style={{borderColor:color}} title={label+(line.sourceColor?' · 线路原色':' · 交通方式配色')}>
    {icon&&icon!==failed?<img src={icon} alt="" referrerPolicy="no-referrer" onError={()=>fail(icon)}/>:
      <Icon name={name} size={14}/>}
  </i>;
}
export function LegStrip({option}:{option:MapOption}){
  const steps:Pick<MapStep,'mode'|'style'>[]=option.steps.length?option.steps:[option];
  return <i className="qds-route-strip">
    {steps.slice(0,5).map((step,i)=><LineIcon key={i} line={mapLineStyle(step.mode,step.style)}/>)}
    {steps.length>5&&<small>+{steps.length-5}</small>}
  </i>;
}

// Saved comparisons are itinerary references, never extra place favorites.
export function MapRouteCards(){
  const {studio,showMapRoute}=useStudio();
  const rows=studio.mapRoutes?.filter(row=>row.options[row.selected]||endpointsOnly(row));
  if(!rows?.length)return null;
  return <section className="qds-route-cards" aria-label="已存路线">
    <div className="qds-heading"><h3>已存路线 · {rows.length}</h3></div>
    <div>{rows.map(row=>{
      const option=row.options[row.selected];
      const time=[option?.departure,[option?.arrival,option&&arrivalDay(option)].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
      const numbers=option?.steps.map(s=>s.number||s.serviceCode).filter(n=>n&&!option.via?.includes(n));
      return <article key={row.version}>
        <button type="button" onClick={()=>showMapRoute(row.version)} title={'在地图上打开'+routeTitle(row)}>
          <span><strong>{routeTitle(row)}</strong><Icon name="map" size={15}/></span>
          {option?<><span><LegStrip option={option}/><b>{routePrice(option)}</b></span>
          <span>{[option.via,...numbers].filter(Boolean).join(' · ')}</span>
          <small>{[time,option.eta,mapProvider(row),row.options.length+' 个方案'].filter(Boolean).join(' · ')}</small></>:
          <><span><LineIcon line={mapLineStyle(row.mode)}/>{labels[mapLineStyle(row.mode).vehicle]}</span>
            <small>高德地图 · 仅起终点 · 可重新查询</small></>}
        </button>
      </article>;
    })}</div>
  </section>;
}
