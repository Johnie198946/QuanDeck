import * as L from 'leaflet';
import {effectsReduced} from '../../../src/components/ui/useReducedEffects';
import {desktopHost} from '../../../src/integration/desktop';
import {mainlandMapCenter} from '../../../src/data/tripMapImport';
import {rasterLayer,routeTile,tripLayer} from './tripTerrain';

export type BaseSource='apple'|'vector'|'raster';
type Frame={area:L.Bounds;zoom:number;image:Promise<string|undefined>;expiry?:number};
type LayerStatus='ready'|'loading'|'failed';
const projection=L.CRS.EPSG3857;
const frames:Frame[]=[];

// Keep only the current session's most recent views. An overscan margin
// allows a small pan or a new route to reuse the same loaded image.
function appleFrame(visible:L.Bounds,zoom:number){
  const load=desktopHost()?.routeMapFrame;
  if(!load||zoom<3||zoom>19)return;
  const prior=frames.find(frame=>frame.zoom===zoom&&frame.area.contains(visible));
  if(prior)return prior;
  const center=visible.getCenter().round(),size=visible.getSize();
  const point=projection.pointToLatLng(center,zoom);
  const local=mainlandMapCenter(point.lat,point.lng);
  if(!local)return;
  const padded=(n:number)=>Math.min(2048,Math.max(512,Math.ceil((n+192)/64)*64));
  const width=padded(size.x),height=padded(size.y);
  if(width<size.x+1||height<size.y+1||width*height>3200000)return;
  const half=L.point(width/2,height/2);
  const area=L.bounds(center.subtract(half),center.add(half));
  const frame:Frame={area,zoom,image:load({...local,zoom,width,height}).catch(()=>undefined)};
  frames.unshift(frame);
  if(frames.length>3)window.clearTimeout(frames.pop()?.expiry);
  const release=()=>{const i=frames.indexOf(frame);if(i>=0)frames.splice(i,1)};
  void frame.image.then(src=>{
    if(!src)release();
    else if(frames.includes(frame))frame.expiry=window.setTimeout(release,90000);
  });
  return frame;
}

// Leaflet's fitBounds uses this same padding. In a wide pane, keep both
// endpoints clear of the floating comparison sheet, even after a resize.
export function importInsets(size:L.Point){
  if(size.x<580){
    // On narrow panes the list occupies the top, above the route.
    const edge=Math.min(54,size.x/5);
    return {paddingTopLeft:L.point(edge,Math.min(size.y-120,size.y*.42+96)),
      paddingBottomRight:L.point(edge,54)};
  }
  const compact=size.x<720;
  const sheet=compact?Math.min(320,size.x*.48):378;
  const edge=compact?38:54;
  return {paddingTopLeft:L.point(edge+sheet+27,Math.min(95,size.y*.25)),
    paddingBottomRight:L.point(edge,Math.min(64,size.y*.36))};
}

// Prepare the likely first view while parsing the selected link in the
// dialog. Never prefetch public raster tiles or unselected links.
export function warmRoute(stops:{lat?:number;lon?:number}[]){
  const points=stops.flatMap(p=>p.lat!=null&&p.lon!=null?[L.latLng(p.lat,p.lon)]:[]);
  if(points.length<2)return;
  const paper=document.querySelector<HTMLElement>('.qds-paper');
  if(!paper?.clientWidth)return;
  const height=paper.clientHeight-(paper.querySelector('.qds-toolbar')?.clientHeight||54);
  const size=L.point(paper.clientWidth,Math.max(390,height));
  const {paddingTopLeft:tl,paddingBottomRight:br}=importInsets(size);
  const available=size.subtract(tl).subtract(br);
  const world=L.bounds(points.map(point=>projection.latLngToPoint(point,0)));
  const span=world.getSize();
  if(!span.x&&!span.y)return;
  const scale=Math.min(available.x/span.x,available.y/span.y);
  const zoom=Math.min(17,Math.max(2,Math.floor(Math.log2(scale))));
  const center=world.getCenter().multiplyBy(2**zoom).add(br.subtract(tl).divideBy(2));
  const half=size.divideBy(2);
  if(appleFrame(L.bounds(center.subtract(half),center.add(half)),zoom))return;
  if(!desktopHost()?.atlasArtTile)return;
  const z=Math.min(zoom-1,14);
  const tile=world.getCenter().multiplyBy(2**z/256).floor();
  void routeTile(tile.x,tile.y,z).catch(()=>{});
}

