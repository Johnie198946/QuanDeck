import {routeWaypoint} from './routeWaypoints';
import {routeLegs,routeStops,type GoogleNoteMode,type GoogleNoteRoute} from '../noteMap';
import {isAmapHost} from './readingPlace';
import {atlasPlaces} from './atlasPlaces';

export type AtlasMode='flight'|'rail'|'bus'|'walking'|'driving'|'taxi'|'cycling'|'ferry'|'transit';
export interface AtlasStop {
  travelGuide?:import('../../integration/mapBridge').TravelLandmarkGuide;
  id:string; label:string; kind?:string; landmark?:string; motif?:string;
  catalogPhoto?:import('../travelStudio').TravelPhotoRef;
  openSource?:string; personalPin?:true;
  lat?:number; lon?:number; placeId?:string; source?:string; address?:string; region?:string; searchName?:string; transitStop?:string; googleName?:string; originPoint?:{label:string;lat?:number;lon?:number;region?:string};
}
export interface GoogleAtlasStep {
  text:string; mode?:AtlasMode; service?:string; coordinates?:[number,number][];
}
export interface GoogleAtlasLeg {
  status:'verified'|'summary'|'unavailable'|'unsupported';
  coordinates:[number,number][]; distanceMeters?:number; durationSeconds?:number;
  originPlaceId?:string; destinationPlaceId?:string; steps:GoogleAtlasStep[]; checkedAt:string; sourceUrl:string; issue?:string;
}
export interface AtlasService {mode:AtlasMode;label?:string;google?:GoogleAtlasLeg}
export interface AtlasLeg extends AtlasService {
  from:string;to:string;minutes?:number;alternatives?:AtlasService[];
  distanceMeters?:number;detail?:string;
  /** Provider path, always longitude then latitude. Not generated from stop coordinates. */
  coordinates?:[number,number][];
}
export interface AtlasRouteInput {
  title:string;stops:AtlasStop[];legs:AtlasLeg[];season?:string;instructions?:string;
  provider?:'google'|'amap';sourceUrl?:string;checkedAt?:string;
}
export function hasDirections(route:AtlasRouteInput) {
  return !!route.provider || route.legs.some(leg=>leg.minutes!==undefined || leg.distanceMeters!==undefined || leg.coordinates || leg.detail);
}
// Cities on a flight map can identify a search corridor without identifying its airports.
export function flightSearchSeed(route?:AtlasRouteInput):Record<string,string> {
  const legs=route?.legs.filter(leg=>leg.mode==='flight');
  if(!route || !legs?.length || legs.some((leg,i)=>i>0 && leg.from!==legs[i-1].to))return {};
  const ids=[legs[0].from,...legs.map(leg=>leg.to)];
  const stops=ids.map(id=>route.stops.find(stop=>stop.id===id));
  if(stops.some(stop=>!stop))return {};
  const labels=stops.map(stop=>stop!.label);
  function airport(label:string) {
    return /^(?:[A-Z]{3})$/.test(label) ? label : /[（(]([A-Z]{3})[)）]/.exec(label)?.[1] ?? '';
  }
  const last=labels[labels.length-1];
  return {from:airport(labels[0]),to:airport(last),fromCity:labels[0],toCity:last,viaCities:labels.slice(1,-1).join(' · ')};
}

export const atlasModeNames:Record<AtlasMode,string>={flight:'飞机',rail:'铁路',bus:'公交',walking:'步行',driving:'驾车',taxi:'出租车',cycling:'骑行',ferry:'渡轮',transit:'公共交通'};
export function atlasMapMode(mode:AtlasMode):GoogleNoteMode {
  if(mode==='driving'||mode==='taxi')return 'driving';
  if(mode==='walking')return 'walking';
  return mode==='cycling'?'bicycling':'transit';
}

