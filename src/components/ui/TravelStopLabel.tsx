import {Fragment} from 'react';
import type {GoogleNotePoint} from '../../data/noteMap';
import type {TravelKind} from '../../data/travelRoute';
import {Icon, type IconName} from './Icon';

const icons: Record<TravelKind, IconName> = {
  place:'map-pin', restaurant:'fork-knife', hotel:'bed', cafe:'coffee', airport:'airplane', station:'train', attraction:'star',
};

// Older saved places may have only a name. Use an explicit category when available.
export function placeIcon(kind:string | undefined, label:string):IconName {
  const category=kind?.toLowerCase();
  if (category && /^(?:mall|shop|shopping|store|shopping_mall)$/.test(category)) return 'shopping-bag';
  if (category && /^(?:rail|train|subway|railway|train_station|transit_station)$/.test(category)) return 'train';
  if (category && /^(?:sight|landmark|museum|park|tourist_attraction)$/.test(category)) return 'star';
  if (category==='stay' || category==='lodging') return icons.hotel;
  if (category && category!=='place' && Object.prototype.hasOwnProperty.call(icons,category)) return icons[category as TravelKind];
  if (/咖啡|\bcaf[eé]\b/iu.test(label)) return 'coffee';
  if (/餐厅|餐館|餐馆|餐廳|早午餐|早餐|午餐|晚餐|饭店|\b(?:restaurant|dining|bistro|lunch|dinner)\b/iu.test(label)) return 'fork-knife';
  if (/住宿|入住|住在|宿于|酒店|旅馆|旅館|民宿|\b(?:hotel|resort|hostel|lodging|staying at)\b/iu.test(label)) return 'bed';
  if (/机场|機場|\bairport\b/iu.test(label)) return 'airplane';
  if (/商场|商場|商城|购物|購物|百货|百貨|商店街|デパート|\b(?:mall|shopping|department store|outlets?)\b/iu.test(label)) return 'shopping-bag';
  if (/地铁|高铁|列车|火车|动车|铁路|站(?:西口|东口|南口|北口|出口|入口|地图|检票口|[（( ]|$)|駅|\b(?:train|railway|station)\b/iu.test(label)) return 'train';
  if (/景点|景區|景区|公园|公園|神社|博物|美术馆|美術館|展馆|寺院|城堡|古迹|\b(?:museum|garden|park|landmark|temple|attraction)\b/iu.test(label)) return 'star';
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
