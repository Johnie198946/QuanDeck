import {atlasNoteMap,type AtlasRouteInput} from './confirmedRoute';
import {drivingRouteStory} from './drivingRouteStory';
import type {AtlasArtwork} from './routeAtlasTypes';
import {placeIcon} from './placeSymbol';
import {diagramInks, drawPlaceIcon, traceRoute, transportIcon, type DiagramInk, type Point} from './itineraryDiagramInk';
import {registeredItineraryPlate} from './kifuneDiagramPlate';

type Brush=CanvasRenderingContext2D;
type Paper=Pick<AtlasArtwork,'width'|'height'|'nodes'|'geography'|'registeredPlate'>;
type Region={x:number;y:number;w:number;h:number};
type NamedStop={id:string;name:string;kind?:string;feature:string;navigable?:boolean;at?:Point;preferred?:Point;color:string;index:number};
const WIDTH=960, PAD=22, INTERIOR=WIDTH-PAD*2;
const SOFT='#faf8ee', INK='#193e37', SECONDARY='#4c6258';
const SANS='system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
const SERIF='Georgia,"Songti SC","Noto Serif CJK SC",serif';
function text(ctx:Brush,size:number,weight=500,family=SANS){ctx.font=weight+' '+size+'px '+family;}
function round(ctx:Brush,x:number,y:number,w:number,h:number,r:number,fill?:string,stroke?:string) {
  ctx.beginPath();ctx.roundRect(x,y,w,h,r);
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}
}
function wrap(ctx:Brush,value:string,max:number) {
  const lines:string[]=[];let current='';
  for(const token of value.match(/[a-z\d‘’'-]+|./giu)??[]){
    if(current && ctx.measureText(current+token).width>max){lines.push(current.trimEnd());current='';}
    for(const char of token){
      if(!current && /\s/.test(char))continue;
      if(current && ctx.measureText(current+char).width>max){lines.push(current.trimEnd());current='';}
      current+=char;
    }
  }
  if(current)lines.push(current.trimEnd());
  return lines;
}
const within=(v:number,l:number,h:number)=>Math.max(l,Math.min(h,v));
function intersection(a:Region,b:Region) {
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}
function callout(ctx:Brush,stop:NamedStop,mapped:Point[],used:Region[],mapHeight:number,numberOnly:boolean) {
  text(ctx,21,670);const title=numberOnly?[]:wrap(ctx,stop.name,245);
  text(ctx,15);const detail=numberOnly?[]:wrap(ctx,stop.feature,210);
  const titles=title.map(t=>{text(ctx,21,670);return ctx.measureText(t).width;});
  const desc=detail.map(t=>{text(ctx,15);return ctx.measureText(t).width;});
  const w=numberOnly?30:Math.max(...titles,...desc,16)+49,h=numberOnly?30:12+title.length*25+detail.length*20;
  const at=stop.at!;
  const offsets:Point[]=[[0,-h*.6-12],[0,h*.6+12],[-w*.55,0],[w*.55,0]];
  for(const distance of [1,1.8,2.7])for(const dx of [-.6,0,.6])for(const dy of [-1,1])
    offsets.push([w*dx*distance,h*dy*distance]);
  const candidates=(stop.preferred?[stop.preferred]:[]).concat(offsets.map(([x,y])=>[at[0]+x,at[1]+y] as Point));
  let best:Region={x:0,y:0,w,h},cost=Infinity;
  for(const [i,[cx,cy]] of candidates.entries()){
    const r={x:within(cx-w/2,5,INTERIOR-w-5),y:within(cy-h/2,5,mapHeight-h-5),w,h};
    const crowded=used.reduce((sum,b)=>sum+intersection(r,{x:b.x-4,y:b.y-4,w:b.w+8,h:b.h+8}),0);
    const onPin=mapped.reduce((sum,[x,y])=>sum+intersection(r,{x:x-8,y:y-8,w:16,h:16}),0);
    const score=crowded*25+onPin*3+Math.hypot(r.x+w/2-at[0],r.y+h/2-at[1])-(i===0&&stop.preferred?1000:0);
    if(score<cost){cost=score;best=r;}
  }
  used.push(best);
  return {stop,...best,title,detail,numberOnly};
}
type Callout=ReturnType<typeof callout>;
function leader(ctx:Brush,b:Callout) {
  const pin=b.stop.at!, tx=within(pin[0],b.x+3,b.x+b.w-3),ty=within(pin[1],b.y+3,b.y+b.h-3);
  ctx.lineCap='round';ctx.beginPath();ctx.moveTo(...pin);ctx.lineTo(tx,ty);
  ctx.strokeStyle='#fffced';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle=b.stop.color;ctx.lineWidth=1.4;ctx.stroke();
}
function stopBadge(ctx:Brush,stop:NamedStop,x:number,y:number){
  ctx.save();
  if(stop.navigable===false)transportIcon(ctx,'driving',x+1,y+4,20,stop.color);
  else drawPlaceIcon(ctx,placeIcon(stop.kind,stop.name),x+1,y+4,20,stop.color);
  round(ctx,x+13,y-3,16,15,7,stop.color);
  ctx.fillStyle='#fff';text(ctx,10,720);ctx.textAlign='center';ctx.fillText(String(stop.index+1),x+21,y+8,14);
  ctx.restore();
}
function label(ctx:Brush,b:Callout) {
  const {x,y,w,h,stop,title,detail}=b;
  ctx.save();ctx.shadowColor='#1e302743';ctx.shadowBlur=4;ctx.shadowOffsetY=1.2;
  round(ctx,x,y,w,h,8,'#fffdf3');ctx.restore();
  round(ctx,x,y,w,h,8,undefined,'#aeb4a6');
  const bx=b.numberOnly?x+2:x+5,by=b.numberOnly?y+2:y+5;
  stopBadge(ctx,stop,bx,by);
  ctx.fillStyle=INK;text(ctx,21,670);let baseline=y+24;

  for(const l of title){ctx.fillText(l,x+37,baseline);baseline+=25;}
  text(ctx,15,500);ctx.fillStyle=SECONDARY;
  for(const l of detail){ctx.fillText(l,x+37,baseline-3);baseline+=20;}
}
async function decode(url:string){
  const image=new Image();image.src=url;await image.decode();return image;
}

export function confirmedDrivingDiagramStory(route:AtlasRouteInput, registeredPlate:Paper['registeredPlate']){
  if(!registeredPlate)return;
  const {story}=drivingRouteStory(atlasNoteMap(route),route.instructions??'',
    [route.title,route.legs[0]?.label,route.instructions].filter(Boolean).join(' '));
  return story.asset===registeredPlate ? story : undefined;
}

export async function renderConfirmedItineraryDiagram(route:AtlasRouteInput,paper:Paper,background:Blob) {
  const plate=registeredItineraryPlate(route);
  const road=confirmedDrivingDiagramStory(route,paper.registeredPlate);
  const inks=diagramInks(route.legs);
  if(plate){inks[1].label='京阪本线・鸭东线';inks[3].label='叡山电铁';inks[5].label='京都巴士 33';}
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)throw Error('当前设备无法导出行程图。');
  const aspect=plate?plate.width/plate.height:paper.width/paper.height;
  const mapH=Math.round(INTERIOR/aspect);
  const title=plate?'从祇园到贵船神社':road?.caption || route.stops[0].label+' → '+route.stops.at(-1)!.label;
  const region=plate?.region || [...new Set(route.stops.map(s=>s.region).filter(Boolean))].join(' → ');
  const unique=inks.filter((ink,i)=>inks.findIndex(p=>p.mode===ink.mode&&p.label===ink.label)===i);
  const legend:{ink:DiagramInk;x:number;y:number;lines:string[]}[]=[];
  text(ctx,40,700,SERIF);const headline=wrap(ctx,title,INTERIOR);
  let legendX=0,legendY=50+headline.length*47,legendRow=0;
  for(const ink of unique){
    text(ctx,19,650);const lines=wrap(ctx,ink.label,INTERIOR-96);
    const labelWidth=Math.max(...lines.map(l=>ctx.measureText(l).width))+89;
    if(legendX && legendX+labelWidth>INTERIOR){legendX=0;legendY+=legendRow;legendRow=0;}
    legend.push({ink,x:legendX,y:legendY,lines});legendX+=labelWidth;legendRow=Math.max(legendRow,lines.length*23+11);
  }
  const mapTop=legendY+legendRow+10;
  const mapped=(p:Point):Point=>[p[0]*INTERIOR,p[1]*mapH];
  const artPoint=(p:Point):Point=>mapped([p[0]/plate!.width,p[1]/plate!.height]);
  const routeStops:NamedStop[]=route.stops.map((stop,i)=>{
    const placed=plate?.stops[i],node=paper.nodes.find(n=>n.stopId===stop.id);
    return {id:stop.id,index:i,kind:stop.kind,name:placed?.name || stop.label,feature:placed?.feature || stop.landmark || node?.feature || '',
      at:placed?artPoint(placed.pin):node?.located!==false && node?mapped([node.x,node.y]):undefined,
      preferred:placed?artPoint(placed.label):undefined,color:i===0?'#206749':i===route.stops.length-1?'#a44530':'#344d46'};
  });
  // Road-stage labels represent manoeuvres. Only confirmed itinerary stops receive hit targets.
  const stops:NamedStop[]=road?road.stages.map((stage,i)=>{
    const original=stage.stopIndex===undefined?undefined:routeStops[stage.stopIndex];
    return {id:original?.id || 'road-stage-'+i, name:stage.label.replace(/[*_`]/g,''),feature:'',
      index:i,kind:original?.kind,at:mapped([stage.anchor.x,stage.anchor.y]),preferred:stage.labelAnchor && mapped([stage.labelAnchor.x,stage.labelAnchor.y]),
      color:original?.color ?? '#3469a6',navigable:!!original};
  }):routeStops;
  const mappedStops=stops.filter(s=>!!s.at);
  const occupied:Region[]=[];
  const numberOnly=stops.length>12;
  const labels=mappedStops.map(s=>callout(ctx,s,mappedStops.map(p=>p.at!),occupied,mapH,numberOnly));
  const legendStops=stops.filter(s=>numberOnly||!s.at);
  const attachments:{stop:NamedStop;lines:string[];top:number}[]=[];
  let bottom=mapTop+mapH+20;
  for(const stop of legendStops){
    text(ctx,19,600);
    const lines=wrap(ctx,[stop.name,stop.feature,!stop.at?'地点待定位':''].filter(Boolean).join(' · '),INTERIOR-52);
    attachments.push({stop,lines,top:bottom});bottom+=Math.max(1,lines.length)*24+12;
  }
  const footnote=plate?'京阪在三条直通鸭东线，前往出町柳无需换车。':'';
  const disclaimer='游览顺序示意 · '+(plate?'地标位置作插画概括，换乘及班次以当天为准':road?'道路数据 © OpenStreetMap contributors · OSRM 路线估算':paper.geography?.credit || '实际行进方向以导航为准');
  text(ctx,15,500);const notes=wrap(ctx,disclaimer,INTERIOR);
  const height=bottom+(footnote?30:0)+notes.length*20+13;
  // Maintain a usable pixel budget for long, imported itineraries as well as small cards.
  const scale=Math.min(2,10000/height);
  canvas.width=Math.round(WIDTH*scale);canvas.height=Math.round(height*scale);
  ctx.scale(canvas.width/WIDTH,canvas.height/height);
  ctx.fillStyle=SOFT;ctx.fillRect(0,0,WIDTH,height);
  text(ctx,18,620);ctx.fillStyle=SECONDARY;ctx.fillText([region,'交通行程图'].filter(Boolean).join('  /  '),PAD,30,INTERIOR);
  text(ctx,40,700,SERIF);ctx.fillStyle=INK;headline.forEach((line,i)=>ctx.fillText(line,PAD,76+i*47));
  for(const item of legend){
    const x=PAD+item.x,y=item.y;const {ink}=item;
    transportIcon(ctx,ink.mode,x,y-1,23,ink.color);
    ctx.save();ctx.strokeStyle=ink.color;ctx.lineWidth=ink.double?6:4;ctx.setLineDash(ink.dash);ctx.lineCap='round';
    ctx.beginPath();ctx.moveTo(x+30,y+11);ctx.lineTo(x+57,y+11);ctx.stroke();
    if(ink.double){ctx.strokeStyle=SOFT;ctx.lineWidth=1.7;ctx.stroke();}ctx.restore();
    text(ctx,19,650);ctx.fillStyle=INK;item.lines.forEach((l,i)=>ctx.fillText(l,x+65,y+18+i*23));
  }
  const blobUrl=plate?undefined:URL.createObjectURL(background);
  try{
    const image=plate ? await (await import('./routeAtlasSprites.mjs')).loadItineraryPlate(plate.asset) : await decode(blobUrl!);
    ctx.save();ctx.translate(PAD,mapTop);round(ctx,0,0,INTERIOR,mapH,12);ctx.clip();
    ctx.drawImage(image,0,0,INTERIOR,mapH);
    for(const [i,ink] of inks.entries()){
      const a=routeStops[i].at,b=routeStops[i+1].at;if(!a||!b)continue;
      const track=paper.geography?.tracks.find(t=>t.leg===i&&t.option===0);
      const points=road?road.path.map(p=>mapped([p.x,p.y])):plate?[a,...plate.paths[i].map(artPoint),b]:
        track && track.points.length>1 ? track.points.map(mapped) : [a,b];
      traceRoute(ctx,points,ink);
    }
    labels.forEach(box=>leader(ctx,box));
    for(const stop of mappedStops){
      ctx.beginPath();ctx.arc(...stop.at!,6.8,0,2*Math.PI);ctx.fillStyle=stop.color;ctx.fill();
      ctx.lineWidth=3;ctx.strokeStyle='#fffdf4';ctx.stroke();
    }
    for(const info of plate?.serviceLabels??[]){
      const [cx,cy]=artPoint(info.label),[px,py]=artPoint(info.pin),ink=inks[info.leg];
      text(ctx,19,690);const w=ctx.measureText(ink.label).width+38,h=31,left=cx-w/2;
      ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(within(px,left+8,left+w-8),cy);
      ctx.strokeStyle='#fffdf4';ctx.lineWidth=4.5;ctx.stroke();ctx.strokeStyle=ink.color;ctx.lineWidth=1.8;ctx.stroke();
      round(ctx,left,cy-h/2,w,h,h/2,ink.color,'#fffdf4');
      transportIcon(ctx,ink.mode,left+7,cy-10,20,'#fffdf4');ctx.fillStyle='white';ctx.fillText(ink.label,left+29,cy+6.5);
    }
    labels.forEach(box=>label(ctx,box));ctx.restore();
  }finally{if(blobUrl)URL.revokeObjectURL(blobUrl);}
  const controls=labels.filter(b=>b.stop.navigable!==false).map(b=>({id:b.stop.id,x:(PAD+b.x+b.w/2)/WIDTH,y:(mapTop+b.y+b.h/2)/height}));
  for(const record of attachments){
    const {stop,top,lines}=record;
    stopBadge(ctx,stop,PAD,top);
    text(ctx,19,600);ctx.fillStyle=INK;lines.forEach((line,i)=>ctx.fillText(line,PAD+40,top+20+i*24));
    if(!stop.at)controls.push({id:stop.id,x:(PAD+48)/WIDTH,y:(top+14)/height});
  }
  if(footnote){text(ctx,20,620);ctx.fillStyle=INK;ctx.fillText(footnote,PAD,bottom+15);bottom+=30;}
  text(ctx,15,500);ctx.fillStyle=SECONDARY;notes.forEach((line,i)=>ctx.fillText(line,PAD,bottom+13+i*20));
  const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('行程图导出失败。')),'image/png'));
  return {png,width:canvas.width,height:canvas.height,stops:controls};
}
