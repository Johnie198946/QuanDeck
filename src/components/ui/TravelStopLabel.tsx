import {Fragment} from 'react';
import type {GoogleNotePoint} from '../../data/noteMap';
import type {TravelKind} from '../../data/travelRoute';
import {Icon, type IconName} from './Icon';

const icons: Record<TravelKind, IconName> = {
  place:'map-pin', restaurant:'fork-knife', hotel:'bed', cafe:'coffee', airport:'airplane', station:'train', attraction:'star',
};

// Older saved places may have only a name. Use an explicit category when available.
function placeIcon(kind:string | undefined, label:string):IconName {
  const category=kind?.toLowerCase();
  if (category==='stay' || category==='lodging') return icons.hotel;
  if (category && category!=='place' && Object.prototype.hasOwnProperty.call(icons,category)) return icons[category as TravelKind];
  if (/咖啡|\bcaf[eé]\b/iu.test(label)) return 'coffee';
  if (/餐厅|餐館|餐馆|餐廳|早午餐|早餐|午餐|晚餐|饭店|\b(?:restaurant|dining|bistro|lunch|dinner)\b/iu.test(label)) return 'fork-knife';
  if (/住宿|入住|住在|宿于|酒店|旅馆|旅館|民宿|\b(?:hotel|resort|hostel|lodging|staying at)\b/iu.test(label)) return 'bed';
  if (/机场|機場|\bairport\b/iu.test(label)) return 'airplane';
  if (/地铁|高铁|列车|火车|动车|铁路|\b(?:train|railway)\b/iu.test(label)) return 'train';
  return icons.place;
}

export function TravelStopLabel({label,stops=[],route=false,size=15,onLocate}:{
  label:string;stops?:readonly GoogleNotePoint[];route?:boolean;size?:number;onLocate?:(point:GoogleNotePoint)=>void;
}) {
  const places=label.split('→').map(part=>part.trim());
  return <>{places.map((name,index)=>{
    const place=stops.length===1 && places.length===1 ? stops[0] : stops.find(stop=>stop.label===name);
    const icon=route && places.length===1 ? 'map' : placeIcon(place?.kind,name);
    const content=<><Icon name={icon} size={size}/><span>{name}</span></>;
    return <Fragment key={index}>{index>0 && ' → '}{place && onLocate
      ? <button type="button" className="qsg-locate" title={'在地图上查看'+name} onClick={()=>onLocate(place)}>{content}</button>
      : content}</Fragment>;
  })}</>;
}
