import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {atlasCover} from '../../../src/data/placePreview';
import {createAtlasThumbnails} from '../../../src/data/maps/atlasThumbnails';
import {publicImageLink} from '../../../src/data/publicImageLink';
import type {ViewPhoto} from '../studio/placeCovers';

const readAtlas=createAtlasThumbnails(async url=>await desktopHost()?.travelPicture?.(url)??'');
const thumbnails=new Map<string,Promise<string>>();
function thumbnail(url:string){
  const prior=thumbnails.get(url);
  if(prior)return prior;
  const request=desktopHost()?.travelPicture?.(url);
  if(request){
    const task=request.catch(()=>'').finally(()=>thumbnails.delete(url));
    thumbnails.set(url,task);
    return task;
  }
}
export type ImageProps={searchThumb?:boolean;dialogue?:boolean;shared?:boolean;photo:ViewPhoto;alt:string;full?:boolean;zoom?:boolean;fail:()=>void;cover?:boolean;onReady?:()=>void};

export function RemoteImage({photo,alt,full,fail,cover,onReady,dialogue,shared,searchThumb}:ImageProps){
  const failure=useRef(fail);
  failure.current=fail;
  const url=publicImageLink(photo.url);
  const atlas=!!(shared&&!full&&!photo.cached&&!photo.google&&url&&url===photo.url&&atlasCover(url)&&desktopHost()?.travelPicture);
  const [rescue,load]=useState<string|undefined>(()=>(photo.cached&&!full||atlas)?undefined:'');
  const [ready,show]=useState(false);
  const attempt=useRef<ReturnType<typeof readAtlas>|undefined>(undefined);
  useEffect(()=>{
    if(!atlas||!cover||!url)return;
    // Starting HTTPS changes the source, not the lifetime of the read.
    const read=readAtlas(url,load,()=>failure.current());
    attempt.current=read;
    return ()=>{read.close();attempt.current=undefined};
  },[atlas,cover,url]);
  useEffect(()=>{
    if(!url){fail();return}
    if(atlas||rescue!==undefined)return;
    let live=true;
    const task=thumbnail(url);
    if(task)void task.then(data=>{if(live)load(data||'')});
    else load('');
    return ()=>{live=false};
  },[url,rescue,atlas]);
  // Keep fast originals. If the publisher stalls, Chat and Ideas share
  // one native thumbnail request. Never replace a photo already displayed.
  useEffect(()=>{
    if(!url||!cover||!shared||atlas||full||ready||rescue!=='')return;
    let live=true;
    const timer=setTimeout(()=>{
      void thumbnail(url)?.then(data=>{if(live&&data)load(data)});
    },1200);
    return ()=>{live=false;clearTimeout(timer)};
  },[url,cover,shared,atlas,full,ready,rescue]);
  useEffect(()=>{
    if(!cover||ready||atlas)return;
    const timer=setTimeout(()=>failure.current(),dialogue?45000:6000);
    return ()=>clearTimeout(timer);
  },[url,ready,cover,dialogue,atlas]);
  if(!url||rescue===undefined)return null;
  // The public Commons CDN may set its own cookies. Never send those back
  // from the reader, even when the user cycles through the whole album.
  const anonymous=/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url);
  return <img key={atlas&&rescue?'thumbnail':'original'} loading={full||cover?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer"
    crossOrigin={anonymous?'anonymous':undefined} alt={alt}
    src={rescue||url} data-ready={ready||undefined} onLoad={e=>{
      const {naturalWidth:w,naturalHeight:h}=e.currentTarget;
      // Google lists supply 86×114 / 114×86 images for a compact card.
      // Keep full gallery, chat and shared catalogue checks unchanged.
      const small=searchThumb&&photo.google&&!full&&!dialogue;
      if(w*h>48000000||(small?w<64||h<48:dialogue?w<200||h<120:w<150||h<96)){
        if(atlas)attempt.current?.broken(rescue);else fail();
        return;
      }
      if(atlas&&!attempt.current?.decoded(rescue))return;
      show(true);onReady?.();
    }} onError={()=>{
      if(atlas){
        attempt.current?.broken(rescue);
        return;
      }
      const host=desktopHost();
      if(rescue||photo.google||photo.cached&&!full||!host?.travelPicture){fail();return}
      const retry=full?host.travelPicture(url,true):thumbnail(url);
      if(!retry){fail();return}
      void retry.then(data=>data?load(data):fail(),fail);
    }}/>;
}
