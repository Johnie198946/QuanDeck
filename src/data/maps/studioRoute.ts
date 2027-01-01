import {routeLegs,routeStops,type GoogleNotePoint,type GoogleNoteRoute,type GoogleNoteLeg} from '../noteMap';
import type {TripDay,TripItem} from '../tripPlan';
import {boardingMargin,isBoardingWait,ticketWaitCredit,platformChange} from '../studioSchedule';
import {dayDrawing,overviewDrawing,type RouteOptions} from './itineraryMap';
import {tripItemMap} from './tripMapData';
import {publicationPosition} from '../../../desktop/app/travel-place-names.mjs';
import {itineraryPoint} from './itineraryReference';
import {usableOpenPoint,usableTripPoint} from './pointSources';
import {sameMapPlace} from './replyMapLayers';
import {travelMapsUrl,routeAddress} from '../travelRoute';
import {currentTransfer,pendingArrival,timeWindow} from '../travelTime';
import {clockMinutes,modeName,pointUrl,journeyMode,type JourneyMode,type StudioPlace} from '../travelStudio';

// Group warnings without disturbing the sequence on a loop or return leg.
export function pendingLocations(stops:GoogleNotePoint[]){
  const unique:{point:GoogleNotePoint;count:number}[]=[];
  for(const point of stops){
    const known=unique.find(x=>sameMapPlace(x.point,point));
    if(known)known.count++;
    else unique.push({point,count:1});
  }
  return unique;
}
// Walks without reliable pins still have a direction and an order. Match
// both endpoints against a real leg, especially on the way back. Never
// synthesize a walking time from the distance to the next available pin.
export function walkSteps(items:TripItem[],path=dailyJourney(items)){
  const missing=(p:GoogleNotePoint)=>!p.placeId&&!usableTripPoint(p);
  const rows:{item:TripItem;from?:GoogleNotePoint;to:GoogleNotePoint;stop:number}[]=[];
  for(const item of items){
    const stop=path.stopByItem.get(item.id),mode=item.journey?.mode;
    if(stop==null||!['walk','visit'].includes(mode||''))continue;
    const to=path.stops[stop];
    if(mode==='visit'){
      if(missing(to))rows.push({item,to,stop});
      continue;
    }
    const from=path.stops[stop-1],leg=legsFor(item);
    if(!from||leg.points.length!==2||!sameMapPlace(from,leg.points[0])||!sameMapPlace(to,leg.points[1]))continue;
    if(missing(from)||missing(to))rows.push({item,from,to,stop});
  }
  const connected=new Set(rows.flatMap(row=>row.from?[row.stop-1,row.stop]:[]));
  return rows.filter(row=>connected.has(row.stop));
}
function shortWalk(a:GoogleNotePoint,b:GoogleNotePoint){
  if(a.lat==null||a.lon==null||b.lat==null||b.lon==null)return false;
  return Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos(Math.PI*a.lat/180))<.008;
}
function validLabel(p:GoogleNotePoint){
  return !!p.label && !/(?:待定|未定|待确认|候选[AB]|附近住宿|酒店附近|住宿待选|尚未确定|暂不确定|预留窗口)/.test(p.label) && !/^(?:未定|暂无|待定|未指定|无|[—-]|酒店|住宿|旅馆|住处|当地|目的地|起点|终点|餐厅|附近|原地|自理|返程|家|机场|车站|同上)$/.test(p.label.trim());
}
// Old scheduled visits carry a copy of the original catalog point, including
// when the card was later removed. Read it without changing the saved plan.
function visitPoint(item:TripItem,point:GoogleNotePoint):GoogleNotePoint{
  const j=item.journey,ref=j?.sources?.[0];
  if(j?.mode!=='visit'||!j.placeKey||j.customTitle||item.reviewAddress||ref?.[0]!=='atlas'||
    item.title!==ref[1]||j.to!==point.label||point.personalPin||point.placeId||point.venueRecord||
    !point.locality||point.address!==point.locality+' '+point.label||point.openSource!==ref[2])return point;
  const position=publicationPosition({name:item.title,region:point.locality,local:point.label},ref[2],point.lon,point.lat);
  if(position===null)return {label:point.label,locality:point.locality,address:point.address,kind:point.kind};
  return position?{...point,lon:position[0],lat:position[1]}:point;
}
function legsFor(item:TripItem):{points:GoogleNotePoint[];legs:GoogleNoteLeg[]}{
  const route=item.map||tripItemMap(item);
  if(route){
    const points=routeStops(route);
    return {points:points.length===1?[visitPoint(item,points[0])]:points,legs:routeLegs(route)};
  }
  const j=item.journey;
  if(j?.mode==='visit'&&j.to)return {points:[{label:j.to}],legs:[]};
  const a=j?.from||item.flight?.from||item.flight?.fromCity;
  const b=j?.to||item.flight?.to||item.flight?.toCity;
  if(a&&b&&j?.mode!=='visit')return {points:[{label:a},{label:b}],legs:[{from:0,to:1,mode:journeyMode(j?.mode??'flight')}]};
  const label=item.title.trim();
  if(label.length<=100&&/车站|酒店|旅馆|饭店|温泉|餐厅|公园|景区|市场|神社|駅|站|寺|空港|博物馆|Station|Hotel|Airport/i.test(label))return {points:[{label}],legs:[]};
  return {points:[],legs:[]};
}
// Daily visits are ordered. Only collapse adjacent arrivals/departures at the
// same point, never a later return to a station or the hotel at night.
export function dailyJourney(items:TripItem[],places?:StudioPlace[]){
  const stops:GoogleNotePoint[]=[],legs:GoogleNoteLeg[]=[],stopByItem=new Map<string,number>();
  const visitIds:string[]=[],activities:TripItem[][]=[],modes:(JourneyMode|undefined)[]=[];
  const movements:GoogleNoteLeg[]=[];
  let interrupted=false;
  for(const item of items){
    const {points,legs:segment}=legsFor(item);
    const visit=item.journey?.mode==='visit'||(!item.journey&&points.length===1);
    if(!points.length){if(item.category==='transport'||item.journey)interrupted=true;continue}
    for(const [i,original] of points.entries()){
      // A favorite can be scheduled before the map lookup finishes. Resolve
      // that exact stop for display without rewriting a plan in the background.
      const link=item.journey;
      const latest=link?.mode==='visit'&&link.placeKey&&points.length===1&&!original.placeId&&!original.openSource&&!original.personalPin?
        places?.find(p=>p.key===link.placeKey&&p.turn===link.turn)?.point:undefined;
      const p=latest&&usableOpenPoint(latest)&&latest.label===original.label&&latest.address===original.address?latest:original;
      if(!validLabel(p)){interrupted=true;continue}
      const previous=stops.at(-1);
      if(!interrupted&&previous&&sameMapPlace(previous,p)&&
        (!previous.locality||!p.locality||previous.locality===p.locality||previous.placeId&&previous.placeId===p.placeId)){
        if(!previous.locality&&p.locality)previous.locality=p.locality;
        if(!previous.placeId&&!previous.openSource&&!previous.personalPin&&previous.lat==null&&usableTripPoint(p))
          Object.assign(previous,p);
        stopByItem.set(item.id,stops.length-1);
        // Keep a single marker. Its default link goes to the first activity,
        // while editing offers every distinct activity at this stop.
        if(!i&&visit){
          const group=activities[stops.length-1];
          if(!group.length)visitIds[stops.length-1]=item.id;
          group.push(item);
        }
        continue;
      }
      const to=stops.length;
      if(previous&&interrupted){
        modes.push(undefined);
      }else if(previous){
        const leg=segment.find(l=>l.to===i&&l.from===i-1);
        const atlas=i>0?item.routeAtlas?.route.legs[i-1]?.mode:undefined;
        const immediate=i>0?(item.journey?.mode??(item.flight||atlas==='flight'?'flight':atlas==='ferry'?'boat':undefined)):undefined;
        // Two consecutive visits do not establish a public transport ride.
        // Keep both locations but leave the connector unassigned.
        const gap=!leg&&item.journey?.mode==='visit'&&!!activities.at(-1)?.length;
        const mode=leg?.mode??(shortWalk(itineraryPoint(previous),itineraryPoint(p))?'walking':'transit');
        modes.push(gap?undefined:immediate|| (mode==='walking'?'walk':mode==='driving'?'car':mode==='bicycling'?'bike':leg?.transitMode==='BUS'?'bus':leg?.transitMode==='RAIL'?'train':undefined));
        if(immediate==='flight'||immediate==='boat'){
          movements.push({from:to-1,to,mode:'transit',crossing:immediate==='boat'?'ferry':'flight'});
        }else if(leg||!i){
          const actual=immediate&&immediate!=='visit'?journeyMode(immediate):mode;
          const rail=immediate==='train',bus=immediate==='bus';
          const matching=!immediate||!leg||leg.mode===actual&&
            (rail?leg.transitMode==='RAIL':bus?leg.transitMode==='BUS':!leg.transitMode);
          movements.push({...matching&&leg,from:to-1,to,mode:actual,
            ...rail&&{transitMode:'RAIL' as const},...bus&&{transitMode:'BUS' as const},...!leg&&{suggested:true as const}});
        }
        // A ground route planner is not a flight or ferry timetable.
        if(!gap&&immediate!=='flight'&&immediate!=='boat'&&(!i||segment.some(l=>l.to===i&&l.from===i-1)))legs.push({...leg,from:to-1,to,mode});
      }
      stopByItem.set(item.id,to);
      interrupted=false;
      visitIds.push(item.id);activities.push(!i&&visit?[item]:[]);stops.push({...p});
    }
  }
  for(const [i,point] of stops.entries())stops[i]=itineraryPoint(point);
  const route:GoogleNoteRoute|undefined=stops.length?{showSequence:true,from:stops[0],mode:legs[0]?.mode??'walking',stops,legs}:undefined;
  return {route,stops,visitIds,activities,modes,stopByItem,movements};
}
// A walking loop is useful even if a shop has no exact pin. Require an
// explicit walk for every edge and a real lookup target for every stop.
// Never convert a short visual gap into a walk or truncate a long route.
export function walkingMap(items:TripItem[],path=dailyJourney(items)){
  const {stops,modes}=path;
  if(stops.length<3||stops.length>5||modes.some(m=>m!=='walk'))return;
  if(stops.some(p=>!usableTripPoint(p)&&!p.placeId&&!routeAddress(p.address)))return;
  const reached=new Set<number>();
  for(const item of items){
    if(item.journey?.mode!=='walk')continue;
    const i=path.stopByItem.get(item.id),points=legsFor(item).points;
    if(i&&points.length===2&&sameMapPlace(points[0],stops[i-1])&&sameMapPlace(points[1],stops[i]))reached.add(i);
  }
  if(reached.size!==stops.length-1)return;
  const url=travelMapsUrl(stops[0],stops.at(-1),'walking',stops.slice(1,-1));
  if(url.length<2048)return url;
}
export function dayMapRoute(items:TripItem[],index=0,options:RouteOptions={},path=dailyJourney(items)){
  return dayDrawing(items,path,index,options);
}
export function tripMapOverview(days:TripDay[],places:StudioPlace[]=[],options:RouteOptions={}){
  return overviewDrawing(days,days.map(day=>dailyJourney(day.items,places)),places,options);
}
// Keep the exact visit, including two trips over the same route on the same day.
// Resolve it anew from the live plan so an edit cannot leave stale times here.
export function travelConnections(days:TripDay[],day:number,selected?:string) {
  const legs=days.flatMap((d,index)=>d.items.flatMap((item,i)=>item.journey&&item.journey.mode!=='visit'?
    [{item,day:index,index:i,before:d.items[i-1],after:d.items[i+1]}]:[]));
  const current=legs.find(l=>l.item.id===selected)??legs.find(l=>l.day===day);
  return {legs,current};
}

