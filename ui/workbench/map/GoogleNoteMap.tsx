import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {LoadingState} from '../../../src/components/ui/LoadingState';
import {itineraryJourney} from '../../../src/data/maps/routeEvidence';
import {areaZoom,directionPoint} from '../../../src/data/maps/areaReference';
import {placeIcon} from '../../../src/components/ui/TravelStopLabel';
import { LoadingDots } from '../../../src/components/ui/LoadingDots';
import './place-map.css';
import {lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useOnline} from '../../../src/components/layout/useOnline';
import {desktopHost, type GoogleNoteRoute, type GoogleNotePoint, type PlaceGuide} from '../../../src/integration/desktop';
import {attachNoteMap,noteMapGeneration,releaseNoteMap,subscribeNoteMapGeneration,type NoteMapView} from './noteMapSession';
import {publicTripLayers,railCredit,usableTripPoint} from '../../../src/data/maps/publicTrip';
import {RouteOutline} from './RouteOutline';
import {watchTripControls} from './tripLabels';
import {ReceiptNote} from '../../../src/components/results/receiptMarkdownSections';
import {hashText} from '../../../src/data/contentHash';
import {mapGeometry,mergeMap,updateTravelSnapshots,validMapPins,type SavedMap} from '../../../src/data/noteTravelSnapshots';
import {travelMapsUrl} from '../../../src/data/travelRoute';
import {mapNodes,nodeLabel,routeLegs,routeStops} from '../../../src/data/noteMap';
import {mapRequest} from '../../../src/data/maps/documentMapRoutes';
import {mapJourney} from '../../../src/integration/mapJourney';
import type {JourneyQuery, JourneyReply} from '../../../src/data/noteTimetable';

// The fallback map has its own drawing engine. Do not initialize it in
// windows which never display a fallback, including the notes landing page.
const PublicTripMap=lazy(()=>import('./PublicTripMap').then(m=>({default:m.PublicTripMap})));

// The card and the sidebar can mount before the other writes the note snapshot.
// Coalesce the short race, then let the note's saved geometry take over.
const shared=new Map<string,{promise:Promise<JourneyReply>;until:number}>();
function shareJourney(get:Parameters<typeof mapJourney>[0],leg:JourneyQuery,noteId?:string,strict=false){
  const lookup=()=>strict?get(leg):mapJourney(get,leg);
  if(!noteId)return lookup();
  const key=JSON.stringify([noteMapGeneration(),noteId,leg,strict]);
  const now=Date.now();
  const existing=shared.get(key);
  if(existing && existing.until>now)return existing.promise;
  const promise=lookup();
  const entry={promise,until:now+40000};
  shared.set(key,entry);
  if(shared.size>48)shared.delete(shared.keys().next().value!);
  promise.then(reply=>{entry.until=reply.routes.length?Date.now()+5000:0;},()=>{entry.until=0;});
  return promise;
}

function queries(route:GoogleNoteRoute):JourneyQuery[] {
  const stops=routeStops(route);
  return routeLegs(route).flatMap(leg=>{
    const from=stops[leg.from],to=stops[leg.to];
    return from && to ? [{from:directionPoint(from),to:directionPoint(to),mode:leg.mode,departure:leg.departure,transitMode:leg.transitMode,googleOnly:leg.googleOnly}] : [];
  });
}

// A quota response applies to the base layer across routes in the current window.
let baseLayerQuotaUntil=0;

type CameraMode='overview'|'stop';
type Props={orderedDay?:boolean;defer?:boolean;cameraMode?:CameraMode;cameraRevision?:number;view?:NoteMapView;route:GoogleNoteRoute;selected?:number;onSelect?:(index:number,point?:GoogleNotePoint)=>void;publicDirections?:string};

