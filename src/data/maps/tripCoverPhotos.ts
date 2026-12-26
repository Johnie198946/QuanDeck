import {localValues} from '../../integration/protectedStorage';
import {desktopHost} from '../../integration/desktop';
import {readGoogleNoteGuide} from '../../integration/googlePlacesFrame';
import {routeStops,type GoogleNotePoint,type PlaceGuide} from '../noteMap';
import type {TripItem} from '../tripPlan';
import {placesFromHeadings,savedMapContent} from './receiptMapData';
import {tripItemMap} from './tripMapData';

export type TripCoverPhoto=PlaceGuide['photos'][number];
type Item=Pick<TripItem,'title'|'body'|'map'|'images'|'place'|'routeAtlas'>;
const prefix='quandeck.trip-place-photos.v1';
const cache=new Map<string,{photos:TripCoverPhoto[];until:number}>();
const active=new Set<string>();
const queue:GoogleNotePoint[]=[];
const listeners=new Set<()=>void>();
let working=0,revision=0,restored=false;
const hour=3_600_000;

export function tripCoverPoint(item:Item):GoogleNotePoint|undefined {
  // The saved collection's ordered places identify its destination even when an older inferred route had a different last step.
  const original=item.map && routeStops(item.map).at(-1);
  if(original)return original;
  if(item.place)return item.place;
  const inferred=tripItemMap(item as TripItem);
  if(inferred)return routeStops(inferred).at(-1);
  const title=item.title.replace(/^[去往上](?=.{2,})/u,'').split(/[或｜|]/,1)[0].replace(/[。！!]+$/u,'').trim();
  if(title.length>72 || /[?？：:\n，,]/u.test(title))return;
  return placesFromHeadings('## '+title)[0];
}
export function photographUrl(url?:string,name='') {
  if(!url)return;
  try {
    const u=new URL(url),path=decodeURIComponent(u.pathname);
    if(u.protocol!=='https:' || u.username || u.password || u.searchParams.has('key'))return;
    if(/(?:^|\.)(?:maps\.googleapis\.com|maps\.gstatic\.com)$/.test(u.hostname) || /\/maps\/(?:api\/)?(?:staticmap|embed|vt)\b/i.test(path))return;
    if(/\.(?:svg|pdf)(?:[./]|$)|(?:^|[/_ .-])(?:logo|locator[_ -]?map|flag[_ -]of|coat[_ -]of[_ -]arms)(?:[/_ .-]|$)|\/(?:tiles?|staticmap)(?:[/?]|$)/i.test(path) || /路线示意|路線示意|地图预览|地圖預覽|路线图|路線圖|map preview|route diagram/i.test(name))return;
    return u.href;
  }catch{return;}
}
const pointKey=(p:GoogleNotePoint)=>JSON.stringify([p.placeId||'',p.label.toLocaleLowerCase().trim(),p.address||'',p.lat,p.lon]);
const reusable=(photo:TripCoverPhoto)=>/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//i.test(photo.url);
function restore() {
  if(restored)return; restored=true;
  try {
    const saved=JSON.parse(localValues.getItem(prefix)||'[]') as [string,{photos:TripCoverPhoto[];until:number}][];
    for(const [key,value] of saved)if(value.until>Date.now()&&value.photos.every(p=>reusable(p)&&photographUrl(p.url)))cache.set(key,value);
  }catch{/* External storage may be unavailable. */}
}
function remember() {
  try {
    const saved=Array.from(cache).flatMap(([key,{photos,until}])=>{
      const durable=photos.filter(reusable);
      return durable.length&&until>Date.now()?[[key,{photos:durable,until}]]:[];
    });
    localValues.setItem(prefix,JSON.stringify(saved.slice(-250)));
  }catch{/* The in-memory collector still serves the open workspace. */}
}
export const subscribeTripPhotos=(notify:()=>void)=>{listeners.add(notify);return ()=>{listeners.delete(notify);};};
export const tripPhotoRevision=()=>revision;
export function collectedTripPhotos(place?:GoogleNotePoint) {
  restore();
  if(!place)return [];
  const row=cache.get(pointKey(place));
  return row && row.until>Date.now() ? row.photos : [];
}
const commons='https://commons.wikimedia.org';
type CommonsFile={title:string;coordinates?:{lat:number;lon:number}[];imageinfo?:{thumburl?:string;mime?:string;descriptionurl?:string;extmetadata?:Record<string,{value:string}>}[]};
const nameWords=(s:string)=>s.toLowerCase().normalize('NFKD').replace(/\p{Mark}/gu,'').split(/[^\p{L}\p{N}]+/u)
  .filter(w=>w.length>1&&!['the','at','of','in','al','la','le','and'].includes(w));

