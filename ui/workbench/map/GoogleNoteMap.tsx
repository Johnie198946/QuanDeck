import './place-map.css';
import {useEffect, useRef, useState} from 'react';
import {useOnline} from '../../../src/components/layout/useOnline';
import {desktopHost, type GoogleNoteRoute, type GoogleNotePoint, type PlaceGuide} from '../../../src/integration/desktop';
import {RouteOutline} from './RouteOutline';
import {mapRequest} from './documentMapRoutes';
import type {JourneyQuery, JourneyReply} from '../../../src/data/noteTimetable';

function queries(route:GoogleNoteRoute):JourneyQuery[] {
  if(!route.legs)return route.to?[{from:route.from,to:route.to,mode:route.mode}]:[];
  return route.legs.flatMap(leg=>{
    const from=route.stops?.[leg.from],to=route.stops?.[leg.to];
    return from && to ? [{from,to,mode:leg.mode,departure:leg.departure}] : [];
  });
}

// A quota response applies to the base layer across routes in the current window.
let baseLayerQuotaUntil=0;

type Props={route:GoogleNoteRoute;selected?:number;onSelect?:(index:number,point?:GoogleNotePoint)=>void;publicDirections?:string};

export function GoogleNoteMap({route,selected=0,onSelect,publicDirections}:Props) {
  const request=mapRequest(route);
  const container=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false);
  const [documentVisible,setDocumentVisible]=useState(()=>!document.hidden);
  const online=useOnline();
  useEffect(()=>{
    const node=container.current;
    if(!node || !online)return;
    let park:number | undefined;
    const observer=new IntersectionObserver(([entry])=>{
      if (entry.isIntersecting) {
        window.clearTimeout(park);
        park=undefined;
        setVisible(true);
      } else if (park===undefined) {
        // A short scroll or a visit to place details should reuse the current map.
        park=window.setTimeout(()=>{park=undefined;setVisible(false);},12_000);
      }
    },{rootMargin:'140px'});
    const update=()=>setDocumentVisible(!document.hidden);
    document.addEventListener('visibilitychange',update);
    update();
    observer.observe(node);
    return ()=>{
      observer.disconnect();
      window.clearTimeout(park);
      document.removeEventListener('visibilitychange',update);
      setVisible(false);
    };
  },[online]);
  return <div ref={container} className="qd-note-map-viewport">
    {!online ? <RouteOutline showPhotos={false} route={route} selected={selected} onSelect={onSelect} notice="当前离线，可以查看已保存的地点和路线顺序。"/>
      : visible && documentVisible ? <MapContents key={request} request={request} selected={selected} onSelect={onSelect} publicDirections={publicDirections}/>
      : <div className="qr-place-prompt" role="status">正在打开行程地图…</div>}
  </div>;
}

