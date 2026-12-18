import {useEffect,useMemo,useState} from 'react';
import type {GoogleNoteRoute} from '../../../src/data/noteMap';
import {publicTripLayers,publicPath,type PublicPath} from '../../../src/data/maps/publicTrip';
import {PlaceMap} from './PlaceMap';

// Only independently sourced points from the original request. Never overlay
// Places details, recovered provider pins or Google directions on this layer.
export function PublicTripMap({request,selected,onSelect}:{request:string;selected:number;onSelect?:(i:number)=>void}){
  const {pins,missing,paths}=useMemo(()=>publicTripLayers(JSON.parse(request) as GoogleNoteRoute),[request]);
  const [lines,draw]=useState(paths);
  useEffect(()=>{
    let alive=true;
    draw(paths);
    const queue=paths.length>18?[]:[...paths];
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
    <PlaceMap selected={point} stops={pins} stopIndex={index} local={false} frameStops paths={lines}
      numbers={pins.map(q=>q.visits.map(k=>k+1))} onSelect={k=>{
        const options=pins[k].visits,position=options.indexOf(selected);
        onSelect?.(options[(position+1)%options.length]);
      }}/>
    <span className="qr-map-source">{hasPreview&&'虚线为顺序示意　'}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></span>
    {missing.length>0&&<span className="qd-pending-points">{index===-1?'所选地点待定位':missing.length+' 处待定位'}</span>}
  </div>;
}
