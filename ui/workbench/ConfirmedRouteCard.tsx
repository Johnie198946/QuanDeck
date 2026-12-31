import {Fragment, useEffect, useId, useRef, useState, type CSSProperties} from 'react';
import {PlaceThumb} from './map/PlaceVisual';
import {Icon} from '../../src/components/ui/Icon';
import {atlasMapMode, atlasNoteMap, type AtlasLeg, type AtlasMode, type AtlasRouteInput, type AtlasStop} from '../../src/data/maps/confirmedRoute';
import {officialAtlasService} from '../../src/data/maps/officialAtlasService';
import {drivingRouteStory} from '../../src/data/maps/drivingRouteStory';
import {RouteNavigation} from './RouteNavigation';
import {DrivingRouteCard} from './DrivingRouteCard';
import {usableAtlasTrack} from '../../src/data/maps/routeAtlasTypes';
import {loadItineraryDiagram,loadRouteAtlasPreview, type AtlasArtwork} from '../../src/data/maps/routeAtlasArtwork';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../src/data/noteMap';
import {travelMapsUrl} from '../../src/data/travelRoute';
import {ConfirmedRouteMap, legChoices} from './ConfirmedRouteMap';
import {AtlasModeIcon, modeLabels} from './routeAtlasModes';
import {ItineraryDiagramPicture} from './ItineraryDiagramPicture';
import './confirmed-route-card.css';

interface Props {
  route:AtlasRouteInput; artwork:AtlasArtwork;
  onFocus?:(point:GoogleNotePoint,scope:GoogleNoteRoute)=>void;onOverview?:(scope:GoogleNoteRoute)=>void;onRestore?:()=>Promise<boolean>;
}

function externalSource(value?:string) {
  try {const url=new URL(value || '');if(/^https?:$/.test(url.protocol))return url.href;}catch{/* Optional source. */}
}

function legUrl(mode:AtlasMode,from:AtlasStop,to:AtlasStop) {
  if(mode==='flight')return;
  return travelMapsUrl(from,to,atlasMapMode(mode));
}

function serviceName(mode:AtlasMode,label?:string) {
  if(!label || mode==='walking' || label===modeLabels[mode])return modeLabels[mode];
  return label;
}

function queryCaption(result:AtlasLeg['google']){
  if(!result)return 'Google 地图尚未核对';
  if(result.status==='unsupported')return '航班与班次请向承运方核实';
  if(result.status==='unavailable')return 'Google 地图暂未返回这段路线';
  const measurements=[result.durationSeconds===undefined?'':'约 '+Math.round(result.durationSeconds/60)+' 分钟',
    result.distanceMeters===undefined?'':(result.distanceMeters<1000?Math.round(result.distanceMeters)+' 米':Number((result.distanceMeters/1000).toFixed(1))+' 公里')].filter(Boolean);
  return ['Google 地图',...measurements,result.status==='summary'?'路线摘要':'已核对'].filter(Boolean).join(' · ');
}
function TransportRow({route,leg,index,from,to,selected,onChoose,track}:{
  route:AtlasRouteInput;
  leg:AtlasLeg;index:number;from:AtlasStop;to:AtlasStop;selected?:number;onChoose:(index:number)=>void;track?:NonNullable<AtlasArtwork['geography']>['tracks'][number]
}) {
  const options=legChoices(leg);
  const active=options[selected ?? 0];
  const official=active && officialAtlasService(route,{...leg,...active});
  const href=active && (externalSource(active.google?.sourceUrl) || legUrl(active.mode,from,to));
  return <div className="qca-transport" data-leg-index={index}>
    <div role="group" className="qca-options" aria-label={from.label+'至'+to.label+'的交通方式'}>
      {options.map((option,i)=>{
        const name=serviceName(option.mode,option.label);
        const content=<><AtlasModeIcon mode={option.mode} size={14}/>{name}</>;
        return <Fragment key={i}>
          {i>0 && <span className="qca-or">或</span>}
          {options.length===1 ? <span className="qca-service" data-mode={option.mode}>{content}</span> :
            <button type="button" className="qca-service" data-mode={option.mode}
              aria-label={'预览'+name+'方案'} aria-pressed={selected===i} onClick={()=>onChoose(i)}>{content}</button>}
        </Fragment>;
      })}
      {leg.minutes!==undefined && options.length===1 && active.google?.durationSeconds===undefined && <span className="qca-time">计划 {leg.minutes} 分钟</span>}
      {track?.publicService && <span className="qca-time" title="实际乘降站">{track.publicService.name} · {track.publicService.boarding} → {track.publicService.alighting}</span>}
      <span className="qca-time">{queryCaption(active?.google)}</span>
      {official && <a className="qca-time" href={official.url} target="_blank" rel="noreferrer">{official.label}</a>}
    </div>
    {href && <a className="qca-segment-link" href={href} target="_blank" rel="noopener noreferrer"
      title={'在 Google 地图查看'+from.label+'至'+to.label} aria-label={'在 Google 地图查看'+from.label+'至'+to.label}><Icon name="external" size={13}/></a>}
  </div>;
}

