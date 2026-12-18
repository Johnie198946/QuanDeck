import {routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute,type GoogleNoteLeg} from '../noteMap';
import type {TripDay,TripItem} from '../tripPlan';
import {tripItemMap} from './tripMapData';
import {sameMapPlace} from './replyMapLayers';
import {travelMapsUrl} from '../travelRoute';
import {clockMinutes,pointUrl,journeyMode,type JourneyMode} from '../travelStudio';

function shortWalk(a:GoogleNotePoint,b:GoogleNotePoint){
  if(a.lat==null||a.lon==null||b.lat==null||b.lon==null)return false;
  return Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos(Math.PI*a.lat/180))<.008;
}
function validLabel(p:GoogleNotePoint){
  return !!p.label && !/(?:待定|未定|待确认|候选[AB]|附近住宿|酒店附近|住宿待选|尚未确定|暂不确定|预留窗口)/.test(p.label) && !/^(?:未定|暂无|待定|未指定|无|[—-]|酒店|住宿|旅馆|住处|当地|目的地|起点|终点|餐厅|附近|原地|自理|返程|家|机场|车站|同上)$/.test(p.label.trim());
}
function legsFor(item:TripItem){
  const route=item.map||tripItemMap(item);
  if(route)return {points:routeStops(route),legs:routeLegs(route)};
  const label=item.title.trim();
  if(label.length<=100&&/车站|酒店|旅馆|饭店|温泉|餐厅|公园|景区|市场|神社|駅|站|寺|空港|博物馆|Station|Hotel|Airport/i.test(label))return {points:[{label}],legs:[]};
  return {points:[],legs:[]};
}
// Daily visits are ordered. Only collapse adjacent arrivals/departures at the
// same point, never a later return to a station or the hotel at night.
export function dailyJourney(items:TripItem[]){
  const stops:GoogleNotePoint[]=[],legs:GoogleNoteLeg[]=[],stopByItem=new Map<string,number>();
  const visitIds:string[]=[],modes:(JourneyMode|undefined)[]=[];
  for(const item of items){
    const {points,legs:segment}=legsFor(item);
    for(const [i,p] of points.entries()){
      if(!validLabel(p))continue;
      const previous=stops.at(-1);
      if(previous&&sameMapPlace(previous,p)){
        stopByItem.set(item.id,stops.length-1);
        if(!i&&item.journey?.mode==='visit')visitIds[stops.length-1]=item.id;
        continue;
      }
      const to=stops.length;
      if(previous){
        const leg=segment.find(l=>l.to===i&&l.from===i-1);
        const immediate=i>0&&leg?item.journey?.mode:undefined;
        const mode=leg?.mode??(shortWalk(previous,p)?'walking':'transit');
        modes.push(immediate|| (mode==='walking'?'walk':mode==='driving'?'car':mode==='bicycling'?'bike':leg?.transitMode==='BUS'?'bus':leg?.transitMode==='RAIL'?'train':undefined));
        // A ground route planner is not a flight or ferry timetable.
        if(immediate!=='flight'&&immediate!=='boat'&&(!i||segment.some(l=>l.to===i&&l.from===i-1)))legs.push({...leg,from:to-1,to,mode});
      }
      stopByItem.set(item.id,to);
      visitIds.push(item.id);stops.push({...p});
    }
  }
  const route:GoogleNoteRoute|undefined=stops.length?{showSequence:true,from:stops[0],mode:legs[0]?.mode??'walking',stops,legs}:undefined;
  return {route,stops,visitIds,modes,stopByItem};
}
export function tripMapOverview(days:TripDay[]) {
  const stops:GoogleNotePoint[]=[],legs:GoogleNoteLeg[]=[];
  for(const day of days){
    const route=dailyJourney(day.items).route;
    if(!route)continue;
    const offset=stops.length;
    if(offset+route.stops!.length>256)return;
    stops.push(...route.stops!);
    legs.push(...routeLegs(route).map(l=>({...l,from:l.from+offset,to:l.to+offset})));
  }
  return stops.length?{from:stops[0],mode:'transit' as const,showSequence:true,stops,legs}:undefined;
}
export function legNotice(current:TripItem,previous?:TripItem) {
  const before=previous?.visitTime,after=current.visitTime;
  if(!before||!after)return;
  const n=clockMinutes(after.start)-clockMinutes(before.start)-before.minutes;
  if(n<0)return {text:'与上一项重叠 '+(-n)+' 分钟',risk:true};
  if(previous?.category==='transport'&&current.category==='transport'){
    const min=current.journey?.mode==='car'?15:10;
    return {text:'换乘 '+n+' 分钟'+(n<min?' · 时间偏紧':''),risk:n<min};
  }
  if(n>=120)return {text:'间隔 '+Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分钟':'')+' · 留意回站时间',risk:false};
}
export function transitUrl(mode:JourneyMode,from:string,to:string){
  const q=encodeURIComponent([from,to].filter(Boolean).join(' '));
  return mode==='flight'?'https://www.google.com/travel/flights?q='+q:mode==='boat'?'https://www.google.com/search?q='+q+'+ferry+timetable':'';
}

export function directions(item:TripItem){
  const j=item.journey;
  if(!j)return;
  if(j.mode==='visit')return item.map&&pointUrl(item.map.from);
  if(!j.from||!j.to)return;
  return transitUrl(j.mode,j.from,j.to)||travelMapsUrl(item.map?.from||{label:j.from},item.map?.to||{label:j.to},journeyMode(j.mode));
}
