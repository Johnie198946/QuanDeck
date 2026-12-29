import * as L from 'leaflet';
import {desktopHost} from '../../../src/integration/desktop';
import {readTerrainTile,type TerrainFeature} from '../../../src/data/maps/atlasVectorTile';

const order=['landcover','landuse','park','water','waterway','boundary','building','transportation'];
function ink(ctx:CanvasRenderingContext2D,f:TerrainFeature,z:number,dark:boolean){
  const sea=dark?'#224e78':'#b3d7ef';
  const {kind:k,shape,layer,type,extent}=f;
  const scale=512/extent;
  const stroke=(c:string,w:number)=>{
    ctx.lineWidth=w/scale;
    ctx.strokeStyle=c;
    ctx.stroke(shape);
  };
  if(type===3){
    const color=layer==='water'?sea:z<8?undefined:
      layer==='park'||/forest|wood|garden/.test(k)?(dark?'#145450':'#dce9d2'):
      layer==='building'&&z>=13?(dark?'#435771':'#e4e1da'):
      /grass|scrub|cemetery|meadow|agriculture/.test(k)?(dark?'#25545a':'#e4edd7'):
      /commercial|residential|industrial|retail/.test(k)?(dark?(/commercial|retail/.test(k)?'#40465f':'#36475d'):'#f1efe9'):undefined;
    if(color){ctx.fillStyle=color;ctx.fill(shape,'evenodd')}
  }else if(type===2){
    if(layer==='boundary'&&Number(f.properties.admin_level||4)<=(z<=8?4:7))stroke(dark?'#516079':'#c0cabb',1);
    if(layer==='waterway'&&z>=8)stroke(sea,k==='river'?2:1);
    if(layer!=='transportation'||z<8)return;
    if(/rail|transit/.test(k)){
      ctx.setLineDash([4/scale,3/scale]);stroke(dark?'#c57a81':'#aca6a2',z>12?1.7:1);ctx.setLineDash([]);
    }else if(/motorway|trunk|primary/.test(k))stroke(dark?'#8297ae':z>=10?'#fff8e3':'#f7f5eb',z>=12?5:1.6);
    else if(z>=10&&(/secondary|tertiary/.test(k)||z>=12))stroke(dark?(/secondary|tertiary/.test(k)?'#637d9b':'#4b607a'):'#fff',/secondary|tertiary/.test(k)?3.5:1.7);
  }
}