export function visitWindow(item:TripItem){
  return timeWindow(item);
}

export function connectionQuestion(days:TripDay[],legId:string,date:string,mode:JourneyMode){
  const {current}=travelConnections(days,0,legId);
  if(!current||current.item.id!==legId)return;
  const item=current.item,j=item.journey!;
  const around=(t:TripItem|undefined)=>t?[visitWindow(t),t.title,t.journey?.from,t.journey?.to].filter(Boolean).join(' '):'';
  // Include nearby pickup or waiting windows, even if an intermediate waiting
  // activity sits between the booked train and the pickup.
  const events=days[current.day].items;
  const previous=events.slice(Math.max(0,current.index-2),current.index).map(around).join('、');
  const next=events.slice(current.index+1,current.index+3).map(around).join('、');
  return ['核对第 '+(current.day+1)+' 天'+(date?' '+date+'（当地时间）':'')+' '+j.from+' 到 '+j.to+' 的'+modeName[mode]+'方案。',
    '当前安排 '+around(item)+'。',previous&&'之前 '+previous+'。',next&&'之后 '+next+'。',
    '请查运营方时刻、换乘与没赶上时的下一班。接送要核实营业时段、是否只配合列车、提前预约期限和最迟联系日期，区分备选与已确认，附适用日期和原页。'].filter(Boolean).join('\n');
}

