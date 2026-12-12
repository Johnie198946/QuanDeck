import type {PlaceSearchResult} from '../../src/data/noteMap';
import catalog from './shanghaiPlaces.json';
import {isAmapHost, type ReadingPlace} from '../../src/data/maps/readingPlace';

export interface PlaceChoice { place: ReadingPlace; photo?:PlaceSearchResult['thumbnail']; detail: string; origin: 'local'|'direct'|'online'|'manual' }
const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase();
const categories: Record<string,string> = {
  road:'道路', library:'图书馆', museum:'博物馆', cafe:'咖啡馆', park:'公园', shop:'商店',
  office:'办公', restaurant:'餐厅', bus:'公交站', bank:'银行', lodging:'住宿', school:'学校',
  theatre:'剧场', art_gallery:'美术馆', hospital:'医院', railway:'车站', cinema:'影院',
  attraction:'景点', pharmacy:'药房', garden:'花园', bar:'酒吧', post:'邮政', bakery:'面包店',
};
const nearby = catalog.rows.map(([rawName,rawLat,rawLon,category,alias]) => {
  const label = String(rawName);
  const kind = /书店|书城/.test(label) ? '书店' : categories[String(category)] || '地点';
  const place: ReadingPlace = {label, lat:Number(rawLat), lon:Number(rawLon), address:'上海市'};
  const detail = `上海市 · ${kind} · ${place.lat!.toFixed(4)}, ${place.lon!.toFixed(4)}`;
  return {choice:{place,detail,origin:'local'} as PlaceChoice, search:normalize([label, alias,kind,'上海市'].join(' '))};
});
export function keyOfPlace(p: ReadingPlace) {
  return p.lat !== undefined && p.lon !== undefined ? `${p.lat.toFixed(5)}:${p.lon.toFixed(5)}` : p.url || normalize(p.label);
}
export function describePlace(p: ReadingPlace) {
  if (p.address && p.address !== p.label) return p.address;
  if (p.lat !== undefined && p.lon !== undefined) return `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  return p.url ? '地图链接' : '手动地址 · 未定位';
}
export function localChoices(query:string, places:ReadingPlace[] = [],includeNearby=true):PlaceChoice[] {
  const search = normalize(query);
  const terms = search.split(/\s+/).filter(Boolean);
  const known = places.map(place=>({
    choice:{place,detail:describePlace(place),origin:'local'} as PlaceChoice,
    search:normalize([place.label,place.address].filter(Boolean).join(' ')),
  }));
  const matches = (includeNearby ? [...known,...nearby] : known).filter(item=>terms.every(term=>item.search.includes(term)));
  if (search) matches.sort((a,b)=>Number(normalize(b.choice.place.label)===search)-Number(normalize(a.choice.place.label)===search)
    || Number(normalize(b.choice.place.label).startsWith(search))-Number(normalize(a.choice.place.label).startsWith(search)));
  return uniqueChoices(matches.map(i=>i.choice)).slice(0,7);
}
export function uniqueChoices(choices:PlaceChoice[]) {
  const seen = new Set<string>();
  return choices.filter(({place})=>{
    const key = keyOfPlace(place);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
const pairPattern = /^([+-]?\d+(?:\.\d+)?)\s*[,，]\s*([+-]?\d+(?:\.\d+)?)$/;
function coordinates(s:string) {
  const match = pairPattern.exec(s.trim());
  if (!match) return;
  const lat=Number(match[1]),lon=Number(match[2]);
  if (Math.abs(lat)<=90 && Math.abs(lon)<=180) return {lat,lon};
}
export function directPlace(text:string):{choice?:PlaceChoice; error?:string} {
  const q=text.trim();
  if (pairPattern.test(q)) {
    const point=coordinates(q);
    if (!point) return {error:'请输入有效纬度（−90 至 90）和经度（−180 至 180）。'};
    return {choice:{place:{label:`${point.lat}, ${point.lon}`,...point},detail:'经纬度 · WGS84',origin:'direct'}};
  }
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(q)) return {};
  let url:URL;
  try { url=new URL(q); } catch { return {error:'无法读取这个地图链接。'}; }
  const host=url.hostname;
  const osm=['www.openstreetmap.org','openstreetmap.org'].includes(host);
  const google=['maps.google.com','www.google.com','google.com'].includes(host) && (url.pathname.startsWith('/maps') || host==='maps.google.com');
  const apple=host==='maps.apple.com';
  const amap=isAmapHost(host), shortGoogle=host==='maps.app.goo.gl';
  if ((!osm&&!google&&!apple&&!amap&&!shortGoogle) || url.protocol!=='https:' || url.username || url.password || url.port)
    return {error:'可粘贴 高德地图、Google 地图、OpenStreetMap 或 Apple 地图的完整 HTTPS 链接。'};
  if (amap || shortGoogle) {
    const place={label:url.searchParams.get('name') || url.searchParams.get('keyword') || (amap ? '高德地图' : 'Google 地图'), url:url.href};
    return {choice:{place, detail:'保留原始地图链接', origin:'direct'}};
  }
  const labelQuery=url.searchParams.get('query')||url.searchParams.get('q')||'';
  const mapHash=url.hash.match(/#map=\d+(?:\.\d+)?\/([+-]?[\d.]+)\/([+-]?[\d.]+)/);
  const marker=url.pathname.match(/!3d([+-]?[\d.]+)!4d([+-]?[\d.]+)/);
  const center=url.pathname.match(/@([+-]?[\d.]+),([+-]?[\d.]+)/);
  const raw=osm ? (url.searchParams.has('mlat') ? [url.searchParams.get('mlat'),url.searchParams.get('mlon')].join(',') : mapHash?.slice(1).join(','))
    : apple ? url.searchParams.get('ll') || url.searchParams.get('coordinate') : marker?.slice(1).join(',') || (pairPattern.test(labelQuery) ? labelQuery : center?.slice(1).join(','));
  const point=raw ? coordinates(raw) : undefined;
  if (raw && !point) return {error:'链接中的经纬度无效。'};
  const name=labelQuery && !pairPattern.test(labelQuery) ? labelQuery : (osm?'OpenStreetMap':apple?'Apple 地图':'Google 地图');
  const place={label:name,url:url.href,...point};
  return {choice:{place,detail:point ? describePlace({...point,label:''}) : '保留原始地图链接',origin:'direct'}};
}
export function manualPlace(query:string):PlaceChoice {
  return {place:{label:query.trim(),address:query.trim()},detail:'手动记录 · 未定位',origin:'manual'};
}

interface PhotonFeature {
  geometry?: {type?:string; coordinates?:number[]};
  properties?: {name?:string;street?:string;housenumber?:string;district?:string;city?:string;state?:string;country?:string;osm_type?:string;osm_id?:number};
}
const searchCache = new Map<string,PlaceChoice[]>();
// The public demo permits low-volume use. Explicit submissions only. No note text is sent.
export async function searchOnline(query:string,signal:AbortSignal):Promise<PlaceChoice[]> {
  const key=normalize(query);
  const prior=searchCache.get(key);
  if (prior) return prior;
  const url=new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q',query.trim());
  url.searchParams.set('limit','7');
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) throw new Error(response.status===429 ? '地点服务繁忙，稍后可重试。' : '暂时无法联网查找。');
  const data=await response.json() as {features?:PhotonFeature[]};
  if (!Array.isArray(data.features)) throw new Error('地点服务返回了无法读取的结果。');
  const found:PlaceChoice[]=[];
  for (const f of data.features) {
    const props=f.properties, coords=f.geometry?.coordinates;
    if (!props || f.geometry?.type!=='Point' || !coords || coords.length<2) continue;
    const [lon,lat]=coords;
    if (!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180) continue;
    const street=[props.housenumber,props.street].filter(Boolean).join(' ');
    const label=props.name||street||props.city;
    if (!label) continue;
    const address=[...new Set([street,props.district,props.city,props.state,props.country].filter(Boolean))].filter(v=>v!==label).join(', ');
    const type=({N:'node',W:'way',R:'relation'} as Record<string,string>)[props.osm_type||''];
    const place={label,address:address||undefined,lat,lon,url:type&&Number.isSafeInteger(props.osm_id) ? `https://www.openstreetmap.org/${type}/${props.osm_id}`:undefined};
    found.push({place,detail:describePlace(place),origin:'online'});
  }
  const unique=uniqueChoices(found);
  if (searchCache.size>=32) searchCache.delete(searchCache.keys().next().value as string);
  searchCache.set(key,unique);
  return unique;
}
