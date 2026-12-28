import type {AtlasRow} from '../../src/data/tripAtlas';
import {areaReference,areaKind,isAreaPoint} from '../../src/data/maps/areaReference';
import {areaCover,catalogPhoto} from '../../src/data/maps/placeMedia';
import {destinationArea} from '../../desktop/app/travel-query.mjs';
import photoAtlas from './map/landmarks/catalog.json';
import type {PlaceSearchResult} from '../../src/data/noteMap';
import {isAmapHost, type ReadingPlace} from '../../src/data/maps/readingPlace';

export interface PlaceChoice { row?:AtlasRow; place: ReadingPlace; photo?:PlaceSearchResult['thumbnail']&{license?:string;licenseUrl?:string}; detail: string; origin: 'local'|'atlas'|'direct'|'online'|'manual' }
const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase();
export function keyOfPlace(p: ReadingPlace) {
  return p.placeId || (p.lat !== undefined && p.lon !== undefined ? JSON.stringify([normalize(p.label),p.lat.toFixed(5),p.lon.toFixed(5)]) : p.url || JSON.stringify([normalize(p.label),normalize(p.address || p.label)]));
}
export function describePlace(p: ReadingPlace) {
  if (p.address && p.address !== p.label) return p.address;
  if (p.lat !== undefined && p.lon !== undefined) return `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
  return p.url ? '地图链接' : '手动地址 · 未定位';
}
// A literal match wins over a loose abbreviation. Match whole query tokens
// before trying a short gap inside a single name (京站 → 京都站).
const fold = (text:string) => normalize(text).normalize('NFD').replace(/(?<=\p{Script=Latin})\p{M}+/gu,'').normalize('NFC').replace(/[\s,，、·\-_.]+/gu,'');
function nearName(name:string,term:string) {
  if(term.length<2 || term.length>48)return false;
  for(let start=name.indexOf(term[0]);start>=0;start=name.indexOf(term[0],start+1)){
    let cursor=start+1;
    for(let i=1;i<term.length;i++){
      const index=name.indexOf(term[i],cursor);
      if(index<0 || index-start-i>3)break;
      if(i===term.length-1)return true;
      cursor=index+1;
    }
  }
  return false;
}

function relevance(place:ReadingPlace,terms:string[],extra='') {
  const name=fold(place.label),query=terms.join('');
  if(name===query)return 0;
  if(name.startsWith(query))return 1;
  if(name.includes(query))return 2;
  if(terms.every(t=>name.includes(t)))return 3;
  const address=fold(place.address||'');
  if(terms.every(t=>address.includes(t)||name.includes(t)||extra.includes(t)))return 4;
  return terms.every(t=>name.includes(t)||nearName(name,t))?5:6;
}
const termsOf=(text:string)=>normalize(text).split(/\s+/).map(fold).filter(Boolean);

export function localChoices(query:string, places:ReadingPlace[] = []):PlaceChoice[] {
  const terms=termsOf(query);
  if(!terms.length)return [];
  const known = places.map(place=>({
    choice:{place,detail:describePlace(place),origin:'local'} as PlaceChoice,search:'',
  }));
  const ranked=known.map(({choice,search})=>({
    choice,score:relevance(choice.place,terms,search && fold(search)),
  })).filter(row=>row.score<6).sort((a,b)=>a.score-b.score);
  return uniqueChoices(ranked.map(row=>row.choice)).slice(0,7);
}
// Prefer server hits and preserve the user’s existing pins. A city-only match is never a substitute
// for a business in that city, even when online lookup is unavailable.
export function exactAtlasChoices(query:string,known:PlaceChoice[],rows:AtlasRow[]=[]):PlaceChoice[] {
  const term=fold(query);
  if(!term)return known;
  if(rows.length){
    const list:PlaceChoice[]=rows.slice(0,6).flatMap<PlaceChoice>(row=>{
      // A named area without a verified point is not a destination pin.
      if(!row.point||!row.photo)return [];
      const {photo,point:[lon,lat]}=row;
      return {row,place:{label:row.name,lat,lon,address:row.region,openSource:row.source,
          locationType:row.kind,catalogPhoto:catalogPhoto(row.photo)},
        origin:'atlas',detail:row.region+' · '+row.kind,
        photo:{url:photo.url,credit:photo.credit,source:photo.page,license:photo.lic,licenseUrl:photo.license}};
    });
    // Preserve the identity of the user's own pin when already present.
    return [...list.filter(item=>!known.some(k=>k.place.openSource===item.place.openSource||
      sameSuggestion(k.place,item.place)&&k.place.lat!==undefined)),...known];
  }
  return known;
}
// A whole city or country gets its own row. Keep the map identity when one
// exists, never attach the coordinates of a landmark shown on its cover.
export function withDestination(query:string,items:PlaceChoice[],rows:AtlasRow[]){
  const area=destinationArea(query);
  if(!area)return items;
  const name=area.city;
  const art=areaCover(query,rows);
  const isCountry=name===area.country;
  const suitable=items.find(item=>{
    const {locationType,openSource,label,personalPin}=item.place;
    if(item.row||personalPin||openSource&&!isAreaPoint(item.place))return false;
    if(locationType&&!areaKind(locationType))return false;
    // A homonymous business with an unknown category is still an
    // independent result. Keep the city above it, with its own photo.
    if(!locationType&&(item.place.placeId||item.place.lat!=null||item.place.lon!=null))return false;
    return destinationArea(label)?.city===name;
  });
  if(!suitable&&(!art&&!areaReference(name)||items.some(i=>i.row&&fold(i.place.label)===fold(name))))return items;
  const first:PlaceChoice=suitable||{place:{label:name,...!isCountry&&{address:area.country},locationType:isCountry?'国家':'地区'},
    detail:isCountry?'国家或地区':area.country+' · 城市或地区',origin:art?'atlas':'local'};
  const hit=art&&first.origin!=='local'&&!first.place.catalogPhoto?{...first,place:{...first.place,catalogPhoto:art}}:first;
  return [hit,...items.filter(item=>item!==suitable)];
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

function plainName(p:ReadingPlace) {
  return !p.placeId && !p.url && p.lat===undefined && (!p.address || fold(p.address)===fold(p.label));
}
function sameSuggestion(a:ReadingPlace,b:ReadingPlace) {
  if(keyOfPlace(a)===keyOfPlace(b))return true;
  if(a.placeId && b.placeId)return false;
  if(fold(a.label)===fold(b.label)) {
    if(plainName(a)||plainName(b))return true;
    if(a.lat!==undefined && b.lat!==undefined && a.lon!==undefined && b.lon!==undefined)
      return Math.hypot(a.lat-b.lat,a.lon-b.lon)<0.00025;
    return !!a.address && !!b.address && fold(a.address)===fold(b.address);
  }
  // A manual "city + station" alias can be folded into a precise result
  // only if that city is also present in its name or address.
  const [manual,located]=plainName(a) && (!plainName(b)||a.label.length>b.label.length)?[a,b]:[b,a];
  if(!plainName(manual))return false;
  const parts=manual.label.trim().match(/^(.+?[市区县])\s+(.+)$/u);
  if(!parts||fold(parts[2])!==fold(located.label))return false;
  const city=fold(parts[1].slice(0,-1));
  return city.length>=2 && (fold(located.label).startsWith(city)||fold(located.address||'').includes(city));
}

export function placeMatches(query:string,remote:PlaceChoice[],local:PlaceChoice[]) {
  const terms=termsOf(query);
  if(!terms.length)return [];
  const combined:PlaceChoice[]=[];
  for(const item of [...remote,...local]){
    if(item.origin==='atlas'){
      const entry=photoAtlas.find(p=>p.label===item.place.label);
      const index=combined.findIndex(({origin,place})=>origin==='online'&&place.lat!=null&&place.lon!=null&&
        item.place.lat!=null&&item.place.lon!=null&&
        (fold(place.label)===fold(item.place.label)||entry?.aliases.some(alias=>fold(alias)===fold(place.label)))&&
        Math.hypot(place.lat-item.place.lat,place.lon-item.place.lon)<.00025);
      if(index>=0){
        // Prefer an independently sourced match so the same point can be
        // found from Ideas, the itinerary and a public map without Maps.
        combined[index]=item;
        continue;
      }
    }
    const index=combined.findIndex(row=>sameSuggestion(row.place,item.place));
    if(index<0)combined.push(item);
    else {
      const current=combined[index].place;
      if(plainName(current) && (!plainName(item.place)||item.place.label.length<current.label.length))combined[index]=item;
      else if(!current.address && item.place.address && !plainName(item.place) && keyOfPlace(current)===keyOfPlace(item.place)) {
        // Search can return a thumbnail before the address. Reuse only a verified match.
        combined[index]={...combined[index],place:{...current,address:item.place.address},detail:item.place.address};
      }
    }
  }
  // Station searches often return a name qualified by operator instead
  // of the suffix 駅/站. Preserve separate entrances and lines.
  const base=terms.join('').match(/^(.{2,})(?:车站|車站|站|駅)$/u)?.[1];
  function rank(choice:PlaceChoice){
    const literal=relevance(choice.place,terms);
    if(base && choice.origin==='online'){
      const name=fold(choice.place.label);
      if(name===base || name.startsWith(base+'(') || name===base+'駅')return Math.min(2.5,literal);
    }
    return literal;
  }
  return combined.sort((a,b)=>rank(a)-rank(b));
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
  const slug=google&&url.pathname.match(/^\/maps\/place\/([^/]+)/)?.[1];
  let title='';
  if(slug)try{title=decodeURIComponent(slug.replace(/\+/g,' '))}catch{}
  const id=google&&url.searchParams.get('query_place_id');
  const name=labelQuery && !pairPattern.test(labelQuery) ? labelQuery : title||(osm?'OpenStreetMap':apple?'Apple 地图':'Google 地图');
  const place={label:name,url:url.href,...point,...id&&/^[\w-]{1,256}$/.test(id)&&{placeId:id}};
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