export function legNotice(current:TripItem,previous?:TripItem) {
  const before=previous?.visitTime,after=current.visitTime;
  if(!before||!after)return;
  if(pendingArrival(previous))return {text:'前一段抵达时间待核，暂无法判断衔接',risk:true};
  const n=clockMinutes(after.start)-clockMinutes(before.start)-before.minutes;
  if(n<0)return {text:'与上一项重叠 '+(-n)+' 分钟',risk:true};
  const min=boardingMargin(previous,current);
  if(ticketWaitCredit(previous,current))return {
    text:'购票及候车共 '+before.minutes+' 分钟'+(n<min?' · 时间偏紧':' · 含上车预留'),risk:n<min,
  };
  if(platformChange(previous)&&current.journey?.mode==='train'){
    return {text:'站内换乘 '+before.minutes+' 分钟 · 上车前 '+n+' 分钟'+(n<min?'，时间偏紧':''),risk:n<min};
  }
  if(isBoardingWait(previous)&&['car','train','boat','bus'].includes(current.journey?.mode||'')){
    const risk=n<min;
    return {text:'含候车 '+(n+before.minutes)+' 分钟'+(risk?' · 时间偏紧':''),risk};
  }
  if(min>0&&(previous.category==='transport'||n<min)){
    const title=previous.journey?.mode==='walk'||previous.journey?.mode==='visit'?'乘车前':'换乘';
    const label=current.journey?.mode==='flight'?'起飞前':current.journey?.mode==='car'?'接车前':title;
    return {text:label+' '+n+' 分钟'+(n<min?' · 时间偏紧':''),risk:n<min};
  }
  if(n>=120)return {text:'间隔 '+Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分钟':'')+' · 留意回站时间',risk:false};
}
export function transitUrl(mode:JourneyMode,from:string,to:string){
  const q=encodeURIComponent([from,to].filter(Boolean).join(' '));
  return mode==='flight'?'https://www.google.com/travel/flights?q='+q:mode==='boat'?'https://www.google.com/search?q='+q+'+ferry+timetable':'';
}

// Transit links with a waypoint may silently skip a change. Open each
// train leg separately using the same station displayed on the itinerary.
export function transferDirections(item:TripItem){
  const via=currentTransfer(item);
  if(!via||!item.journey)return;
  const {from,to}=item.journey,station={label:via.station+'駅'+(via.region?' '+via.region:'')};
  return [
    {label:'到'+via.station,url:travelMapsUrl(item.map?.from||{label:from},station,'transit')},
    {label:via.station+'出发',url:travelMapsUrl(station,item.map?.to||{label:to},'transit')}
  ];
}

// This is a navigation request, not a timetable or a confirmed mode.
// Never bridge a missing stop or overwrite an explicit ride.
export function visitRoute(before:TripItem|undefined,item:TripItem,selected?:GoogleNoteRoute['mode']):GoogleNoteRoute|undefined{
  if(before?.journey?.mode!=='visit'||item.journey?.mode!=='visit'||!before.map||!item.map)return;
  const from=visitPoint(before,before.map.from),to=visitPoint(item,item.map.from);
  if(!validLabel(from)||!validLabel(to)||sameMapPlace(from,to))return;
  const mode=selected??(shortWalk(from,to)?'walking':'transit');
  return {from,to,stops:[from,to],showSequence:true,mode,legs:[{from:0,to:1,mode}]};
}
export function betweenVisits(before:TripItem|undefined,item:TripItem){
  const route=visitRoute(before,item);
  return route?travelMapsUrl(route.from,route.to,route.mode):undefined;
}

export function directions(item:TripItem){
  const j=item.journey;
  if(!j)return;
  if(j.mode==='visit')return item.map&&pointUrl(visitPoint(item,item.map.from));
  if(!j.from||!j.to)return;
  return transitUrl(j.mode,j.from,j.to)||travelMapsUrl(item.map?.from||{label:j.from},item.map?.to||{label:j.to},journeyMode(j.mode));
}
