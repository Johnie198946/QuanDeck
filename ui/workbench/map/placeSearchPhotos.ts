import mosqueUrl from './abu-dhabi-mosque.webp';
import type { ReadingPlace } from '../../../src/data/maps/readingPlace';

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
export function landmarkPhoto(place:ReadingPlace) {
  if (abuDhabi.has(normal(place.label)) && distance(place,24.46,54.37)<0.30) return mosque;
}
export const photoKey = (p:ReadingPlace) => JSON.stringify([p.label,p.lat,p.lon]);
type QueryPage = { title:string; pageimage?:string; thumbnail?:{source:string}; pageprops?:{disambiguation?:string}; coordinates?:{lat:number;lon:number}[] };
type WikiResponse = {query?:{pages?:QueryPage[]; normalized?:TitlePair[]; converted?:TitlePair[]; redirects?:TitlePair[]}};
type TitlePair = {from:string;to:string};

async function articles(site:string, places:ReadingPlace[], signal:AbortSignal) {
  const titles=[...new Set(places.map(p=>p.label))].join('|');
  const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',origin:'*',redirects:'1',converttitles:'1',titles,
    prop:'coordinates|pageimages|pageprops',piprop:'name|thumbnail',pilicense:'free',pithumbsize:'330'});
  const response=await fetch(site+'/w/api.php?'+params, {signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) return [];
  const {query}=await response.json() as WikiResponse;
  const aliases=new Map([...query?.normalized??[],...query?.converted??[],...query?.redirects??[]].map(pair=>[normal(pair.from),normal(pair.to)]));
  const results:[string,PlacePhoto][]=[];
  for (const place of places) {
    let title=normal(place.label);
    for(let i=0;i<aliases.size && aliases.has(title);i++) title=aliases.get(title)!;
    const page=query?.pages?.find(p=>normal(p.title)===title);
    const point=page?.coordinates?.[0], url=page?.thumbnail?.source, file=page?.pageimage;
    if (!point || distance(place,point.lat,point.lon)>0.1 || !page || 'disambiguation' in (page.pageprops??{}) || !file || !url) continue;
    if (!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(url) || !/\.(?:jpe?g|webp)$/i.test(file) ||
      /(?:\b(?:map|flag|logo|seal|coat of arms)\b|地图|地圖|旗帜|旗幟)/i.test(file.replace(/_/g,' '))) continue;
    const source='https://commons.wikimedia.org/wiki/'+encodeURIComponent('File:'+file);
    results.push([photoKey(place),{url,caption:page.title,credit:'Wikimedia Commons',source}]);
  }
  return results;
}

// Only public provider results are sent to the article service. Never send a note or raw user query.
export async function searchResultPhotos(places:ReadingPlace[],signal:AbortSignal) {
  const candidates=places.slice(0,5).filter(p=>!landmarkPhoto(p) && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    p.label.length>0 && p.label.length<=200 && !/[|#]/.test(p.label));
  const han=candidates.filter(p=>/\p{Script=Han}/u.test(p.label));
  const other=candidates.filter(p=>!han.includes(p));
  const sources:[string,ReadingPlace[]][]=[['https://zh.wikipedia.org',han],['https://en.wikipedia.org',other]];
  const groups=await Promise.all(sources.map(async ([site,group])=>{
    return group.length ? articles(site,group,signal).catch(()=>[]) : [];
  }));
  return new Map(groups.flat());
}
