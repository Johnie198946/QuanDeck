import {placeIcon} from '../../src/components/ui/TravelStopLabel';
import {desktopHost} from '../../src/integration/desktop';
import {InlineReceiptPreview,ReceiptNote} from '../../src/components/results/receiptMarkdownSections';
import {useReadingDetail} from './ReadingDetailContext';
import {mapRequest} from '../../src/data/maps/documentMapRoutes';
import {hashText} from '../../src/data/contentHash';
import {useContext, useEffect, useMemo, useState, useRef} from 'react';
import {hasDirections,atlasDisplayMode,atlasModeNames,atlasNoteMap,type AtlasLeg,type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import {Icon} from '../../src/components/ui/Icon';
import {RouteOutline} from './map/RouteOutline';
import {GoogleNoteMap} from './map/GoogleNoteMap';
import './directions-card.css';

const mode=(leg:AtlasLeg)=>atlasModeNames[atlasDisplayMode(leg)];
const distance=(meters:number)=>meters<1000 ? meters+' 米' : Number((meters/1000).toFixed(2))+' 公里';

export function DirectionsCard({route}:{route:AtlasRouteInput}) {
  const [selected,select]=useState(0);
  const detail=useReadingDetail(), note=useContext(ReceiptNote), inline=useContext(InlineReceiptPreview);
  const [interactive,showMap]=useState<boolean>();
  const {stops,legs}=route;
  const map=useMemo(()=>atlasNoteMap(route),[route]);
  const segments=map.legs!.map(({from})=>{
    const leg=legs[from];
    return {caption:leg.minutes===undefined?'':mode(leg)+' '+leg.minutes+' 分钟',coordinates:leg.coordinates};
  });
  const preview=map.stops!.filter(stop=>stop.lat!==undefined && stop.lon!==undefined).length>1 || segments.some(s=>s.coordinates);
  const schematic=segments.some(s=>(s.coordinates?.length??0)<=2);
  const walking=legs.filter(leg=>leg.mode==='walking');
  const walkTime=walking.length && walking.every(l=>l.minutes!==undefined)
    ? walking.reduce((total,l)=>total+l.minutes!,0) : undefined;
  const walkDistance=walking.length && walking.every(l=>l.distanceMeters!==undefined)
    ? walking.reduce((total,l)=>total+l.distanceMeters!,0) : undefined;
  const google=route.provider==='google';
  const canSwitch=route.provider!=='amap' && !!segments.length;
  const routeKey=mapRequest(map);
  const saved=canSwitch && note?.travelSnapshots?.maps?.[hashText(routeKey)];
  const mapped=!!saved && (saved.journeys.some(row=>row.routes.length) || Object.keys(saved.pins).length>1);
  const detailed=hasDirections(route);
  const root=useRef<HTMLElement>(null);
  const watch=detail?.routeReader?.watch;
  const active=!!root.current && detail?.routeReader?.active?.node===root.current;
  const [surface,setSurface]=useState<'body'|'comment'|'answer'>();
  const commentHost=detail?.commentHost;
  useEffect(()=>{
    const node=root.current;
    // Activating the comments tab must not start other maps in the editor.
    // A timetable in the text already has a map in the sidebar.
    if(!node || !canSwitch || inline)return;
    if(node.closest('dialog.qr-answer-panel')){setSurface('answer');return;}
    if(commentHost?.contains(node)){setSurface('comment');return;}
    const remove=detailed||node.closest('.qnr-inline-receipt') ? watch?.(node,map) : undefined;
    setSurface(remove?'body':undefined);
    return remove;
  },[canSwitch,inline,watch,routeKey,detailed,commentHost]);
  const inBody=surface==='body';
  // The dialog and comment are alternate views of the sidebar route. Only
  // the card in the text needs a second map alongside the sidebar.
  const view=note && {noteId:note.id,routeKey,...(inBody && {inline:true})};
  const canDraw=canSwitch && !!desktopHost()?.googleNoteMapFrame && !inline;
  const live=interactive ?? (canDraw && (inBody?active:surface==='answer' ||
    surface==='comment' && !!detail?.commentsActive && !detail.current));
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
    {(preview || live || mapped) && <div className="qr-directions-map" data-live={live||undefined}>
      {live ? <GoogleNoteMap view={view} defer route={map} selected={selected} onSelect={index=>{
          select(index);
          if(inBody && root.current)showFull(root.current,index);
        }}/> :
        saved && mapped ? <RouteOutline route={{...map,stops:map.stops!.map((p,i)=>({...p,...saved.pins[i]}))}}
          journeys={saved.journeys} showPhotos={false} selected={selected} onSelect={select} notice="已保存的路线"/> :
        <RouteOutline route={map} segments={segments} showPhotos={false} selected={selected} onSelect={select}
          notice={schematic?'站点连线示意 · 非导航路径':'路线示意'}/>}
    </div>}
    <ol aria-label="逐段路线" className="qr-directions-legs">
      {stops.map((stop,i)=>{
        const leg=legs[i];
        const line=leg?.label || (leg&&mode(leg));
        return <li key={stop.id} data-walking={leg?.mode==='walking'||undefined}>
          {preview || live || mapped ? <button type="button" aria-pressed={selected===i} onClick={e=>{
            select(i);
            if(detail && canSwitch && (!live || inBody))showFull(e.currentTarget,i);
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
    {(route.sourceUrl||canSwitch) && <div className="qr-directions-actions">
      {route.sourceUrl && <a data-external-map href={route.sourceUrl} target="_blank" rel="noreferrer">
        {google?'Google Maps':'高德地图'}<Icon name="external" size={13}/>
      </a>}
      {route.checkedAt && <time dateTime={route.checkedAt}>{route.checkedAt.slice(0,10)}</time>}
      {canSwitch && (detail ? <button type="button" className="qr-directions-open" onClick={e=>showFull(e.currentTarget)}>
        <Icon name="map" size={15}/>查看路线
      </button> : <button type="button" aria-pressed={!!live} onClick={()=>showMap(!live)}>
        {live?(preview?'返回示意图':'收起地图'):'打开交互地图'}
      </button>)}
    </div>}
  </section>;
}