/** Older itineraries stored taxi journeys as driving and preserved the transport name. */
export function atlasDisplayMode(service:AtlasService):AtlasMode {
  const taxiName=/^(?:打[车車]|出租[车車]|[計计]程[车車]|的士|タクシー|taxi)$/iu;
  return service.mode==='driving' && taxiName.test(service.label?.trim()??'') ? 'taxi' : service.mode;
}
type KnownPlace=AtlasStop & {aliases:string[]};
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase();
function placeStop({aliases,...stop}:KnownPlace):AtlasStop{return {...stop};}
function matchingPlace(label:string) {
  const name=normalized(label.trim());
  return (atlasPlaces as KnownPlace[]).find(p=>[p.label,...p.aliases].some(a=>normalized(a)===name));
}
export function atlasStopForName(name:string,id:string):AtlasStop {
  const place=matchingPlace(name);
  return place?{...placeStop(place),id,label:name}:{id,label:name};
}
/** One id per occurrence permits circular routes and two platforms at the same station. */
function occurrence(stop:AtlasStop,stops:AtlasStop[]):AtlasStop {
  let id=stop.id,index=1;
  while(stops.some(existing=>existing.id===id))id=stop.id+'#'+(++index);
  return {...stop,id};
}
const venueName=/(?:车站|車站|站|駅|机场|機場|空港|寺|神社|街|公园|公園|酒店|旅馆|旅館|码头|碼頭|桥|橋|博物馆|博物館)$/u;
const cuePatterns: [AtlasMode,RegExp][]=[
  ['flight',/大韩航空|大韓航空|Korean Air|[\p{Script=Han}]{2,5}航空(?=公司|航班|飞机)|飞机|航班|飞往|飛往|搭机/iu],
  ['rail',/京[阪坂]本[线線]|叡山[电電][铁鉄]|叡山電車|京阪電車|JR(?:\s*HARUKA)?|新干线|新幹線|地铁|地鐵|高铁|列车|火车|電車|铁路/iu],
  ['bus',/机场大巴|機場巴士|(?:\d+\s*[号號路]\s*)?(?:公交车?|公車|巴士|大巴)|\d+路车/u],
  ['walking',/步行|徒歩|走路|走到|步走|步至|走\s*\d+\s*分钟/iu],['taxi',/打[车車]|出租[车車]|計程車|计程车|的士|タクシー|\btaxi\b/iu],
  ['driving',/驾车|开车|自驾|駕車|開車|自駕|驾乘/u],
  ['cycling',/骑行|单车|自行车|騎車/u],['ferry',/渡轮|轮渡|渡輪|坐船/u],['transit',/公共交通/u],
];
// An access note can mention the nearest station without asking anyone to
// board a train. Only show a specific vehicle when there is one clear mode.
export function stayAccessMode(access=''):AtlasMode {
  const text=access.replace(/(?:地[铁鐵]|火车|高铁|公交|巴士|JR)\s*(?:车)?[站駅]/giu,'');
  const modes=cuePatterns.filter(([,test])=>test.test(text)).map(([mode])=>mode);
  if(/接驳车|接駁車|接送巴士|班车|シャトルバス|\bshuttle bus\b/iu.test(text)&&!modes.includes('bus'))modes.push('bus');
  return modes.length===1?modes[0]:'transit';
}
function service(text:string):AtlasService|undefined {
  const matches=cuePatterns.flatMap(([mode,re])=>{const m=re.exec(text);return m?[{mode,label:m[0],index:m.index}]:[];}).sort((a,b)=>a.index-b.index);
  const found=matches[0];
  return found && {mode:found.mode,label:found.mode==='walking'?'步行':found.mode==='flight'?found.label.replace(/^.*?(?:我坐|乘坐|搭乘|坐)/u,''):found.label};
}
function legFromText(text:string,fallback?:AtlasService):Omit<AtlasLeg,'from'|'to'>|undefined {
  const options=text.split(/\s*(?:\/|／|或者|或乘|或)\s*/).map(service).filter((s):s is AtlasService=>!!s);
  const chosen=options[0] ?? fallback;
  if(!chosen)return;
  const count=chosen.mode==='walking' && /(?:步行|徒歩|走路?|步走)\s*(?:约|約)?\s*(\d+)\s*(?:分钟|分鐘|分)/u.exec(text);
  return {mode:chosen.mode,label:chosen.label,...(options.length>1&&{alternatives:options.slice(1)}),...(count&&{minutes:Number(count[1])})};
}
interface Mention {start:number;end:number;stop:AtlasStop}
function mentions(text:string):Mention[] {
  const found:Mention[]=[];
  const value=normalized(text);
  for(const place of atlasPlaces as KnownPlace[]) {
    for(const alias of new Set([place.label,...place.aliases])) {
      const needle=normalized(alias);
      if(!needle)continue;
      for(let i=value.indexOf(needle);i>=0;i=value.indexOf(needle,i+needle.length))
        found.push({start:i,end:i+needle.length,stop:placeStop(place)});
    }
  }
  // Uncatalogued venues following explicit travel verbs are valid user-supplied locations.
  // Avoid swallowing a known stop inside a longer instruction or introducing a new stop for an acronym.
  for(const m of value.matchAll(/(?:从|從|前往|抵达|抵達|走到|经停|經停|到达|到達|去往|途经|途經|到)\s*[“「"]?([^，,。；;\n→“”「」"]{1,80}?)(?=出发|出發|搭乘|乘坐|换乘|轉乘|乘|坐|打车|打車|搭出租车|驾车|开车|步行|下车|下車|入住|旅馆入住|[,，。；;\n→”」"]|$)/gu)) {
    const raw=m[1].trim(),start=m.index!+m[0].indexOf(m[1]),end=start+m[1].length;
    if(/(?:分钟|分鐘|小时|小時|公交|巴士|大巴|电铁|電鉄|乘|火车|飛機|飞机)/u.test(raw)||/^(?:这里|那[里裏]|现场|目的地|达|達)$/u.test(raw))continue;
    const inside=found.filter(hit=>hit.start<end && hit.end>start);
    // “大阪梅田站” describes a station, whereas “大阪” on its own describes a city.
    if(inside.length && !(venueName.test(raw) && inside.every(hit=>hit.stop.kind==='city' && hit.end-hit.start<end-start)))continue;
    found.push({start,end,stop:{id:'stop-'+(start+1),label:text.slice(start,end).trim()}});
  }
  const ordered=found.sort((a,b)=>a.start-b.start || b.end-a.end);
  const picked:Mention[]=[];
  for(const hit of ordered)if(!picked.length||picked[picked.length-1].end<=hit.start)picked.push(hit);
  return picked;
}
function fromProse(title:string,original:string):AtlasRouteInput|undefined {
  const text=original.normalize('NFKC').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_]/g,'').trim();
  if(!service(text) || !/(?:前往|到|往|抵[达達]|经停|經停|出发|出發|→|->)/u.test(text))return;
  const hits=mentions(text);
  const stops:AtlasStop[]=[],legs:AtlasLeg[]=[];
  let previous:Mention|undefined;
  let fallback:AtlasService|undefined=hits.length?service(text.slice(0,hits[0].start)):undefined;
  for(const hit of hits) {
    // Repeated subject in “抵达京都站，并在京都站换乘” is a single location.
    if(previous && previous.stop.id===hit.stop.id) {previous=hit;continue;}
    let next=occurrence(hit.stop,stops);
    if(previous) {
      const leg=legFromText(text.slice(previous.end,hit.start),fallback);
      if(!leg)return;
      if(leg.mode==='bus' && next.transitStop) {
        const terminal=(atlasPlaces as KnownPlace[]).find(p=>p.id===next.transitStop);
        if(terminal)next=occurrence(placeStop(terminal),stops);
      }
      legs.push({...leg,from:stops[stops.length-1].id,to:next.id});
      fallback={mode:leg.mode,label:leg.label};
    }
    stops.push(next);previous=hit;
  }
  return legs.length?{title:title.trim()||stops[0].label+' → '+stops.at(-1)!.label,stops,legs}:undefined;
}

