import type {GoogleNoteRoute} from '../noteMap';
import {publicTripLayers} from './publicTrip';

type Mark={x:number;y:number;cx:number;cy:number;visits:number[]};

// A standalone file cannot access the app's map provider. Only use public,
// attributed points. Missing stops still have a numbered name in the key.
export function printTrip(route?:GoogleNoteRoute,jump?:{day:number;rows:number[]}){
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
  // Place separate labels for close transfers. Only the label moves, the
  // route and the pin remain at the projected coordinates.
  const dotsAt=pins.map(p=>({...project(p.lon,p.lat),visits:p.visits}));
  for(const {x,y,visits} of dotsAt){
    const offsets=[[0,0],[0,39],[0,-39],[-50,0],[50,0],[-50,39],[50,39],[-50,-39],[50,-39],[-96,0],[96,0]];
    const spot=offsets.map(([dx,dy])=>({cx:x+dx,cy:y+dy})).find(({cx,cy})=>
      cx>=36&&cx<=width-36&&cy>=20&&cy<=height-20&&
      !groups.some(m=>Math.abs(cx-m.cx)<(m.visits.length+visits.length>2?68:41)&&Math.abs(cy-m.cy)<36)&&
      !dotsAt.some(p=>(x!==p.x||y!==p.y)&&Math.abs(p.x-cx)<23&&Math.abs(p.y-cy)<19));
    if(spot)groups.push({x,y,...spot,visits:[...visits]});
    else{
      const nearest=groups.reduce<Mark|undefined>((a,b)=>!a||Math.hypot(b.x-x,b.y-y)<Math.hypot(a.x-x,a.y-y)?b:a,undefined);
      if(nearest)nearest.visits.push(...visits);
      else groups.push({x,y,cx:x,cy:y,visits:[...visits]});
    }
  }
  const pointers=groups.filter(m=>m.cx!==m.x||m.cy!==m.y).map(m=>
    `<path d="M${m.x},${m.y} L${m.cx},${m.cy}" stroke="#365656"/><circle cx="${m.x}" cy="${m.y}" r="3.5" fill="#365656" stroke="white"/>`).join('');
  const path=paths.map(l=>{
    const d=l.points.map(([x,y])=>project(x,y)).map(p=>p.x+','+p.y).join('L');
    return '<path d="M'+d+'" stroke-dasharray="5 6" stroke-width="2.5" stroke="#486963" fill="none"/>';
  }).join('');
  const dots=groups.map(m=>{
    const n=m.visits.sort((a,b)=>a-b).map(i=>i+1);
    const label=n.length<=3?n.join('·'):n[0]+' +'+(n.length-1);
    const w=Math.max(32,label.length*9+16);
    const row=jump?.rows[n[0]-1];
    const shape=`<g transform="translate(${m.cx} ${m.cy})"><title>第 ${n.join('、')} 站</title>
      <rect x="-${w/2}" y="-15" width="${w}" height="30" rx="15" stroke="white" stroke-width="2"
        fill="${n[0]===1?'#b9431e':'#1d3636'}"/>
      <text x="0" y="5" text-anchor="middle" fill="white" font-size="14" font-weight="650">${label}</text></g>`;
    return jump&&Number.isSafeInteger(jump.day)&&row!=null&&Number.isSafeInteger(row)&&row>=0?
      `<a href="#day${jump.day}-item${row}" aria-label="查看第 ${n[0]} 站的安排">${shape}</a>`:shape;
  }).join('');
  const note=missing.length?' · '+missing.length+' 站仅列于清单':'';
  return `<div class="locator">
    <svg role="${jump?'group':'img'}" viewBox="0 0 ${width} ${height}" aria-label="当日路线位置示意，数字对应停靠顺序">
      <rect width="100%" height="100%" fill="#eff4f0"/>
      <path stroke="#dbe6dd" stroke-width="1" d="M0 60H552 M0 120H552 M0 180H552 M92 0V238 M184 0V238 M276 0V238 M368 0V238 M460 0V238"/>
      <g fill="#49655c"><text x="529" y="22" font-size="12" text-anchor="middle">N</text><path d="M529 26l5 14-5-3-5 3Z"/></g>
      ${path}${pointers}${dots}
    </svg>
    <small>位置示意 · ${jump?'点编号查看安排':'按停靠顺序编号'}${note}　<a href="https://www.openstreetmap.org/copyright" rel="noreferrer">© OpenStreetMap</a> / <a href="https://www.wikidata.org/" rel="noreferrer">Wikidata</a></small>
  </div>`;
}