export function attachTripBase(map:L.Map,numbered:boolean,night:boolean,source:(next:BaseSource)=>void,status:(next:LayerStatus)=>void){
  let tiles:L.GridLayer|undefined,backupTiles:L.GridLayer|undefined,shown:L.ImageOverlay|undefined,current:Frame|undefined;
  let stopped=false,revision=0,timer=0,backup=0;
  // Let the previous frame cover the map until the replacement is usable.
  function retire(layer?:L.Layer){
    if(!layer)return;
    if(effectsReduced())layer.remove();
    else window.setTimeout(()=>layer.remove(),460);
  }
  function useTiles(layer:L.GridLayer,vector:boolean){
    backupTiles=tiles;
    tiles=layer;
    const active=()=>!stopped&&tiles===layer;
    const name=vector?'vector':'raster';
    if(!shown&&!backupTiles)source(name);
    let loaded=0,failed=0;
    layer.on('loading',()=>{loaded=failed=0});
    layer.on('tileload',()=>{
      if(!active()||++loaded!==1)return;
      if(!shown&&!backupTiles)source(name);
      status('ready');
    });
    layer.on('tileerror',()=>{failed++});
    layer.on('load',()=>{
      if(!active())return;
      if(vector&&failed){
        // A single transient network error shouldn't tear down tiles
        // that are already visible while the fallback is still loading.
        useTiles(rasterLayer(night),false);
        return;
      }
      if(!loaded){status('failed');return}
      retire(backupTiles);backupTiles=undefined;
      if(shown){
        const old=shown;
        shown=undefined;current=undefined;
        old.setOpacity(0);
        retire(old);
      }
      source(name);status('ready');
    });
    layer.addTo(map);
  }
  function fallback(){
    if(stopped||tiles)return;
    const vector=numbered&&tripLayer(night);
    useTiles(vector||rasterLayer(night),!!vector);
  }
  async function update(){
    const token=++revision;
    const zoom=map.getZoom(),visible=map.getPixelBounds();
    window.clearTimeout(backup);
    if(shown&&current?.zoom===zoom&&current.area.contains(visible))return;
    const frame=appleFrame(visible,zoom);
    if(frame){
      backup=window.setTimeout(()=>{if(!shown)fallback()},1400);
      const data=await frame.image;
      if(stopped||revision!==token)return;
      window.clearTimeout(backup);
      if(data){
        const image=new Image();
        image.src=data;
        try{await image.decode()}catch{if(revision===token)fallback();return}
        if(stopped||revision!==token||map.getZoom()!==zoom||!frame.area.contains(map.getPixelBounds()))return;
        const bounds=L.latLngBounds(map.unproject(frame.area.min!,zoom),map.unproject(frame.area.max!,zoom));
        const old=shown;
        current=frame;
        shown=L.imageOverlay(image.src,bounds,{pane:'tilePane',interactive:false,className:'qd-apple-map',zIndex:20}).addTo(map);
        source('apple');status('ready');
        retire(old);retire(tiles);retire(backupTiles);
        tiles=undefined;backupTiles=undefined;
        return;
      }
    }
    fallback();
  }
  function schedule(){
    window.clearTimeout(timer);
    timer=window.setTimeout(()=>void update(),110);
  }
  if(night&&desktopHost()?.routeMapFrame){
    map.on('moveend resize',schedule);
    void update();
  }else fallback();
  return ()=>{
    stopped=true;revision++;
    map.off('moveend resize',schedule);
    window.clearTimeout(timer);window.clearTimeout(backup);
  };
}
