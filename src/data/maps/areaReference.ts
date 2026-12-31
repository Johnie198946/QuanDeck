import centers,{countryCenters} from './areaCenters';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import type {GoogleNotePoint} from '../noteMap';

// The numbers are public geographic references from the "Coordinates" field
// on each linked page. They are never taken from a nearby venue or its image.
export function areaReference(label:string){
  // The historic area, not the bus terminal or a village entrance.
  if(/^(白川乡|白川郷|白川鄉)$/u.test(label))return {city:'白川乡',subject:'白川乡',country:'日本',
    lat:36.25833,lon:136.90556,source:'https://ja.wikipedia.org/wiki/'+encodeURIComponent('白川郷'),zoom:13};
  const area=destinationArea(label);
  if(!area)return;
  if(Object.prototype.hasOwnProperty.call(countryCenters,area.city)){
    const [id,lat,lon,subject,zoom]=countryCenters[area.city as keyof typeof countryCenters];
    return {...area,lat,lon,source:'https://www.wikidata.org/wiki/'+id,subject,zoom};
  }
  if(!Object.prototype.hasOwnProperty.call(centers,area.city))return;
  const [title,lat,lon]=centers[area.city as keyof typeof centers];
  const zoom=area.country===area.city?(area.city==='新加坡'?10:5):
    /^(?:北海道|冲绳|巴厘岛)$/.test(area.city)?8:11;
  return {...area,lat:Number(lat),lon:Number(lon),source:'https://en.wikipedia.org/wiki/'+title,subject:area.city,zoom};
}
export const areaKind=(kind?:string)=>!!kind&&/^(?:locality|city|country|administrative_area_level_\d|sublocality|neighborhood|political|城市|国家|地区|区域参考)$/iu.test(kind);
export function areaPoint(point:GoogleNotePoint,legacy=false):GoogleNotePoint{
  if(point.personalPin||point.openSource||point.placeId||point.lat!=null||point.lon!=null||
    (!areaKind(point.kind)&&(!legacy||point.kind)))return point;
  const ref=areaReference(point.label);
  if(!ref||point.address&&point.address!==ref.country&&point.address!==point.label)return point;
  return {...point,lat:ref.lat,lon:ref.lon,kind:'区域参考',openSource:ref.source};
}
export function isAreaPoint(point:GoogleNotePoint){
  const ref=point.openSource&&!point.placeId&&!point.personalPin&&areaReference(point.label);
  return !!ref&&ref.source===point.openSource&&ref.lat===point.lat&&ref.lon===point.lon;
}

// Only an explicit geographic area gets a wide framing. A hotel or a pin
// with the same name still opens at street scale.
export function areaZoom(point:GoogleNotePoint){
  if(point.personalPin||point.openSource&&!isAreaPoint(point)||!point.openSource&&!areaKind(point.kind))return;
  const ref=areaReference(point.label);
  return ref?.zoom??(/^(?:country|国家)$/i.test(point.kind||'')?5:11);
}
export function directionPoint<T extends GoogleNotePoint>(point:T){
  if(!isAreaPoint(point))return point;
  // This anchor is for framing. Ask the route provider for the actual
  // named area, not directions to a cartographic centre.
  return {label:point.label,address:point.address};
}
