import {isAreaPoint} from './maps/areaReference';
const kinds = ['place','restaurant','hotel','cafe','airport','station','attraction'] as const;
export type TravelKind = typeof kinds[number];
export interface TravelPhoto { url:string; source:string; credit:string }
export interface TravelStop {
  id:string; label:string; kind:TravelKind; lat?:number; lon?:number; placeId?:string; photo?:TravelPhoto;
}
export type TravelMode="walking"|"driving"|"transit"|"bicycling";
export interface PublishedRide { line:string; board:string; alight:string; departure:string; arrival:string; source:string }
export interface TravelLeg { timetable?:PublishedRide[]; mode?:TravelMode; from:string; to:string; departure?:string; label?:string; source?:string }
export interface TravelRoute { title:string; subtitle?:string; tips?:string[]; stops:TravelStop[]; legs:TravelLeg[] }

const record = (value:unknown):value is Record<string,unknown> => !!value && typeof value==='object' && !Array.isArray(value);
const label = (value:unknown,limit:number) => typeof value==='string' && value.trim() && value.length<=limit ? value.trim() : undefined;
const id = (value:unknown) => typeof value==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : undefined;

function https(value:unknown, host?:string) {
  if(typeof value!=='string' || value.length>2048)return;
  try {
    const url=new URL(value);
    if(url.protocol==='https:' && !url.username && !url.password && (!host || url.hostname===host && !url.port))return url.href;
  } catch { /* Ignore invalid optional references. */ }
}

function readPhoto(value:unknown):TravelPhoto|undefined {
  if(!record(value))return;
  const url=https(value.url,'upload.wikimedia.org') || https(value.url,'thumb.wikimedia.org');
  const source=https(value.source,'commons.wikimedia.org');
  const credit=label(value.credit,240);
  if(url && source && credit && /\.(?:jpg|jpeg|png|webp)$/i.test(new URL(url).pathname) &&
    new URL(url).pathname.startsWith('/wikipedia/commons/'))return {url,source,credit};
}

function stamp(value:unknown):value is string {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  const date=value.slice(0,10);
  const day=new Date(date+'T00:00:00Z');
  return Number.isFinite(day.valueOf()) && day.toISOString().startsWith(date+'T') && Number.isFinite(Date.parse(value));
}

function publishedRides(raw:unknown):PublishedRide[]|undefined {
  if (!Array.isArray(raw) || raw.length>24) return;
  const rides:PublishedRide[]=[];
  for (const item of raw) {
    if (!record(item)) return;
    const line=label(item.line,100), board=label(item.board,160), alight=label(item.alight,160);
    const source=https(item.source);
    if (!line || !board || !alight || !source || !stamp(item.departure) || !stamp(item.arrival) ||
        Date.parse(item.arrival)<Date.parse(item.departure) || (rides.length && Date.parse(item.departure)<Date.parse(rides[rides.length-1].arrival))) return;
    rides.push({line,board,alight,source,departure:item.departure,arrival:item.arrival});
  }
  return rides.length?rides:undefined;
}

export function readTravelRoute(value:unknown):TravelRoute {
  if(!record(value) || value.version!==1 || !Array.isArray(value.stops) || !Array.isArray(value.legs) ||
    !value.stops.length || value.stops.length>48 || value.legs.length>80)throw Error('路线图数据格式无效');
  const seen=new Set<string>();
  const stops=value.stops.map((raw:unknown):TravelStop=>{
    const stopId=record(raw) && id(raw.id);
    const name=record(raw) && label(raw.label,100);
    if(!record(raw) || !stopId || !name || seen.has(stopId) || !kinds.includes(raw.kind as TravelKind))throw Error('路线地点无效');
    seen.add(stopId);
    const {lat,lon}=raw;
    const coordinates=typeof lat==='number' && Number.isFinite(lat) && Math.abs(lat)<=90 &&
      typeof lon==='number' && Number.isFinite(lon) && Math.abs(lon)<=180 ? {lat,lon} : {};
    return {id:stopId,label:name,kind:raw.kind as TravelKind,...coordinates,placeId:id(raw.placeId),photo:readPhoto(raw.photo)};
  });
  const legs=value.legs.map((raw:unknown):TravelLeg=>{
    const from=record(raw) && id(raw.from), to=record(raw) && id(raw.to);
    if(!record(raw) || !from || !to || from===to || !seen.has(from) || !seen.has(to))throw Error('路线区段缺少有效站点');
    const departure=typeof raw.departure==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(raw.departure) &&
      Number.isFinite(Date.parse(raw.departure)) ? raw.departure : undefined;
    const mode=['walking','driving','transit','bicycling'].includes(String(raw.mode)) ? raw.mode as TravelMode : undefined;
    const timetable=publishedRides(raw.timetable);
    return {from,to,departure,mode,label:label(raw.label,100),source:https(raw.source),...(timetable && {timetable})};
  });
  const subtitle=label(value.subtitle,160);
  const tips=Array.isArray(value.tips) ? value.tips.slice(0,4).map(item=>label(item,180)).filter((item):item is string=>!!item) : [];
  return {title:label(value.title,120) || '行程路线',...(subtitle && {subtitle}),...(tips.length && {tips}),stops,legs};
}

