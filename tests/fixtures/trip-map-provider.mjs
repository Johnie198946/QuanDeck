// Synthetic Maps transport, never a live key or customer profile. The frame,
// marker drawing, protocol checks, Places search and camera code are real.
import {noteMapPage,noteMapRequest} from '../../desktop/app/note-google-map.mjs';

function installMap(){
  class LatLng{
    constructor(lat,lng){this.lat=()=>lat;this.lng=()=>lng}
  }
  class Bounds{
    points=[];
    extend(p){this.points.push(p);return this}
    getCenter(){return new LatLng(35,135.75)}
  }
  class MapView{
    pins=new Set();
    constructor(div,options){
      this.div=div;this.options=options;
      this.center=options.center;this.zoom=options.zoom;
      div.style.backgroundColor='#edf1ed';
      div.style.backgroundImage='radial-gradient(#bcc8bc 1px,transparent 1px)';
      div.style.backgroundSize='24px 24px';
      window.testMap=this;
    }
    getDiv(){return this.div}
    getZoom(){return this.zoom}
    setZoom(zoom){this.zoom=zoom;this.draw()}
    setCenter(p){this.center=p;this.draw()}
    setMapTypeId(id){this.layer=id}
    addListener(){return{remove(){}}}
    fitBounds({points},pad){
      const {clientWidth:w,clientHeight:h}=this.div;
      const lats=points.map(p=>p.lat),lngs=points.map(p=>p.lng);
      const x1=Math.min(...lngs),x2=Math.max(...lngs),y1=Math.min(...lats),y2=Math.max(...lats);
      const scale=Math.min((w-pad.left-pad.right)/(x2-x1||.00001),(h-pad.top-pad.bottom)/(y2-y1||.00001));
      this.padding=pad;
      this.center={lat:(y1+y2)/2+(pad.top-pad.bottom)/scale/2,lng:(x1+x2)/2+(pad.right-pad.left)/scale/2};
      this.zoom=Math.log2(scale*360/256);
      this.draw();
    }
    draw(){for(const pin of this.pins)pin.draw()}
  }
  class OverlayView{
    static preventMapHitsFrom(){}
    setMap(map){
      if(this.map){this.map.pins.delete(this);this.onRemove()}
      this.map=map;
      if(map){map.pins.add(this);this.onAdd();this.draw()}
    }
    getProjection(){
      const m=this.map,s=256*2**m.zoom/360;
      const project=p=>({x:(p.lng()-m.center.lng)*s+m.div.clientWidth/2,y:(m.center.lat-p.lat())*s+m.div.clientHeight/2});
      return {fromLatLngToContainerPixel:project,fromLatLngToDivPixel:project};
    }
    getPanes(){return {overlayMouseTarget:this.map.div}}
    getMap(){return this.map}
  }
  window.google={maps:{LatLng,LatLngBounds:Bounds,OverlayView,Polyline:class{setMap(){}},
    importLibrary:async()=>({Map:MapView,AdvancedMarkerElement:class{}}),
    event:{addListenerOnce:(_map,_name,fn)=>{queueMicrotask(fn);return {remove(){}}}}}};
  window.readyMap();
}
export async function installTripProvider(page,origin,points){
  const calls=[],sessions=new Map();
  await page.exposeFunction('mapFrame',input=>{
    const id=String(sessions.size+1);
    sessions.set(id,noteMapRequest(input));
    return origin+'/fake-map/frame/'+id+'#'+id;
  });
  await page.route(origin+'/fake-map/frame/*',route=>route.fulfill({contentType:'text/html',
    body:noteMapPage('test').replaceAll('quandeck://app',origin)}));
  await page.route(origin+'/session',route=>{
    const token=route.request().headers().authorization.split(' ').pop();
    return route.fulfill({json:{key:'fixture',noteMap:sessions.get(token)}});
  });
  await page.route('https://maps.googleapis.com/maps/api/js?*',route=>route.fulfill({
    contentType:'text/javascript',body:'('+installMap.toString()+')()'}));
  await page.route('https://places.googleapis.com/**',async route=>{
    const req=route.request(),body=req.postDataJSON()||{};
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'POST, GET, OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
    const query=body.textQuery||'';
    const single=points.find(p=>req.url().includes('/'+p.id+'?'));
    calls.push(body);
    const places=points.filter(p=>query.includes(p.displayName.text)||p.displayName.text.includes(query)||p.term===query);
    await route.fulfill({headers,json:single||{places}});
  });
  return {calls,sessions};
}
