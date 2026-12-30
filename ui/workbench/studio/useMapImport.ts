import {useEffect,useRef,useState} from 'react';
import type {MapLink} from '../../../desktop/app/trip-map-link.mjs';
import type {PlaceClip} from '../../../src/data/tripPlaceCapture';
import {endpointsOnly,type MapPreview,type MapRoutePreview} from '../../../src/data/tripMapImport';
import {desktopHost} from '../../../src/integration/desktop';

type Reading={preview?:MapPreview;clip:PlaceClip;gallery?:boolean;error?:string};
function routeReading(preview:MapRoutePreview):Reading{
  return {preview,clip:{fields:{},map:true}};
}
function readLink(link:MapLink){
  const url=link.url;
  const host=desktopHost();
  const first=Promise.resolve().then(async():Promise<Reading>=>{
    if(!host?.readTripMap)throw Error();
    const preview=await host.readTripMap(url);
    if(preview.kind==='route')return routeReading(preview);
    const clip:PlaceClip={fields:preview.fields,map:true,notice:preview.notice};
    return {preview,clip,gallery:!!preview.photoKey};
  }).catch(():Reading=>{
    const error=host?.readTripMap?'暂时读不到地图，检查链接后重试。':'请在 QuanDeck 桌面端读取完整地图。';
    // A complete AMap share still identifies both points if the desktop
    // reader is unavailable. Never invent legs, times or a fare.
    if(link.provider==='amap'&&link.kind==='route'&&link.mode){
      const route:MapRoutePreview={...link,mode:link.mode,options:[],nearby:[],notice:error,checkedAt:new Date().toISOString()};
      if(endpointsOnly(route))return routeReading(route);
    }
    return {clip:{fields:{},map:true,notice:error},error};
  });
  const complete=first.then(async(result):Promise<Reading>=>{
    const {preview,clip}=result;
    if(preview?.kind!=='place'||!preview.photoKey)return result;
    try{
      if(!host?.readTripMapPhotos)throw Error();
      const photos=await host.readTripMapPhotos(preview.photoKey);
      return {preview,clip:{...clip,...photos}};
    }catch{return {preview,clip:{...clip,imageIssue:true}}}
  });
  return {first,complete};
}

// Bound to a single editor. Retrying, replacing a link and closing the map
// invalidate display updates. Early saves get the exact job they started.
export function useMapImport(link?:MapLink,initial?:MapRoutePreview){
  const [attempt,setAttempt]=useState(0);
  const url=link?.url;
  const [result,show]=useState<Reading&{url:string;attempt:number}|undefined>(()=>
    initial&&initial.url===url?{...routeReading(initial),url,attempt:0}:undefined);
  const current=result?.url===url&&result?.attempt===attempt?result:undefined;
  // Keep a completed place visible during a retry. Never reuse a route,
  // another URL's fields, or a consumed gallery ticket as a new job.
  const prior=result?.url===url&&result?.preview?.kind==='place'&&!result.preview.candidates&&!result.gallery?result:undefined;
  const pending=useRef<{url:string;attempt:number;job:ReturnType<typeof readLink>}|undefined>(undefined);
  function read(){
    if(!url||!link)return;
    if(pending.current?.url===url&&pending.current.attempt===attempt)return pending.current.job;
    const job=readLink(link);
    pending.current={url,attempt,job};
    return job;
  }
  useEffect(()=>{
    if(!url){pending.current=undefined;show(undefined);return}
    if(current?.preview?.kind==='route')return;
    let active=true;
    const timer=window.setTimeout(()=>{
      const job=read()!;
      const update=(data:Reading)=>{
        if(!active)return;
        if(data.error&&prior){
          show({...prior,attempt,error:data.error,clip:{...prior.clip,notice:'这次读取失败，已保留上次的地点资料。'}});
        }else show({...data,url,attempt});
      };
      void job.first.then(data=>{
        if(!active)return;
        update(data);
        if(data.preview?.returned)void desktopHost()?.focusTripMap?.().catch(()=>{});
        if(data.gallery)void job.complete.then(update);
      });
    },240);
    return ()=>{active=false;window.clearTimeout(timer)};
  },[url,attempt]);
  const visible=current??prior;
  return {current:visible?.clip,preview:visible?.preview,error:current?.error,gallery:current?.gallery,
    loading:!!url&&!current,retry:()=>setAttempt(n=>n+1),read:()=>read()?.complete.then(r=>r.clip)};
}
export type MapReading=ReturnType<typeof useMapImport>;
