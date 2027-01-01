import photos from './landmarks/catalog.json';
import areaPhotos from './areaPhotos.json';
import {destinationArea} from '../../../desktop/app/travel-query.mjs';
import {areaKind,areaReference,isAreaPoint} from '../../../src/data/maps/areaReference';
import {catalogPhoto} from '../../../src/data/maps/placeMedia';
import mosqueUrl from './abu-dhabi-mosque.webp';
import type { ReadingPlace } from '../../../src/data/maps/readingPlace';
import type {StudioPlace} from '../../../src/data/travelStudio';

export type PlacePhoto = { url:string; caption:string; credit:string; source:string; license?:string; licenseUrl?:string };
const mosque:PlacePhoto = {
  url:mosqueUrl, caption:'谢赫扎耶德大清真寺', credit:'Sumit Kshirsagar',
  source:'https://www.pexels.com/photo/courtyard-of-the-sheikh-zayed-grand-mosque-in-abu-dhabi-16064276/',
  license:'Pexels 许可', licenseUrl:'https://www.pexels.com/license/',
};
const normal = (s:string) => s.normalize('NFKC').trim().toLocaleLowerCase();
const abuDhabi = new Set(['阿布扎比','阿布扎比市','阿布達比','阿布達比市','阿布紮比','abu dhabi','abu dhabi city','أبوظبي','أبو ظبي']);
function distance(place:ReadingPlace,lat:number,lon:number) {
  return Math.hypot(place.lat!-lat,(place.lon!-lon)*Math.cos(lat*Math.PI/180));
}
// URLs point at packaged thumbnails. Only the browser-selected image is decoded.
const thumbnails=import.meta.glob<string>('./landmarks/*.jpg',{eager:true,import:'default'});
const bundledPhotos=new Set([mosqueUrl,...Object.values(thumbnails)]);
export const packagedPhoto=(url:string)=>bundledPhotos.has(url);
const names=new Map(photos.flatMap(p=>[p.label,...p.aliases].map(name=>[normal(name),p] as const)));
// Name and municipality have already been matched to a unique subject.
// Coordinates, when present, must still agree with that landmark.
export function subjectPhoto(name:string,place:StudioPlace){
  const photo=names.get(normal(name));
  if(!photo)return;
  const {point}=place;
  const pinned=point.lat!=null||point.lon!=null;
  // A park boundary and its guide point need not share a centre. Authorize
  // that view only for the reviewed polygon, name and snapshot geometry.
  const area=photo.mappedArea;
  if(area&&point.openSource?.startsWith('https://www.openstreetmap.org/')){
    if(!place.profile.catalogAt||point.openSource!==area.source||place.kind!==area.kind||
      place.name!==photo.label||place.local!==area.label||place.region!=='日本·'+photo.region||
      !Number.isFinite(point.lat)||!Number.isFinite(point.lon)||distance(point,area.lat,area.lon)*111320>8)return;
    return landmarkPhoto(photo);
  }
  if(pinned&&(!Number.isFinite(point.lat)||!Number.isFinite(point.lon)||
    distance(point,photo.lat,photo.lon)*111320>130))return;
  return landmarkPhoto(pinned?{label:name,lat:point.lat,lon:point.lon}:photo);
}
export function landmarkPhoto(place:ReadingPlace):PlacePhoto|undefined {
  const photo=names.get(normal(place.label));
  if(photo && distance(place,photo.lat,photo.lon)<.014){
    const {credit,license,licenseUrl,source}=photo;
    return {url:thumbnails['./landmarks/'+photo.image],credit,license,licenseUrl,source,caption:photo.label};
  }
  if (abuDhabi.has(normal(place.label)) && distance(place,24.46,54.37)<0.30) return mosque;
}
export function catalogVisual(place:ReadingPlace):PlacePhoto|undefined{
  const p=catalogPhoto(place.catalogPhoto);
  if(p)return {url:p.url,source:p.page,caption:p.caption,credit:p.credit,license:p.lic,licenseUrl:p.license};
}
// Offline art is a photograph captioned with its own subject. This never
// creates a destination or supplies a pin for the city that contains it.
export function areaLandmark(place:ReadingPlace):PlacePhoto|undefined{
  if(place.personalPin||place.openSource&&!isAreaPoint(place)||
    (place.placeId||place.locationType)&&!areaKind(place.locationType))return;
  if(place.lat!=null||place.lon!=null){
    const ref=areaReference(place.label);
    if(!ref||place.lat==null||place.lon==null||distance(place,ref.lat,ref.lon)>.5)return;
  }
  const area=destinationArea(place.label),name=area?.city||normal(place.label);
  const subjects:Record<string,string>={'京都':'京都塔','大阪':'大阪城','东京':'东京晴空塔','日本':'东京塔','上海':'上海站','上海市':'上海站','shanghai':'上海站'};
  const subject=names.get(subjects[name]);
  if(subject&&!(place.lat!=null&&place.lon!=null&&name!=='日本'&&distance(place,subject.lat,subject.lon)>.5))return landmarkPhoto(subject);
  const photoName=areaReference(place.label)?.subject||name;
  if(!area||!Object.prototype.hasOwnProperty.call(areaPhotos,photoName))return;
  // Only exact, closed-vocabulary areas have a public Commons reference.
  // These are thumbnails linked to the licensed file, not a venue locator.
  const [path,width,credit,license,terms]=areaPhotos[photoName as keyof typeof areaPhotos];
  const file=String(path).split('/').pop()!;
  return {url:'https://thumb.wikimedia.org/wikipedia/commons/thumb/'+path+'/'+width+'px-'+file,
    caption:photoName+' · 城市风貌',credit:String(credit),source:'https://commons.wikimedia.org/wiki/File:'+file,
    license:String(license),licenseUrl:'https://creativecommons.org/'+terms};
}
export const photoKey = (p:ReadingPlace) => JSON.stringify([p.label,p.lat,p.lon]);
type QueryPage = { title:string; pageimage?:string; thumbnail?:{source:string}; pageprops?:{disambiguation?:string}; coordinates?:{lat:number;lon:number}[] };
type WikiResponse = {query?:{pages?:QueryPage[]; normalized?:TitlePair[]; converted?:TitlePair[]; redirects?:TitlePair[]}};
type TitlePair = {from:string;to:string};

