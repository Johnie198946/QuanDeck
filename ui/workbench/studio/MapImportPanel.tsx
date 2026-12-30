import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {arrivalDay,routeHighlights,routeMinutes,transitChanges} from '../../../src/data/tripRouteComparison';
import {useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {AnimatePresence,motion,useIsPresent} from 'motion/react';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {LoadingDots} from '../../../src/components/ui/LoadingDots';
import {PlaceOrbit} from '../../../src/components/ui/LoadingState';
import {Icon} from '../../../src/components/ui/Icon';
import {editStudio} from '../../../src/data/studioStore';
import {placeClip} from '../../../src/data/tripPlaceCapture';
import {alternateTwoWheeler,changeMapRoute,endpointsOnly,nearbyLink,routeTitle,routePrice as price,
  type MapRoutePreview,type MapOption,type MapStep,type SavedMapRoute} from '../../../src/data/tripMapImport';
import {message,useStudio} from './context';
import {LegStrip,LineIcon} from './MapRouteCards';
import {mapLineStyle,type MapLink} from '../../../desktop/app/trip-map-link.mjs';
import type {MapReading} from './useMapImport';
import './map-import.css';

const join=(...values:(string|undefined)[])=>values.filter(Boolean).join(' · ');
const modeName={transit:'公共交通',walking:'步行',driving:'驾车',bicycling:'骑行',motorcycling:'摩托车',rail:'列车',bus:'公交',ferry:'轮渡'};
const timeRange=(o:MapOption)=>[o.departure,o.arrival].filter(Boolean).join(' – ');
const stamp=(route:MapRoutePreview)=>new Date(route.checkedAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

function Step({step:s,solo}:{step:MapStep;solo:boolean}){
  const line=mapLineStyle(s.mode,s.style);
  const onlyDirections=solo&&!!s.instructions?.length&&!s.from&&!s.to&&!s.number&&(!s.service||s.service===modeName[s.mode]);
  const timing=join(s.duration,s.distance,s.count?.replace(/^[（(]|[)）]$/g,''),line.vehicle==='train'&&!s.number&&!s.serviceCode?'车次号未提供':undefined);
  const station=(p:MapStep['from'])=>p&&<span className="qds-ride-stop">
    {p.time&&<time>{p.time}</time>}<span>{p.name}</span>{p.platform&&<small>{p.platform}</small>}
  </span>;
  return <li style={{'--leg-color':line.color} as CSSProperties} data-walk={s.mode==='walking'||undefined}>
    <LineIcon line={line}/>
    {!onlyDirections&&<div className="qds-ride-service">
      <strong>{s.service||modeName[s.mode]}</strong>
      {s.number&&(s.source?<a href={s.source} target="_blank" rel="noreferrer" title="查看列车时刻表">{s.number} ↗</a>:<b>{s.number}</b>)}
      {timing&&<small>{timing}</small>}
    </div>}
    {(s.first||s.last||s.interval)&&<small>{join(s.first&&'本站首班 '+s.first,s.last&&'末班 '+s.last,s.interval)}</small>}
    {station(s.from)}
    {!!s.stops.length&&<details><summary>途经 {s.stops.length} 站</summary>
      {s.stops.map((p,i)=><span key={i}>{join(p.time,p.name,p.platform)}</span>)}</details>}
    {station(s.to)}
    {!!s.instructions?.length&&<details><summary>{s.mode==='walking'?'步行指引':s.mode==='bicycling'?'骑行指引':'行驶指引'} · {s.instructions.length} 步</summary>
      {s.instructions.map((text,i)=><span key={i}>{i+1}. {text}</span>)}</details>}
  </li>;
}

// A small itinerary above the detailed stops. Only use relative durations
// when every leg has one. The minimum segment width keeps walks visible.
function JourneyStrip({option:o}:{option:MapOption}){
  const parts=o.steps.length?o.steps:[{mode:o.mode,style:undefined,duration:o.eta}];
  if(parts.length>8)return <LegStrip option={o}/>;
  const durations=parts.map(s=>routeMinutes(s.duration));
  const timed=durations.every(Boolean);
  return <span className="qds-ride-trace" aria-hidden="true">
    {parts.map((s,i)=>{
      const line=mapLineStyle(s.mode,s.style);
      return <span key={i} data-walk={s.mode==='walking'||undefined}
        style={{color:line.color,flexGrow:timed?durations[i]:1}}>
        <LineIcon line={line}/>
      </span>;
    })}
  </span>;
}
function RouteFold({children,reduced}:{children:ReactNode;reduced:boolean}){
  const present=useIsPresent();
  return <motion.div className="qds-ride-fold" inert={!present}
    initial={reduced?false:{height:0,opacity:0}}
    animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}}
    transition={reduced?{duration:0}:{duration:.48,ease:[.24,.72,.28,1]}}>
    {children}
  </motion.div>;
}

