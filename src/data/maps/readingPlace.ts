import type {GoogleNotePoint, GoogleNoteMode} from '../noteMap';
import { noteLinks } from '../knowledgeNotes';
import type {TravelPhotoRef} from '../travelStudio';
import type {VisitLocation} from '../tripAtlas';
import {stopRoles,type StopRole} from './tripWhere';
import {publicSource} from './placeMedia';

export interface ReadingPlace extends Omit<GoogleNotePoint, 'kind' | 'photoUrl'> {
  url?: string;
  example?: boolean;
  /** Immutable public image only. Map-provider thumbnails are display-only. */
  catalogPhoto?:TravelPhotoRef;
  locationType?:string;
  /** Same-trip identity. Never included in a shared map URL. */
  placeKey?:string;
}
export interface ReadingStop extends ReadingPlace {
  travelMode?: GoogleNoteMode;
  days?: number;
  kind?: 'stay' | 'via';
  role?:StopRole;
}
export type LocatedStop = ReadingStop & {lat:number; lon:number};

export function hasPoint(place: ReadingPlace): place is LocatedStop {
  return typeof place.lat === 'number' && typeof place.lon === 'number' &&
    Number.isFinite(place.lat) && Number.isFinite(place.lon) && Math.abs(place.lat) <= 90 && Math.abs(place.lon) <= 180;
}

export interface ReadingItinerary { stops: ReadingStop[]; roadTrip: boolean }
export interface SavedItinerary extends ReadingItinerary { id: string }
const fragment = '#qd-itinerary-v1=';

export function mapQuery(place: ReadingPlace) {
  return providerMapUrl('google',place);
}

// A reference can describe an entire scenic area and use another datum.
// Build a marker link only. Never convert this object to a saved stop.
export function visitMapUrl({label,xy:[lon,lat],system}:VisitLocation,region:string){
  if(system==='WGS84'&&!region.startsWith('中国·'))return providerMapUrl('google',{label,lon,lat});
  return amapMarker(label,lon,lat,system==='GCJ02'?'gaode':'wgs84');
}

function amapMarker(label:string,lon:number,lat:number,coordinate:'wgs84'|'gaode'){
  const url=new URL('https://uri.amap.com/marker');
  url.searchParams.set('position',lon+','+lat);
  url.searchParams.set('coordinate',coordinate);
  url.searchParams.set('name',label);
  url.searchParams.set('src','QuanDeck');
  return url.href;
}

export function providerMapUrl(provider: 'google'|'amap', place: ReadingPlace): string {
  const placeId = place.placeId && /^[\w-]{1,256}$/.test(place.placeId) ? place.placeId : undefined;
  if (place.url) {
    const original = supportedMap(place.url);
    if (original && (provider === 'amap' ? isAmapHost(original.hostname) : ['maps.google.com','www.google.com','google.com','maps.app.goo.gl'].includes(original.hostname))) {
      if (provider === 'google' && placeId && /^\/maps\/search\/?$/.test(original.pathname) &&
          original.searchParams.has('query') && !original.searchParams.has('query_place_id')) {
        original.searchParams.set('api','1');
        original.searchParams.set('query_place_id',placeId);
      }
      return original.href;
    }
  }
  const term = [place.label, place.address].filter(Boolean).join(' ');
  if (provider === 'google') {
    const url = new URL('https://www.google.com/maps/search/');
    url.searchParams.set('api','1');
    url.searchParams.set('query',place.lat !== undefined && place.lon !== undefined ? place.lat + ',' + place.lon : term);
    if (placeId) url.searchParams.set('query_place_id',placeId);
    return url.href;
  }
  if(place.lat!==undefined&&place.lon!==undefined)return amapMarker(place.label,place.lon,place.lat,'wgs84');
  const url = new URL('https://uri.amap.com/search');
  url.searchParams.set('keyword',term);
  url.searchParams.set('src','QuanDeck');
  return url.href;
}

export function isAmapHost(host: string) {
  return ['uri.amap.com','www.amap.com','amap.com','surl.amap.com','ditu.amap.com'].includes(host);
}