// Chinese Maps labels for Japanese rail stations often lead to a
// disambiguation page with no coordinates. Keep operator qualifiers and
// require a nearby, geotagged article before showing its photograph.
function railTitle(place:ReadingPlace){
  const {lat,lon}=place;
  if(lat===undefined||lon===undefined || lat<30 || lat>46 || lon<129 || lon>146)return;
  const parts=place.label.normalize('NFKC').trim().match(/^(.+?)(?:车站|車站|站|駅)?\s*\((阪急|阪神|JR|京阪|南海|近鉄|近铁|京都市営地下鉄)\)$/u);
  if(!parts && !/(?:车站|車站|站|駅)$/u.test(place.label))return;
  const name=(parts?.[1]??place.label.replace(/(?:车站|車站|站|駅)$/u,''))
    .replace(/宫/g,'宮').replace(/户/g,'戸').replace(/东/g,'東').replace(/桥/g,'橋').replace(/滨/g,'浜').replace('三之宮','三ノ宮');
  return name+'駅'+(parts?' ('+parts[2].replace('近铁','近鉄')+')':'');
}

async function articles(site:string, places:ReadingPlace[], signal:AbortSignal) {
  const titleFor=(p:ReadingPlace)=>site==='https://ja.wikipedia.org' ? railTitle(p)??p.label : p.label;
  const titles=[...new Set(places.map(titleFor))].join('|');
  const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',redirects:'1',converttitles:'1',titles,
    prop:'coordinates|pageimages|pageprops',piprop:'name|thumbnail',pilicense:'free',pithumbsize:'250'});
  const response=await fetch(site+'/w/api.php?'+params, {signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) return [];
  const {query}=await response.json() as WikiResponse;
  const aliases=new Map([...query?.normalized??[],...query?.converted??[],...query?.redirects??[]].map(pair=>[normal(pair.from),normal(pair.to)]));
  const results:[string,PlacePhoto][]=[];
  for (const place of places) {
    let title=normal(titleFor(place));
    for(let i=0;i<aliases.size && aliases.has(title);i++) title=aliases.get(title)!;
    const page=query?.pages?.find(p=>normal(p.title)===title);
    const point=page?.coordinates?.[0], url=page?.thumbnail?.source, file=page?.pageimage;
    if (!point || distance(place,point.lat,point.lon)>(railTitle(place)?.length ? .008 : .045) || !page || 'disambiguation' in (page.pageprops??{}) || !file || !url) continue;
    if (!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(url) || !/\.(?:jpe?g|webp)$/i.test(file) ||
      /(?:\b(?:map|flag|logo|seal|coat of arms)\b|地图|地圖|旗帜|旗幟)/i.test(file.replace(/_/g,' '))) continue;
    const source='https://commons.wikimedia.org/wiki/'+encodeURIComponent('File:'+file);
    results.push([photoKey(place),{url,caption:page.title,credit:'Wikimedia Commons',source}]);
  }
  return results;
}

const cached=new Map<string,PlacePhoto>();
export function cachedPlacePhoto(place:ReadingPlace) {
  return cached.get(photoKey(place));
}

// Only public provider results are sent to the article service. Never send a note or raw user query.
export async function searchResultPhotos(places:ReadingPlace[],signal:AbortSignal,onReady?:(photos:Map<string,PlacePhoto>)=>void) {
  const candidates=places.slice(0,5).filter(p=>!cachedPlacePhoto(p) && !landmarkPhoto(p) && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    p.label.length>0 && p.label.length<=200 && !/[|#]/.test(p.label));
  const han=candidates.filter(p=>/\p{Script=Han}/u.test(p.label));
  const other=candidates.filter(p=>!han.includes(p));
  const rail=han.filter(p=>railTitle(p));
  const sources:[string,ReadingPlace[]][]=[['https://zh.wikipedia.org',han.filter(p=>!rail.includes(p))],
    ['https://ja.wikipedia.org',rail],['https://en.wikipedia.org',other]];
  const groups=await Promise.all(sources.map(async ([site,group])=>{
    if(!group.length)return [];
    const photos=await articles(site,group,signal).catch(()=>[]);
    if(signal.aborted)return [];
    for(const [key,photo] of photos){
      if(cached.size>=96)cached.delete(cached.keys().next().value!);
      cached.set(key,photo);
    }
    if(photos.length)onReady?.(new Map(photos));
    return photos;
  }));
  return new Map(groups.flat());
}