function OptionRow({option:o,active,open,choose,index}:{option:MapOption;active:boolean;open:boolean;choose:()=>void;index:number}){
  const reduced=useReducedEffects();
  const numbers=o.steps.flatMap(s=>[s.number||s.serviceCode].filter((n):n is string=>!!n));
  const service=o.via||modeName[o.mode];
  const time=timeRange(o),day=arrivalDay(o),cost=price(o);
  const caption=join(service,...numbers.filter(n=>!service.includes(n)));
  const info=join(o.tag,o.date,o.frequency&&'同方向'+o.frequency,o.fareBasis,cost!==o.distance?o.distance:undefined,o.walking);
  const changes=transitChanges(o);
  const tripTime=time?o.eta:undefined;
  return <article data-selected={active||undefined}>
    <button type="button" aria-pressed={active} aria-expanded={open}
      aria-label={join('方案 '+(index+1),caption,time,day,o.eta,changes,cost)} onClick={choose}>
      <span className="qds-ride-figures">
        <b>{time||o.eta}{day&&<em>{day}</em>}</b>
        {cost&&<strong data-empty={cost==='票价未提供'||undefined}>{cost}</strong>}
        <Icon name="chevron-down" size={14}/>
      </span>
      {open?<span className="qds-ride-metrics" data-road={o.mode!=='transit'||undefined}>
        <span>{join(tripTime,changes)||modeName[o.mode]}</span><span>{caption!==modeName[o.mode]?caption:''}</span>
      </span>:
        <span className="qds-ride-via"><LegStrip option={o}/><span>{caption}</span>{tripTime&&<small>{tripTime}</small>}</span>}
      <span className="qds-ride-diagram" aria-hidden="true"><span>{open&&<JourneyStrip option={o}/>}</span></span>
    </button>
    <AnimatePresence initial={false}>
    {open&&<RouteFold reduced={reduced}>
      <div className="qds-ride-detail">
      {(info||o.taxi)&&<div className="qds-ride-facts">
        {info&&<small>{info}</small>}{o.taxi&&<small>打车参考 {o.taxi}</small>}
      </div>}
      {!!o.steps.length&&<ol>{o.steps.map((s,i)=><Step key={i} step={s} solo={o.steps.length===1&&o.mode!=='transit'}/>)}</ol>}
      {!o.steps.length&&<small>暂无分段详情。</small>}
      </div>
    </RouteFold>}
    </AnimatePresence>
  </article>;
}


export function MapRouteShelf({rows,choose}:{rows:SavedMapRoute[];choose:(row:SavedMapRoute)=>void}){
  return <section className="qds-ride-shelf" aria-label="已存路线">{rows.map(row=>{
    const option=row.options[row.selected];
    return <button key={row.url} type="button" onClick={()=>choose(row)}>
      <b>{routeTitle(row)}</b>
      {option?<LegStrip option={option}/>:<LineIcon line={mapLineStyle(row.mode)}/>}
      <small>{join(modeName[row.mode],option?.via,option?.eta,option?price(option):'仅起终点',stamp(row))}</small>
    </button>;
  })}</section>;
}