export function GoogleNoteMap(props:Props) {
  const note=useContext(ReceiptNote);
  const {route,view,publicDirections}=props;
  const request=mapRequest(route);
  const generation=useSyncExternalStore(subscribeNoteMapGeneration,noteMapGeneration);
  const retentionKey=view && JSON.stringify([view.noteId,view.routeKey,view.inline,request,publicDirections,generation]);
  const noteId=!route.itinerary&&(!view || note?.id===view.noteId) ? note?.id : undefined;
  const key=hashText(request);
  const stored=noteId ? note?.travelSnapshots?.maps?.[key] : undefined;
  // Older builds persisted an empty result even for authorization failures.
  // A few marker coordinates are not a completed directions response.
  const saved=stored && (routeLegs(route).length ? stored.journeys.some(leg=>leg.routes.length>0) :
    Object.keys(stored.pins).length>0 || routeStops(route).every(s=>s.lat!=null && s.lon!=null)) ? stored : undefined;
  return <Viewport key={JSON.stringify([noteId,key,retentionKey,generation])} {...props} saved={saved}
    snapshotOwner={noteId} request={request} retentionKey={retentionKey}/>;
}

function withSavedPins(route:GoogleNoteRoute,saved?:SavedMap) {
  if(!saved)return route;
  const stops=routeStops(route).map((stop,i)=>({...stop,...saved.pins[i]}));
  return {...route,stops};
}

function MapOpening(){
  return <div className="qr-place-prompt" data-map-opening><LoadingState>正在打开行程地图</LoadingState></div>;
}

function Viewport({view,defer,orderedDay,route,selected=0,onSelect,publicDirections,cameraMode,cameraRevision,saved,request,snapshotOwner,retentionKey}:
  Props & {saved?:SavedMap;request:string;snapshotOwner?:string;retentionKey?:string}) {
  // A snapshot supplies the drawing, never the decision to open the base map.
  // Keep the sidebar live and only activate inline maps near the viewport.
  const container=useRef<HTMLDivElement>(null);
  const [inViewport,setInViewport]=useState(false);
  const primary=!!view && !defer;
  const visible=primary || inViewport;
  const [documentVisible,setDocumentVisible]=useState(()=>!document.hidden);
  const local=route.itinerary?.localOnly;
  const online=useOnline()&&!local;
  const privateStops=!!route.itinerary&&routeStops(route).some(s=>s.personalPin);
  const publicOnly=privateStops||!!route.itinerary&&routeStops(route).length>256;
  useEffect(()=>{
    const node=container.current;
    if(!node || !online)return;
    let park:number | undefined;
    // The open note owns its sidebar. Only inline previews wait for scrolling.
    const observer=primary ? undefined : new IntersectionObserver(([entry])=>{
      if (entry.isIntersecting) {
        window.clearTimeout(park);
        park=undefined;
        setInViewport(true);
      } else if (park===undefined) {
        // A short scroll or a visit to place details should reuse the current map.
        park=window.setTimeout(()=>{park=undefined;setInViewport(false);},12_000);
      }
    },{rootMargin:'140px'});
    const update=()=>setDocumentVisible(!document.hidden);
    document.addEventListener('visibilitychange',update);
    update();
    observer?.observe(node);
    return ()=>{
      observer?.disconnect();
      window.clearTimeout(park);
      document.removeEventListener('visibilitychange',update);
      setInViewport(false);
    };
  },[online,primary]);
  return <div ref={container} className="qd-note-map-viewport">
    {!online ? <RouteOutline orderedDay={orderedDay} centerSelected={cameraMode==='stop'} showPhotos={false} route={withSavedPins(route,saved)}
        selected={selected} onSelect={onSelect} journeys={saved?.journeys}
        notice={local?'仅本机 · 已保存的地点和路线':saved?'离线地图':'当前离线，可以查看已保存的地点和路线顺序。'}/>
      : visible && documentVisible && publicOnly ? <Suspense fallback={<MapOpening/>}>
          <PublicTripMap key={request} request={request} orderedDay={orderedDay} selected={selected} onSelect={onSelect} cameraMode={cameraMode} cameraRevision={cameraRevision}/>
        </Suspense>
      : visible && documentVisible && view && retentionKey ? <NoteMapSurface orderedDay={orderedDay} saved={saved} view={view} snapshotOwner={snapshotOwner} key={retentionKey} retentionKey={retentionKey} cameraMode={cameraMode} cameraRevision={cameraRevision} request={request} selected={selected} onSelect={onSelect} publicDirections={publicDirections}/>
      : visible && documentVisible ? <MapContents orderedDay={orderedDay} saved={saved} snapshotOwner={snapshotOwner} cameraMode={cameraMode} cameraRevision={cameraRevision} request={request} selected={selected} onSelect={onSelect} publicDirections={publicDirections}/>
      : <MapOpening/>}
  </div>;
}

