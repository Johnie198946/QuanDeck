import type {GoogleNotePoint} from '../noteMap';

// Only exact names are aliases. In particular OCAT is not Nankai Namba or
// Osaka Namba station. Never replace a supplied provider ID or a precise fix.
const points=[
  {names:['关西机场第1航站楼','关西机场第一航站楼','关西国际机场第1航站楼','关西国际机场第一航站楼','関西国際空港第1ターミナル','关西机场T1','关西国际机场T1','KIX T1','Kansai International Airport Terminal 1'],
    lat:34.43483,lon:135.24462,kind:'airport',source:'https://arch.hilo-ba.com/buildings/kansai-airport-terminal-1'},
  {names:['近铁难波站西口（OCAT大楼）','近鉄難波駅西口（OCATビル）','大阪城市航空总站','OCAT','难波OCAT','JR难波站（OCAT）','大阪シティエアターミナル','なんば（OCAT）','Osaka City Air Terminal'],
    lat:34.66628,lon:135.495389,kind:'station',source:'https://www.navitime.co.jp/poi?spot=00011-060222795'},
  {names:['大阪蒙特利格拉斯米尔酒店','大阪蒙特利格拉斯米爾酒店','Hotel Monterey Grasmere Osaka','ホテルモントレグラスミア大阪'],
    lat:34.66629,lon:135.49612,kind:'hotel',source:'https://mapcarta.com/32456996'},
];
const nameKey=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const catalog=new Map(points.flatMap(p=>p.names.map(name=>[nameKey(name),p] as const)));
export function routeWaypoint(point:GoogleNotePoint):GoogleNotePoint {
  if(point.placeId || point.lat!==undefined || point.lon!==undefined)return point;
  const known=catalog.get(nameKey(point.label));
  if(!known || point.address && !/Osaka|Japan|大阪|日本/iu.test(point.address))return point;
  return {...point,lat:known.lat,lon:known.lon,kind:point.kind??known.kind};
}
