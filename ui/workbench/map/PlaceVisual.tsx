import {useEffect,useRef,useState} from 'react';
import {desktopHost,type GoogleNotePoint} from '../../../src/integration/desktop';
import {PlaceIllustration} from '../studio/PlaceIllustration';
import type {ReadingPlace} from '../../../src/data/maps/readingPlace';
import {atlasCover} from '../../../src/data/maps/placeMedia';
import {currentPlacePhoto} from '../../../src/integration/placeLookup';
import {catalogVisual,areaLandmark,landmarkPhoto,cachedPlacePhoto,type PlacePhoto} from './placeSearchPhotos';
import {ImageLoading} from '../../../src/components/ui/LoadingState';
import {RemoteImage} from './RemoteImage';
import './place-visual.css';

type VisualState={key:string;url?:string;kind?:'photo'|'map'};

function Illustration({place}:{place:GoogleNotePoint&{locationType?:string}}){
  return <PlaceIllustration place={{key:place.label,name:place.label,kind:place.locationType||place.kind||''}}/>;
}

type ThumbProps={place:ReadingPlace;resolve?:boolean;photo?:PlacePhoto;option?:boolean;priority?:boolean;google?:boolean;onFailure?:(url:string)=>void};
export function PlaceThumb({place,resolve=false,photo,option=false,priority=false,google,onFailure}:ThumbProps){
  const [failed,skip]=useState<string[]>([]);
  const [ready,loaded]=useState('');
  const current=!photo&&currentPlacePhoto(desktopHost(),place);
  const view=[photo,catalogVisual(place),landmarkPhoto(place),current&&{...current,caption:place.label},
    cachedPlacePhoto(place),areaLandmark(place)].find((p):p is PlacePhoto=>!!p&&!failed.includes(p.url));
  if(!view&&!option&&(resolve||!!place.placeId||place.lat!=null&&!place.openSource&&!place.personalPin))
    return <FrameVisual place={place} resolve={resolve}/>;
  const atlas=view&&atlasCover(view.url);
  const commons=view?.url.startsWith('https://thumb.wikimedia.org/');
  const provider=atlas?'atlas':google||current&&view?.url===current.url?'google':commons?'commons':undefined;
  function fail(){
    if(!view)return;
    skip(prior=>prior.includes(view.url)?prior:[...prior,view.url]);
    onFailure?.(view.url);
  }
  return <span className="qr-place-visual" data-visual-kind={view?'photo':'illustration'} data-photo-provider={provider}
    title={view?[view.caption,view.credit,view.license].filter(Boolean).join(' · '):place.label+' · 示意图'}>
    <Illustration place={place}/>
    {view&&view.url!==ready&&<ImageLoading corner/>}
    {view&&(atlas?<RemoteImage key={view.url} photo={{url:view.url,credit:view.credit,caption:view.caption,page:view.source}} alt={view.caption} shared cover fail={fail} onReady={()=>loaded(view.url)}/>:
      <img key={view.url} src={view.url} alt={view.caption} crossOrigin={commons?'anonymous':undefined} decoding="async" fetchPriority={priority?'high':'auto'}
        referrerPolicy="no-referrer" onLoad={e=>{e.currentTarget.dataset.ready='true';loaded(view.url)}} onError={fail}/>)}
  </span>;
}

function FrameVisual({place,large=false,resolve=false}:{place:GoogleNotePoint;large?:boolean;resolve?:boolean}) {
  const {label,address,lat,lon,placeId}=place;
  const pointKey=JSON.stringify([label,address,lat,lon,placeId]);
  const [view,setView]=useState<VisualState>();
  const shell=useRef<HTMLSpanElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const current=view?.key===pointKey?view:undefined;
  useEffect(()=>{
    const host=desktopHost();
    if(place.personalPin || !host?.googleNoteMapFrame || !(resolve || placeId || (Number.isFinite(lat)&&Number.isFinite(lon))))return;
    let active=true;
    let origin='';
    let timer:number|undefined;
    let opened=false, visible=false;
    let requestId=0;
    function clear() {if(active)setView({key:pointKey});}
    function receive(event:MessageEvent) {
      if(!active || event.source!==frame.current?.contentWindow || !origin || event.origin!==origin)return;
      const kind=event.data?.visualReady;
      if(kind==='photo' || kind==='map'){
        window.clearTimeout(timer);
        setView(previous=>previous?.key===pointKey?{...previous,kind}:previous);
      } else if(event.data?.visualFailed || event.data?.mapFailed){
        window.clearTimeout(timer);clear();
      } else if(typeof event.data?.creditUrl==='string'){
        try {
          const url=new URL(event.data.creditUrl);
          if(url.protocol==='https:' && !url.username && !url.password)window.open(url.href,'_blank','noopener,noreferrer');
        } catch { /* Ignore invalid credit addresses. */ }
      }
    }
    function open() {
      if(opened || !visible || document.hidden || !navigator.onLine)return;
      opened=true;
      const id=++requestId;
      timer=window.setTimeout(()=>{if(id===requestId){clear();requestId++;}},38000);
      void host!.googleNoteMapFrame!({from:{label,address,lat,lon,placeId},mode:'walking',purpose:'preview'}).then(url=>{
        if(active && id===requestId){origin=new URL(url).origin;setView({key:pointKey,url});}
      }).catch(()=>{if(id===requestId){window.clearTimeout(timer);clear();}});
    }
    function park() {
      if(!opened)return;
      opened=false;
      clear();
      requestId++;
      origin='';
      window.clearTimeout(timer);
    }
    function refresh() {
      if (visible && !document.hidden && navigator.onLine) open();
      else park();
    }
    const observer=new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting;
      refresh();
    },{rootMargin:'100px'});
    if(shell.current)observer.observe(shell.current);
    window.addEventListener('message',receive);
    window.addEventListener('online',refresh);
    window.addEventListener('offline',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      active=false;window.clearTimeout(timer);observer.disconnect();
      window.removeEventListener('message',receive);
      window.removeEventListener('online',refresh);
      window.removeEventListener('offline',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[label,address,lat,lon,placeId,pointKey,resolve,place.personalPin]);
  return <span ref={shell} className={'qr-place-visual'+(large?' qr-place-visual-large':'')}
    data-visual-kind={current?.kind ?? 'illustration'}>
    {!current?.kind && <Illustration place={place}/>}
    {current?.url&&!current.kind&&<ImageLoading corner/>}
    {current?.url && <iframe ref={frame} title={(current.kind==='photo'?'地点实拍 · ':'地图预览 · ')+label}
      src={current.url} aria-hidden={!current.kind || undefined} data-loading={!current.kind || undefined}
      tabIndex={large && current.kind==='photo'?0:-1} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
    {large && current?.kind==='map' && <small>地图预览</small>}
  </span>;
}
