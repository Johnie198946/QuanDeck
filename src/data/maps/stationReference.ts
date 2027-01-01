import type {GoogleNotePoint} from '../noteMap';
import {atlasPlaces} from './atlasPlaces';
import {usableOpenPoint} from './publicTrip';

// Orientation only. Public station labels and P625 coordinates from
// Wikidata (CC0), cross-checked with the corresponding station articles.
// They cannot become search results, navigation pins or timetable stops.
const tokyo:[string,number,number,string][]=[
  ['上野站',139.776725,35.713433,'Q801551'],
  ['目黑站',139.716,35.633983,'Q678461'],
  ['原宿站',139.702681,35.670233,'Q800894'],
  ['日暮里站',139.770781,35.727589,'Q801262'],
  ['御徒町站',139.774847,35.707328,'Q801296'],
  ['神田站',139.771264,35.691731,'Q800989'],
  ['有乐町站',139.763647,35.674878,'Q801655'],
  ['中目黑站',139.699186,35.644306,'Q1132605'],
  ['大井町站',139.734656,35.606544,'Q801690'],
  ['锦糸町站',139.814,35.696,'Q801017'],
  ['两国站',139.793956,35.695739,'Q801389'],
  ['饭田桥站',139.745,35.702056,'Q800953'],
  ['押上站',139.812889,35.71075,'Q80545'],
  ['北千住站',139.805103,35.749406,'Q801026'],
  ['二子玉川站',139.626778,35.611582,'Q1042466'],
  ['赤坂见附站',139.737119,35.676822,'Q602384'],
  ['表参道站',139.712521,35.665148,'Q1326733'],
  ['高圆寺站',139.649861,35.705389,'Q801056'],
  ['六本木站',139.731389,35.662778,'Q1326723'],
  ['品川站',139.739167,35.628611,'Q801442'],
  ['东京站',139.766944,35.680833,'Q283196'],
  ['五反田站',139.723472,35.626389,'Q736018'],
  ['新宿站',139.700278,35.690833,'Q801447'],
  ['池袋站',139.711389,35.730278,'Q173919'],
  ['涩谷站',139.701331,35.658514,'Q428811'],
  ['秋叶原站',139.773056,35.698333,'Q800374'],
];
const references=[
  ...atlasPlaces.filter(place=>place.kind==='station'),
  ...tokyo.map(([label,lon,lat,id])=>({label,lon,lat,region:'Tokyo, Japan',source:'https://www.wikidata.org/wiki/'+id})),
];
const directions=['北','东北','东','东南','南','西南','西','西北'];

/** A local orientation cue, never a nearest-stop claim, walking route or new destination. */
export function stationReference(point:GoogleNotePoint,source:string,region:string) {
  const area=region==='日本·京都'?'Kyoto, Japan':region==='日本·大阪'?'Osaka, Japan':region==='日本·东京'?'Tokyo, Japan':undefined;
  if(!area || point.personalPin || point.openSource!==source || !usableOpenPoint(point))return;
  const {lon,lat}=point;
  let match: {distance:number;text:string;name:string;url:string}|undefined;
  for(const ref of references){
    if(ref.region!==area || ref.source===source)continue;
    const x=(lon-ref.lon)*Math.cos((lat+ref.lat)*Math.PI/360);
    const y=lat-ref.lat;
    const distance=111195*Math.hypot(x,y);
    if(distance>10000 || (match&&match.distance<=distance))continue;
    const name=ref.label.endsWith('站')?ref.label:ref.label+'站';
    const direction=distance<250?'':directions[(Math.round(Math.atan2(x,y)*4/Math.PI)+8)%8]+'侧';
    const range=distance>=1000?(distance/1000).toFixed(1)+' 公里':Math.round(distance/50)*50+' 米';
    const text=distance<100?name+'附近':name+direction+'，直线约 '+range;
    match={distance,text,name,url:ref.source};
  }
  return match;
}