function stopThumbnail(src:string,node:AtlasArtwork['nodes'][number]):CSSProperties {
  const b=node.artBox;
  return {backgroundImage:'url("'+src+'")',backgroundSize:100/b.width+'% '+100/b.height+'%',
    backgroundPosition:100*b.x/(1-b.width)+'% '+100*b.y/(1-b.height)+'%'};
}

function StopRow({stop,index,src,node,selected,onStop}:{
  stop:AtlasStop;index:number;src?:string;node?:AtlasArtwork['nodes'][number];selected:boolean;onStop:(stop:AtlasStop)=>void
}) {
  const feature=stop.landmark || node?.feature;
  const source=externalSource(stop.source);
  const imageTitle=node?.illustration==='category'?'地点类型示意':feature;
  return <div className="qca-stop-row" data-active={selected || undefined}>
    <span className="qca-number" aria-hidden="true">{index+1}</span>
    <button type="button" className="qca-stop-detail" data-stop-id={stop.id} onClick={()=>onStop(stop)} aria-label={'查看'+stop.label} aria-description={imageTitle}>
      {src && node && !stop.catalogPhoto ? <span aria-hidden="true" className="qca-thumb" title={imageTitle} style={stopThumbnail(src,node)}/> : <PlaceThumb place={stop}/>}
      <span className="qca-stop-copy"><strong>{stop.label}</strong>{feature && <span>{feature}</span>}{node?.activity && <span>{node.activity}</span>}</span>
    </button>
    {source && <a className="qca-source" href={source} target="_blank" rel="noopener noreferrer"
      aria-label={'查看'+stop.label+'的地点资料'} title="地点资料"><Icon name="external" size={12}/></a>}
  </div>;
}

export function ConfirmedRouteCard(props:Props) {
  return <ConfirmedRouteContent key={props.artwork.noteId+'|'+props.artwork.key} {...props}/>;
}