// A text search can also return road maps, vehicles or unrelated places. Require the
// named place in the actual photograph's title and reject contradictory geotags.
async function commonsTripPhotos(place:GoogleNotePoint):Promise<TripCoverPhoto[]> {
  if(!place.label || place.label.length>150)return [];
  // An older Chinese collection used this local name, while the Commons files use its English name.
  const label=/^[萨薩]迪[亚亞]特海[滩灘]$/.test(place.label)?'Saadiyat Beach':place.label;
  const words=nameWords(label),hasPoint=Number.isFinite(place.lat)&&Number.isFinite(place.lon);
  if(!words.length)return [];
  const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',generator:'search',
    gsrsearch:label+' filetype:bitmap',gsrnamespace:'6',gsrlimit:'12',prop:'coordinates|imageinfo',iiprop:'url|mime|extmetadata',iiextmetadatafilter:'Artist|LicenseShortName',iiurlwidth:'400'});
  const response=await fetch(commons+'/w/api.php?'+params,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
  if(!response.ok)return [];
  const {query}=await response.json() as {query?:{pages?:CommonsFile[]}};
  return (query?.pages??[]).flatMap(file=>{
    const name=file.title.replace(/^File:/,'').replace(/_/g,' '),parts=nameWords(name);
    const info=file.imageinfo?.[0],photo=photographUrl(info?.thumburl,name);
    const pt=file.coordinates?.[0];
    if(!photo || !reusable({url:photo,credit:''}) || !/^image\/(jpeg|webp)$/.test(info?.mime||'') ||
      /\b(?:locator|logo|map|flag|diagram|route|vehicle|advertisement|supercar|rental|cocktail|burger|selfie)\b/i.test(name) ||
      !words.every(w=>parts.some(part=>part===w || (/\p{Script=Han}/u.test(w)&&part.includes(w)))) ||
      (hasPoint&&pt&&Math.hypot(pt.lat-place.lat!,(pt.lon-place.lon!)*Math.cos(place.lat!*Math.PI/180))>.035))return [];
    const artist=info?.extmetadata?.Artist?.value.replace(/<[^>]*>/g,'').trim();
    const license=info?.extmetadata?.LicenseShortName?.value;
    if(!artist || !license || !info?.descriptionurl?.startsWith(commons+'/wiki/File:'))return [];
    return [{photo:{url:photo,credit:artist+' · '+license,source:info.descriptionurl},
      score:parts.length-(pt&&hasPoint?3:0)}];
  }).sort((a,b)=>a.score-b.score).slice(0,3).map(row=>row.photo);
}

async function lookup(place:GoogleNotePoint) {
  const host=desktopHost();
  const matching=(guide?:PlaceGuide)=>guide?.photos.filter(p=>photographUrl(p.url)&&!/(?:^|[_ /])(?:locator[_ -]?map|flag[_ -]of|coat[_ -]of[_ -]arms)/i.test(p.url))||[];
  if(host?.googleNoteMapFrame) {
    try {
      const google=await readGoogleNoteGuide(route=>host.googleNoteMapFrame!(route),place,new AbortController().signal);
      const photos=matching(google);
      if(photos.length)return photos;
    }catch{/* A provider without photos can still have a matching Commons article. */}
  }
  const photos=matching(await host?.notePlaceGuide?.({...place,wikiOnly:!!host.googleNoteMapFrame}).catch(()=>undefined));
  return photos.length?photos:commonsTripPhotos(place);
}
function drain() {
  while(working<2 && queue.length) {
    const place=queue.shift()!,key=pointKey(place);
    working++;
    void lookup(place).catch(()=>[]).then(photos=>{
      cache.set(key,{photos,until:Date.now()+(photos.length?(photos.some(reusable)?30*24*hour:hour):5*60_000)});
      if(photos.some(reusable))remember();
      revision++;listeners.forEach(notify=>notify());
    }).finally(()=>{active.delete(key);working--;drain();});
  }
}
export function collectTripPhoto(place?:GoogleNotePoint) {
  if(!place || typeof window==='undefined' || !navigator.onLine)return;
  restore();
  const key=pointKey(place);
  if((cache.get(key)?.until??0)>Date.now() || active.has(key))return;
  active.add(key);queue.push(place);drain();
}
export function collectMissingTripPhoto(item:Item) {
  if(item.images.some(image=>image.file || photographUrl(image.url,image.name)))return;
  const point=tripCoverPoint(item);
  if(point && !photographUrl(point.photo?.url) && !point.receiptPhotos?.some(url=>photographUrl(url)))collectTripPhoto(point);
}
export function collectMapPhoto(text:string,map?:TripItem['map'],title?:string) {
  const found=map ? routeStops(map) : undefined;
  if(found?.length){collectTripPhoto(found.at(-1));return;}
  const saved=savedMapContent(text);
  for(const route of saved.routes)collectTripPhoto(routeStops(route).at(-1));
  saved.places.forEach(collectTripPhoto);
  if(!saved.routes.length && !saved.places.length) {
    const candidates=placesFromHeadings(text);
    if(title && !candidates.length)candidates.push(...placesFromHeadings('## '+title));
    for(const place of candidates)if(!place.receiptPhotos?.some(url=>photographUrl(url)))collectTripPhoto(place);
  }
}
