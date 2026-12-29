import {Fragment} from 'react';
import type {GoogleNotePoint} from '../../data/noteMap';
import {Icon} from './Icon';
import {placeIcon} from '../../data/maps/placeSymbol';
export {placeIcon} from '../../data/maps/placeSymbol';

export function TravelStopLabel({label,stops=[],route=false,size=15,onLocate}:{
  label:string;stops?:readonly GoogleNotePoint[];route?:boolean;size?:number;onLocate?:(point:GoogleNotePoint)=>void;
}) {
  const places=label.split('→').map(part=>part.trim());
  return <>{places.map((name,index)=>{
    const place=stops.length===1 && places.length===1 ? stops[0] : stops.find(stop=>stop.label===name);
    const icon=route && places.length===1 ? 'map' : placeIcon(place?.kind,place?.label||name);
    const content=<><Icon name={icon} size={size}/><span>{name}</span></>;
    return <Fragment key={index}>{index>0 && ' → '}{place && onLocate
      ? <button type="button" className="qsg-locate" title={'在地图上查看'+name} onClick={()=>onLocate(place)}>{content}</button>
      : content}</Fragment>;
  })}</>;
}