export function MapBatchTabs({batch,part,choose}:{batch:string[];part:number;choose:(index:number)=>void}){
  if(batch.length<2)return null;
  return <nav className="qds-map-batch" aria-label="选择地图链接">{batch.map((url,i)=>{
    const entry=placeClip(url,batch),item=entry.link;
    const mode=item?.kind==='route'&&item.provider==='amap'&&item.mode?{driving:'驾车',transit:'公交',walking:'步行',bicycling:'骑行',motorcycling:'摩托车'}[item.mode]:'';
    return <button key={url} type="button" aria-pressed={i===part} onClick={()=>choose(i)}>
      {i+1} · {item?.kind==='route'?mode||'路线':item?.kind==='place'?(entry.fields.name||item.place.label).slice(0,16)||'子地点':'链接'}</button>;
  })}</nav>;
}

export function MapImportWait({link,reading}:{link:MapLink;reading:MapReading}){
  return <section className="qds-import-wait" role="status" aria-busy={reading.loading}>
    {link.kind==='route'&&<strong>{routeTitle(link)}</strong>}
    {reading.loading?<>{link.kind==='short'?<span className="qds-place-reading"><PlaceOrbit/>正在解析地图链接</span>:
      <span><LoadingDots/>{join(link.kind==='route'&&link.mode?modeName[link.mode]:undefined,'正在获取路线')}</span>}
      <div className="qds-ride-placeholder" aria-hidden="true"><i/><i/><i/></div></>:<>
      {reading.error}
      <button type="button" className="qds-text" onClick={reading.retry}>重试</button></>}
  </section>;
}