function coords(lat?: string | null, lon?: string | null) {
  if (!lat || !lon || !/^-?\d+(\.\d+)?$/.test(lat) || !/^-?\d+(\.\d+)?$/.test(lon)) return;
  const y = Number(lat), x = Number(lon);
  if (Math.abs(y) <= 90 && Math.abs(x) <= 180) return { lat:y, lon:x };
}
/** Google directions links accept either a name or a latitude/longitude pair. */
export function mapCoordinateQuery(value:string) {
  const pair=value.trim().split(/\s*,\s*/);
  return pair.length===2 ? coords(pair[0],pair[1]) : undefined;
}
function supportedMap(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  if (isAmapHost(url.hostname) || ['maps.google.com','www.openstreetmap.org','openstreetmap.org','maps.apple.com','maps.app.goo.gl'].includes(url.hostname) ||
      ['www.google.com','google.com'].includes(url.hostname) && (url.pathname === '/maps' || url.pathname.startsWith('/maps/'))) return url;
}

export function linkedPlace(raw: string, label?: string): ReadingPlace | undefined {
  const url = supportedMap(raw);
  if (!url) return;
  let point;
  const query = url.searchParams;
  if (url.hostname.endsWith('openstreetmap.org')) {
    point = coords(query.get('mlat'), query.get('mlon'));
    if (!point) {
      const map = /^#map=\d+(?:\.\d+)?\/(-?[\d.]+)\/(-?[\d.]+)/.exec(url.hash);
      if (map) point = coords(map[1], map[2]);
    }
  } else {
    point = mapCoordinateQuery(query.get('ll') || query.get('query') || query.get('q') || '');
    if (!point) {
      const at = /\/@(-?[\d.]+),(-?[\d.]+)/.exec(url.pathname);
      if (at) point = coords(at[1], at[2]);
    }
  }
  const term=query.get('query') || query.get('q');
  const title = label && label !== raw ? label : term && !point ? term : '笔记地图链接';
  const placeId=query.get('query_place_id') || '';
  return { label: title, address: query.get('address') || undefined, placeId:/^[\w-]{1,256}$/.test(placeId)?placeId:undefined, url: url.href, ...point };
}

function cleanStop(value: unknown): ReadingStop | undefined {
  if (!value || typeof value !== 'object') return;
  const stop = value as ReadingStop;
  const label = typeof stop.label === 'string' ? stop.label.trim() : '';
  if (!label) return;
  const place: ReadingStop = { label };
  if (typeof stop.address === 'string' && stop.address.trim()) place.address = stop.address.trim();
  if (typeof stop.lat === 'number' && typeof stop.lon === 'number' && Number.isFinite(stop.lat) &&
    Number.isFinite(stop.lon) && Math.abs(stop.lat) <= 90 && Math.abs(stop.lon) <= 180) {
    place.lat = stop.lat; place.lon = stop.lon;
    if(!stop.placeId&&publicSource(stop.openSource))place.openSource=stop.openSource;
    if(!stop.placeId&&!place.openSource&&stop.personalPin===true)place.personalPin=true;
  }
  if (typeof stop.placeId==='string' && /^[\w-]{1,256}$/.test(stop.placeId)) place.placeId=stop.placeId;
  if (typeof stop.url === 'string' && supportedMap(stop.url)) place.url = stop.url;
  if (stop.travelMode && ['walking','driving','transit','bicycling'].includes(stop.travelMode)) place.travelMode=stop.travelMode;
  if (stop.kind === 'via' || stop.kind === 'stay') place.kind = stop.kind;
  if(stop.role&&Object.prototype.hasOwnProperty.call(stopRoles,stop.role))place.role=stop.role;
  if(typeof stop.locationType==='string'&&/^[a-z_\p{Script=Han}]{1,64}$/u.test(stop.locationType))place.locationType=stop.locationType;
  if (stop.kind !== 'via' && typeof stop.days === 'number' && Number.isFinite(stop.days) && stop.days >= 0) place.days = stop.days;
  if (stop.example && place.lat === 31.23529 && place.lon === 121.47696) place.example = true;
  return place;
}

