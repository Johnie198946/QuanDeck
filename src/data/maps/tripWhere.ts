import type {ReadingPlace,ReadingStop} from './readingPlace';
import {hasSecret} from '../chat/privacy';

/** A destination is a preference. It does not create a visit, booking or day. */
export const stopRoles={stay:'停留',visit:'游览',depart:'出发',transit:'中转',return:'返回'} as const;
export type StopRole=keyof typeof stopRoles;
export type DestinationStop=ReadingStop&{role?:StopRole};
export type TripWherePlan={stops:DestinationStop[];roadTrip:boolean};
export function stopRole(stop?:DestinationStop):StopRole{
  return stop?.role&&Object.prototype.hasOwnProperty.call(stopRoles,stop.role)?stop.role:stop?.kind==='via'?'transit':'stay';
}
export const undecided='一起找目的地';
export function destinationNames(stops:readonly ReadingStop[]){
  return stops.map(p=>p.label.trim()).join(' → ');
}

// Only selected fields can leave the picker. Thumbnails, URLs, attributions
// and the query text belong to the transient Places session.
export function destinationStop(place:ReadingPlace,previous?:DestinationStop):DestinationStop{
  const role=stopRole(previous);
  const label=place.label.trim();
  const address=place.address?.trim();
  const placeId=place.placeId;
  const {lat,lon}=place;
  const camera=place.url&&(/\/@[-\d.]+,|#map=/.test(place.url)&&!/!3d|[?&]mlat=/.test(place.url));
  const position=!camera&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat!)<=90&&Math.abs(lon!)<=180;
  return {label,...address&&address!==label&&address.length<=320&&!hasSecret(address)&&!/[<>\n\r]|https?:/i.test(address)&&{address},
    ...placeId&&/^[\w-]{1,256}$/.test(placeId)&&{placeId},...position&&{lat,lon},
    ...position&&place.personalPin&&{personalPin:true},
    ...position&&place.openSource&&/^https:\/\/(?:en|ja|zh)\.wikipedia\.org\/wiki\/[^?#\s]+$/.test(place.openSource)&&{openSource:place.openSource},
    kind:role==='stay'?'stay':'via',role,
    ...role==='stay'&&previous?.days!=null&&{days:previous.days}};
}

export function checkWhere(input:TripWherePlan,days?:number):TripWherePlan{
  if(!Array.isArray(input.stops)||!input.stops.length)throw Error('请添加目的地，或选择还没想好。');
  let total=0;
  const stops=input.stops.map(stop=>{
    if(typeof stop?.label!=='string'||!stop.label.trim()||hasSecret(stop.label)||(!stop.placeId&&stop.lat==null&&/^(?:Google 地图|高德地图|Apple 地图|OpenStreetMap)$/.test(stop.label))||/[\r\n]|https?:/i.test(stop.label))
      throw Error('请只填写地点名，地图链接请先选中具体地点。');
    const place=destinationStop(stop,stop);
    if(place.days!=null){
      if(!Number.isInteger(place.days)||place.days<1||place.days>60)throw Error('每站停留天数为 1 至 60 天，也可以留空。');
      total+=place.days;
    }
    return place;
  });
  if(total>(days??60))throw Error('各站共停留 '+total+' 天，超过行程的 '+(days??60)+' 天。请调整停留天数或出行日期。');
  return {stops,roadTrip:input.roadTrip===true};
}
export function whereSummary(where?:TripWherePlan){
  if(!where?.stops?.length)return '';
  const details=where.stops.map(p=>[p.label,p.address&&p.address!==p.label?'（'+p.address+'）':'',
    stopRole(p)!=='stay'?' '+stopRoles[stopRole(p)]:p.days?' 停留 '+p.days+' 天':''].join('')).join(' → ');
  return (where.roadTrip?'自驾路线':'目的地顺序')+' '+details;
}
