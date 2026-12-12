import {desktopHost} from '../../integration/desktop';
import {readTerrainTile,type TerrainFeature} from './atlasVectorTile';
import type {Viewport} from './atlasProjection';
import type {AtlasGeography} from './routeAtlasTypes';
import shoreline from './illustratedRoutes/world-land.json';
import {artPoint} from './atlasProjection';

const from64=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const areaColors:Record<string,string>={wood:'#a5b996',forest:'#90ab88',grass:'#c7d5aa',grassland:'#c2d1a6',farmland:'#d5d6ae',agriculture:'#dad4a4',residential:'#e6ddcb',retail:'#e1d3bf',commercial:'#ddd1bd',industrial:'#d9cdbd',sand:'#e4cfaa',bare_rock:'#c7c4b6',glacier:'#e5ece8',park:'#b7cda6',cemetery:'#bccaa7',wetland:'#b2c5ac',beach:'#f1dfb8',scrub:'#b0b994',meadow:'#c3d2a3'};
let browserTemplate:Promise<string>|undefined;
async function fetchTile(z:number,x:number,y:number){
  const host=desktopHost();
  const native=await host?.atlasArtTile?.({z,x,y}).catch(()=>undefined);
  const nativeVector=native?.vector?from64(native.vector):undefined;
  const nativeRelief=native?.relief?new Blob([from64(native.relief)],{type:'image/png'}):undefined;
  if(nativeVector&&nativeRelief)return {vector:nativeVector,relief:nativeRelief};
  const get=(url:string)=>fetch(url,{signal:AbortSignal.timeout(9000)}).then(r=>{if(!r.ok)throw Error();return r;});
  browserTemplate??=get('https://tiles.openfreemap.org/planet').then(r=>r.json()).then(j=>j.tiles[0] as string).catch(e=>{browserTemplate=undefined;throw e;});
  const [vector,relief]=await Promise.all([nativeVector??browserTemplate.then(u=>get(u.replace('{z}',String(z)).replace('{x}',String(x)).replace('{y}',String(y)))).then(r=>r.arrayBuffer()).then(b=>new Uint8Array(b)).catch(()=>undefined),
    nativeRelief??get('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+[z,x,y].join('/')+'.png').then(r=>r.blob()).catch(()=>undefined)]);
  return {vector,relief};
}
function canvas(w:number,h:number){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
async function shadedRelief(blob:Blob,z:number,tileY:number) {
  const img=await createImageBitmap(blob),c=canvas(img.width,img.height),ctx=c.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(img,0,0);img.close();
  const pixels=ctx.getImageData(0,0,c.width,c.height),rgba=pixels.data;
  const terrain=new Float32Array(c.width*c.height);
  for(let i=0;i<terrain.length;i++){const k=i*4;terrain[i]=rgba[k]*256+rgba[k+1]+rgba[k+2]/256-32768;}
  const lat=Math.atan(Math.sinh(Math.PI*(1-2*(tileY+.5)/2**z)));
  const metre=40075016*Math.cos(lat)/(2**z*c.width);
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
    const i=y*c.width+x,k=i*4;
    const dx=(terrain[i+(x<c.width-1?1:0)]-terrain[i-(x>0?1:0)])/(2*metre);
    const dy=(terrain[i+(y<c.height-1?c.width:0)]-terrain[i-(y>0?c.width:0)])/(2*metre);
    const slope=Math.tanh((dx*.7+dy*.72)*2.8);
    const sun=slope>=0;
    rgba[k]=sun?255:69;rgba[k+1]=sun?250:84;rgba[k+2]=sun?221:86;
    rgba[k+3]=terrain[i]>=0?Math.min(145,Math.abs(slope)*136):0;
  }
  ctx.putImageData(pixels,0,0);return c;
}
const passOrder=['landcover','landuse','park','water','waterway','building','transportation'];
function featureStyle(ctx:CanvasRenderingContext2D,f:TerrainFeature,scale:number) {
  const {layer,kind,shape,type}=f;
  if(type===3){
    ctx.fillStyle=layer==='water'?'#8bcec9':layer==='building'?'#cebfad':layer==='park'?'#bed0ab':(areaColors[kind]??(layer==='landcover'?'#c7ccab':'#dcd7c3'));
    if(layer==='building'){
      ctx.save();ctx.translate(1.3/scale,2.1/scale);ctx.fillStyle='#b5aa95';ctx.fill(shape,'evenodd');ctx.restore();
      ctx.fillStyle='#e4d8c4';
    }
    ctx.fill(shape,'evenodd');
    if(layer==='water'){ctx.strokeStyle='#81bcb7';ctx.lineWidth=.65/scale;ctx.stroke(shape);}
    return;
  }
  if(type!==2)return;
  if(layer==='waterway'){ctx.strokeStyle='#8bc5c1';ctx.lineWidth=(kind==='river'?2.7:1.2)/scale;ctx.stroke(shape);}
  if(layer!=='transportation')return;
  const major=['motorway','trunk','primary','secondary'].includes(kind);
  const railway=kind==='rail'||kind==='transit';
  if(f.properties.brunnel==='tunnel')return;
  ctx.strokeStyle=railway?'#a69a88':major?'#bcab92':'#e7dfcb';
  ctx.lineWidth=(railway?1.35:major?3.8:1.7)/scale;ctx.stroke(shape);
  if(major){ctx.strokeStyle='#faf0d8';ctx.lineWidth=2.25/scale;ctx.stroke(shape);}
}
function paintContinents(ctx:CanvasRenderingContext2D,view:Viewport,w:number,h:number){
  ctx.fillStyle='#9bd3d0';ctx.fillRect(0,0,w,h);ctx.fillStyle='#e7dec7';
  for(const polygon of shoreline){ctx.beginPath();for(const ring of polygon){for(const [i,p] of ring.entries()){const [x,y]=artPoint(view,[p[0],p[1]]);if(i===0)ctx.moveTo(x*w,y*h);else ctx.lineTo(x*w,y*h);}ctx.closePath();}ctx.fill('evenodd');}
}
export async function paintTerrain(ctx:CanvasRenderingContext2D,view:Viewport,tilesAcross=4.4):Promise<{status:AtlasGeography['terrain'];names:string[];vectors:number;tiles:number}> {
  const {width:w,height:h}=ctx.canvas;
  if(view.angle){
    const cos=Math.cos(view.angle),sin=Math.sin(view.angle);
    const ow=Math.ceil(Math.abs(cos)*w+Math.abs(sin)*h),oh=Math.ceil(Math.abs(sin)*w+Math.abs(cos)*h);
    const pixel=view.sizeX/w,centerX=view.west+view.sizeX/2,centerY=view.north+view.sizeY/2;
    const base={west:centerX-ow*pixel/2,north:centerY-oh*pixel/2,sizeX:ow*pixel,sizeY:oh*pixel};
    const off=canvas(ow,oh),result=await paintTerrain(off.getContext('2d')!,base,tilesAcross*ow/w);
    ctx.save();ctx.translate(w/2,h/2);ctx.rotate(view.angle);ctx.drawImage(off,-ow/2,-oh/2);ctx.restore();
    return result;
  }
  // Roughly five 256-pixel tiles across the image. Cached digital elevation and vectors share the same XYZ grid.
  const z=Math.max(0,Math.min(14,Math.floor(Math.log2(tilesAcross/view.sizeX))));
  const n=2**z;
  const left=Math.floor(view.west*n),right=Math.floor((view.west+view.sizeX)*n);
  const top=Math.max(0,Math.floor(view.north*n)),bottom=Math.min(n-1,Math.floor((view.north+view.sizeY)*n));
  const requests=[];
  for(let x=left;x<=right;x++)for(let y=top;y<=bottom;y++){
    const tileX=(x%n+n)%n;
    requests.push((async()=>{
      const tile=await fetchTile(z,tileX,y).catch(()=>({vector:undefined,relief:undefined}));
      const features=tile.vector?readTerrainTile(tile.vector):undefined;
      const shade=tile.relief?await shadedRelief(tile.relief,z,y).catch(()=>undefined):undefined;
      return {x:(x/n-view.west)/view.sizeX*w,y:(y/n-view.north)/view.sizeY*h,w:w/(view.sizeX*n),h:h/(view.sizeY*n),features,shade};
    })());
  }
  const tiles=await Promise.all(requests);
  paintContinents(ctx,view,w,h);
  const names=new Set<string>();
  for(const t of tiles){
    if(!t.features)continue;
    ctx.save();ctx.beginPath();ctx.rect(t.x,t.y,t.w+.4,t.h+.4);ctx.clip();ctx.fillStyle='#e7dfc9';ctx.fillRect(t.x,t.y,t.w+1,t.h+1);
    for(const f of t.features)if(f.name&&['mountain_peak','place','waterway','water'].includes(f.layer)&&names.size<32)names.add(f.name);
    for(const layer of passOrder){
      for(const f of t.features){
        if(layer!==f.layer)continue;
        ctx.save();ctx.translate(t.x,t.y);ctx.scale(t.w/f.extent,t.h/f.extent);
        ctx.lineJoin='round';ctx.lineCap='round';featureStyle(ctx,f,t.w/f.extent);ctx.restore();
      }
    }
    ctx.restore();
  }
  for(const t of tiles)if(t.shade)ctx.drawImage(t.shade,t.x,t.y,t.w+.25,t.h+.25);
  return {status:tiles.length&&tiles.every(t=>t.features&&t.shade)?'complete':tiles.some(t=>t.features||t.shade)?'partial':'unavailable',names:[...names],vectors:tiles.filter(t=>t.features).length,tiles:tiles.length};
}
