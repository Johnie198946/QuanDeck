import * as L from 'leaflet';
import {desktopHost} from '../../../src/integration/desktop';
import {readTerrainTile,type TerrainFeature} from '../../../src/data/maps/atlasVectorTile';

const order=['landcover','landuse','park','water','waterway','boundary','building','transportation'];
const sea='#b3d7ef';
function ink(ctx:CanvasRenderingContext2D,f:TerrainFeature,z:number){
  const {kind:k,shape,layer,type,extent}=f;
  const scale=512/extent;
  const stroke=(c:string,w:number)=>{
    ctx.lineWidth=w/scale;
    ctx.strokeStyle=c;
    ctx.stroke(shape);
  };
  if(type===3){
    const color=layer==='water'?sea:z<8?undefined:
      layer==='park'||/forest|wood|garden/.test(k)?'#dce9d2':
      layer==='building'&&z>=13?'#e4e1da':
      /grass|scrub|cemetery|meadow|agriculture/.test(k)?'#e4edd7':
      /commercial|residential|industrial|retail/.test(k)?'#f1efe9':undefined;
    if(color){ctx.fillStyle=color;ctx.fill(shape,'evenodd')}
  }else if(type===2){
    if(layer==='boundary'&&Number(f.properties.admin_level||4)<=(z<=8?4:7))stroke('#c0cabb',1);
    if(layer==='waterway'&&z>=8)stroke(sea,k==='river'?2:1);
    if(layer!=='transportation'||z<8)return;
    if(/rail|transit/.test(k)){
      ctx.setLineDash([4/scale,3/scale]);stroke('#aca6a2',z>12?1.7:1);ctx.setLineDash([]);
    }else if(/motorway|trunk|primary/.test(k))stroke(z>=10?'#fff8e3':'#f7f5eb',z>=12?5:1.6);
    else if(z>=10&&(/secondary|tertiary/.test(k)||z>=12))stroke('#fff',/secondary|tertiary/.test(k)?3.5:1.7);
  }
}

// Retain the public geometry. Remove local streets at region scale so trip
// markers and the day's train line have priority over unrelated map detail.
function drawTile(tile:HTMLCanvasElement,features:TerrainFeature[],z:number){
  const ctx=tile.getContext('2d')!;
  const density=tile.width/512;
  ctx.fillStyle=z<8?'#ecf1df':'#f5f4ed';ctx.fillRect(0,0,tile.width,tile.height);
  ctx.lineJoin='round';ctx.lineCap='round';
  for(const layer of order)for(const feature of features)if(feature.layer===layer){
    const scale=tile.width/feature.extent;
    ctx.setTransform(scale,0,0,scale,0,0);
    ink(ctx,feature,z);
  }
  ctx.setTransform(density,0,0,density,0,0);
  ctx.textBaseline='middle';ctx.textAlign='center';
  ctx.lineWidth=3;ctx.strokeStyle='#ffffffd6';ctx.fillStyle='#7a8073';
  const used:number[][]=[];
  const places=features.filter(f=>f.anchor&&f.layer==='place'&&f.name&&
    (z<5?/country|state/.test(f.kind):z<9?/city|state/.test(f.kind):/city|suburb|town|village|quarter/.test(f.kind)));
  places.sort((a,b)=>Number(a.properties.rank||20)-Number(b.properties.rank||20));
  for(const f of places){
    const name=f.properties['name:zh']||f.properties['name:ja']||f.properties.name||f.name;
    const [x,y]=f.anchor!.map(n=>n*512/f.extent);
    ctx.font='500 '+(z>=10?12:13)+'px system-ui';
    const half=ctx.measureText(name).width/2+8;
    if(x<half||512-x<half||y<12||y>500||used.some(([a,b,w])=>Math.abs(x-a)<half+w+22&&Math.abs(y-b)<52))continue;
    used.push([x,y,half]);ctx.strokeText(name,x,y);ctx.fillText(name,x,y);
    if(used.length>=(z<8?5:12))break;
  }
}

// A 512 CSS pixel tile uses the next lower OpenMapTiles zoom. Leaflet
// handles pan, scale, hit testing, retina displays and disposal of old tiles.
class TripTiles extends L.GridLayer{
  protected createTile(coords:L.Coords,done:L.DoneCallback){
    const tile=document.createElement('canvas');
    tile.width=tile.height=512*Math.min(2,Math.ceil(window.devicePixelRatio||1));
    const {x,y,z}=coords;
    void desktopHost()!.atlasArtTile!({x,y,z:z-1,vectorOnly:true}).then(({vector})=>{
      if(!vector)throw Error('暂时缺少底图');
      if(this._map)drawTile(tile,readTerrainTile(Uint8Array.from(atob(vector),c=>c.charCodeAt(0))),z-1);
      done(undefined,tile);
    }).catch(()=>done(Error('地图资料暂时不可用'),tile));
    return tile;
  }
}
export function rasterLayer(){
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,keepBuffer:0});
}
export function tripLayer(){
  if(!desktopHost()?.atlasArtTile)return;
  return new TripTiles({tileSize:512,minZoom:2,maxZoom:19,maxNativeZoom:15,keepBuffer:0,updateWhenIdle:true});
}
