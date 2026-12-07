import {useEffect,useRef,useState} from 'react';
import {desktopHost,type GoogleNotePoint} from '../../../src/integration/desktop';
import {Icon} from '../../../src/components/ui/Icon';
import './place-visual.css';

type VisualState={key:string;url?:string;kind?:'photo'|'map'};

export function PlaceVisual({place,large=false,resolve=false}:{place:GoogleNotePoint;large?:boolean;resolve?:boolean}) {
  const {label,address,lat,lon,placeId}=place;
  const pointKey=JSON.stringify([label,address,lat,lon,placeId]);
  const [view,setView]=useState<VisualState>();
  const shell=useRef<HTMLSpanElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const current=view?.key===pointKey?view:undefined;
  useEffect(()=>{
    const host=desktopHost();
    if(!host?.googleNoteMapFrame || !(resolve || placeId || (Number.isFinite(lat)&&Number.isFinite(lon))))return;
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
      const makeFrame=()=>host!.googleNoteMapFrame!({from:{label,address,lat,lon,placeId},mode:'walking',visual:true});
      timer=window.setTimeout(()=>{if(id===requestId){clear();requestId++;}},38000);
      void makeFrame().catch(error=>{
        if(active && id===requestId && String(error?.message).includes('及时解锁'))return makeFrame();
        throw error;
      }).then(url=>{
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
  },[label,address,lat,lon,placeId,pointKey,resolve]);
  return <span ref={shell} className={'qr-place-visual'+(large?' qr-place-visual-large':'')}
    data-visual-kind={current?.kind ?? 'icon'}>
    {!current?.kind && <span className="qr-place-visual-placeholder" aria-hidden="true"><Icon name="pin" size={large?38:19}/></span>}
    {current?.url && <iframe ref={frame} title={(current.kind==='photo'?'地点实拍 · ':'地图预览 · ')+label}
      src={current.url} aria-hidden={!current.kind || undefined} data-loading={!current.kind || undefined}
      tabIndex={large && current.kind==='photo'?0:-1} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
    {large && current?.kind==='map' && <small>地图预览</small>}
  </span>;
}
