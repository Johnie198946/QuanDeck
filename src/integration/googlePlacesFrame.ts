import type {DesktopHost, GoogleNotePoint, GoogleNoteFrameRequest, PlaceGuide} from './desktop';
import type {PlaceSearchResult} from '../data/noteMap';

type CreateFrame = NonNullable<DesktopHost['googleNoteMapFrame']>;
type Coordinates = {lat:number;lon:number;placeId?:string;label?:string;region?:string;address?:string};
type FrameReply = {matchedLocation?:Coordinates|null;matches?:PlaceSearchResult[];results?:PlaceSearchResult[];guide?:PlaceGuide;error?:string;guideError?:string};

// Place the request on the browser-key origin registered for Google Maps.
function queryPlacesFrame<T>(createFrame:CreateFrame, route:GoogleNoteFrameRequest, signal:AbortSignal, read:(reply:FrameReply)=>T|undefined) {
  signal.throwIfAborted();
  return new Promise<T>((resolve,reject)=>{
    const frame=document.createElement('iframe');
    frame.hidden=true;
    frame.title=route.purpose==='guide'?'Google 地点详情':'Google 地点查找';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    let origin='';
    let closed=false;
    const timer=window.setTimeout(()=>fail(Error('Google 地点请求超时。')),16500);
    function close() {
      closed=true;
      clearTimeout(timer);
      frame.onerror=null;
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',abort);
      frame.remove();
    }
    function fail(reason:unknown) {close();reject(reason);}
    function abort() {fail(new DOMException('查询已取消','AbortError'));}
    function receive(event:MessageEvent) {
      if(!origin || event.source!==frame.contentWindow || event.origin!==origin || !event.data)return;
      const result=read(event.data);
      if(result!==undefined){close();resolve(result);return;}
      const error=event.data.guideError ?? event.data.error;
      if(typeof error==='string')fail(Error(error));
    }
    signal.addEventListener('abort',abort,{once:true});
    window.addEventListener('message',receive);
    frame.onerror=()=>fail(Error('Google 地点服务未能载入。'));
    void createFrame(route).then(url=>{
      if(closed)return;
      origin=new URL(url).origin;
      frame.src=url;
      document.body.append(frame);
    }).catch(fail);
  });
}

export function locateGoogleNoteStop(createFrame:CreateFrame,point:GoogleNotePoint,signal:AbortSignal) {
  return queryPlacesFrame<Coordinates|null>(createFrame,{from:point,mode:'walking',purpose:'locate'},signal,reply=>{
    const result=reply.matchedLocation;
    if(result===null)return null;
    if(result && Number.isFinite(result.lat) && Math.abs(result.lat)<=90 && Number.isFinite(result.lon) && Math.abs(result.lon)<=180)return result;
  });
}

export function searchGoogleNotePlaces(createFrame:CreateFrame,query:string,signal:AbortSignal,onMatches:(matches:PlaceSearchResult[])=>void,textOnly=false,near?:{lat:number;lon:number;radiusKm:number},mapDetails=false) {
  return queryPlacesFrame(createFrame,{from:{label:query,...near&&{lat:near.lat,lon:near.lon}},mode:'walking',purpose:'search',textOnly,...mapDetails&&{mapDetails},...near&&{radiusKm:near.radiusKm}},signal,reply=>{
    if(Array.isArray(reply.matches))onMatches(reply.matches);
    if(Array.isArray(reply.results))return reply.results;
  });
}

export function readGoogleNoteGuide(createFrame:CreateFrame,place:GoogleNotePoint,signal:AbortSignal,coverOnly=false) {
  return queryPlacesFrame(createFrame,{from:place,mode:'walking',purpose:'guide',...coverOnly&&{coverOnly}},signal,reply=>{
    const guide=reply.guide;
    if(guide && typeof guide.title==='string' && Array.isArray(guide.photos) && Array.isArray(guide.items))return guide;
  });
}
