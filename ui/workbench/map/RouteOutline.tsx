import {legIcon,modeIcon,travelIcons,type ModeIcon} from '../../../src/data/maps/transportShapes';
import {placeIcon} from '../../../src/components/ui/TravelStopLabel';
import {itineraryJourney} from '../../../src/data/maps/routeEvidence';
import {cachedRail} from '../../../src/data/maps/itineraryRail';
import {airportSource,flightPins} from '../../../src/data/maps/airportReference';
import {routeShape,publicTripLayers,railSource,railLicence,railCredit,stopSequence} from '../../../src/data/maps/publicTrip';
import {routeLegs, routeStops,mapNodes,nodeLabel} from '../../../src/data/noteMap';
import {useLayoutEffect, useRef, useState} from 'react';
import type {GoogleNotePoint, GoogleNoteRoute, PlaceGuide} from '../../../src/integration/desktop';
import type {JourneyReply} from '../../../src/data/noteTimetable';
import {Icon} from '../../../src/components/ui/Icon';

type Point = [number,number];
type Geometry = {geoJsonLinestring?:{coordinates?:Point[]}};
type Route = {polyline?:Geometry;routeLabels?:string[];legs?:{steps?:{geometryPaths?:Point[][];polyline?:Geometry;travelMode?:string}[]}[]};
const valid=(p?:Point):p is Point=>!!p && Number.isFinite(p[0]) && Math.abs(p[0])<=180 && Number.isFinite(p[1]) && Math.abs(p[1])<=90;
function parts(route?:Route) {
  if ((route?.polyline?.geoJsonLinestring?.coordinates?.length??0)>1) return [{points:route?.polyline?.geoJsonLinestring?.coordinates}];
  return (route?.legs??[]).flatMap(leg=>(leg.steps??[]).flatMap(step=>(step.geometryPaths??[step.polyline?.geoJsonLinestring?.coordinates])
    .map(points=>({points,walk:step.travelMode==='WALK'}))));
}

function project(point:Point, start:number):Point {
  // Unwrap at the first waypoint so a route crossing the date line stays local.
  const lon=start+((point[0]-start+540)%360)-180;
  const lat=Math.max(-85,Math.min(85,point[1]))*Math.PI/180;
  return [lon,-Math.log(Math.tan(Math.PI/4+lat/2))*180/Math.PI];
}

// Place each capsule as near its coordinate as the available space allows. The
// dot and short leader still identify the real position when labels are crowded.
function positionLabels(pins:(Point|undefined)[],names:string[],width:number,height:number,stopCount=pins.length,iconsOnly=false) {
  const occupied:{x:number;y:number;w:number}[]=[];
  const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max));
  const h=28;
  return pins.map((pin,index)=>{
    if(!pin || width<50 || height<h+4)return;
    // Keep space for the category glyph, optional thumbnail, corner number and leg mode.
    const w=iconsOnly?32:Math.min(width-4,150,(index<stopCount ? 63 : 34)+Array.from(names[index]).length*12);
    const firstX=clamp(pin[0],w/2+2,width-w/2-2),firstY=clamp(pin[1]-h/2,h/2+2,height-h/2-2);
    let best:{x:number;y:number;w:number}|undefined,score=Infinity;
    for(let row=0;row<=Math.ceil(height/(h+4));row++) {
      if((row-1)*(h+4)>score)break;
      for(const dy of row?[row,-row]:[0]) {
        const y=clamp(firstY+dy*(h+4),h/2+2,height-h/2-2);
        for(let col=-Math.ceil(width/(w+4));col<=Math.ceil(width/(w+4));col++) {
          const x=clamp(firstX+col*(w+4),w/2+2,width-w/2-2);
          const d=Math.hypot(x-firstX,y-firstY);
          if(d>=score || occupied.some(p=>Math.abs(p.x-x)<(w+p.w)/2+3 && Math.abs(p.y-y)<h+3))continue;
          score=d;best={x,y,w};
        }
      }
      if(score===0)break;
    }
    if(best)occupied.push(best);
    return best;
  });
}

const noGuides:Record<number,PlaceGuide> = {};