type ContentsProps=Omit<Props,'view'|'route'|'selected'> & {request:string;selected:number;snapshotOwner?:string;saved?:SavedMap};

function NoteMapSurface({orderedDay,saved,retentionKey,view,snapshotOwner,request,selected,onSelect,publicDirections,cameraMode,cameraRevision}:ContentsProps & {retentionKey:string;view:NoteMapView}) {
  const slot=useRef<HTMLDivElement>(null);
  const session=useRef<ReturnType<typeof attachNoteMap>>(undefined);
  const selection=useRef(onSelect);
  const [initialView]=useState(()=>({...view,sequence:!publicDirections && !!(JSON.parse(request) as GoogleNoteRoute).showSequence}));
  useLayoutEffect(()=>{
    session.current=attachNoteMap(slot.current!,retentionKey,initialView);
    return ()=>{
      selection.current=undefined;
      releaseNoteMap(retentionKey,session.current!);
      session.current=undefined;
    };
  },[retentionKey,initialView]);
  useLayoutEffect(()=>{
    selection.current=onSelect;
    session.current?.root.render(<MapContents orderedDay={orderedDay} saved={saved} snapshotOwner={snapshotOwner} cameraMode={cameraMode} cameraRevision={cameraRevision} request={request} selected={selected} publicDirections={publicDirections}
      onSelect={(index,point)=>selection.current?.(index,point)}/>);
  },[request,selected,onSelect,publicDirections,cameraMode,cameraRevision,saved,snapshotOwner,orderedDay]);
  return <div className="qd-retained-map" ref={slot}/>;
}

function navigationLink(route:GoogleNoteRoute,selected:number) {
  const stops=routeStops(route);
  const legs=routeLegs(route);
  const leg=legs.find(leg=>leg.from===selected || leg.to===selected) ?? (legs.length===1?legs[0]:undefined);
  if(leg && !leg.crossing && stops[leg.from] && stops[leg.to])return {url:travelMapsUrl(stops[leg.from],stops[leg.to],leg.mode),label:'在 Google 地图查看这段路线'};
  return {url:travelMapsUrl(stops[selected] ?? stops[0]),label:'在 Google 地图查看地点'};
}