// Retain the public geometry. Remove local streets at region scale so trip
// markers and the day's train line have priority over unrelated map detail.
function drawTile(tile:HTMLCanvasElement,features:TerrainFeature[],z:number,dark:boolean){
  const ctx=tile.getContext('2d')!;
  const density=tile.width/512;
  ctx.fillStyle=dark?'#2e3e54':z<8?'#ecf1df':'#f5f4ed';ctx.fillRect(0,0,tile.width,tile.height);
  ctx.lineJoin='round';ctx.lineCap='round';
  for(const layer of order)for(const feature of features)if(feature.layer===layer){
    const scale=tile.width/feature.extent;
    ctx.setTransform(scale,0,0,scale,0,0);
    ink(ctx,feature,z,dark);
  }
  ctx.setTransform(density,0,0,density,0,0);
  ctx.textBaseline='middle';ctx.textAlign='center';
  ctx.lineWidth=3;ctx.strokeStyle=dark?'#233347e6':'#ffffffd6';
  const used:number[][]=[],names=new Set<string>();
  const places=features.filter(f=>f.anchor&&f.name&&(
    f.layer==='place'&&(z<5?/country|state/.test(f.kind):z<9?/city|state/.test(f.kind):/city|suburb|town|village|quarter|neighbourhood/.test(f.kind))
    ||dark&&z>=11&&f.layer==='transportation_name'&&(/primary|secondary|trunk|motorway/.test(f.kind)||z>=13&&f.kind==='tertiary')
    ||dark&&z>=12&&f.layer==='poi'&&/railway|station|park|hospital|museum|university|attraction/.test(f.kind)));
  const priority=(f:TerrainFeature)=>f.layer==='place'?0:f.layer==='poi'?1:2;
  places.sort((a,b)=>priority(a)-priority(b)||Number(a.properties.rank||20)-Number(b.properties.rank||20));
  let poiCount=0;
  for(const f of places){
    const name=f.properties['name:zh']||f.properties['name:ja']||f.properties.name||f.name;
    const road=f.layer==='transportation_name',poi=f.layer==='poi';
    if(names.has(name)||name.length>24||poi&&poiCount>=7)continue;
    const [x,y]=f.anchor!.map(n=>n*512/f.extent);
    ctx.font=(road?'500 11px':poi?'550 12px':dark?'600 14px':z>=10?'500 12px':'500 13px')+' system-ui';
    const half=ctx.measureText(name).width/2+8;
    const angle=f.angle||0;
    const w=Math.abs(Math.cos(angle))*half+7,h=Math.abs(Math.sin(angle))*half+10;
    if(x<w||512-x<w||y<h||y>512-h||used.some(([a,b,w0,h0])=>Math.abs(x-a)<w+w0+12&&Math.abs(y-b)<h+h0+14))continue;
    used.push([x,y,w,h]);names.add(name);
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    if(poi){
      poiCount++;
      ctx.fillStyle=/station|railway/.test(f.kind)?'#85c7ff':f.kind==='park'?'#85d4ae':'#f4cf88';
      ctx.beginPath();ctx.arc(-half+1,0,3,0,Math.PI*2);ctx.fill();
    }else ctx.fillStyle=dark?(road?'#c1cfe0':'#e1eaf3'):'#7a8073';
    ctx.strokeText(name,0,0);ctx.fillText(name,0,0);ctx.restore();
    if(used.length>=(z<8?5:dark?28:12))break;
  }
}

// The desktop service owns the persistent public vector cache. Reuse a
// bounded set of in-flight reads here so changing plans won't decode twice.
const tiles=new Map<string,{load:Promise<string>;expires:number}>();
export function routeTile(x:number,y:number,z:number){
  const id=[z,x,y].join('/');
  const existing=tiles.get(id);
  if(existing&&existing.expires>Date.now())return existing.load;
  const task=desktopHost()!.atlasArtTile!({x,y,z,vectorOnly:true}).then(({vector})=>{
    if(!vector)throw Error('暂时缺少底图');
    return vector;
  }).catch(error=>{if(tiles.get(id)?.load===task)tiles.delete(id);throw error});
  if(tiles.size>=24)tiles.delete(tiles.keys().next().value!);
  tiles.set(id,{load:task,expires:Date.now()+120000});
  return task;
}

// A 512 CSS pixel tile uses the next lower OpenMapTiles zoom. Leaflet
// handles pan, scale, hit testing, retina displays and disposal of old tiles.
class TripTiles extends L.GridLayer{
  constructor(options:L.GridLayerOptions,private dark:boolean){super(options)}
  protected createTile(coords:L.Coords,done:L.DoneCallback){
    const tile=document.createElement('canvas');
    tile.width=tile.height=512*Math.min(2,Math.ceil(window.devicePixelRatio||1));
    const {x,y,z}=coords;
    void routeTile(x,y,z-1).then(vector=>{
      if(this._map)drawTile(tile,readTerrainTile(Uint8Array.from(atob(vector),c=>c.charCodeAt(0)),this.dark&&z>=12),z-1,this.dark);
      done(undefined,tile);
    }).catch(()=>done(Error('地图资料暂时不可用'),tile));
    return tile;
  }
}
export function rasterLayer(dark=false){
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,keepBuffer:1,className:dark?'qd-night-raster':''});
}
export function tripLayer(dark=false){
  if(!desktopHost()?.atlasArtTile)return;
  return new TripTiles({tileSize:512,minZoom:2,maxZoom:19,maxNativeZoom:15,keepBuffer:1,updateWhenIdle:true},dark);
}