export function RouteOutline({route,journeys,guides=noGuides,notice,segments:receipt,external,selected,onSelect,onRetry,centerSelected=false,showPhotos=true,orderedDay=false}:{
  orderedDay?:boolean;
  /** Receipt-only labels and shapes. With just two endpoints the preview is a schematic, never navigation. */
  segments?:{caption:string;coordinates?:Point[]}[];
  route:GoogleNoteRoute;journeys?:JourneyReply[];guides?:Record<number,PlaceGuide>;showPhotos?:boolean;centerSelected?:boolean;notice:string;external?:{url:string;label:string};selected:number;
  onSelect?:(i:number,point?:GoogleNotePoint)=>void;onRetry?:()=>void;
}) {
  const area=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:400,height:300});
  useLayoutEffect(()=>{
    if(!area.current)return;
    const measure=({width,height}:Pick<DOMRect,'width'|'height'>)=>{
      if(width && height)setSize(old=>old.width===width && old.height===height?old:{width,height});
    };
    measure(area.current.getBoundingClientRect());
    const observer=new ResizeObserver(([entry])=>measure(entry.contentRect));
    observer.observe(area.current);return ()=>observer.disconnect();
  },[journeys,guides]);
  const segments=route.itinerary?undefined:receipt;
  if(route.itinerary&&!journeys?.length)route=cachedRail(route);
  const stops=routeStops(route);
  const markers=new Map(mapNodes(route).map((node,number)=>[node.stop,{number:number+1,label:nodeLabel(route,node)}]));
  const names=stops.map((s,i)=>markers.get(i)?.label??s.label);
  const fix=(s:GoogleNotePoint):Point|undefined=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)?[s.lon!,s.lat!]:undefined;
  const airports=flightPins(route);
  const pins=stops.map((s,i):Point|undefined=>{
    const airport=airports.get(i);
    return fix(s)??(guides[i]&&fix({label:s.label,...guides[i]}))??(airport?[airport.lon,airport.lat]:undefined);
  });
  const legs=routeLegs(route);
  const tracks:{points:Point[];walk:boolean;caption?:string;icon?:ModeIcon;schematic?:boolean;roadReference?:boolean}[]=[];
  for(const [i,segment] of (segments??[]).entries()){
    const leg=legs[i];if(!leg)continue;
    if(segment.coordinates?.length){
      pins[leg.from]??=segment.coordinates[0];pins[leg.to]??=segment.coordinates.at(-1);
    }
  }
  for(const [i,segment] of (segments??[]).entries()){
    const leg=legs[i];if(!leg)continue;
    const points=segment.coordinates;
    const from=pins[leg.from],to=pins[leg.to];
    if(!from||!to||!routeShape(points,from,to))continue;
    tracks.push({points,walk:leg.mode==='walking',caption:segment.caption,
      icon:leg.style?modeIcon[travelIcons.modeFor(leg.style.vehicle)]:legIcon(leg.mode,leg.transitMode)});
  }
  const pendingLegs:string[]=[],placed=new Set<number>();
  for(const [i,j] of (journeys??[]).entries()){
    const leg=legs[i];if(!leg)continue;
    const routes=(route.itinerary?itineraryJourney(j,leg,stops):j).routes as Route[];
    const sections=parts(routes.find(s=>s.routeLabels?.includes('DEFAULT_ROUTE'))??routes[0]);
    const from=sections[0]?.points?.[0], to=sections.at(-1)?.points?.at(-1);
    if(valid(from))pins[leg.from]??=from;
    if(valid(to))pins[leg.to]??=to;
    const usable=sections.filter(s=>routeShape(s.points));
    if(usable.length)placed.add(i);
    for(const section of usable)tracks.push({points:section.points!,roadReference:j.roadReference,walk:('walk' in section && section.walk===true) || leg.mode==='walking'});
  }
  const local=route.itinerary?publicTripLayers(route,true).paths:[];
  if(!segments && route.showSequence)for(const [i,leg] of legs.entries()){
    if(placed.has(i))continue;
    const start=pins[leg.from],end=pins[leg.to];
    const track=local.find(p=>p.leg===i);
    if(leg.crossing==='flight'&&valid(start)&&valid(end)){
      tracks.push({points:[start,end],walk:false,schematic:true});
    }else if(track&&!track.schematic){
      for(const path of local.filter(p=>p.leg===i))tracks.push({points:path.points,walk:leg.mode==='walking'});
      if(track.partial)pendingLegs.push(stops[leg.from].label+' → '+stops[leg.to].label+' · 部分轨迹待核');
    }else if(!route.itinerary&&routeShape(leg.coordinates,start,end)){
      tracks.push({points:leg.coordinates,walk:leg.mode==='walking'});
    }else if(stops[leg.from]&&stops[leg.to]){
      pendingLegs.push(stops[leg.from].label+' → '+stops[leg.to].label);
    }
  }
  const points=[...pins.filter((p,i)=>markers.has(i)&&valid(p)) as Point[],...tracks.flatMap(t=>t.points)];
  const order=points.length?[]:stopSequence(route);
  const activeStep=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const current=activeStep.current;
    const list=current?.parentElement;
    if(!list||!current)return;
    const y=current.offsetTop,h=current.offsetHeight;
    if(y<list.scrollTop)list.scrollTop=y;
    else if(y+h>list.scrollTop+list.clientHeight)list.scrollTop=y+h-list.clientHeight;
  },[selected,order.length]);
  const origin=points[0]?.[0]??0;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const p of points){const [x,y]=project(p,origin);left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  const {width,height}=size;
  const insetX=Math.min(92,width*.24),insetY=Math.min(52,height*.2);
  const scale=Math.min((width-2*insetX)/Math.max(right-left,1e-7),(height-2*insetY)/Math.max(bottom-top,1e-7));
  const focus=centerSelected && !orderedDay && pins[selected];
  const center=focus ? project(focus,origin) : [(left+right)/2,(top+bottom)/2];
  const screen=(p:Point):Point=>{const [x,y]=project(p,origin);return [width/2+(x-center[0])*scale,height/2+(y-center[1])*scale];};
  const anchors=pins.map((p,i)=>{
    if(!markers.has(i)||!valid(p))return;
    const [x,y]=screen(p);
    if(x>=0 && x<=width && y>=0 && y<=height)return [x,y] as Point;
  });
  const badges=segments?tracks.flatMap(({points,caption,icon})=>{
    if(!caption)return [];
    const half=(points.length-1)/2;
    const a=screen(points[Math.floor(half)]),b=screen(points[Math.ceil(half)]);
    return [{point:[(a[0]+b[0])/2,(a[1]+b[1])/2] as Point,caption,icon}];
  }):[];
  const labels=positionLabels([...anchors,...badges.map(b=>b.point)],
    [...names,...badges.map(b=>b.caption)],width,height,anchors.length,!!route.itinerary?.mapPage);
  const crowded=stops.flatMap((stop,i)=>anchors[i] && !labels[i]?[{stop,i}]:[]);
  const rail=journeys?.some(j=>j.source?.includes('国土交通省'));
  const google=journeys?.some(j=>j.source==='Google Maps');
  const missing=stops.flatMap((stop,i)=>!markers.has(i)||valid(pins[i])?[]:[{stop,i}]);
  const incomplete=route.showSequence&&missing.length>0&&tracks.length===0&&
    new Set(points.map(p=>p.join(','))).size<2;
  return <section className="qd-route-outline" data-needs-order={incomplete||undefined} data-unlocated={!points.length || undefined} aria-label={segments?"路线预览":"无底图路线预览"}
    aria-description={route.itinerary?.mapPage&&pendingLegs.length?'缺少完整轨迹的区间有'+pendingLegs.join('、'):undefined}>
    <header><small role="status">{notice}{tracks.some(t=>t.roadReference) && <span> · 橙线为道路参考，非巴士轨迹</span>}{!route.itinerary?.mapPage&&!segments&&tracks.some(t=>t.schematic)&&<span> · 虚线为航班示意</span>} {onRetry && <button type="button" onClick={onRetry}>重试底图</button>}</small>{!route.itinerary?.mapPage&&external && <a className="qd-outline-link" href={external.url} target="_blank" rel="noreferrer">{external.label}</a>}</header>
    {order.length>0 && <div className="qd-route-order" role="group" aria-label="路线顺序">
      <small>路线顺序　·　地点待定位</small>
      {order.map(({index,label,via},rank)=><button type="button" key={index} aria-pressed={index===selected}
        aria-label={'第 '+(rank+1)+' 站 '+label} data-linked={!!via&&!route.itinerary||undefined}
        ref={index===selected?activeStep:undefined} onClick={()=>onSelect?.(index,stops[index])}>
        <b>{rank+1}</b><Icon name={placeIcon(stops[index]?.kind,label)} size={15}/><span>{label}</span>{via&&<small>{via}</small>}
      </button>)}
    </div>}
    {points.length>0 && <div className="qd-route-outline-area" ref={area}>
      <svg width="100%" height="100%" aria-label={tracks.length+' 段线路'}>{tracks.map((t,i)=><polyline key={i}
        points={t.points.map(p=>screen(p).map(v=>v.toFixed(2)).join(',')).join(' ')} fill="none" stroke={t.roadReference?'#bb6417':segments?"var(--qr-ink,#000)":"var(--qr-accent)"} strokeDasharray={t.schematic?'1 7':t.walk?'5 4':undefined}
        strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>)}
        {badges.map(({point:[x,y]},i)=>{
          const label=labels[anchors.length+i];
          return label && Math.hypot(label.x-x,label.y-y)>16 &&
            <line key={i} x1={x} y1={y} x2={label.x} y2={label.y} stroke="var(--qr-muted)" strokeDasharray="2 3"/>;
        })}
        {anchors.map((p,i)=>{
          if(!p)return null;
          const label=labels[i];
          return <g key={i} aria-hidden="true">{label && Math.hypot(label.x-p[0],label.y+14-p[1])>3 &&
            <line x1={p[0]} y1={p[1]} x2={label.x} y2={label.y} stroke="var(--qr-muted)" strokeDasharray="2 3"/>}
            <circle cx={p[0]} cy={p[1]} r="2.5" fill="var(--qr-ink)"/></g>;
        })}</svg>
      {badges.map(({caption,icon},i)=>{
        const label=labels[anchors.length+i];
        return label && <span className="qd-outline-time" key={i} style={{left:label.x,top:label.y}}>{icon&&<Icon name={icon} size={13}/>}{caption}</span>;
      })}
      {stops.map((s,i)=>{
        const label=labels[i];if(!label)return null;
        const photo=s.photo ?? guides[i]?.photos.find(p=>p.source?.startsWith('https://commons.wikimedia.org/'));
        return <button key={i} className="qd-outline-pin" type="button" aria-label={names[i]} aria-pressed={i===selected} title={names[i]}
          style={{left:label.x,top:label.y,width:label.w}} onClick={()=>onSelect?.(i,stops[i])}>
          {showPhotos && !route.itinerary?.mapPage && !route.itinerary?.localOnly && photo&&<img src={photo.url} alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}
          {!route.itinerary?.mapPage&&legs.length>0&&<small>{markers.get(i)?.number}</small>}
          <Icon name={placeIcon(s.kind,s.label)} size={15}/>{!route.itinerary?.mapPage&&<span>{names[i]}</span>}
        </button>;
      })}
    </div>}
    <footer>
      {!route.itinerary?.mapPage&&!order.length&&pendingLegs.length>0 && <details><summary>{local.some(p=>p.partial)?'部分轨迹待核（'+pendingLegs.length+' 段）':pendingLegs.length+' 段路线暂无路径'}</summary>
        {pendingLegs.map((label,i)=><div key={i}>{label}</div>)}
      </details>}
      {!route.itinerary?.mapPage&&crowded.length>0 && <details><summary>邻近地点（{crowded.length}）</summary><div className="qr-unlocated-stops">
        {crowded.map(({stop,i})=><button type="button" key={i} onClick={()=>onSelect?.(i,stops[i])}><Icon name={placeIcon(stop.kind,stop.label)} size={12}/>{names[i]}</button>)}
      </div></details>}
      {!route.itinerary?.mapPage&&!order.length&&missing.length>0 && <div className="qr-unlocated-stops" role="group" aria-label="尚未定位的地点">
        <small>尚未定位的地点</small>
        {missing.map(({stop,i})=><button type="button" key={i} onClick={()=>onSelect?.(i,stops[i])}><Icon name={placeIcon(stop.kind,stop.label)} size={12}/>{names[i]}</button>)}
      </div>}
      {stops.some(p=>p.openSource?.startsWith('https://www.wikidata.org/wiki/'))&&<small><a href="https://www.wikidata.org/" target="_blank" rel="noreferrer">Wikidata</a></small>}
      {stops.some(p=>p.openSource?.includes('.wikipedia.org/wiki/'))&&<small><a href="https://www.wikipedia.org/" target="_blank" rel="noreferrer">Wikipedia</a></small>}
      {local.some(p=>p.relation)&&<small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></small>}
      {!!airports.size&&<small><a href={airportSource} target="_blank" rel="noreferrer">OurAirports</a></small>}
      {local.some(p=>p.railway)&&<small><a href={railSource} target="_blank" rel="noreferrer">{railCredit}</a> · <a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a></small>}
      {(google||rail)&&<small>{google && <span translate="no">Google Maps </span>}{rail && <><a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noreferrer">日本国土交通省铁路数据（裁剪）</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></>}</small>}
      {stops.some((s,i)=>s.photo || guides[i]?.photos.length) && <details><summary>照片来源</summary>{stops.map((s,i)=>{
        const p=s.photo ?? guides[i]?.photos[0];return p?.source && <a key={i} href={p.source} target="_blank" rel="noreferrer">{s.label} · {p.credit}</a>;
      })}</details>}
    </footer>
  </section>;
}