function MapContents({orderedDay,saved,snapshotOwner,request,selected,onSelect,publicDirections,cameraMode,cameraRevision}:ContentsProps) {
  // Freeze the initial drawing for this request. Snapshot writes by the live
  // frame must not remount it or issue a second set of provider requests.
  const snapshot=useRef({request,saved});
  if(snapshot.current.request!==request)snapshot.current={request,saved};
  const initial=snapshot.current.saved;
  const nativeDirections=!!publicDirections && !initial?.journeys.some(leg=>leg.routes.length);

  const frame=useRef<HTMLIFrameElement>(null);
  const [state,setState]=useState<{url?:string;ready?:boolean;error?:string;access?:'missing'|'unavailable';routeReady?:boolean;retryable?:boolean;fallback?:'quota'|'authorization'|'unavailable'}>({});
  const [saveFailed,setSaveFailed]=useState(false);
  const [journeyData,setJourneyData]=useState<JourneyReply[] | undefined>(initial?.journeys);
  const [guides,setGuides]=useState<Record<number,PlaceGuide>>({});
  const [attempt,setAttempt]=useState(0);
  const retries=useRef(0);
  const reduceMotion=useReducedEffects();
  const selection=useRef({selected,onSelect,cameraMode,reduceMotion});
  selection.current={selected,onSelect,cameraMode,reduceMotion};
  useEffect(()=>{
    let active=true;
    const route=withSavedPins(JSON.parse(request) as GoogleNoteRoute,initial);
    const host=desktopHost();
    const mapKey=hashText(request);
    let drawing:SavedMap=initial ?? {pins:{},journeys:[]};
    let last=JSON.stringify(drawing);
    function save(pins:SavedMap['pins'],journeys:JourneyReply[]=[]) {
      if(!active || !snapshotOwner || !host?.compareKnowledge)return;
      drawing=mergeMap(drawing,{pins,journeys:mapGeometry(journeys)});
      if(!Object.keys(drawing.pins).length && !drawing.journeys.some(leg=>leg.routes.length))return;
      const serialized=JSON.stringify(drawing);
      if(last===serialized)return;
      last=serialized;
      const captured=drawing;
      void updateTravelSnapshots(snapshotOwner,snapshots=>{
        const maps=snapshots.maps??={};
        maps[mapKey]=mergeMap(maps[mapKey],captured);
      }).catch(()=>{if(active)setSaveFailed(true);});
    }
    const fail=(text:string,retryable=true)=>{
      if(active){save({});setState({fallback:'unavailable',error:text,retryable});}
    };
    if(!host?.googleNoteMapFrame){fail('请在 QuanDeck 客户端查看 Google 地图。',false);return;}
    let origin='',started=false;
    const routeToken=frame.current?.dataset.replaceable && !attempt ? crypto.randomUUID() : undefined;
    function post(data:Record<string,unknown>){
      if(active && origin)frame.current?.contentWindow?.postMessage({...data,routeToken},origin);
    }
    let unwatch:(()=>void)|undefined;
    let ready=false;
    let available:JourneyReply[] | undefined;
    function publish(journeys:JourneyReply[]){
      if(!active)return;
      available=journeys;
      save({},journeys);
      setJourneyData(journeys);
      if(ready)post({journeys});
    }
    let timer:number|undefined;
    async function sendJourneys() {
      const legs=queries(route),sources=routeLegs(route);
      const verified=route.itinerary?publicTripLayers(route).paths:[];
      const journeys=legs.map((_,i):JourneyReply & {pending?:boolean}=>{
        if(route.itinerary){
          const leg=sources[i];
          if(leg.crossing==='flight')return {routes:[]};
          const rail=verified.find(v=>v.leg===i&&v.railway);
          if(rail)return {source:railCredit,routes:[{polyline:{geoJsonLinestring:{coordinates:rail.points}}}]};
          return {routes:[],pending:true};
        }
        const stored=initial?.journeys[i];
        if(stored?.routes.length)return stored;
        const coordinates=sources[i]?.coordinates;
        if(coordinates && coordinates.length>2)return {routes:[{polyline:{geoJsonLinestring:{coordinates}}}]};
        return {routes:[],pending:true};
      });
      const missing=journeys.flatMap((leg,i)=>leg.pending?[i]:[]);
      if(missing.length<legs.length || !missing.length)publish(journeys.slice());
      let cursor=0;
      async function next(){
        while(active && cursor<missing.length){
          const i=missing[cursor++];
          try {
            const reply=await shareJourney(host!.noteRouteChoices!,legs[i],snapshotOwner,!!route.itinerary);
            journeys[i]=route.itinerary?itineraryJourney(reply,sources[i],stops):reply;
          }
          catch(error) {journeys[i]={routes:[],issue:String(error instanceof Error?error.message:'暂时无法获取线路').replace(/^.*?Error: /,'')};}
          publish(journeys.slice());
        }
      }
      await Promise.all(Array.from({length:Math.min(3,missing.length)},next));
    }
    const stops=routeStops(route);
    const guideQueue:number[]=[],requestedGuides=new Set<number>();
    let loadingGuides=0;
    async function locateStops() {
      if (!host?.notePlaceGuide || loadingGuides>=2)return;
      loadingGuides++;
      try {
        while(active && guideQueue.length){
          const index=guideQueue.shift()!;
          try {
            const guide=await host.notePlaceGuide({...stops[index],wikiOnly:true});
            if(active){
              if(guide.lat!==undefined && guide.lon!==undefined)save({[index]:{lat:guide.lat,lon:guide.lon}});
              setGuides(previous=>({...previous,[index]:guide}));
              post({guideStop:index,lat:guide.lat,lon:guide.lon});
            }
          } catch { /* The original location or the road endpoint remains visible. */ }
        }
      } finally {loadingGuides--;}
    }
    function message(event:MessageEvent) {
      if(!active || !origin || event.source!==frame.current?.contentWindow || event.origin!==origin)return;
      const msg=event.data;
      if(msg?.routeToken!==routeToken && !(msg?.mapFailed && !msg.routeToken))return;
      if(msg?.drawing){
        const journeys=msg.drawing.journeys;
        const usable=Array.isArray(journeys) && journeys.length===routeLegs(route).length;
        save(validMapPins(msg.drawing.pins,stops.length),usable?journeys:[]);
      } else if(msg?.mapReady===true){
        clearTimeout(timer);
        ready=true;
        setState(previous=>previous.ready?previous:{...previous,ready:true});
        if(msg.replaceable && route.showSequence && frame.current)frame.current.dataset.replaceable='1';
        if(frame.current&&selection.current.cameraMode&&!unwatch){
          unwatch=watchTripControls(frame.current,(controlBoxes,pendingStops)=>post({controlBoxes,pendingStops}));
        }
        if(available)post({journeys:available});
        post({focusStop:selection.current.selected,camera:selection.current.cameraMode,reduceMotion:selection.current.reduceMotion});
        if(!started && !nativeDirections){started=true;void sendJourneys();}
      } else if(!route.itinerary&&Number.isInteger(msg?.needGuide) && msg.needGuide>=0 && msg.needGuide<stops.length){
        if(!requestedGuides.has(msg.needGuide)){requestedGuides.add(msg.needGuide);guideQueue.push(msg.needGuide);void locateStops();}
      } else if(Number.isInteger(msg?.stop) && msg.stop>=0 && msg.stop<stops.length){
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
          setState(previous=>({...previous,routeReady:false,error:retryable?'路线暂时无法加载。':'Google 暂未提供可绘制的路线路径。',retryable}));
        }
      } else if(typeof msg?.creditUrl==='string' && !frame.current?.closest('[inert]')){
        try {const link=new URL(msg.creditUrl);if(link.protocol==='https:' && !link.username && !link.password)window.open(link.href,'_blank','noopener,noreferrer');}catch{/* Ignore invalid attribution. */}
      }
    }
    function loadFallbackData() {
      if(route.itinerary)return;
      save({});
      if(!started && !nativeDirections){started=true;void sendJourneys();}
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
        const mapRoute=nativeDirections?{...route,nativeJourneys:true}:route;
        const nodes=new Map(mapNodes(route).map((node,i)=>[node.stop,{displayLabel:nodeLabel(route,node),displayNumber:i+1}]));
        const stops=routeStops(mapRoute).map((stop,i)=>({...stop,areaZoom:areaZoom(stop),glyph:placeIcon(stop.kind,stop.label),
          ...route.itinerary&&(nodes.get(i)??{hiddenStop:true})}));
        const display={...mapRoute,stops,...route.itinerary&&{actualRoute:true},...(selection.current.cameraMode&&{atlas:true})};
        if(routeToken && frame.current){
          origin=new URL(frame.current.src).origin;
          frame.current.dataset.routeToken=routeToken;
          setJourneyData(initial?.journeys);setGuides({});setSaveFailed(false);
          post({replaceRoute:display});
          started=true;void sendJourneys();
          return;
        }
        const url=await host.googleNoteMapFrame!(display);
        if(active){
          origin=new URL(url).origin;setState({url});
          // Fetch the paths while Google initializes the base layer.
          if(!started && !nativeDirections){started=true;void sendJourneys();}
        }
      } catch(error) {
        clearTimeout(timer);
        const detail=String(error instanceof Error?error.message:'');
        const isUnconfigured=detail.includes('配置 Google 地图');
        const keyUnreadable=detail.includes('已保存的 Google 地图密钥') || detail.includes('自动加载');
        if(isUnconfigured || detail.includes('加载地图') || detail.includes('及时解锁') || keyUnreadable) {
          if(active){
            setState({fallback:'unavailable',access:isUnconfigured?'missing':'unavailable',
              error:isUnconfigured?'尚未配置 Google 底图。':'本机暂时无法读取已配置的 Google 底图密钥。'});
            loadFallbackData();
          }
          return;
        }
        const reason=detail.includes('无法启动本机地图试跑页')?'本机地图端口暂时不可用。':
          '暂时无法连接 Google 底图。';
        fail(reason);
      }
    });
    return ()=>{active=false;unwatch?.();clearTimeout(timer);window.removeEventListener('message',message);};
  },[request,attempt,publicDirections,snapshotOwner,initial,nativeDirections]);
  useEffect(()=>{
    if(state.url)frame.current?.contentWindow?.postMessage({focusStop:selected,camera:cameraMode,routeToken:frame.current?.dataset.routeToken},new URL(state.url).origin);
  },[selected,state.url,cameraMode,cameraRevision]);
  useEffect(()=>{
    if(state.url&&state.ready)frame.current?.contentWindow?.postMessage({reduceMotion,routeToken:frame.current?.dataset.routeToken},new URL(state.url).origin);
  },[reduceMotion,state.url,state.ready]);
  // A user may unlock their login keychain or change Settings in another window.
  // Recheck silently when returning to a note; only Settings requests permission.
  useEffect(()=>{
    if(!state.access)return;
    const check=()=>setAttempt(n=>n+1);
    window.addEventListener('focus',check);
    return ()=>window.removeEventListener('focus',check);
  },[state.access]);
  useEffect(()=>{
    if(!nativeDirections || !state.retryable || retries.current>=2)return;
    const timer=window.setTimeout(()=>{
      retries.current++;
      setState({});
      setAttempt(previous=>previous+1);
    },1500*2**retries.current);
    return ()=>window.clearTimeout(timer);
  },[nativeDirections,state.retryable,state.fallback]);
  const retry=()=>{retries.current=0;baseLayerQuotaUntil=0;setState({});setAttempt(n=>n+1);};
  const fallbackReason=saveFailed?'地图保存失败。':state.error ?? (state.fallback==='quota'?'Google 底图今日额度已用完。':
    state.fallback==='authorization'?'Google 未授权显示底图。':'暂时无法连接 Google 底图。');
  if(state.fallback) {
    const original=JSON.parse(request) as GoogleNoteRoute;
    if(!publicDirections&&!initial&&!journeyData?.some(j=>j?.routes?.length)&&(original.itinerary||routeStops(original).some(usableTripPoint))&&
      !(original.itinerary&&(state.fallback==='authorization'||state.access==='unavailable')))
      return <Suspense fallback={<MapOpening/>}>
        <PublicTripMap key={request} request={request} orderedDay={orderedDay} selected={selected} onSelect={onSelect} cameraMode={cameraMode} cameraRevision={cameraRevision}/>
      </Suspense>;
    const route=withSavedPins(original,initial);
    return <RouteOutline orderedDay={orderedDay} centerSelected={cameraMode==='stop'} route={route} journeys={journeyData} guides={guides} selected={selected} onSelect={onSelect}
      notice={fallbackReason} external={publicDirections?undefined:navigationLink(route,selected)}
      onRetry={!state.access && desktopHost()?.googleNoteMapFrame?retry:undefined}/>;
  }
  const warning=saveFailed && <span className="qd-route-layer-status" role="status">地图保存失败。</span>;
  if(state.url && nativeDirections)return <div className="qd-route-map-swap">
    {warning}
    {state.routeReady!==true && <span className="qd-route-layer-status" role="status">{state.error || <><LoadingDots/>正在绘制路线…</>}</span>}
    {state.routeReady===false && state.retryable && retries.current>=2 &&
      <button className="qd-route-retry" type="button" onClick={retry}>重试路线图层</button>}
    <iframe ref={frame} data-note-map-frame className="qd-google-note-frame" title="Google 行程地图"
      src={state.url} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>
  </div>;
  if(state.url || initial)return <div className="qd-route-map-swap">
    {warning}
    {state.url && <iframe ref={frame} data-note-map-frame className="qd-google-note-frame" title="Google 地图" src={state.url}
      sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"/>}
    {!initial && !state.ready && <MapOpening/>}
    {initial && !state.ready && <div data-map-opening className="qd-map-restoring">
      <RouteOutline orderedDay={orderedDay} centerSelected={cameraMode==='stop'} route={withSavedPins(JSON.parse(request),initial)}
        selected={selected} onSelect={onSelect} journeys={initial.journeys} showPhotos={false} notice="正在恢复 Google 地图…"/>
    </div>}
  </div>;
  return <MapOpening/>;
}