export type MapUrlPoint = Pick<TravelStop,'label'|'lat'|'lon'|'placeId'> & {address?:string;openSource?:string};
// A profile may include directions and caveats after the mailing address.
// Keep those visible on the card, never append them to a map query.
export function routeAddress(address?:string){
  return (address||'').split(/[。；;\r\n]|(?:，|,\s*)(?=建议|入口|从|请|步行|距|具体|实际|未核)/u,1)[0]
    .replace(/(?:附近|周辺|周边|一带|近辺|付近)$/u,'').trim();
}
export function travelMapsUrl(origin:MapUrlPoint, destination?:MapUrlPoint,mode:TravelMode='transit', waypoints:MapUrlPoint[]=[]) {
  const location=(stop:MapUrlPoint)=>{
    const address=routeAddress(stop.address);
    // Catalog entries without street numbers can carry a region and the
    // same full label as their address. Keep both exactly once.
    const label=stop.label.trim();
    const query=address===label||address.endsWith(' '+label)||address.startsWith(label+' ')
      ? address : [label,address].filter(Boolean).join(' ');
    if(isAreaPoint(stop))return query;
    // A coordinate inside a station may snap to a shop or restaurant on a
    // different floor. Keep the pin, but open directions to the station itself.
    // A stop-area pin does not distinguish directions or platforms.
    if(stop.openSource&&!stop.placeId&&/バス停$/u.test(stop.label.trim()))
      return query;
    if(stop.openSource&&!stop.placeId&&/駅$/u.test(stop.label.trim())){
      const state=stop.address?.replace(/^(?:日本(?:国)?|〒[0-9０-９－ー-]+|[\s,，])+/u,'')
        .match(/^(?:東京都|北海道|京都府|大阪府|[\p{Script=Han}]{2,3}県)/u)?.[0];
      return [stop.label.trim(),state].filter(Boolean).join(' ');
    }
    return Number.isFinite(stop.lat)&&Number.isFinite(stop.lon)?`${stop.lat},${stop.lon}`:query;
  };
  const url=new URL(destination?'https://www.google.com/maps/dir/':'https://www.google.com/maps/search/');
  url.searchParams.set('api','1');
  if(destination) {
    url.searchParams.set('travelmode',mode);
    url.searchParams.set('origin',location(origin));
    url.searchParams.set('destination',location(destination));
    if (waypoints.length) {
      url.searchParams.set('waypoints',waypoints.map(location).join('|'));
      // A partial id list shifts every later id to the wrong stop.
      if(waypoints.every(p=>p.placeId&&/^[\w-]{1,256}$/.test(p.placeId)))
        url.searchParams.set('waypoint_place_ids',waypoints.map(p=>p.placeId).join('|'));
    }
    if(origin.placeId)url.searchParams.set('origin_place_id',origin.placeId);
    if(destination.placeId)url.searchParams.set('destination_place_id',destination.placeId);
  } else {
    url.searchParams.set('query',location(origin));
    if(origin.placeId)url.searchParams.set('query_place_id',origin.placeId);
  }
  return url.href;
}

export interface MapSection {from:number;to:number;url?:string}
// Google Maps URLs support 9 intermediates on desktop, 3 in mobile
// browsers and at most 2048 encoded characters. Repeat each join point.
// Do not infer a direct route past an inaccessible or oversized segment.
export function travelMapSections(stops:readonly MapUrlPoint[],mode:TravelMode, mobile=false):MapSection[]{
  const sections:MapSection[]=[];
  const step=mode==='transit'?1:mobile?4:10;
  for(let from=0;from<stops.length-1;){
    let to=Math.min(from+step,stops.length-1);
    let url:string|undefined;
    for(;to>from;to--){
      const via=stops.slice(from+1,to);
      const values=via.map(p=>!!p.placeId);
      // Keep IDs at the end points of a segment when only some stops
      // have them. A pipe is a waypoint separator, even after encoding.
      if(values.includes(true)&&values.includes(false)||via.some(p=>/[|]/.test(p.label+(p.address||''))))continue;
      const candidate=travelMapsUrl(stops[from],stops[to],mode,via);
      if(candidate.length<=2048){url=candidate;break;}
    }
    if(to===from)to++;
    sections.push({from,to,url});
    from=to;
  }
  return sections;
}
