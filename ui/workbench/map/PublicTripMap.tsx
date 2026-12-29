import {useEffect,useMemo,useState} from 'react';
import {routeLegs,routeStops,type GoogleNoteRoute} from '../../../src/data/noteMap';
import {publicTripLayers,publicPath,associationRecord,lodgingRecord,venueSource,railSource,railCredit,railLicence,type PublicPath} from '../../../src/data/maps/publicTrip';
import {areaZoom} from '../../../src/data/maps/areaReference';
import {PlaceMap} from './PlaceMap';
import type {BaseSource} from './tripBasemap';
import {amapLayers} from '../../../src/data/tripMapImport';

// Google fallback uses only independently sourced points. AMap imports
// supply a separate, attributed overlay with no directions lookups.
export function PublicTripMap({request,selected,onSelect,cameraMode,cameraRevision,amapPreview}:{request:string;selected:number;onSelect?:(i:number)=>void;cameraMode?:'overview'|'stop';cameraRevision?:number;amapPreview?:boolean}){
  const {pins,missing,paths,usesRail,association,lodging,venues,details,ordered,zooms}=useMemo(()=>{
    const route=JSON.parse(request) as GoogleNoteRoute;
    const layers=amapPreview?amapLayers(route):publicTripLayers(route);
    const venues=[...new Set(route.stops?.flatMap(p=>venueSource(p)||[]))];
    const ordered=routeLegs(route).length>0;
    const stops=routeStops(route);
    const details=layers.pins.map(pin=>stops[pin.visits[0]]??pin);
    const zooms=layers.pins.map(pin=>areaZoom(stops[pin.visits[0]]??route.from));
    return {...layers,details,ordered,zooms,venues,lodging:route.stops?.some(p=>lodgingRecord(p.openSource)),association:route.stops?.some(p=>associationRecord(p.openSource)),usesRail:layers.paths.some(p=>p.railway)||route.stops?.some(p=>p.openSource===railSource)};
  },[request,amapPreview]);
  const [tracks,draw]=useState({paths,lines:paths});
  const lines=tracks.paths===paths?tracks.lines:paths;
  const [base,setBase]=useState<BaseSource>();
  useEffect(()=>{
    let alive=true;
    const queue=paths.length>18?[]:paths.filter(p=>p.schematic&&!p.localOnly);
    async function next(){
      while(alive&&queue.length){
        const entry=await publicPath(queue.shift()!);
        if(alive&&!entry.schematic)draw(prior=>({paths,lines:(prior.paths===paths?prior.lines:paths).map(line=>entry.leg===line.leg?entry:line)}));
      }
    }
    void next();void next();
    return ()=>{alive=false};
  },[paths]);
  const index=pins.findIndex(p=>p.visits.includes(selected));
  if(!pins.length)return <div className="qr-place-prompt" role="status">暂时没有可在地图上标注的地点。</div>;
  const point=pins[Math.max(index,0)];
  const hasPreview=lines.some((v:PublicPath)=>v.schematic);
  return <div className="qd-public-trip" data-base={base} data-night={amapPreview||undefined}>
    <PlaceMap selected={point} stops={pins} stopIndex={index} local={false} frameStops details={details} ordered={ordered} zooms={zooms} cameraMode={cameraMode} cameraRevision={cameraRevision} paths={lines} onBase={setBase} night={amapPreview}
      numbers={pins.map(q=>q.visits.map(k=>k+1))} onSelect={k=>{
        const options=pins[k].visits,position=options.indexOf(selected);
        onSelect?.(options[(position+1)%options.length]);
      }}/>
    <span className="qr-map-source">{amapPreview&&'高德地图 · 坐标近似转换 · '}{hasPreview&&'虚线为顺序示意　'}
      {usesRail&&<><a href={railSource} title={railCredit} target="_blank" rel="noreferrer">国土交通省 N02-25 加工</a>{' '}<a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a> · </>}
      {venues.slice(0,3).map((src,i)=><span key={src}><a href={src} target="_blank" rel="noreferrer">店铺地址{venues.length>1?i+1:''}</a> · </span>)}
      {lodging&&<><a href="https://travel.rakuten.co.jp/" target="_blank" rel="noreferrer">楽天トラベル</a> · </>}
      {association&&<><a href="https://www.japan47go.travel/" target="_blank" rel="noreferrer">JAPAN 47 GO</a> · </>}
      {base==='vector'&&<><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · </>}
      {base==='apple'?<a href="https://www.apple.com/legal/internet-services/maps/" target="_blank" rel="noreferrer">Apple 地图 · 条款</a>:
        base&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>}</span>
    {missing.length>0&&<span className="qd-pending-points">{index===-1?'所选地点待定位':missing.length+' 处待定位'}</span>}
  </div>;
}