function ConfirmedRouteContent({route,artwork,onFocus,onOverview,onRestore}:Props) {
  const [src,setSrc]=useState<string>();
  const [diagramSrc,setDiagramSrc]=useState<string>();
  const [landscapeSeed,setLandscapeSeed]=useState(artwork.geography?.landscapeSeed);
  const [unavailable,setUnavailable]=useState(false);
  const [retry,setRetry]=useState(0);
  const [restoring,setRestoring]=useState(false);
  const [restoreError,setRestoreError]=useState('');
  const [selection,setSelection]=useState<string>();
  const [preview,setPreview]=useState<Record<number,number>>({});
  const [expanded,setExpanded]=useState(false);
  const detailId=useId();
  const latest=useRef(artwork);
  latest.current=artwork;
  useEffect(()=>{
    let active=true;
    const urls:string[]=[];
    const art=latest.current;
    setUnavailable(false);setSrc(undefined);setDiagramSrc(undefined);
    Promise.all([loadRouteAtlasPreview(art),art.diagram?.geometry==='network-v1'?loadItineraryDiagram(art):undefined]).then(([base,diagram])=>{
      if(!active)return;
      urls.push(URL.createObjectURL(base.blob));setSrc(urls[0]);setLandscapeSeed(base.seed);
      if(diagram){urls.push(URL.createObjectURL(diagram));setDiagramSrc(urls[1]);}
    }).catch(()=>{if(active)setUnavailable(true);});
    return ()=>{active=false;urls.forEach(url=>URL.revokeObjectURL(url));};
  },[artwork.key,artwork.file.id,artwork.diagram?.file.id,artwork.noteId,retry]);
  async function restore() {
    if(restoring)return;
    setRestoreError('');
    setRestoring(true);
    try {
      if(!onRestore || await onRestore())setRetry(n=>n+1);
    } catch(error) {
      setRestoreError(error instanceof Error?error.message:'插画恢复失败，请重试。');
    } finally {setRestoring(false);}
  }
  const nodes=new Map(artwork.nodes.map(node=>[node.stopId,node]));
  const stops=new Map(route.stops.map((stop,i)=>[stop.id,{stop,index:i}]));
  const active=route.legs.map((leg,i)=>legChoices(leg)[preview[i]??0]);
  const missingTrack=active.some((leg,i)=>leg.mode!=='flight' &&
    !usableAtlasTrack(artwork.geography?.tracks.find(t=>t.leg===i&&t.option===(preview[i]??0)),false));
  const modes=Array.from(new Set(active.map(leg=>leg.mode)));
  const single=modes.length===1?modes[0]:undefined;
  const flight=single==='flight';
  const hasTotal=(key:'durationSeconds'|'distanceMeters')=>active.length>0 && active.every(leg=>
    (leg.google?.status==='summary'||leg.google?.status==='verified') && Number.isFinite(leg.google[key]));
  const minutes=!flight && hasTotal('durationSeconds') ? Math.round(active.reduce((sum,l)=>sum+l.google!.durationSeconds!,0)/60) : undefined;
  const length=!flight && hasTotal('distanceMeters') ? active.reduce((sum,l)=>sum+l.google!.distanceMeters!,0) : undefined;
  const duration=minutes===undefined?undefined:minutes>=60
    ? '约 '+Math.floor(minutes/60)+' 小时'+(minutes%60?' '+minutes%60+' 分钟':'') : '约 '+minutes+' 分钟';
  const distance=length===undefined?undefined:length<1000?Math.round(length)+' 米':Number((length/1000).toFixed(1))+' 公里';
  const carriers=[...new Set(active.map(l=>l.label).filter(label=>label && !['飞机','航班','飞往'].includes(label)))];
  const metric=flight ? (carriers.length===1?carriers[0]:active.length+' 段航程') : duration??distance??active.length+' 段行程';
  const stopover=route.stops.length===3?'经停'+route.stops[1].label:route.stops.length>2?'经停 '+(route.stops.length-2)+' 站':'直达';
  const secondary=flight?stopover:(duration&&distance?distance:route.stops.length+' 站');
  const navigate=single && single!=='flight' && single!=='ferry' && route.stops.length>=2 &&
    (route.stops.length===2 || !['rail','bus','transit'].includes(single)) && atlasMapMode(single);
  const toggleDetails=()=>setExpanded(open=>!open);
  function scopedMap(options=preview) {
    const legs=route.legs.map((leg,i)=>({...leg,...legChoices(leg)[options[i]??0]}));
    return atlasNoteMap({...route,legs});
  }
  function chooseStop(stop:AtlasStop) {
    setSelection(stop.id);
    onFocus?.(stop,scopedMap());
  }
  function chooseService(leg:number,index:number) {
    const next={...preview,[leg]:index};
    setPreview(next);
    onOverview?.(scopedMap(next));
  }
  function row(id:string) {
    const entry=stops.get(id);
    return entry && <StopRow {...entry} src={src} node={nodes.get(id)} selected={selection===id} onStop={chooseStop}/>;
  }
  if(!unavailable && artwork.registeredPlate && single==='driving' && !route.legs.some(leg=>leg.alternatives?.length)) {
    const map=atlasNoteMap(route);
    const {story}=drivingRouteStory(map,route.instructions ?? '',[route.title,route.legs[0]?.label,route.instructions].filter(Boolean).join(' '));
    if(story.asset===artwork.registeredPlate){
      const verification=route.legs[0]?.google;
      return <DrivingRouteCard route={map} story={story} onFocus={onFocus && (point=>onFocus(point,map))} onOverview={onOverview && (()=>onOverview(map))}
        duration={verification?.durationSeconds!==undefined?Math.round(verification.durationSeconds/60)+' 分钟':undefined}
        distance={verification?.distanceMeters!==undefined?Number((verification.distanceMeters/1000).toFixed(1))+' 公里':undefined}
        confirmed description={<div className="qca-map-provenance">{queryCaption(verification)}
          {onRestore&&verification?.status!=='verified'&&<button type="button" onClick={restore} disabled={restoring}>重新核对</button>}
          {restoreError&&<p role="alert">{restoreError}</p>}
          {artwork.diagram&&diagramSrc&&<ItineraryDiagramPicture route={route} diagram={artwork.diagram} src={diagramSrc} onStop={chooseStop}
            onOverview={onOverview && (()=>onOverview(map))}/>}
        </div>}/>;
    }
  }
  return <section className="qdr-card qca-card" aria-label="已确认路线插画">
    {artwork.diagram && diagramSrc && Object.values(preview).every(index=>index===0) ?
      <ItineraryDiagramPicture route={route} diagram={artwork.diagram} src={diagramSrc} onStop={chooseStop}
        onOverview={onOverview && (()=>{setSelection(undefined);onOverview(scopedMap());})}/> :
      !artwork.geography && !artwork.registeredPlate ?
      <div className="qca-art-status">这张笔记使用旧版路线图。{onRestore&&<button type="button" disabled={restoring} onClick={restore}>生成地景路线图</button>}</div> :
      <ConfirmedRouteMap {...{route,artwork,src,unavailable,selection,preview}} onOverview={onOverview && (()=>{setSelection(undefined);onOverview(scopedMap());})} onStop={chooseStop} modes={modes} onRetry={restore} repairing={restoring} canRestore={!!onRestore}/>}
    <div className="qdr-details qdr-summary">
      {navigate ?
        <button type="button" className="qca-summary-toggle qdr-metrics" aria-expanded={expanded} aria-controls={detailId}
          aria-label="查看分段行程" onClick={toggleDetails}><strong>{metric}</strong><span>{secondary}</span><Icon name="chevron-down" size={13}/></button> :
        <div className="qdr-metrics"><strong>{metric}</strong><span>{secondary}</span></div>}
      {navigate ? <RouteNavigation stops={route.stops} mode={navigate}/> :
        <button type="button" className="qdr-navigation qca-detail-trigger" aria-expanded={expanded} aria-controls={detailId} onClick={toggleDetails}>
          <AtlasModeIcon mode={modes[0]} size={15}/>{flight?'航段详情':'分段行程'}<Icon name="chevron-down" size={12}/>
        </button>}
    </div>
    {restoreError && <div className="qca-repair-error" role="alert">{restoreError}</div>}
    <div className="qca-roadbook" id={detailId} hidden={!expanded} aria-label="分段行程">
      <ol className="qca-segments">
        {route.legs.map((leg,i)=>{
          const from=stops.get(leg.from),to=stops.get(leg.to);
          if(!from || !to)return null;
          return <li key={i}>
            {(i===0 || route.legs[i-1].to!==leg.from) && row(leg.from)}
            <TransportRow route={route} from={from.stop} to={to.stop} leg={leg} index={i} selected={preview[i]??0} onChoose={option=>chooseService(i,option)}
              track={artwork.geography?.tracks.find(t=>t.leg===i&&t.option===(preview[i]??0))}/>
            {row(leg.to)}
          </li>;
        })}
      </ol>
    {missingTrack && <p className="qca-art-status">未核实轨迹的区间已留空，可打开地图核对。</p>}
    {modes.includes('flight') && <p className="qca-art-status">航线仅示意起降顺序，实际航迹以当次航班为准。</p>}
    {artwork.geography && artwork.diagram && artwork.diagram.geometry!=='network-v1' && onRestore &&
      <button type="button" className="qca-art-status" disabled={restoring} onClick={restore}>按实际轨迹更新行程图</button>}
    {artwork.geography&&<p className="qca-art-status">{landscapeSeed?'随包水彩地景':artwork.geography.illustration==='generated'?(artwork.geography.model==='disabled'?'已保存的 AI 地景插画':'AI 地景插画'):artwork.geography.model==='enabled'?'地形绘图':'地形绘图 · AI 插画未启用'}{artwork.geography.terrainScenes?' · '+artwork.geography.terrainScenes+' 处地形特写':''}</p>}
    {artwork.nodes.some(n=>n.located===false)&&<p className="qca-art-status">有 {artwork.nodes.filter(n=>n.located===false).length} 处地点待定位。</p>}
    {artwork.geography?.terrain==='unavailable'&&<p className="qca-art-status">详细地形暂未加载。</p>}
    {artwork.geography?.terrain==='partial'&&<p className="qca-art-status">部分地形资料待加载。</p>}
    {(artwork.geography?.illustration==='failed'||!!artwork.geography?.sceneFailures)&&<p className="qca-art-status">部分插画待生成，当前显示地形绘图。</p>}
    {onRestore&&route.legs.some(l=>[l,...l.alternatives??[]].some(o=>o.mode!=='flight'&&(!o.google||o.google.status==='unavailable')))&&
      <div className="qca-art-status"><button type="button" disabled={restoring} onClick={restore}>重新向 Google 地图核对</button></div>}

    {artwork.geography?.recipe&&<details className="qca-recipe"><summary>插画生成参数</summary>
      <strong>{artwork.geography.recipe.style}</strong>
      <pre>{JSON.stringify(artwork.geography.recipe.parameters,null,2)}</pre>
      <strong>{landscapeSeed?'地景绘制模板':artwork.geography.illustration==='generated'?'本次生图提示词':'配置 AI 后使用的提示词'}</strong>
      <pre>{artwork.geography.recipe.prompt}</pre>
    </details>}
    </div>
  </section>;
}
