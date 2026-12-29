import {drawPlaceIcon} from '../../../src/data/maps/itineraryDiagramInk';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {desktopHost} from '../../../src/integration/desktop';
import {routeLegs,routeStops} from '../../../src/data/noteMap';
import type {TravelClip} from '../../../src/data/maps/travelCardClip';

// Draw only the saved coordinates and names. No tiles, provider frame pixels, or network requests.
export function mapCardImage(clip:TravelClip):Promise<Blob|null>{
  const stops=routeStops(clip.map),legs=routeLegs(clip.map);
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  if(!ctx)return Promise.resolve(null);
  const origin=stops.find(p=>Number.isFinite(p.lon))?.lon??0;
  function xy(lon:number,lat:number){
    const y=Math.max(-85,Math.min(85,lat))*Math.PI/180;
    return [((lon-origin+540)%360)-180,-Math.log(Math.tan(Math.PI/4+y/2))*180/Math.PI] as const;
  }
  const positions=stops.map(point=>point.lat!=null&&point.lon!=null?xy(point.lon,point.lat):undefined);
  const pins=positions.flatMap(p=>p?[p]:[]);
  const h=pins.length>1?268:0;
  const height=h+122+stops.length*37;
  canvas.width=1280;canvas.height=height*2;
  ctx.scale(2,2);
  ctx.fillStyle='#fcfaf4';ctx.fillRect(0,0,640,height);
  ctx.fillStyle='#193c31';ctx.font='bold 22px system-ui';
  ctx.fillText(clip.title,28,42,582);
  const marker=(x:number,y:number,i:number)=>{
    ctx.save();
    ctx.fillStyle='#fff';ctx.strokeStyle='#e1e0db';ctx.lineWidth=1;
    ctx.beginPath();ctx.arc(x,y,14,0,2*Math.PI);ctx.fill();ctx.stroke();
    drawPlaceIcon(ctx,placeIcon(stops[i].kind,stops[i].label),x-9,y-9,18,'#1c1c1c');
    if(stops.length>1){
      ctx.fillStyle='#1c1c1c';ctx.strokeStyle='#fff';
      ctx.beginPath();ctx.arc(x+11,y-11,8,0,2*Math.PI);ctx.fill();ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='bold 10px system-ui';ctx.textAlign='center';
      ctx.fillText(String(i+1),x+11,y-7.5,13);
    }
    ctx.restore();
  };
  if(h){
    const west=Math.min(...pins.map(p=>p[0])),east=Math.max(...pins.map(p=>p[0]));
    const north=Math.min(...pins.map(p=>p[1])),south=Math.max(...pins.map(p=>p[1]));
    const scale=Math.min(516/Math.max(east-west,1e-6),(h-64)/Math.max(south-north,1e-6));
    const screen=(p:readonly[number,number])=>[320+(p[0]-(west+east)/2)*scale,64+h/2+(p[1]-(north+south)/2)*scale] as const;
    ctx.save();
    ctx.beginPath();ctx.roundRect(24,64,592,h,16);ctx.clip();
    ctx.fillStyle='#e6eee5';ctx.fillRect(24,64,592,h);
    ctx.fillStyle='#b4c8bb';
    for(let x=32;x<616;x+=15)for(let y=72;y<h+64;y+=15)ctx.fillRect(x,y,1.5,1.5);
    for(const leg of legs){
      const a=positions[leg.from],b=positions[leg.to];
      if(!a||!b)continue;
      ctx.beginPath();ctx.strokeStyle=leg.style?.color||'#517a67';ctx.lineWidth=3;
      const real=leg.coordinates&&leg.coordinates.length>2;
      ctx.setLineDash(real?[]:[4,5]);ctx.moveTo(...screen(a));
      if(real)for(const p of leg.coordinates!)ctx.lineTo(...screen(xy(p[0],p[1])));
      ctx.lineTo(...screen(b));ctx.stroke();
    }
    ctx.setLineDash([]);
    positions.forEach((p,i)=>{if(p)marker(...screen(p),i);});
    ctx.restore();
  }
  stops.forEach((p,i)=>{
    const y=h+91+37*i;
    marker(39,y,i);
    ctx.font='bold 16px system-ui';ctx.fillStyle='#132d25';ctx.fillText(p.label,67,y+5,289);
    if(p.address){ctx.fillStyle='#496256';ctx.font='13px system-ui';ctx.fillText(p.address,368,y+4,243);}
  });
  ctx.font='12px system-ui';ctx.fillStyle='#52665c';
  ctx.fillText((h?'位置示意 · ':'')+(legs.length?'顺序仅供参考 · ':'')+'QuanDeck',28,height-16);
  return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
}
export async function copyMapCard(clip:TravelClip){
  const host=desktopHost();
  const png=mapCardImage(clip);
  if(host?.copyKnowledgeRich){
    const picture=await png;
    await host.copyKnowledgeRich({plain:clip.body,html:clip.html,png:await picture?.arrayBuffer()});
    return;
  }
  if(globalThis.ClipboardItem&&navigator.clipboard?.write){
    try{
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain':new Blob([clip.body],{type:'text/plain'}),
        'text/html':new Blob([clip.html],{type:'text/html'}),
        'image/png':png.then(value=>{if(!value)throw Error('地图预览暂不可用');return value;}),
      })]);
      return;
    }catch{/* A text target can still keep the map and source links. */}
  }
  await navigator.clipboard.writeText(clip.body);
}
