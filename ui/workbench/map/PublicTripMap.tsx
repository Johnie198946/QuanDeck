import {useEffect,useMemo,useState} from 'react';
import type {GoogleNoteRoute} from '../../../src/data/noteMap';
import {publicTripLayers,publicPath,associationRecord,lodgingRecord,venueSource,railSource,railCredit,railLicence,type PublicPath} from '../../../src/data/maps/publicTrip';
import {areaZoom} from '../../../src/data/maps/areaReference';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {PlaceMap} from './PlaceMap';
import {amapLayers} from '../../../src/data/tripMapImport';

// Google fallback uses only independently sourced points. AMap imports
// supply a separate, attributed overlay with no directions lookups.
export function PublicTripMap({request,selected,onSelect,cameraMode,cameraRevision,amapPreview}:{request:string;selected:number;onSelect?:(i:number)=>void;cameraMode?:'overview'|'stop';cameraRevision?:number;amapPreview?:boolean}){
  const {pins,missing,paths,usesRail,association,lodging,venues,glyphs,zooms}=useMemo(()=>{
    const route=JSON.parse(request) as GoogleNoteRoute;
    const layers=amapPreview?amapLayers(route):publicTripLayers(route);
    const venues=[...new Set(route.stops?.flatMap(p=>venueSource(p)||[]))];
    const glyphs=route.legs?.length?undefined:layers.pins.map(pin=>{
      const stop=route.stops?.[pin.visits[0]];
      return placeIcon(stop?.kind,stop?.label||pin.label);
    });
    const zooms=layers.pins.map(pin=>areaZoom(route.stops?.[pin.visits[0]]??route.from));
    return {...layers,glyphs,zooms,venues,lodging:route.stops?.some(p=>lodgingRecord(p.openSource)),association:route.stops?.some(p=>associationRecord(p.openSource)),usesRail:layers.paths.some(p=>p.railway)||route.stops?.some(p=>p.openSource===railSource)};
  },[request,amapPreview]);
  const [lines,draw]=useState(paths);
  const [vector,usesVector]=useState(false);
  useEffect(()=>{
    let alive=true;
    draw(paths);
    const queue=paths.length>18?[]:paths.filter(p=>p.schematic&&!p.localOnly);
    async function next(){
      while(alive&&queue.length){
        const entry=await publicPath(queue.shift()!);
        if(alive&&!entry.schematic)draw(prior=>prior.map(line=>entry.leg===line.leg?entry:line));
      }
    }
    void next();void next();
    return ()=>{alive=false};
  },[paths]);
  const index=pins.findIndex(p=>p.visits.includes(selected));
  if(!pins.length)return null;
  const point=pins[Math.max(index,0)];
  const hasPreview=lines.some((v:PublicPath)=>v.schematic);
  return <div className="qd-public-trip">
    <PlaceMap selected={point} stops={pins} stopIndex={index} local={false} frameStops glyphs={glyphs} zooms={zooms} cameraMode={cameraMode} cameraRevision={cameraRevision} paths={lines} onVector={usesVector}
      numbers={pins.map(q=>q.visits.map(k=>k+1))} onSelect={k=>{
        const options=pins[k].visits,position=options.indexOf(selected);
        onSelect?.(options[(position+1)%options.length]);
      }}/>
    <span className="qr-map-source">{amapPreview&&'高德地图 · 坐标近似转换 · '}{hasPreview&&'虚线为顺序示意　'}
      {usesRail&&<><a href={railSource} title={railCredit} target="_blank" rel="noreferrer">国土交通省 N02-25 加工</a>{' '}<a href={railLicence} target="_blank" rel="noreferrer">CC BY 4.0</a> · </>}
      {venues.slice(0,3).map((src,i)=><span key={src}><a href={src} target="_blank" rel="noreferrer">店铺地址{venues.length>1?i+1:''}</a> · </span>)}
      {lodging&&<><a href="https://travel.rakuten.co.jp/" target="_blank" rel="noreferrer">楽天トラベル</a> · </>}
      {association&&<><a href="https://www.japan47go.travel/" target="_blank" rel="noreferrer">JAPAN 47 GO</a> · </>}
      {vector&&<><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · </>}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></span>
    {missing.length>0&&<span className="qd-pending-points">{index===-1?'所选地点待定位':missing.length+' 处待定位'}</span>}
  </div>;
}
