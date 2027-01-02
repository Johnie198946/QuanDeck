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

export function RemoteImage(props:ImageProps){
  return props.photo.localOnly?<LocalPreview key={props.photo.url} {...props}/>:<PublishedPreview key={props.photo.url} {...props}/>;
}

// The verified store may be missing in another installation. In particular
// never fall through to a remote URL, a map guide, or the network loader.
function LocalPreview({photo,alt,cover,full,fail,onReady}:ImageProps){
  const [data,setData]=useState('');
  const failure=useRef(fail);
  failure.current=fail;
  useEffect(()=>{
    if(cover===false&&!full)return;
    let live=true;
    const read=desktopHost()?.travelPicture?.(photo.url,'local');
    void Promise.resolve(read).catch(()=>'').then(value=>{
      if(!live)return;
      if(value&&/^data:image\/(?:jpeg|webp);base64,/.test(value))setData(value);
      else failure.current();
    });
    return ()=>{live=false};
  },[photo.url,full,cover]);
  return data?<img src={data} decoding="async" alt={alt} onLoad={e=>{
    e.currentTarget.dataset.ready='true';onReady?.();
  }} onError={fail}/>:null;
}

function PublishedPreview({photo,alt,full,fail,cover,onReady,dialogue,shared,searchThumb}:ImageProps){
  const failure=useRef(fail);
  failure.current=fail;
  const url=publicImageLink(photo.url);
  const atlas=!!(shared&&!full&&!photo.cached&&!photo.google&&url&&url===photo.url&&atlasCover(url)&&desktopHost()?.travelPicture);
  const local=!!((shared||full)&&!photo.google&&photo.license&&url&&
    /^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(url));
  const [rescue,load]=useState<string|undefined>(()=>(photo.cached&&!full||atlas||local)?undefined:'');
  const [ready,show]=useState(false);
  const attempt=useRef<ReturnType<typeof readAtlas>|undefined>(undefined);
  const mounted=useRef(true);
  const installed=useRef<Promise<string>|undefined>(undefined);
  const displayed=useRef(false);
  // Starting the publisher request at 160 ms must leave the same local
  // read alive until either image is usable, the URL changes or we close.
  const reading=rescue===undefined||local&&rescue===''&&!ready;
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false};
  },[]);
  useEffect(()=>{
    if(!atlas||!cover||!url)return;
    // Starting HTTPS changes the source, not the lifetime of the read.
    const read=readAtlas(url,load,()=>failure.current());
    attempt.current=read;
    return ()=>{read.close();attempt.current=undefined};
  },[atlas,cover,url]);
  useEffect(()=>{
    if(!url){fail();return}
    if(atlas||!reading||local&&!cover&&!full)return;
    let live=true;
    // A licensed Commons photo may already be installed at gallery size.
    // Use its exact, verified file before contacting the publisher. Do not
    // promote a thumbnail or wait indefinitely for a missing local store.
    const timer=local?setTimeout(()=>{if(live)load(value=>value??'')},160):undefined;
    const task=full&&local?desktopHost()?.travelPicture?.(url,'local')
      .then(data=>/^data:image\/(?:jpeg|webp);base64,/.test(data)?data:'',()=>''):thumbnail(url);
    if(local)installed.current=task;
    if(task)void task.then(data=>{
      if(!live)return;
      clearTimeout(timer);
      if(!displayed.current)load(current=>current||data||'');
    });
    else load('');
    return ()=>{live=false;installed.current=undefined;clearTimeout(timer)};
  },[url,reading,atlas,local,cover,full]);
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
    if((!cover&&!full)||ready||atlas)return;
    // A stalled gallery layer must return to the last decoded photo or
    // offer Retry. Allow the public transport its full read window.
    const timer=setTimeout(()=>failure.current(),dialogue?45000:shared||full?13500:6000);
    return ()=>clearTimeout(timer);
  },[url,ready,cover,dialogue,atlas,shared,full]);
  if(!url||rescue===undefined)return null;
  // The public Commons CDN may set its own cookies. Never send those back
  // from the reader, even when the user cycles through the whole album.
  const anonymous=/^https:\/\/(?:thumb|upload)\.wikimedia\.org\//.test(url);
  return <img key={(atlas||local)&&rescue?'thumbnail':'original'} loading={full||cover?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer"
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
      displayed.current=true;
      show(true);onReady?.();
    }} onError={()=>{
      if(atlas){
        attempt.current?.broken(rescue);
        return;
      }
      const host=desktopHost();
      if(rescue||photo.google||photo.cached&&!full||!host?.travelPicture){fail();return}
      // A fast network error cannot invalidate a slower local match.
      const pending=installed.current;
      void Promise.resolve(pending).then(async match=>{
        if(match||pending!==installed.current||!mounted.current||displayed.current)return;
        const retry=full?host.travelPicture?.(url,true):thumbnail(url);
        const data=await retry?.catch(()=>'');
        if(mounted.current&&!displayed.current&&pending===installed.current)
          data?load(data):failure.current();
      });
    }}/>;
}
