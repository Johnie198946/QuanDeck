import {useEffect,useMemo,useState} from 'react';
import {routeLegs,routeStops,mapNodes,type GoogleNoteRoute} from '../../../src/data/noteMap';
import {publicTripLayers,publicPath,associationRecord,lodgingRecord,venueSource,railSource,railCredit,railLicence,type PublicPath} from '../../../src/data/maps/publicTrip';
import {airportSource,flightPins} from '../../../src/data/maps/airportReference';
import {areaZoom} from '../../../src/data/maps/areaReference';
import {PlaceMap} from './PlaceMap';
import {RouteOutline} from './RouteOutline';
import {desktopHost} from '../../../src/integration/desktop';
import {cachedRail,resolveRail,stationPairs} from '../../../src/data/maps/itineraryRail';
import type {BaseSource} from './tripBasemap';
import {amapLayers} from '../../../src/data/tripMapImport';

// Google fallback uses only independently sourced points. AMap imports
// supply a separate, attributed overlay with no directions lookups.
export function PublicTripMap({request,selected,onSelect,cameraMode,cameraRevision,amapPreview,orderedDay}:{orderedDay?:boolean;request:string;selected:number;onSelect?:(i:number)=>void;cameraMode?:'overview'|'stop';cameraRevision?:number;amapPreview?:boolean}){
  const original=useMemo(()=>{
    const data=JSON.parse(request) as GoogleNoteRoute;
    return amapPreview?data:cachedRail(data);
  },[request,amapPreview]);
  const [retry,again]=useState(0);
  const [located,locate]=useState<{original:GoogleNoteRoute;retry:number;route:GoogleNoteRoute}>();
  const lookup=amapPreview?undefined:desktopHost()?.itineraryRail;
  const pairs=useMemo(()=>lookup?stationPairs(original):[],[original,lookup]);
  const resolved=located?.original===original&&located.retry===retry?located.route:undefined;
  const checking=!!pairs.length&&!resolved;
  useEffect(()=>{
    if(!lookup||!pairs.length)return;
    let alive=true;
    void resolveRail(original,lookup,()=>alive).catch(()=>original).then(route=>{
      if(alive)locate({original,retry,route});
    });
    return ()=>{alive=false};
  },[lookup,original,pairs,retry]);
  const route=resolved??original;
  const {pins,missing,paths,requests,labels,numbers,usesRail,usesAirports,association,lodging,venues,details,ordered,zooms,overview}=useMemo(()=>{
    const layers=amapPreview?{...amapLayers(route),requests:[]}:publicTripLayers(route);
    const visible=new Map(mapNodes(route).map((node,i)=>[node.stop,i+1]));
    const numbers=layers.pins.map(pin=>pin.visits.map(k=>visible.get(k)??k+1));
    const paths=layers.paths.filter(p=>!p.schematic||p.mode==='flight');
    const venues=[...new Set(route.stops?.flatMap(p=>venueSource(p)||[]))];
    const legs=routeLegs(route);
    const ordered=legs.length>0;
    // A long flight can compress an entire region into a few pixels. Frame
    // the remaining stops on demand, without dropping or changing any leg.
    const surface=new Set(legs.flatMap(leg=>leg.crossing==='flight'?[]:[leg.from,leg.to]));
    const airOnly=new Set(legs.flatMap(leg=>leg.crossing==='flight'?[leg.from,leg.to]:[]).filter(i=>!surface.has(i)));
    const ground=layers.pins.flatMap((pin,i)=>pin.visits.some(v=>!airOnly.has(v))?[i]:[]);
    const overview=route.itinerary?.view==='overview'?{ground:ground.length>1&&ground.length<layers.pins.length?ground:[]}:undefined;
    const stops=routeStops(route);
    const details=layers.pins.map(pin=>stops[pin.visits[0]]??pin);
    const zooms=layers.pins.map(pin=>areaZoom(stops[pin.visits[0]]??route.from));
    const labels=routeLegs(route).map(l=>stops[l.from]?.label+' → '+stops[l.to]?.label);
    const requests=checking?layers.requests.filter(q=>!pairs.some(p=>p.index===q.leg)):layers.requests;
    return {...layers,paths,requests,labels,numbers,details,ordered,zooms,venues,overview,lodging:route.stops?.some(p=>lodgingRecord(p.openSource)),association:route.stops?.some(p=>associationRecord(p.openSource)),usesAirports:!amapPreview&&flightPins(route).size>0,usesRail:layers.paths.some(p=>p.railway)||route.stops?.some(p=>p.openSource===railSource)};
  },[route,amapPreview,checking,pairs,retry]);
  // Resolving a rail station can update the map while a road or bus lookup
  // is in flight. Keep each answer (including an empty one) for this attempt.
  const attempts=useMemo(()=>new Map<string,ReturnType<typeof publicPath>>(),[original,retry]);
  const [tracks,draw]=useState({paths,lines:paths,waiting:requests.length});
  const lines=tracks.paths===paths?tracks.lines:paths;
  const waiting=tracks.paths===paths?tracks.waiting:requests.length;
  const [base,setBase]=useState<BaseSource>();
  useEffect(()=>{
    let alive=true,cursor=0;
    async function next(){
      while(alive&&cursor<requests.length){
        const query=requests[cursor++];
        const key=JSON.stringify(query);
        if(!attempts.has(key))attempts.set(key,publicPath(query));
        const entry=await attempts.get(key);
        if(alive)draw(previous=>{
          const current=previous.paths===paths?previous:{paths,lines:paths,waiting:requests.length};
          return {paths,lines:entry?[...current.lines.filter(p=>p.leg!==entry.leg),entry]:current.lines,waiting:current.waiting-1};
        });
      }
    }
    void next();void next();
    return ()=>{alive=false};
  },[paths,requests,attempts]);
  const index=pins.findIndex(p=>p.visits.includes(selected));
  if(!pins.length&&route.itinerary)return <RouteOutline route={route} selected={selected} onSelect={onSelect}
    orderedDay={orderedDay??route.itinerary.view==='day'} centerSelected={cameraMode==='stop'} showPhotos={false}
    notice={checking?'正在核对铁路站点与轨迹':routeStops(route).some(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))?
      '显示已知地点，缺少轨迹的区间留空。':'地点尚未定位，暂时只显示停靠顺序。'}
    onRetry={pairs.length&&!checking?()=>again(n=>n+1):undefined}/>;
  if(!pins.length)return <div className="qr-place-prompt" role="status">暂时没有可在地图上标注的地点。</div>;
  const point=pins[Math.max(index,0)];
  const ready=new Set(lines.filter(p=>!p.partial).map(p=>p.leg));
  const incomplete=new Set(lines.filter(p=>p.partial).map(p=>p.leg));
  const gaps=labels.flatMap((name,i)=>ready.has(i)?[]:[name+(incomplete.has(i)?' · 部分轨迹待核':'')]);
  const busy=!!waiting||checking;
  const osm=lines.some(p=>p.relation||!p.localOnly&&!p.railway&&!p.schematic);
  const flight=lines.some((v:PublicPath)=>v.mode==='flight');
  return <div className="qd-public-trip" data-base={base} data-drawn={lines.length} data-unavailable={busy?undefined:gaps.length} data-night={amapPreview||undefined}>
    <PlaceMap overview={overview} selected={point} stops={pins} stopIndex={index} local={false} frameStops details={details} ordered={ordered} zooms={zooms} cameraMode={cameraMode} cameraRevision={cameraRevision} paths={lines} onBase={setBase} night={amapPreview}
      numbers={numbers} onSelect={k=>{
        const options=pins[k].visits,position=options.indexOf(selected);
        onSelect?.(options[(position+1)%options.length]);
      }}/>
    <div className={route.itinerary?"qtrip-map-key":undefined}>
    <span className="qr-map-source">{amapPreview&&'高德地图 · 坐标近似转换 · '}{flight&&'虚线为航班示意 · '}
      {!!gaps.length&&(busy||!route.itinerary)&&<span role="status" title={gaps.join('、')}>{busy?'查询路线中':'缺少 '+gaps.length+' 段轨迹'} · </span>}
      {route.stops?.some(p=>p.openSource?.startsWith('https://www.wikidata.org/wiki/'))&&<><a href="https://www.wikidata.org/" target="_blank" rel="noreferrer">Wikidata</a> · </>}
      {route.stops?.some(p=>p.openSource?.includes('.wikipedia.org/wiki/'))&&<><a href="https://www.wikipedia.org/" target="_blank" rel="noreferrer">Wikipedia</a> · </>}
      {usesAirports&&<><a href={airportSource} target="_blank" rel="noreferrer">OurAirports</a> · </>}
      {usesRail&&<><a href={railSource} title={railCredit} target="_blank" rel="noreferrer">国土交通省 N02-25 加工</a>{' '}<a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a> · </>}
      {venues.slice(0,3).map((src,i)=><span key={src}><a href={src} target="_blank" rel="noreferrer">店铺地址{venues.length>1?i+1:''}</a> · </span>)}
      {lodging&&<><a href="https://travel.rakuten.co.jp/" target="_blank" rel="noreferrer">楽天トラベル</a> · </>}
      {association&&<><a href="https://www.japan47go.travel/" target="_blank" rel="noreferrer">JAPAN 47 GO</a> · </>}
      {base==='vector'&&<><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · </>}
      {base==='apple'&&<><a href="https://www.apple.com/legal/internet-services/maps/" target="_blank" rel="noreferrer">Apple 地图 · 条款</a>{osm&&' · '}</>}
      {(osm||base&&base!=='apple')&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>}</span>
    {!!route.itinerary&&!!gaps.length&&!busy&&<details className="qtrip-map-gaps">
      <summary>{incomplete.size===gaps.length?'部分轨迹待核（'+gaps.length+' 段）':gaps.length+(incomplete.size?' 段轨迹待核':' 段暂无轨迹')}</summary>
      <ul>{gaps.map((name,i)=><li key={i}>{name}</li>)}</ul>
      {!!(requests.length||pairs.length)&&<button type="button" onClick={()=>again(n=>n+1)}>重新查询</button>}
    </details>}
    </div>
    {missing.length>0&&<span className="qd-pending-points">{index===-1?'所选地点待定位':missing.length+' 处待定位'}</span>}
  </div>;
}