function fromMap(title:string,map:GoogleNoteRoute):AtlasRouteInput|undefined {
  const points=routeStops(map),segments=routeLegs(map);
  if(!segments.length || segments.some((l,i)=>i>0&&l.from!==segments[i-1].to))return;
  const stops:AtlasStop[]=[],legs:AtlasLeg[]=[];
  for(const index of [segments[0].from,...segments.map(l=>l.to)]) {
    const p=points[index];if(!p)return;
    const scene=matchingPlace(p.label);
    const stop=occurrence({...scene&&placeStop(scene),id:scene?.id || 'point-'+(index+1),label:p.label,
      ...(p.kind && {kind:p.kind}),...(p.placeId && {placeId:p.placeId}),
      ...(p.address && {address:p.address}),...(p.openSource&&!p.placeId&&{openSource:p.openSource}),
      ...(p.personalPin&&!p.placeId&&{personalPin:true as const}),
      ...(p.lat!==undefined && p.lon!==undefined && {lat:p.lat,lon:p.lon})},stops);
    stops.push(stop);
  }
  segments.forEach((l,i)=>legs.push({from:stops[i].id,to:stops[i+1].id,mode:l.mode==='bicycling'?'cycling':l.mode,label:l.label}));
  return {title,stops,legs};
}
/** Parse before confirmation. Existing note prose is never rewritten by this projection. */
export function inferAtlasRoute(title:string,body:string,map?:GoogleNoteRoute):AtlasRouteInput|undefined {
  if(atlasFence.test(body))return authoredAtlasRoute(body);
  const route=fromProse(title,body) ?? fromProse(title,title);
  const mapped=map&&fromMap(title,map);
  if(mapped && mapped.legs.every(leg=>leg.mode==='driving') && (!route || route.legs.every(leg=>leg.mode==='driving'&&!leg.alternatives?.length))) {
    // Explicit Google directions distinguish a station or hotel from a nearby city with a matching name.
    const instructions=body.split(/\n\s*\n/).find(p=>/^\s*(?:#{1,6}\s+)?(?:\*\*)?(?:驾车|自驾|开车|行车|driving)\s*(?:大致|参考|推荐|建议)?(?:路线|线路|路径|导航|route|directions)/iu.test(p));
    return {...mapped,...(instructions&&{instructions:instructions.trim()})};
  }
  if(!route)return mapped;
  const stops=route.stops.map(stop=>{
    const exact=map&&routeStops(map).find(p=>normalized(p.label)===normalized(stop.label)||matchingPlace(p.label)?.id===stop.id);
    return {...stop,...(exact?.address&&{address:exact.address}),...(exact?.openSource&&!exact.placeId&&{openSource:exact.openSource}),
      ...(exact?.personalPin&&!exact.placeId&&{personalPin:true as const}),...(exact?.lat!==undefined&&exact.lon!==undefined&&{lat:exact.lat,lon:exact.lon}),...(exact?.placeId&&{placeId:exact.placeId})};
  });
  return {...route,stops};
}
/** Preserve named but unlocated stops for the existing map's provider lookup. Flights only have pins there. */
export function atlasNoteMap(route:AtlasRouteInput):GoogleNoteRoute {
  const stops=route.stops.map(s=>routeWaypoint({label:s.label,kind:s.kind,address:s.address,lat:s.lat,lon:s.lon,placeId:s.placeId,
    ...!s.placeId&&s.openSource&&{openSource:s.openSource},...!s.placeId&&!s.openSource&&s.personalPin&&{personalPin:true}}));
  const legs=route.legs.flatMap((leg,index)=>{
    if(leg.mode==='flight'||leg.mode==='ferry')return [];
    const mode=atlasMapMode(leg.mode);
    const transitMode=leg.mode==='rail'?'RAIL' as const:leg.mode==='bus'?'BUS' as const:undefined;
    return [{from:index,to:index+1,mode,label:leg.label,...(leg.coordinates && leg.coordinates.length>2 && {coordinates:leg.coordinates}),...(leg.google && {googleOnly:true}),...(transitMode && {transitMode})}];
  });
  return {from:stops[0],to:stops.at(-1),stops,mode:legs[0]?.mode??'transit',legs,showSequence:true};
}
export function validateAtlasRoute(route:AtlasRouteInput) {
  if(route.stops.length<2||route.legs.length!==route.stops.length-1||new Set(route.stops.map(p=>p.id)).size!==route.stops.length)throw Error('路线需要至少两个按顺序连接的地点。');
  for(const point of route.stops) {
    if(!point.id||!point.label.trim())throw Error('请填写每个途经点的名称。');
    if(point.lat!==undefined||point.lon!==undefined) {
      if(!Number.isFinite(point.lat)||!Number.isFinite(point.lon)||Math.abs(point.lat!)>90||Math.abs(point.lon!)>180)throw Error('地点坐标无效。');
    }
  }
  route.legs.forEach((leg,i)=>{
    if(leg.minutes!==undefined&&(!Number.isFinite(leg.minutes)||leg.minutes<0))throw Error('交通时长需要使用非负分钟数。');
    if(leg.from!==route.stops[i].id||leg.to!==route.stops[i+1].id||!Object.prototype.hasOwnProperty.call(atlasModeNames,leg.mode)||
      leg.alternatives?.some(s=>!Object.prototype.hasOwnProperty.call(atlasModeNames,s.mode)))throw Error('请确认每一段的起点、终点和交通方式。');
  });
}

// A route-atlas block is the structured counterpart to travel prose. Only a complete connected route is consumed.
const atlasFence=/^ {0,3}`{3}route-atlas[^\S\n]*\r?\n([\s\S]*?)^ {0,3}`{3}[ \t]*$/m;
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function field(v:unknown,max=200) {return typeof v==='string'&&v.trim().length<=max?v.trim():undefined;}
function parseService(value:unknown):AtlasService|undefined {
  if(!record(value)||typeof value.mode!=='string'||!Object.prototype.hasOwnProperty.call(atlasModeNames,value.mode))return;
  return {mode:value.mode as AtlasMode,label:field(value.label)};
}
function authoredAtlasRoute(body:string):AtlasRouteInput|undefined {
  const match=atlasFence.exec(body);
  if(!match)return;
  try {
    return readReceiptRoute(JSON.parse(match[1]));
  }catch{return;}
}
// Map URLs are actionable. Never convert an arbitrary link to a map badge.
function mapEvidence(raw:Record<string,unknown>) {
  const provider=raw.provider==='amap'||raw.provider==='google' ? raw.provider : undefined;
  const checkedAt=field(raw.checkedAt,50);
  const metadata:Pick<AtlasRouteInput,'provider'|'sourceUrl'|'checkedAt'>={};
  if(provider)metadata.provider=provider;
  const source=field(raw.sourceUrl,2048);
  if(!source)return metadata;
  try {
    const url=new URL(source);
    if(url.protocol!=='https:' || url.port || url.username || url.password ||
      Array.from(url.searchParams.keys()).some(name=>/^(?:key|api[-_]?key|token|access_token|signature)$/i.test(name)))return metadata;
    const vendor=isAmapHost(url.hostname) ? 'amap' :
      url.hostname==='maps.app.goo.gl' || /^(?:www\.|maps\.)?google\.(?:com|co\.jp|com\.hk|com\.tw|co\.uk|de|fr|it|es|ca|com\.au|com\.sg)$/i.test(url.hostname)
        && (url.hostname.startsWith('maps.') || /^\/maps(?:\/|$)/.test(url.pathname)) ? 'google' : undefined;
    if(vendor && (!provider || provider===vendor)){
      metadata.provider=vendor;
      metadata.sourceUrl=url.href;
      if(checkedAt && /^\d{4}-\d\d-\d\d/.test(checkedAt) && Number.isFinite(Date.parse(checkedAt)))metadata.checkedAt=checkedAt;
    }
  }catch{/* Keep the itinerary even without a usable link. */}
  return metadata;
}
/** The same route schema is accepted in route-atlas and typed agent receipts. */
export function readReceiptRoute(raw:unknown):AtlasRouteInput|undefined {
  try {
    if(!record(raw)||!Array.isArray(raw.stops)||!Array.isArray(raw.legs)||raw.stops.length>80)return;
    const stops:AtlasStop[]=[],legs:AtlasLeg[]=[];
    const evidence=mapEvidence(raw);
    for(const s of raw.stops) {
      if(!record(s))return;
      const id=field(s.id),label=field(s.label);
      if(!id||!label)return;
      // Keep a directions answer's original coordinates. A matching city is not its bus stop.
      const stop:AtlasStop=evidence.provider ? {id,label} : atlasStopForName(label,id);
      for(const key of ['kind','landmark','motif','source','placeId','address','region'] as const) {const val=field(s[key],key==='source'?1500:300);if(val)stop[key]=val;}
      const lon=s.lon ?? s.lng;
      if(s.lat!==undefined||lon!==undefined){if(typeof s.lat!=='number'||typeof lon!=='number')return;stop.lat=s.lat;stop.lon=lon;}
      stops.push(stop);
    }
    for(const l of raw.legs) {
      const service=parseService(l);
      if(!service||!record(l)||typeof l.from!=='string'||typeof l.to!=='string')return;
      const leg:AtlasLeg={...service,from:l.from,to:l.to};
      const time=l.minutes ?? l.durationMinutes;
      const minutes=typeof time==='string' && /^\d+(?:\.\d+)?\s*(?:分钟|min)?$/i.test(time.trim()) ? parseFloat(time) : time;
      if(minutes!==undefined){if(typeof minutes!=='number'||!Number.isFinite(minutes)||minutes<0)return;leg.minutes=minutes;}
      if(typeof l.distanceMeters==='number' && Number.isFinite(l.distanceMeters) && l.distanceMeters>=0)leg.distanceMeters=l.distanceMeters;
      const detail=field(l.detail,300);
      if(detail)leg.detail=detail;
      if(Array.isArray(l.coordinates) && l.coordinates.length>=2 && l.coordinates.length<=600 &&
        l.coordinates.every(point=>Array.isArray(point) && point.length===2 &&
          Number.isFinite(point[0]) && Math.abs(point[0])<=180 && Number.isFinite(point[1]) && Math.abs(point[1])<=90)) {
        leg.coordinates=l.coordinates.map(([lng,lat])=>[lng,lat]);
      }
      if(l.alternatives!==undefined) {
        if(!Array.isArray(l.alternatives))return;
        leg.alternatives=[];
        for(const a of l.alternatives){const option=parseService(a);if(!option)return;leg.alternatives.push(option);}
      }
      legs.push(leg);
    }
    const route={title:field(raw.title)||stops[0].label+' → '+stops.at(-1)!.label,season:field(raw.season),instructions:field(raw.instructions,1500),stops,legs,...evidence};
    validateAtlasRoute(route);return route;
  }catch{return;}
}
export function atlasDisplayText(body:string){return authoredAtlasRoute(body)?body.replace(atlasFence,'').trim():body;}