function MapContents({request,selected,onSelect,publicDirections}:Omit<Props,'route'|'selected'> & {request:string;selected:number}) {
  const frame=useRef<HTMLIFrameElement>(null);
  const [state,setState]=useState<{url?:string;error?:string;routeReady?:boolean;retryable?:boolean;fallback?:'quota'|'authorization'|'unavailable'}>({});
  const [journeyData,setJourneyData]=useState<JourneyReply[]>();
  const [guides,setGuides]=useState<Record<number,PlaceGuide>>({});
  const [attempt,setAttempt]=useState(0);
  const retries=useRef(0);
  const selection=useRef({selected,onSelect});
  selection.current={selected,onSelect};
  useEffect(()=>{
    let active=true;
    const route=JSON.parse(request) as GoogleNoteRoute;
    const host=desktopHost();
    const fail=(text:string,retryable=true)=>{
      if(active)setState({fallback:'unavailable',error:text,retryable});
    };
    if(!host?.googleNoteMapFrame){fail('请在 QuanDeck 客户端查看 Google 地图。',false);return;}
    let origin='',started=false;
    let timer:number|undefined;
    async function sendJourneys() {
      const legs=queries(route),journeys:JourneyReply[]=[];
      let cursor=0;
      async function next(){
        while(active && cursor<legs.length){
          const i=cursor++;
          try {journeys[i]=await host!.noteRouteChoices!(legs[i]);}
          catch(error) {journeys[i]={routes:[],issue:String(error instanceof Error?error.message:'暂时无法获取线路').replace(/^.*?Error: /,'')};}
        }
      }
      await Promise.all(Array.from({length:Math.min(3,legs.length)},next));
      if(active){setJourneyData(journeys);frame.current?.contentWindow?.postMessage({journeys},origin);}
    }
    const stops=route.stops?.length ? route.stops : route.to ? [route.from,route.to] : [route.from];
    const guideQueue:number[]=[],requestedGuides=new Set<number>();
    let loadingGuides=0;
    async function locateStops() {
      if (!host?.notePlaceGuide || loadingGuides>=2)return;
      loadingGuides++;
      try {
        while(active && guideQueue.length){
          const index=guideQueue.shift()!;
          try {
            const guide=await host.notePlaceGuide(stops[index]);
            if(active){
              setGuides(previous=>({...previous,[index]:guide}));
              frame.current?.contentWindow?.postMessage({guideStop:index,lat:guide.lat,lon:guide.lon},origin);
            }
          } catch { /* The original location or the road endpoint remains visible. */ }
        }
      } finally {loadingGuides--;}
    }
    function message(event:MessageEvent) {
      if(!active || !origin || event.source!==frame.current?.contentWindow || event.origin!==origin)return;
      const msg=event.data;
      if(msg?.mapReady===true){
        clearTimeout(timer);
        frame.current?.contentWindow?.postMessage({focusStop:selection.current.selected},origin);
        if(!started && !publicDirections){started=true;void sendJourneys();}
      } else if(Number.isInteger(msg?.needGuide) && msg.needGuide>=0 && msg.needGuide<stops.length){
        if(!requestedGuides.has(msg.needGuide)){requestedGuides.add(msg.needGuide);guideQueue.push(msg.needGuide);void locateStops();}
      } else if(Number.isInteger(msg?.stop) && msg.stop>=0 && msg.stop<(route.stops?.length || (route.to?2:1))){
        const stop=stops[msg.stop];
        const {lat,lon,placeId}=msg.coordinate ?? {};
        const point=stop && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180
          ? {...stop,lat,lon,...(typeof placeId==='string' && /^[\w-]{1,256}$/.test(placeId) && {placeId})} : undefined;
        selection.current.onSelect?.(msg.stop,point);
      } else if(msg?.mapFailed){
        clearTimeout(timer);
        const fallback=msg.mapFailed==='quota'?'quota':msg.mapFailed==='authorization'?'authorization':'unavailable';
        setState(previous=>({...previous,fallback:previous.fallback==='quota'?'quota':fallback,
          retryable:fallback==='unavailable',error:msg.mapIssue==='session'?'本机地图会话已失效。':undefined}));
        if(fallback==='quota')baseLayerQuotaUntil=Date.now()+60_000;
        loadFallbackData();
      } else if(typeof msg?.routeDrawn==='boolean' && publicDirections){
        if(msg.routeDrawn)setState(previous=>({...previous,routeReady:true}));
        else {
          const retryable=msg.routeIssue==='temporary';
          fail(retryable?'路线数据请求暂时失败。':'Google 暂未提供可绘制的路线路径。',retryable);
        }
      } else if(typeof msg?.creditUrl==='string'){
        try {const link=new URL(msg.creditUrl);if(link.protocol==='https:' && !link.username && !link.password)window.open(link.href,'_blank','noopener,noreferrer');}catch{/* Ignore invalid attribution. */}
      }
    }
    function loadFallbackData() {
      if(publicDirections)return;
      if(!started){started=true;void sendJourneys();}
      for(const [index,stop] of stops.entries()) {
        if(!requestedGuides.has(index) && (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lon))) {
          requestedGuides.add(index);guideQueue.push(index);
        }
      }
      void locateStops();void locateStops();
    }
    window.addEventListener('message',message);
    // Let a cancelled mount finish before asking Electron for a single-use session.
    void Promise.resolve().then(async()=>{
      if(!active)return;
      if(baseLayerQuotaUntil>Date.now()) {
        setState({fallback:'quota'});loadFallbackData();return;
      }
      timer=window.setTimeout(()=>fail('Google 地图暂时没有响应。'),35000);
      try {
        const mapRoute=publicDirections?{...route,nativeJourneys:true}:route;
        const url=await host.googleNoteMapFrame!(mapRoute).catch(error=>{
          if(active && String(error?.message).includes('系统未能及时解锁 Google 地图密钥'))return host.googleNoteMapFrame!(mapRoute);
          throw error;
        });
        if(active){origin=new URL(url).origin;setState({url});}
      } catch(error) {
        clearTimeout(timer);
        const detail=String(error instanceof Error?error.message:'');
        const isUnconfigured=detail.includes('配置 Google 地图');
        const keyUnreadable=detail.includes('无法读取已保存的 Google 地图密钥');
        const reason=detail.includes('及时解锁')?'系统未能及时解锁 Google 地图密钥。':
          detail.includes('无法启动本机地图试跑页')?'本机地图端口暂时不可用。':
          isUnconfigured?'请先在地图服务中配置 Google 地图。':
          keyUnreadable?'请在地图服务中检查本机 Google 地图密钥。':'暂时无法连接 Google 底图。';
        fail(reason,!isUnconfigured && !keyUnreadable);
      }
    });
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('message',message);};
  },[request,attempt,publicDirections]);
  useEffect(()=>{
    if(state.url)frame.current?.contentWindow?.postMessage({focusStop:selected},new URL(state.url).origin);
  },[selected,state.url]);
  useEffect(()=>{
    if(!publicDirections || !state.fallback || !state.retryable || retries.current>=2)return;
    const timer=window.setTimeout(()=>{
      retries.current++;
      setState({});
      setAttempt(previous=>previous+1);
    },1500*2**retries.current);
    return ()=>window.clearTimeout(timer);
  },[publicDirections,state.fallback,state.retryable]);
  const retry=()=>{retries.current=0;baseLayerQuotaUntil=0;setState({});setAttempt(n=>n+1);};
  const fallbackReason=state.error ?? (state.fallback==='quota'?'Google 底图今日额度已用完。':
    state.fallback==='authorization'?'Google 未授权显示底图。':'暂时无法连接 Google 底图。');
  if(publicDirections) {
    const showStyledMap=!!state.url && !!state.routeReady && !state.fallback;
    return <div className="qd-route-map-swap">
      {state.fallback && <iframe className="qd-google-note-frame qd-public-route-map" title="Google Maps 备用路线"
        src={publicDirections} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
      {!showStyledMap && !state.fallback && <div className="qr-place-prompt" aria-hidden="true"/>}
      {!showStyledMap && <span className="qd-route-layer-status" role="status">
        {state.fallback?'Google 备用路线':'正在绘制黑色路线…'}
      </span>}
      {state.fallback && (!state.retryable || retries.current>=2) && desktopHost()?.googleNoteMapFrame &&
        <button className="qd-route-retry" type="button" title={fallbackReason} aria-label={fallbackReason+' 重试路线图层'} onClick={retry}>
          重试路线图层
        </button>}
      {state.url && !state.fallback && <iframe ref={frame} className="qd-google-note-frame" title="Google 行程地图"
        aria-hidden={!showStyledMap || undefined} data-loading={!showStyledMap || undefined}
        src={state.url} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
    </div>;
  }
  if(state.fallback || state.url)return <>{state.url && !state.fallback && <iframe ref={frame} className="qd-google-note-frame" title="Google 地图" src={state.url}
    sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
    {state.fallback && <RouteOutline route={JSON.parse(request)} journeys={journeyData} guides={guides} selected={selected} onSelect={onSelect}
      notice={fallbackReason}
      onRetry={desktopHost()?.googleNoteMapFrame?retry:undefined}/>}
    </>;
  return <div className="qr-place-prompt" role="status">正在打开行程地图…</div>;
}
