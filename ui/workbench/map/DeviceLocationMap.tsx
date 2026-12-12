import {useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {NoteDeviceLocation} from '../../../src/integration/desktop';
import data from './regionMapData.json';
import {providerMapUrl} from '../../../src/data/maps/readingPlace';

type Fix=Extract<NoteDeviceLocation,{status:'ready'}>;
const wrap=(degrees:number)=>(degrees+540)%360-180;
const parallel=(lat:number)=>Math.max(.08,Math.cos(lat*Math.PI/180));

function nearby(fix:Fix) {
  return data.cities.map(city=>{
    const dx=wrap(city.lon-fix.lon)*parallel(fix.lat);
    const dy=fix.lat-city.lat;
    return {...city,dx,dy,distance:Math.hypot(dx,dy)};
  }).sort((a,b)=>a.distance-b.distance);
}

export function deviceLocationLabel(fix:Fix) {
  const city=nearby(fix)[0];
  return city?.distance<.24 ? city.name+'附近' : fix.lat.toFixed(2)+'°, '+fix.lon.toFixed(2)+'°';
}

export function DeviceLocationMap({fix,label,refresh}:{fix:Fix;label:string;refresh:()=>void}) {
  const frame=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:600,height:540});
  const [span,setSpan]=useState(6);
  const landId=useId();
  const cities=useMemo(()=>nearby(fix),[fix]);
  useLayoutEffect(()=>{
    if(!frame.current)return;
    const observer=new ResizeObserver(([{contentRect}])=>{
      if(contentRect.width && contentRect.height)setSize({width:contentRect.width,height:contentRect.height});
    });
    observer.observe(frame.current);
    return ()=>observer.disconnect();
  },[]);
  const {width,height}=size, x=width/2,y=height/2;
  const scale=Math.min(width,height)/span, scaleX=scale*parallel(fix.lat);
  const visible:{name:string;x:number;y:number}[]=[];
  for(const city of cities){
    const cx=x+city.dx*scale,cy=y+city.dy*scale;
    if(cx<16 || cx>width-78 || cy<67 || cy>height-45 || (Math.abs(cx-x)<52 && Math.abs(cy-y)<35))continue;
    if(visible.some(p=>Math.abs(p.x-cx)<84 && Math.abs(p.y-cy)<24))continue;
    visible.push({name:city.name,x:cx,y:cy});
    if(visible.length===18)break;
  }
  return <div ref={frame} className="qr-device-map" role="region" aria-label="当前位置区域地图">
    <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={'当前位置 · '+label}>
      <defs><path id={landId} d={data.land} vectorEffect="non-scaling-stroke"/></defs>
      <g transform={`translate(${x} ${y}) scale(${scaleX} ${scale}) translate(${-fix.lon} ${fix.lat})`}>
        {[-360,0,360].map(offset=><use key={offset} href={'#'+landId} transform={'translate('+offset+')'} className="qr-device-land"/>)}
      </g>
      {visible.map(city=><g key={city.name+city.x} transform={`translate(${city.x} ${city.y})`}>
        <circle r="2.2" fill="currentColor"/><text x="6" y="4">{city.name}</text>
      </g>)}
      <g transform={`translate(${x} ${y})`}>
        <circle r="13" fill="#2371d8" opacity=".18"/><circle r="6" fill="#2371d8" stroke="white" strokeWidth="2"/>
        <text textAnchor="middle" y="-21">当前位置</text>
      </g>
    </svg>
    <div className="qr-device-tools" role="group" aria-label="区域地图控制">
      <button type="button" aria-label="放大区域地图" disabled={span<=1.5} onClick={()=>setSpan(n=>Math.max(1.5,n/2))}>＋</button>
      <button type="button" aria-label="缩小区域地图" disabled={span>=48} onClick={()=>setSpan(n=>Math.min(48,n*2))}>−</button>
      <button type="button" onClick={refresh}>重新定位</button>
    </div>
    <details className="qr-device-online"><summary>在线街道图</summary>
      <p>Google 地图将收到取整至 0.1° 的大致位置。</p>
      <button type="button" onClick={()=>{
        const area={label:'附近区域',lat:Number(fix.lat.toFixed(1)),lon:Number(fix.lon.toFixed(1))};
        window.open(providerMapUrl('google',area),'_blank','noopener,noreferrer');
      }}>同意并打开 Google 地图</button>
    </details>
    <small className="qr-device-scale">区域地图 · 定位精度约 {Math.max(1,Math.round(fix.accuracy/1000))} 公里</small>
  </div>;
}