export function itineraryUrl(itinerary: ReadingItinerary, id: string) {
  const stops = itinerary.stops.map(cleanStop);
  if (!stops.length || stops.some(stop => !stop)) throw Error('每一站都需要地点名称');
  const data: SavedItinerary = { id, stops: stops as ReadingStop[], roadTrip: !!itinerary.roadTrip };
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  return mapQuery(data.stops[0]) + fragment + encoded;
}
export function parseItinerary(raw: string): SavedItinerary | undefined {
  const url = supportedMap(raw);
  if (!url || !['maps.apple.com','www.google.com','google.com','maps.google.com'].includes(url.hostname) || !url.hash.startsWith(fragment)) return;
  try {
    const token = url.hash.slice(fragment.length);
    const bytes = Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(value.id) || typeof value.roadTrip !== 'boolean' || !Array.isArray(value.stops) || !value.stops.length) return;
    const stops = value.stops.map(cleanStop);
    if (stops.some((stop: ReadingStop | undefined) => !stop)) return;
    return { id: value.id, roadTrip: value.roadTrip, stops };
  } catch { return; }
}
export function itineraryLabel(route: SavedItinerary) {
  return route.stops.map(stop=>stop.label).join(route.roadTrip ? ' → ' : '、');
}
export function itineraryLink(route: SavedItinerary, href=itineraryUrl(route,route.id)) {
  const label = itineraryLabel(route).replace(/[\\*\x60_~\[\]]/g, '\\$&').replace(/[\r\n]+/g, ' ');
  return '[' + label + '](<' + href + '>)';
}

// Header edits operate on the current Markdown, including notes ending with a non-editable image or card.
export function setNoteItinerary(body:string, previous:ReadingLocation, next:SavedItinerary) {
  const link=itineraryLink(next);
  if (body.includes(link)) return body;
  if (!previous.place) return body ? body.replace(/\n{0,2}$/u,'\n\n') + link : link;
  const previousHref = previous.itinerary ? itineraryUrl(previous.itinerary,previous.itinerary.id) : previous.place.url;
  function matches(raw:string) {
    if (!previousHref) return false;
    const route=parseItinerary(raw);
    return (route ? itineraryUrl(route,route.id) : supportedMap(raw)?.href) === previousHref;
  }
  // An old map can be a Markdown link, a preview card, an autolink, or a plain URL.
  for (const match of body.matchAll(/\[(?:\\.|[^\]\\\n])*\]\(\s*(?:<([^>\n]+)>|(https?:\/\/[^)\s]+))(?:[ \t]+"[^"\n]*")?\s*\)|<(https?:\/\/[^>\s]+)>/gu)) {
    if (matches(match[1] ?? match[2] ?? match[3])) return body.slice(0,match.index) + link + body.slice(match.index + match[0].length);
  }
  for (const match of body.matchAll(/https?:\/\/[^\s<>()\[\]"'，。；！、]+/gu)) {
    const raw = match[0].replace(/[.,;!?]+$/, '');
    if (matches(raw)) return body.slice(0,match.index) + link + body.slice(match.index + raw.length);
  }
  throw Error('原地点已变化，请重新打开地点搜索。');
}
export function bodyMapLinks(body: string) {
  // Keep the title of an existing Markdown map link when re-opening its drawer.
  // Bare URLs and old preview cards still go through the product URL extractor.
  const labels = new Map<string, string>();
  for (const match of body.matchAll(/\[((?:\\.|[^\]\\\n])+)\]\(\s*(?:<([^>\n]+)>|(https?:\/\/[^)\s]+))/gu)) {
    const url = supportedMap(match[2] ?? match[3]);
    if (url && !labels.has(url.href)) labels.set(url.href, match[1].replace(/\\(.)/gu,'$1'));
  }
  return noteLinks(body).map(url => ({url,label:labels.get(url)}));
}
export function notePlaces(body: string): ReadingPlace[] {
  return bodyMapLinks(body).flatMap(({url,label}) => {
    const itinerary = parseItinerary(url);
    if (itinerary) return itinerary.stops;
    const place = linkedPlace(url,label);
    return place ? [place] : [];
  });
}

export interface ReadingLocation { place?: ReadingPlace; itinerary?: SavedItinerary; stopIndex?: number }
