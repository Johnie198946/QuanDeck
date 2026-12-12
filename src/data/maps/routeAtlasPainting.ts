import type { AtlasRouteInput } from './confirmedRoute';
import { hasLandmarkArt, type AtlasNode } from './routeAtlasLayout';

import {registerLandscapeSeed,type RegisteredLandscape} from './atlasLandscapeSeed';
import type {AtlasArtwork} from './routeAtlasTypes';
import {desktopHost} from '../../integration/desktop';
import {atlasViewport} from './atlasProjection';
import {paintTerrain} from './atlasTerrain';
import type {AtlasGeography} from './routeAtlasTypes';
import type {ArtGrounding} from './atlasOpenRoute';

type Brush = CanvasRenderingContext2D;
type Paper = { width: number; height: number; nodes: AtlasNode[]; registeredPlate?: string;geography?:AtlasGeography };

function brushSeed(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function addGrain(ctx: Brush, paper: Paper, random: () => number) {
  const grain = document.createElement('canvas');
  grain.width=128;grain.height=128;
  const brush=grain.getContext('2d')!;
  const pixels=brush.createImageData(128,128);
  for(let i=0;i<pixels.data.length;i+=4) {
    const shade=random()<.51 ? 94 : 255;
    pixels.data[i]=shade;pixels.data[i+1]=shade;pixels.data[i+2]=shade;
    pixels.data[i+3]=Math.floor(random()*14);
  }
  brush.putImageData(pixels,0,0);
  const pattern=ctx.createPattern(grain,'repeat');
  if (pattern) {ctx.fillStyle=pattern;ctx.fillRect(0,0,paper.width,paper.height);}
}

function asPng(ctx:Brush){return ctx.canvas.toDataURL('image/png').split(',')[1];}
async function pngImage(bytes:string){
  const image=new Image();image.src='data:image/png;base64,'+bytes;await image.decode();return image;
}
function canvasBrush(w:number,h:number){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('当前设备无法绘制行程插画。');return ctx;
}
function drawRegisteredLandscape(ctx:Brush,image:HTMLImageElement,registered:RegisteredLandscape,opacity:number){
  const {width,height}=ctx.canvas,[a,b,c,d,e,f]=registered.matrix;
  const [sx,sy,sw,sh]=registered.seed.parameters.frame.safeBox;
  ctx.save();ctx.globalAlpha=opacity;
  ctx.transform(a,b*height/width,c*width/height,d,e*width,f*height);
  ctx.drawImage(image,sx*image.width,sy*image.height,sw*image.width,sh*image.height,0,0,width,height);
  ctx.restore();
}
export async function paintRouteAtlas(route:AtlasRouteInput,paper:Paper,key:string,grounding?:ArtGrounding):Promise<Blob>{
  const {width,height,geography}=paper,ctx=canvasBrush(width,height);
  const {loadDrivingPlate,loadAtlasSprite,loadLandscapeSeed,landscapeSeeds}=await import('./routeAtlasSprites.mjs');
  if(paper.registeredPlate)ctx.drawImage(await loadDrivingPlate(paper.registeredPlate),0,0,width,height);
  else if(geography){
    const art=desktopHost()?.atlasArtImage;
    const enabled=await desktopHost()?.atlasArtStatus?.().then(s=>s.enabled).catch(()=>false);
    geography.model=enabled?'enabled':'disabled';
    const terrain=await paintTerrain(ctx,geography.viewport);
    geography.terrain=terrain.status;
    geography.credit=terrain.status==='unavailable'?'Natural Earth':'OpenFreeMap · © OpenMapTiles · © OpenStreetMap · Terrain Tiles';
    const dw=1536,dh=height/width*dw,pad=(1024-dh)/2;
    const input={
      frame:{projection:'Web Mercator, bearing fixed by viewport.angle in radians',viewport:geography.viewport,safeBox:[0,pad/1024,1,dh/1024],regions:grounding?.regions??[]},
      geography:terrain.names,stops:paper.nodes.flatMap((n,i)=>n.located?[{name:grounding?.names[i],anchor:[n.x,(pad+n.y*dh)/1024]}]:[]),
      modes:route.legs.map(l=>l.mode),season:route.season||'local natural colors'
    };
    const {atlasArtVersion,atlasPrompt}=await import('../../../desktop/app/route-art-prompts.mjs');
    geography.recipe={style:atlasArtVersion,parameters:input,prompt:atlasPrompt('landscape',input)};
    const registered=registerLandscapeSeed(input,atlasArtVersion,landscapeSeeds);
    if(registered){
      const image=await loadLandscapeSeed(registered.seed.id);
      drawRegisteredLandscape(ctx,image,registered,terrain.vectors===terrain.tiles ? .60 : 1);
      geography.landscapeSeed=registered.seed.id;geography.illustration='generated';
      geography.landscapeCoverage=registered.coverage;
    }else if(terrain.vectors>0&&terrain.vectors===terrain.tiles&&art){
      const guide=canvasBrush(1536,1024);
      guide.fillStyle='#eee6d5';guide.fillRect(0,0,1536,1024);guide.drawImage(ctx.canvas,0,pad,dw,dh);
      const result=await art({kind:'landscape',identity:'registered-terrain',guide:asPng(guide),input,lookupOnly:!enabled}).catch(()=>undefined);
      if(result?.image){
        const img=await pngImage(result.image);
        // Preserve the independently surveyed shoreline/road registration beneath the painted wash.
        ctx.save();ctx.globalAlpha=.60;ctx.drawImage(img,0,pad/1024*img.height,img.width,dh/1024*img.height,0,0,width,height);ctx.restore();
        geography.illustration='generated';
      } else if(enabled)geography.illustration='failed';
    }
    // Work in pairs to avoid a long transit itinerary launching dozens of generation requests at once.
    async function landmark(i:number){
      const node=paper.nodes[i];if(!node.located||node.portraitOf)return;
      const stop=route.stops[i],b=node.artBox;
      let image:HTMLImageElement|undefined;
      const curated=hasLandmarkArt(node.motif);
      if(curated)image=await loadAtlasSprite(node.motif).catch(()=>undefined);
      const photo=image?canvasBrush(image.naturalWidth,image.naturalHeight):undefined;
      if(photo&&image)photo.drawImage(image,0,0);
      const place=grounding?.names[i]||stop.label,coordinate=grounding?.points[i];
      const request={kind:'landmark' as const,identity:JSON.stringify([place,coordinate,stop.source]),landmarkPlaceId:stop.placeId,
        travelGuide:stop.travelGuide?.hasImage?{id:stop.travelGuide.id,revision:stop.travelGuide.revision}:undefined,bundled:photo&&asPng(photo),
        input:{place,kind:stop.kind||node.motif,features:node.feature||'geographic setting only; no undocumented architecture',season:route.season||'natural daylight'}};
      // A place without validated architectural detail receives a surveyed geographical close-up.
      const needsGuide=!curated&&!stop.landmark;
      const prior=await art?.({...request,lookupOnly:needsGuide}).catch(()=>undefined);
      if(prior?.image){image=await pngImage(prior.image);if(prior.origin==='terrain')geography!.terrainScenes=(geography!.terrainScenes??0)+1;}
      if(!image&&coordinate){
        const detail=canvasBrush(320,320);
        const [lon,lat]=coordinate,delta=.0028/Math.max(.20,Math.cos(lat*Math.PI/180));
        const view=atlasViewport([[lon-delta,lat],[lon+delta,lat]],320,320);
        const area=await paintTerrain(detail,view,1.4);
        if(area.vectors>0){
          const mask=detail.createRadialGradient(160,160,94,160,160,159);
          mask.addColorStop(0,'#000');mask.addColorStop(.8,'#000d');mask.addColorStop(1,'#0000');
          detail.globalCompositeOperation='destination-in';detail.fillStyle=mask;detail.fillRect(0,0,320,320);
          const terrain=asPng(detail);
          const saved=await art?.({...request,terrain,terrainOnly:!enabled||prior?.origin==='failed'}).catch(()=>undefined);
          image=await pngImage(saved?.image||terrain);
          if(saved?.origin!=='generated')geography!.terrainScenes=(geography!.terrainScenes??0)+1;
          if(saved?.origin==='failed')geography!.sceneFailures=(geography!.sceneFailures??0)+1;
        }
        if(enabled&&prior?.origin==='failed')geography!.sceneFailures=(geography!.sceneFailures??0)+1;
      }
      if(!image)return;
      const size=Math.min(b.width*width/image.width,b.height*height/image.height);
      const w=size*image.width,h=size*image.height,left=(b.x+b.width/2)*width-w/2,base=(b.y+b.height)*height;
      const footX=left+w/2,footY=base-5;
      if(Math.hypot(footX-node.x*width,footY-node.y*height)>26){
        ctx.strokeStyle='rgba(48,61,45,.45)';ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(node.x*width,node.y*height);ctx.lineTo(footX,footY);ctx.stroke();
      }
      ctx.drawImage(image,left,base-h,w,h);
    }
    for(let i=0;i<paper.nodes.length;i+=2)await Promise.all([landmark(i),...(i+1<paper.nodes.length?[landmark(i+1)]:[])]);
    addGrain(ctx,paper,brushSeed(parseInt(key.slice(0,8),16)));
  }
  return new Promise((resolve,reject)=>ctx.canvas.toBlob(b=>b?resolve(b):reject(Error('行程插画导出失败。')),'image/png'));
}

// Previously confirmed notes can adopt a matching shipped wash without contacting either map or image service.
// Preserve the existing local landmark compositions, and keep the immutable original attachment available.
export async function archivedLandscapePreview(artwork:AtlasArtwork,original:Blob){
  const geo=artwork.geography,recipe=geo?.recipe;
  if(!geo||!recipe||geo.landscapeSeed||geo.illustration==='generated')return {blob:original};
  const {landscapeSeeds,loadLandscapeSeed,loadAtlasSprite}=await import('./routeAtlasSprites.mjs');
  const registered=registerLandscapeSeed(recipe.parameters,recipe.style,landscapeSeeds);
  if(!registered)return {blob:original};
  const {width,height}=artwork,ctx=canvasBrush(width,height),wash=canvasBrush(width,height);
  const old=await createImageBitmap(original);
  try{ctx.drawImage(old,0,0,width,height);}finally{old.close();}
  const paint=await loadLandscapeSeed(registered.seed.id);
  drawRegisteredLandscape(wash,paint,registered,1);
  wash.globalCompositeOperation='destination-out';
  for(const node of artwork.nodes){
    if(!node.located)continue;
    const b=node.artBox,cx=(b.x+b.width/2)*width,base=(b.y+b.height)*height;
    const sprite=hasLandmarkArt(node.motif)?await loadAtlasSprite(node.motif).catch(()=>undefined):undefined;
    if(sprite){const k=Math.min(b.width*width/sprite.width,b.height*height/sprite.height);wash.drawImage(sprite,cx-k*sprite.width/2,base-k*sprite.height,k*sprite.width,k*sprite.height);}
    else {
      const radius=Math.max(1,Math.min(b.width*width,b.height*height)/2),cy=base-radius;
      const alpha=wash.createRadialGradient(cx,cy,0,cx,cy,radius);
      alpha.addColorStop(0,'#000');alpha.addColorStop(.73,'#000');alpha.addColorStop(1,'#0000');
      wash.fillStyle=alpha;wash.fillRect(cx-radius,cy-radius,radius*2,radius*2);
    }
  }
  ctx.globalAlpha=geo.terrain==='complete' ? .60 : 1;ctx.drawImage(wash.canvas,0,0);
  const blob=await new Promise<Blob>((resolve,reject)=>ctx.canvas.toBlob(b=>b?resolve(b):reject(Error('无法打开预绘地景')),'image/png'));
  return {blob,seed:registered.seed.id};
}
