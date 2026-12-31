import links from '../../../desktop/app/travel-place-links.json';
import type {GoogleNotePoint} from '../noteMap';
import {areaKind} from './areaReference';

type Reference={lon:number;lat:number;openSource:string};
const exact=new Map<string,Reference|null>();
const key=(area:string,label:string)=>area.normalize('NFKC').trim()+'\n'+label.normalize('NFKC').trim();
function register(areas:string[],names:string[],ref:Reference|null){
  for(const area of areas)for(const label of names){
    const id=key(area,label);
    if(!area||!label)continue;
    // An unresolved homonym also prevents a match. Never pick the first hit.
    if(!exact.has(id))exact.set(id,ref);
    else if(exact.get(id)?.openSource!==ref?.openSource)exact.set(id,null);
  }
}

// The reviewed registry has independent Wikidata points. Photo and OSM
// bindings describe related objects too, so neither is a coordinate source.
for(const row of links.places){
  const [lon,lat]=row.point??[];
  const region=row.region.split('·');
  const point=row.point?.length===2&&Number.isFinite(lat)&&Number.isFinite(lon)&&
    Math.abs(lon)<=180&&Math.abs(lat)<=85&&/^Q[1-9]\d+$/.test(row.q)&&row.rev>0?
    {lon,lat,openSource:'https://www.wikidata.org/wiki/'+row.q}:null;
  if(region.length>1)register([row.region,region.at(-1)!],[row.name,...row.labels],point);
}

// Coordinates and alternate names checked against the named subjects in
// Japanese Wikipedia, 2026-12-31. Terminals are distinct from the areas
// they serve. A viewpoint, entrance or station exit needs its own reference.
function subject(areas:string[],title:string,lon:number,lat:number,...aliases:string[]){
  register(areas,[title,...aliases],{lon,lat,openSource:'https://ja.wikipedia.org/wiki/'+encodeURIComponent(title)});
}
subject(['富山','高冈','高岡','富山县','富山県','高冈市','高岡市'],'雨晴海岸',137.018722,36.827972);
subject(['京都','京都市'],'産寧坂',135.7809306,34.996472,'三年坂','产宁坂');
subject(['白川乡','白川郷','白川村'],'白川郷バスターミナル',136.9068806,36.2620583,'白川乡巴士总站','白川鄉巴士總站');
subject(['高山','高山市','飞驒高山','飛騨高山'],'高山駅',137.2513778,36.1411861,'高山站');
subject(['大阪','田尻町'],'関西空港駅',135.2434917,34.4359111,'关西机场站','關西機場站');

// © OpenStreetMap contributors (ODbL), 2027-01-01. Station node v9 and
// viewpoint v8. Neither the adjacent railway station nor the village is an alias.
register(['高山','高山市','飞驒高山','飛騨高山'],
  ['高山濃飛バスセンター','高山濃飛バスターミナル','高山浓飞巴士中心','高山濃飛巴士中心','高山浓飞巴士总站','高山濃飛巴士總站'],
  {lon:137.2514759,lat:36.1420561,openSource:'https://www.openstreetmap.org/node/4485247589'});
register(['白川乡','白川郷','白川村','荻町'],['荻町城跡展望台','荻町城迹展望台','荻町城址展望台'],
  {lon:136.9079634,lat:36.2629545,openSource:'https://www.openstreetmap.org/node/2325707789'});

// Only a presentation copy is enriched. Keep original authoring, private
// locations, explicit addresses and independently resolved selections intact.
export function itineraryPoint(point:GoogleNotePoint):GoogleNotePoint{
  if(!point.locality||!point.label||point.personalPin||point.placeId||point.openSource||point.address||
    point.lon!=null||point.lat!=null||point.venueRecord||areaKind(point.kind)||
    /酒店|旅馆|民宿|住宿|商店|分店|餐厅|hotel|lodging|restaurant|store/i.test(point.kind||''))return point;
  const reference=exact.get(key(point.locality,point.label));
  return reference?{...point,...reference}:point;
}
