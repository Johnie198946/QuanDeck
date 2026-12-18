import type {GoogleNoteRoute} from '../noteMap';
import {publicTripLayers} from './publicTrip';

type Mark={x:number;y:number;visits:number[]};

// A standalone file cannot access the app's map provider. Only use public,
// attributed points. Missing stops still have a numbered name in the key.
export function printTrip(route?:GoogleNoteRoute){
  if(!route)return '';
  const {pins,paths,missing}=publicTripLayers(route);
  if(!pins.length)return '';
  const width=552,height=238;
  // Unwrap longitude to keep trips close to the date line on one page.
  const wrap=(lon:number)=>(lon-pins[0].lon+540)%360-180;
  const north=(lat:number)=>Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI;
  const xs=pins.map(p=>wrap(p.lon)),ys=pins.map(p=>north(p.lat));
  const left=Math.min(...xs),top=Math.max(...ys);
  const dx=Math.max(...xs)-left,dy=top-Math.min(...ys);
  const scale=Math.min((width-108)/Math.max(.001,dx),(height-60)/Math.max(.001,dy));
  const project=(lon:number,lat:number)=>({
    x:Math.round(width/2+(wrap(lon)-left-dx/2)*scale),
    y:Math.round(height/2+(top-north(lat)-dy/2)*scale)
  });
  const groups:Mark[]=[];
  for(const point of pins){
    const {x,y}=project(point.lon,point.lat);
    const prior=groups.find(m=>Math.hypot((x-m.x)*.55,y-m.y)<35);
    if(prior)prior.visits.push(...point.visits);
    else groups.push({x,y,visits:[...point.visits]});
  }
  const path=paths.map(l=>{
    const d=l.points.map(([x,y])=>project(x,y)).map(p=>p.x+','+p.y).join('L');
    return '<path d="M'+d+'" stroke-dasharray="5 6" stroke-width="2.5" stroke="#486963" fill="none"/>';
  }).join('');
  const dots=groups.map(m=>{
    const n=m.visits.sort((a,b)=>a-b).map(i=>i+1);
    const label=n.length<=3?n.join('·'):n[0]+' +'+(n.length-1);
    const w=Math.max(32,label.length*9+16);
    return `<g transform="translate(${m.x} ${m.y})"><title>第 ${n.join('、')} 站</title>
      <rect x="-${w/2}" y="-15" width="${w}" height="30" rx="15" stroke="white" stroke-width="2"
        fill="${n[0]===1?'#b9431e':'#1d3636'}"/>
      <text x="0" y="5" text-anchor="middle" fill="white" font-size="14" font-weight="650">${label}</text></g>`;
  }).join('');
  const note=missing.length?' · '+missing.length+' 站仅列于清单':'';
  return `<div class="locator">
    <svg role="img" viewBox="0 0 ${width} ${height}" aria-label="当日路线位置示意，数字对应停靠顺序">
      <rect width="100%" height="100%" fill="#eff4f0"/>
      <path stroke="#dbe6dd" stroke-width="1" d="M0 60H552 M0 120H552 M0 180H552 M92 0V238 M184 0V238 M276 0V238 M368 0V238 M460 0V238"/>
      <g fill="#49655c"><text x="529" y="22" font-size="12" text-anchor="middle">N</text><path d="M529 26l5 14-5-3-5 3Z"/></g>
      ${path}${dots}
    </svg>
    <small>位置示意 · 按停靠顺序编号${note}　<a href="https://www.openstreetmap.org/copyright" rel="noreferrer">© OpenStreetMap</a> / <a href="https://www.wikidata.org/" rel="noreferrer">Wikidata</a></small>
  </div>`;
}