export function MapImportPanel({route,selected,select,close,replace,view,addNearby,onSaved}:{
  replace?:(url:string)=>void;view?:()=>void;addNearby?:(text:string)=>void;onSaved?:()=>void;
  route:MapRoutePreview;selected:number;select:(index:number)=>void;close:()=>void;
}){
  const {note,studio,notify,capturePlace}=useStudio();
  const [scope]=useState(()=>({briefRevision:studio.briefRevision,membershipRevision:studio.membershipRevision}));
  const existing=studio.mapRoutes?.find(r=>r.url===route.url);
  const bookmark=endpointsOnly(route);
  const [version,remember]=useState(existing?.version);
  const saved=existing&&existing.checkedAt===route.checkedAt&&existing.selected===selected;
  const [removing,confirm]=useState(false);
  const reduced=useReducedEffects();
  const nearby=useRef<HTMLElement>(null);
  const options=useRef<HTMLDivElement>(null);
  const lock=useRef(false);
  const [working,show]=useState<'save'|'remove'>();
  async function save(remove=false){
    if(lock.current)return;
    lock.current=true;show(remove?'remove':'save');
    try{
      const updated=await editStudio(note.id,(_,s)=>changeMapRoute(s,scope,route,remove?null:selected,version),false,true);
      remember(updated.studio?.mapRoutes?.find(r=>r.url===route.url)?.version);
      notify(remove?'已移除路线':bookmark?'已保存起终点和原链接':'已保存路线和备选方案');
      if(remove)close();else onSaved?.();
    }catch(error){notify(message(error),true)}
    finally{lock.current=false;show(undefined)}
  }
  const active=route.options[selected];
  // External category shortcuts cannot be placed on this map. Only
  // keep the existing, addressable Google place cards in the editor.
  const nearCount=route.provider==='google'?route.nearby.length:0;
  const partial=active&&(!active.steps.length||active.steps.some(s=>s.railwayFrom||!s.railway&&!s.coordinates?.length));
  const shortcuts=routeHighlights(route.options);
  const alternative=replace&&alternateTwoWheeler(route);
  const [folded,fold]=useState(false);
  function choose(i:number,jump=false){
    const collapse=!jump&&selected===i&&!folded;
    fold(collapse);
    select(i);
    if(collapse)return;
    requestAnimationFrame(()=>{
      const row=options.current?.querySelector<HTMLElement>('article[data-selected]');
      const scroll=row?.closest('.qds-map-options')||options.current?.closest('.qds-ride');
      if(!row||!scroll)return;
      if(jump)row.querySelector('button')?.focus({preventScroll:true});
      const bounds=scroll.getBoundingClientRect(),item=row.getBoundingClientRect();
      const room=bounds.height-65;
      if(item.top<bounds.top||item.bottom>bounds.top+room)
        scroll.scrollBy({top:item.top-bounds.top-8,behavior:reduced?'instant':'smooth'});
    });
  }
  return <section className="qds-ride" aria-label="导入地图路线">
    <header>
      <div className="qds-ride-headline">
        <h3>{routeTitle(route)}</h3>
        {existing&&<button className={removing?'qds-text':'qds-icon'} type="button" disabled={!!working}
          title={removing?'取消':'移除路线'} aria-label={removing?'取消':'移除路线'} aria-expanded={removing}
          onClick={()=>confirm(!removing)}>{removing?'取消':<Icon name="trash" size={15}/>}</button>}
        {removing&&<button className="qds-text" type="button" disabled={!!working} onClick={()=>void save(true)}>
          {working==='remove'?'移除中':'确认移除'}
        </button>}
      </div>
      <div className="qds-ride-meta">
        <small role="status">{join(modeName[route.mode],bookmark?'仅起终点':route.options.length+' 个方案')}</small>
        {alternative&&<button type="button" className="qds-text" data-mode={route.mode} disabled={!!working} onClick={()=>replace?.(alternative.url)}>
          <Icon name={route.mode==='motorcycling'?'cycling':'motorcycle'} size={14}/>{alternative.label}</button>}
        {!!nearCount&&<button className="qds-text" type="button" onClick={()=>{
          nearby.current?.scrollIntoView({block:'nearest'});nearby.current?.querySelector<HTMLElement>('button,a')?.focus({preventScroll:true});
        }}>周边 {nearCount} <Icon name="chevron-down" size={12}/></button>}
      </div>
    </header>
    {bookmark?<p role="status">{existing?.options.length?'已保留之前保存的方案。':saved?'已保存起终点。':'暂无完整路线，可以先保存起终点。'}</p>:
      route.notice&&<p role="status">{route.notice}</p>}
    {shortcuts.length>0&&<nav className="qds-ride-jumps" aria-label="路线比较">
      {shortcuts.map(s=><button key={s.label} type="button" aria-pressed={selected===s.index} onClick={()=>choose(s.index,true)}>
        {s.label==='最快'&&<Icon name="clock" size={13}/>}{s.label}<b>{s.value}</b>
      </button>)}
    </nav>}
    <div className="qds-ride-options" ref={options}>{route.options.map((o,i)=><OptionRow key={i} option={o}
      active={i===selected} open={i===selected&&!folded} index={i} choose={()=>choose(i)}/>)}</div>

    {active&&<p className="qds-ride-note">{join(partial?'无轨迹路段按站点示意':undefined,
      route.mode==='transit'?'班次和票价以出发日为准':undefined,stamp(route)+' 查询')}</p>}
    {!!nearCount&&<section className="qds-ride-near" ref={nearby}>
      <h4>{route.heading||'探索'+route.stops.at(-1)?.label+'周边'}</h4>
      <div>{route.nearby.map((p,i)=><button key={i} type="button" title={'查看并添加'+p.name}
        onClick={()=>{
          const text=p.name+'\n'+nearbyLink(p,route);
          if(addNearby)addNearby(text);else capturePlace({text});
        }}>
        <i><Icon name={placeIcon(undefined,p.name)} size={23}/>{p.image&&<img alt="" loading="lazy" referrerPolicy="no-referrer" src={p.image} onError={e=>{e.currentTarget.hidden=true}}/>}</i>
        <b>{p.name}</b><small>{p.rating?'★ '+p.rating.toFixed(1)+' · ':''}添加地点</small>
      </button>)}</div>
    </section>}
    {!removing&&<footer>
      {view&&<button type="button" className="qds-text" onClick={view} disabled={!!working}><Icon name="map" size={15}/>在地图上查看</button>}
      <button type="button" className={bookmark?'qds-action qds-endpoints':'qr-primary-action'} data-saved={saved||undefined} aria-live="polite" onClick={()=>void save()} disabled={!!working||!!saved||!active&&(!bookmark||!!existing?.options.length)}>
        <Icon key={saved?'saved':'save'} name={saved?'check':'plus'} size={14}/><span>{working==='save'?'保存中':saved?'已保存':bookmark?'仅存起终点':existing?'更新路线':'保存路线'}</span>
      </button>
    </footer>}
  </section>;
}
