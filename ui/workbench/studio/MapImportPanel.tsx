import {useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {editStudio} from '../../../src/data/studioStore';
import {changeMapRoute,mapProvider,nearbyLink,routeTitle,
  type MapRoutePreview,type MapOption,type MapStep,type SavedMapRoute} from '../../../src/data/tripMapImport';
import {message,useStudio} from './context';
import {LegStrip,LineIcon} from './MapRouteCards';
import {mapLineStyle} from '../../../desktop/app/trip-map-link.mjs';
import './map-import.css';

const join=(...values:(string|undefined)[])=>values.filter(Boolean).join(' · ');
const modeName={transit:'公共交通',walking:'步行',driving:'驾车',bicycling:'骑行',rail:'列车',bus:'公交',ferry:'轮渡'};
const timeRange=(o:MapOption)=>[o.departure,o.arrival].filter(Boolean).join(' – ');
const stamp=(route:MapRoutePreview)=>new Date(route.checkedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const price=(o:MapOption)=>o.fare||(o.mode==='transit'?'票价未提供':o.distance);

function Step({step:s}:{step:MapStep}){
  const names=[s.from?.name,s.to?.name].filter(Boolean);
  const line=mapLineStyle(s.mode,s.style);
  return <li style={{borderColor:line.color,borderLeftStyle:s.mode==='walking'?'dotted':'solid'}}>
    <LineIcon line={line}/>
    <strong>{s.service||modeName[s.mode]}</strong>
    {s.number&&(s.source?<a href={s.source} target="_blank" rel="noreferrer" title="查看列车时刻表">{s.number} ↗</a>:<b>{s.number}</b>)}
    <small>{join(s.duration,s.distance,s.count?.replace(/^[（(]|[)）]$/g,''),s.mode==='rail'&&!s.number&&!s.serviceCode?'车次号未提供':undefined)}</small>
    {names.length>0&&<span>{join(s.from?.time,s.from?.name,s.from?.platform)}</span>}
    {!!s.stops.length&&<details><summary>途经 {s.stops.length} 站</summary>
      {s.stops.map((p,i)=><span key={i}>{join(p.time,p.name,p.platform)}</span>)}</details>}
    {s.to&&<span>{join(s.to.time,s.to.name,s.to.platform)}</span>}
  </li>;
}
function OptionRow({option:o,active,choose,index}:{option:MapOption;active:boolean;choose:()=>void;index:number}){
  const numbers=o.steps.flatMap(s=>[s.number||s.serviceCode].filter((n):n is string=>!!n));
  const service=o.via||modeName[o.mode];
  return <article data-selected={active||undefined}>
    <button type="button" aria-pressed={active} aria-label={join('方案 '+(index+1),service,timeRange(o),o.eta,price(o))} onClick={choose}>
      <span><b>{timeRange(o)||o.eta}</b><strong>{price(o)}</strong></span>
      <span className="qds-ride-via"><LegStrip option={o}/><span>{join(service,...numbers.filter(n=>!service.includes(n)))}</span><small>{timeRange(o)?o.eta:''}</small></span>
    </button>
    {active&&<div className="qds-ride-detail">
      {(o.fareBasis||o.frequency||o.date||o.distance)&&<small>{join(o.date,o.frequency&&'同方向'+o.frequency,o.fareBasis,o.distance)}</small>}
      {!!o.steps.length&&<ol>{o.steps.map((s,i)=><Step key={i} step={s}/>)}</ol>}
      {!o.steps.length&&<small>地图没有提供分段详情，请查看原路线。</small>}
    </div>}
  </article>;
}

export function MapRouteShelf({rows,choose}:{rows:SavedMapRoute[];choose:(row:SavedMapRoute)=>void}){
  return <section className="qds-ride-shelf" aria-label="已存路线">{rows.map(row=>{
    const option=row.options[row.selected];
    return <button key={row.url} type="button" onClick={()=>choose(row)}>
      <b>{routeTitle(row)}</b>
      {option&&<LegStrip option={option}/>}
      <small>{join(option?.via,option?.eta,option?.fare,stamp(row))}</small>
    </button>;
  })}</section>;
}

export function MapImportPanel({route,selected,select,refresh,close}:{
  route:MapRoutePreview;selected:number;select:(index:number)=>void;refresh:()=>void;close:()=>void;
}){
  const {note,studio,notify,capturePlace}=useStudio();
  const [scope]=useState(()=>({briefRevision:studio.briefRevision,membershipRevision:studio.membershipRevision}));
  const existing=studio.mapRoutes?.find(r=>r.url===route.url);
  const [version,remember]=useState(existing?.version);
  const saved=existing&&existing.checkedAt===route.checkedAt&&existing.selected===selected;
  const [removing,confirm]=useState(false);
  const nearby=useRef<HTMLElement>(null);
  const lock=useRef(false);
  const [working,show]=useState(false);
  async function save(remove=false){
    if(lock.current)return;
    lock.current=true;show(true);
    try{
      const updated=await editStudio(note.id,(_,s)=>changeMapRoute(s,scope,route,remove?null:selected,version),false,true);
      remember(updated.studio?.mapRoutes?.find(r=>r.url===route.url)?.version);
      notify(remove?'已移除路线':'已保存路线和备选方案');
      if(remove)close();
    }catch(error){notify(message(error),true)}
    finally{lock.current=false;show(false)}
  }
  const active=route.options[selected];
  const approximate=route.stops.some(s=>s.approximate);
  const partial=active&&(!active.steps.length||active.steps.some(s=>s.railwayFrom||!s.railway&&!s.coordinates?.length));
  return <section className="qds-ride" aria-label="导入地图路线">
    <header><h3>{routeTitle(route)}</h3>
      <div><small>{join(modeName[route.mode],route.options.length+' 个方案',stamp(route)+' 查询')}</small>
        {!!route.nearby.length&&<button className="qds-text" type="button" onClick={()=>{
          nearby.current?.scrollIntoView({block:'nearest'});nearby.current?.querySelector('button')?.focus({preventScroll:true});
        }}>周边 {route.nearby.length} ↓</button>}</div>
    </header>
    {route.notice&&<p role="status">{route.notice}</p>}
    <div className="qds-ride-options">{route.options.map((o,i)=><OptionRow key={i} option={o} active={i===selected}
      index={i} choose={()=>{
        select(i);
        requestAnimationFrame(()=>document.querySelector('.qds-ride-options article[data-selected]')?.scrollIntoView({block:'nearest'}));
      }}/>)}</div>
    {active&&<p>{join(approximate?'高德坐标已近似转换':undefined,partial?'无轨迹路段按站点示意':undefined,
      route.mode==='transit'?'班次和票价以出发日为准':undefined)}</p>}
    {!!route.nearby.length&&<section className="qds-ride-near" ref={nearby}>
      <h4>{route.heading||'探索'+route.stops.at(-1)?.label+'周边'}</h4>
      <div>{route.nearby.map((p,i)=><button key={i} type="button" title={'查看并添加'+p.name}
        onClick={()=>capturePlace({text:p.name+'\n'+nearbyLink(p,route)})}>
        {p.image&&<img alt="" loading="lazy" referrerPolicy="no-referrer" src={p.image} onError={e=>{e.currentTarget.hidden=true}}/>}
        <b>{p.name}</b><small>{p.rating?'★ '+p.rating.toFixed(1)+' · ':''}添加地点</small>
      </button>)}</div>
    </section>}
    <div className="qds-ride-source">
      <a href={route.url} target="_blank" rel="noreferrer">{mapProvider(route)} ↗</a>
      {!removing&&<small>路线仅账号可见</small>}
      {existing&&<button className="qds-text" type="button" disabled={working} onClick={()=>confirm(!removing)}>{removing?'取消':'移除路线'}</button>}
      {removing&&<button className="qds-text" type="button" disabled={working} onClick={()=>void save(true)}>确认移除</button>}
    </div>
    <footer>
      <button type="button" className="qds-text" onClick={refresh} disabled={working}>重新查询</button>
      <button type="button" className="qr-primary-action" onClick={()=>void save()} disabled={working||!!saved||!active}>
        <Icon name={saved?'check':'plus'} size={14}/>{working?'处理中':saved?'已保存':existing?'更新路线':'保存路线'}
      </button>
    </footer>
  </section>;
}
