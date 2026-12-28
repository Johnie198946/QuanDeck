import {useEffect,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {atlasCover,createAtlasPreviews} from '../../../src/data/placePreview';
import {publicImageLink} from '../../../src/data/publicImageLink';
import type {ViewPhoto} from '../studio/placeCovers';

// The same verified cover can appear in chat and in the grid. Share the
// native thumbnail read and only use the remote URL if that read fails.
const previews=createAtlasPreviews();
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
  useEffect(()=>{
    if(!url){fail();return}
    if(rescue!==undefined||atlas&&!cover)return;
    // The desktop catalogue connection is already warm. Wait for visible
    // covers only, and fall back to HTTPS if the native read stalls.
    const cached=atlas&&previews.get(url);
    if(cached){load(cached);return}
    let live=true;
    const timer=atlas?setTimeout(()=>{live=false;load('')},1800):undefined;
    const task=thumbnail(url);
    if(task)void task.then(data=>{if(live){clearTimeout(timer);load(data||'')}});
    else {clearTimeout(timer);load('')}
    return ()=>{live=false;clearTimeout(timer)};
  },[url,rescue,atlas,cover]);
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
    if(!cover||ready)return;
    const timer=setTimeout(()=>failure.current(),dialogue?45000:6000);
    return ()=>clearTimeout(timer);
  },[url,ready,cover,dialogue]);
  if(!url||rescue===undefined)return null;
  // The public Commons CDN may set its own cookies. Never send those back
  // from the reader, even when the user cycles through the whole album.
  const anonymous=/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url);
  return <img loading={full||cover?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer"
    crossOrigin={anonymous?'anonymous':undefined} alt={alt}
    src={rescue||url} data-ready={ready||undefined} onLoad={e=>{
      const {naturalWidth:w,naturalHeight:h}=e.currentTarget;
      // Google lists supply 86×114 / 114×86 images for a compact card.
      // Keep full gallery, chat and shared catalogue checks unchanged.
      const small=searchThumb&&photo.google&&!full&&!dialogue;
      if(w*h>48000000||(small?w<64||h<48:dialogue?w<200||h<120:w<150||h<96)){
        if(atlas&&rescue){previews.remove(url);load('')}else fail();
        return;
      }
      if(atlas&&rescue&&!previews.get(url))previews.put(url,rescue);
      show(true);onReady?.();
    }} onError={()=>{
      if(atlas){
        if(rescue){previews.remove(url);load('')}
        else {
          const pending=thumbnails.get(url);
          if(pending)void pending.then(data=>data?load(data):fail());
          else fail();
        }
        return;
      }
      const host=desktopHost();
      if(rescue||photo.google||photo.cached&&!full||!host?.travelPicture){fail();return}
      const retry=full?host.travelPicture(url,true):thumbnail(url);
      if(!retry){fail();return}
      void retry.then(data=>data?load(data):fail(),fail);
    }}/>;
}
