import {placeIcon} from '../../src/data/maps/placeSymbol';
import {useLayoutEffect, useRef, useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {atlasDisplayMode, type AtlasLeg, type AtlasMode, type AtlasRouteInput, type AtlasStop} from '../../src/data/maps/confirmedRoute';
import {usableAtlasTrack,type AtlasArtwork} from '../../src/data/maps/routeAtlasTypes';
import {AtlasModeIcon, modeLabels} from './routeAtlasModes';

export function legChoices(leg:AtlasLeg) {
  const choices=[{mode:leg.mode,label:leg.label,google:leg.google},...(leg.alternatives ?? [])];
  return choices.map(choice=>({...choice,mode:atlasDisplayMode(choice)})).filter((entry,i)=>choices.findIndex(item=>atlasDisplayMode(item)===entry.mode && item.label===entry.label)===i);
}

type Point={x:number;y:number};
const between=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

function connection(a:Point,b:Point,bend:number,width:number,height:number) {
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.max(1,Math.hypot(dx,dy));
  // This is a travel diagram. Roads, tracks and flights have different line symbols.
  const cx=between((a.x+b.x)/2-dy/length*bend,4,width-4);
  const cy=between((a.y+b.y)/2+dx/length*bend,4,height-4);
  return {path:'M '+a.x+' '+a.y+' Q '+cx+' '+cy+' '+b.x+' '+b.y,
    x:(a.x+b.x)/4+cx/2,y:(a.y+b.y)/4+cy/2};
}

const captions:Record<AtlasMode,string>={flight:'飞行路线',rail:'铁路路线',bus:'巴士路线',walking:'步行路线',driving:'驾车路线',taxi:'出租车路线',cycling:'骑行路线',ferry:'渡轮路线',transit:'公交路线'};

function plateFrame(artwork:AtlasArtwork) {
  let top=1,bottom=0;
  for(const n of artwork.nodes) {
    if(n.located===false)continue;
    top=Math.min(top,n.y,n.artBox.y);
    bottom=Math.max(bottom,n.y,n.artBox.y+n.artBox.height);
  }
  for(const track of artwork.geography?.tracks ?? [])for(const [,y] of track.points) {
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const fraction=Math.min(1,Math.max(artwork.width/artwork.height/2.4,bottom-top+.08));
  return {fraction,top:between((top+bottom-fraction)/2,0,1-fraction)};
}

const displayName=(label:string)=>label.split(',')[0].trim()||label;
const measureName=(name:string)=>Array.from(name).reduce((sum,c)=>sum+(c.charCodeAt(0)>255?12:7),0);

export function ConfirmedRouteMap({route,artwork,src,unavailable,selection,preview,modes,onStop,onOverview,onRetry,repairing,canRestore}:{
  route:AtlasRouteInput;artwork:AtlasArtwork;src?:string;unavailable:boolean;selection?:string;
  preview:Record<number,number>;modes:AtlasMode[];onStop:(stop:AtlasStop)=>void;onOverview?:()=>void;onRetry:()=>void;repairing:boolean;canRestore:boolean;
}) {
  const plot=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(600);
  const [cluster,setCluster]=useState<string>();
  const naturalHeight=width*artwork.height/artwork.width;
  const frame=plateFrame(artwork);
  const height=naturalHeight*frame.fraction;
  const projectY=(y:number)=>(y-frame.top)*naturalHeight;
  const caption=modes.length===1?captions[modes[0]]:'换乘路线';
  const region=[route.stops[0],route.stops[route.stops.length-1]].map(stop=>stop?displayName(stop.label):'').join(' → ');
  useLayoutEffect(()=>{
    const node=plot.current;
    if(!node)return;
    const measure=()=>{const measured=node.getBoundingClientRect().width;if(measured>0)setWidth(measured);};
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  const nodes=new Map(artwork.nodes.filter(node=>node.located!==false).map(node=>[node.stopId,{x:node.x*width,y:projectY(node.y)}]));
  const connections=route.legs.flatMap((leg,legIndex)=>{
    const a=nodes.get(leg.from),b=nodes.get(leg.to);
    if(!a || !b)return [];
    const choices=legChoices(leg);
    const selected=preview[legIndex]??0;
    const available=choices.map((choice,index)=>({choice,index})).filter(({index})=>index===selected);
    return available.flatMap(({choice,index})=>{
      const trace=artwork.geography?.tracks.find(t=>t.leg===legIndex&&t.option===index);
      if(!usableAtlasTrack(trace,choice.mode==='flight'))return [];
      const span=Math.hypot(b.x-a.x,b.y-a.y);
      if(trace.source==='schematic'){
        const lift=Math.min(span*.29,height*.26);
        return [{leg,legIndex,index,choice,span,source:trace.source as string,...connection(a,b,(b.x<a.x?1:-1)*lift,width,height)}];
      }
      const middle=trace.points[Math.floor(trace.points.length/2)];
      const path=trace.points.map(([x,y],i)=>(i?'L':'M')+(x*width).toFixed(2)+' '+projectY(y).toFixed(2)).join(' ');
      return [{leg,legIndex,index,choice,span,source:trace.source as string,path,x:middle[0]*width,y:projectY(middle[1])}];
    });
  });
  const positions=[...nodes].map(([id,p])=>({...p,id,index:route.stops.findIndex(s=>s.id===id)}));
  const groups:typeof positions[]=[];
  for(const p of positions){
    const near=width<500 && groups.find(group=>group.some(e=>Math.hypot(e.x-p.x,e.y-p.y)<23));
    if(near)near.push(p);else groups.push([p]);
  }
  const opened=groups.find(g=>g[0].id===cluster);
  const dense=positions.length>4;
  const labels=new Map<string,{x:number;y:number;w:number}>();
  const occupied=[
    {left:4,top:4,right:Math.min(width-48,measureName(region)+106),bottom:36},
    {left:width-43,top:3,right:width-2,bottom:40},
    {left:width*.48,top:height-15,right:width,bottom:height},
  ];
  for(const group of groups){
    const origin=group.find(p=>p.index===0),end=group.find(p=>p.index===route.stops.length-1);
    const anchor=group.find(p=>p.id===selection)??end??origin??group[0];
    const name=displayName(route.stops[anchor.index].label);
    const w=Math.min(width*(width<390?.43:.36),Math.max(48,measureName(name)+34));
    let best={x:anchor.x,y:anchor.y,w},cost=Infinity;
    // Keep the label away from the pin and its painted landmark, and keep all labels inside the card.
    for(const dy of [25,43,-28,-48,0,65,-66,84,-84])for(const dx of [0,-w*.65,w*.65,-w,w]){
      const x=between(anchor.x+dx,w/2+4,width-w/2-4);
      const y=between(anchor.y+dy,14,height-16);
      let score=Math.hypot(x-anchor.x,y-anchor.y);
      for(const b of occupied)score+=Math.max(0,Math.min(b.right,x+w/2)-Math.max(b.left,x-w/2))*Math.max(0,Math.min(b.bottom,y+12)-Math.max(b.top,y-12))*3;
      for(const p of positions)if(Math.abs(p.x-x)<w/2+4 && Math.abs(p.y-y)<17)score+=800;
      for(const n of artwork.nodes){
        if(n.located===false)continue;
        const b=n.artBox;
        score+=Math.max(0,Math.min((b.x+b.width)*width,x+w/2)-Math.max(b.x*width,x-w/2))*Math.max(0,Math.min(projectY(b.y+b.height),y+12)-Math.max(projectY(b.y),y-12))*.20;
      }
      if(score<cost){cost=score;best={x,y,w};}
    }
    occupied.push({left:best.x-w/2-3,top:best.y-14,right:best.x+w/2+3,bottom:best.y+14});
    labels.set(anchor.id,best);
  }
  const repairable=unavailable||(!artwork.registeredPlate&&(!artwork.geography||artwork.geography.terrain==='unavailable'));
  return <div className="qca-map-scroll">
    <div className="qca-map" ref={plot} style={{aspectRatio:artwork.width+'/'+(artwork.height*frame.fraction)}}>
      {src && <img className="qca-plate" style={{top:(-100*frame.top/frame.fraction)+'%',height:(100/frame.fraction)+'%'}} src={src} alt="" draggable={false}/>}
      <svg className="qca-overlay" aria-hidden="true" viewBox={'0 0 '+width+' '+height}>
        {connections.map(({path,legIndex,index,choice,source})=><g key={legIndex+'-'+index} data-mode={choice.mode} data-leg-index={legIndex} data-source={source}>
          <path className="qca-halo" d={path}/><path className="qca-trace" d={path}/>
          {choice.mode==='rail' && <path className="qca-rail-ties" d={path}/>}
        </g>)}
        {connections.map(({x,y,leg,legIndex,index,choice,span})=>{
          if(dense && span<58)return null;
          const verifiedMinutes=choice.google?.durationSeconds===undefined?undefined:Math.round(choice.google.durationSeconds/60);
          const minutes=verifiedMinutes??(choice.mode==='walking'&&legChoices(leg).length===1?leg.minutes:undefined);
          const service=choice.label && ![modeLabels[choice.mode],'飞机','航班','走到','走路','徒歩'].includes(choice.label) ? choice.label : '';
          const caption=minutes===undefined ? service : (verifiedMinutes===undefined?'计划 ':'约 ')+minutes+'分钟';
          const textWidth=Array.from(caption).reduce((sum,char)=>sum+(char.charCodeAt(0)>255?9:6),0);
          const showText=!dense && choice.mode!=='flight' && !!caption && (minutes!==undefined || textWidth+25<=Math.min(span-20,106));
          const badgeWidth=showText ? textWidth+24 : 20;
          return <g key={legIndex+'-'+index} className="qca-map-mode" data-mode={choice.mode}
            transform={'translate('+between(x,badgeWidth/2+1,width-badgeWidth/2-1)+' '+between(y,11,height-11)+')'}>
            <title>{choice.label ?? modeLabels[choice.mode]}{minutes===undefined?'':' · '+minutes+' 分钟'}</title>
            <rect x={-badgeWidth/2} y="-9" width={badgeWidth} height="18" rx="9"/>
            <g transform={'translate('+(-badgeWidth/2+3)+' -7)'}><AtlasModeIcon mode={choice.mode} size={14}/></g>
            {showText && <text x={-badgeWidth/2+19} y="3">{caption}</text>}
          </g>;
        })}
        {Array.from(labels,([id,l])=>{const pin=nodes.get(id)!;return Math.hypot(l.x-pin.x,l.y-pin.y)>13?<line key={id} x1={pin.x} y1={pin.y} x2={l.x} y2={l.y} stroke="#5f695c" strokeWidth=".75"/>:null;})}
      </svg>
      {groups.map(group=>{
        const p=group[0],choice=group.find(e=>e.id===selection)??group.find(e=>labels.has(e.id))??p;
        const stop=route.stops[choice.index],label=labels.get(choice.id);
        const count=group.length>1;
        const role=choice.index===0?'origin':choice.index===route.stops.length-1?'destination':'via';
        return <div className="qca-map-stop" key={p.id} data-selected={selection===choice.id||undefined}>
          <button type="button" className="qca-pin" data-role={role} data-cluster={count||undefined} style={{left:choice.x,top:choice.y}} aria-label={group.map(e=>route.stops[e.index].label).join('、')}
            aria-expanded={count?cluster===p.id:undefined} onClick={()=>count?setCluster(cluster===p.id?undefined:p.id):onStop(stop)}>
            {count?group.map(e=>e.index+1).join('·'):null}
          </button>
          {label&&<button type="button" className="qdr-stage qca-place" data-role={role} data-active={selection===choice.id || undefined} data-map-stop={stop.id} title={stop.label}
            aria-label={'在地图上查看'+stop.label} style={{left:label.x,top:label.y,width:label.w,maxWidth:label.w}} onClick={()=>{setCluster(undefined);onStop(stop);}}>
            <span className="qdr-role" aria-hidden="true">{role==='origin'?'起':role==='destination'?'终':choice.index+1}</span>
            <Icon name={placeIcon(stop.kind,stop.label)} size={14}/>
            <span className="qdr-step-name">{displayName(stop.label)}</span>
          </button>}
        </div>;
      })}
      {opened&&<div className="qca-pin-menu" aria-label="选择途经点">{opened.map(p=><button type="button" key={p.id} onClick={()=>{setCluster(undefined);onStop(route.stops[p.index]);}}><Icon name={placeIcon(route.stops[p.index].kind,route.stops[p.index].label)} size={14}/>{p.index+1} · {route.stops[p.index].label}</button>)}
        <button type="button" aria-label="关闭途经点" onClick={()=>setCluster(undefined)}><Icon name="close" size={12}/></button></div>}
      {artwork.geography?.viewport.angle?<span className="qca-north" title="正北方向"><i style={{transform:'rotate('+artwork.geography.viewport.angle+'rad)'}}>↑</i> N</span>:null}
      <div className="qdr-atlas-caption" title={route.title}>
        <span className="qca-caption-modes">{modes.map(mode=><AtlasModeIcon key={mode} mode={mode} size={14}/>)}</span><strong>{caption}</strong><span className="qdr-region">{region}</span>
      </div>
      <div className="qca-map-tools">
        {repairable && <button type="button" disabled={repairing} aria-busy={repairing} onClick={onRetry}>
          <Icon name="refresh" size={12}/>{repairing?'正在恢复插画…':canRestore?'更新路线图':'重新加载插画'}
        </button>}
        {onOverview && <button type="button" onClick={onOverview} aria-label="在右侧地图查看整条路线" title="在右侧地图查看整条路线"><Icon name="expand" size={15}/></button>}
      </div>
      <span className="qca-map-credit">{artwork.geography?.credit?.includes('OpenFreeMap')?<>
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a> · <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">地形</a>
      </>:artwork.geography?.credit||'路线示意'}{!artwork.geography?.credit?.includes('OpenFreeMap')&&artwork.geography?.tracks.some(t=>t.source==='osm-transit'||t.source==='osrm')&&<> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></>}{artwork.geography?.tracks.some(t=>t.source==='mlit')&&<> · <a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noreferrer">MLIT 2024</a> <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></>}</span>
    </div>
  </div>;
}
