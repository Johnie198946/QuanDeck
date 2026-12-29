import { atlasDisplayMode, atlasModeNames, type AtlasMode, type AtlasService } from './confirmedRoute';
import { transportShapes, travelIcons } from './transportShapes';
import type { PlaceSymbol } from './placeSymbol';

export type Point = [number, number];
export interface DiagramInk {mode:AtlasMode;label:string;color:string;dash:number[];double:boolean}

const inks:Record<AtlasMode,[string,number[]]>={
  walking:['#43596c',[.4,9]], rail:['#126454',[]], bus:['#a74718',[12,6]],
  driving:['#3469a6',[]], taxi:['#a27613',[11,3]], cycling:['#28806d',[7,3]],
  flight:['#365b94',[14,7]], ferry:['#18718a',[9,4,2,4]], transit:['#595c8d',[]],
};
const railPens=['#126454','#863d6c','#365b96','#785215'];
const railDashes=[[],[],[12,4],[8,4,2,4]];
export function diagramInks(services:AtlasService[]):DiagramInk[] {
  const names:string[]=[];
  return services.map(service=>{
    const mode=atlasDisplayMode(service);
    const trainName=service.google?.steps.find(step=>step.mode==='rail' && step.service)?.service;
    const label=(mode==='walking'?'步行':service.label || (mode==='rail' && trainName) || atlasModeNames[mode]).trim();
    const [color,dash]=inks[mode];
    if(mode!=='rail')return {mode,label,color,dash,double:false};
    const normalized=label.normalize('NFKC');
    if(!names.includes(normalized))names.push(normalized);
    const index=names.indexOf(normalized)%railPens.length;
    return {mode,label,color:railPens[index],dash:railDashes[index],double:index%2===1};
  });
}
export function transportIcon(ctx:CanvasRenderingContext2D,mode:AtlasMode,x:number,y:number,size:number,color:string){
  paintSymbol(ctx,transportShapes[mode],x,y,size,color);
}
export function drawPlaceIcon(ctx:CanvasRenderingContext2D,glyph:PlaceSymbol,x:number,y:number,size:number,color:string){
  paintSymbol(ctx,travelIcons.placeShapes[glyph],x,y,size,color);
}
function paintSymbol(ctx:CanvasRenderingContext2D,shapes:typeof transportShapes.rail,x:number,y:number,size:number,color:string){
  ctx.save();ctx.translate(x,y);ctx.scale(size/24,size/24);ctx.strokeStyle=color;ctx.fillStyle=color;
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const {tag,attrs:a} of shapes){
    ctx.save();ctx.lineWidth=Number(a.strokeWidth || 1.7);
    if(a.transform==='rotate(38 12 12)'){ctx.translate(12,12);ctx.rotate(38*Math.PI/180);ctx.translate(-12,-12);}
    const shape=tag==='path'?new Path2D(String(a.d)):new Path2D();
    if(tag==='rect')shape.roundRect(Number(a.x),Number(a.y),Number(a.width),Number(a.height),Number(a.rx));
    if(tag==='circle')shape.arc(Number(a.cx),Number(a.cy),Number(a.r),0,2*Math.PI);
    if(a.fill==='currentColor')ctx.fill(shape);
    if(a.stroke!=='none')ctx.stroke(shape);
    ctx.restore();
  }
  ctx.restore();
}
export function traceRoute(ctx:CanvasRenderingContext2D,points:Point[],ink:DiagramInk) {
  if(points.length<2)return;
  const p=new Path2D();p.moveTo(...points[0]);for(const next of points.slice(1))p.lineTo(...next);
  ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
  const weight=ink.double?8:ink.mode==='walking'?5.5:6;
  ctx.strokeStyle='#fffdf2';ctx.lineWidth=weight+4;ctx.stroke(p);
  ctx.setLineDash(ink.dash);ctx.strokeStyle=ink.color;ctx.lineWidth=weight;ctx.stroke(p);
  if(ink.double){ctx.setLineDash([]);ctx.strokeStyle='#fffaed';ctx.lineWidth=2.2;ctx.stroke(p);}
  // Place the direction cue along the travelled distance, even on a very dense provider polyline.
  const lengths=points.slice(1).map(([x,y],i)=>Math.hypot(x-points[i][0],y-points[i][1]));
  const total=lengths.reduce((a,b)=>a+b,0);
  if(total>40){
    let along=total*.53,i=0;while(i<lengths.length-1 && along>lengths[i])along-=lengths[i++];
    const a=points[i],b=points[i+1],angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
    ctx.translate(a[0]+Math.cos(angle)*along,a[1]+Math.sin(angle)*along);ctx.rotate(angle);
    ctx.setLineDash([]);ctx.beginPath();ctx.arc(0,0,7.6,0,2*Math.PI);ctx.fillStyle=ink.color;ctx.fill();
    ctx.strokeStyle='#fffdf2';ctx.lineWidth=1.6;ctx.stroke();
    ctx.beginPath();ctx.moveTo(-2.4,-3.1);ctx.lineTo(1.8,0);ctx.lineTo(-2.4,3.1);ctx.lineWidth=1.9;ctx.stroke();
  }
  ctx.restore();
}
