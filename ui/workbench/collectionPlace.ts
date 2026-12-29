import {isAmapHost,linkedPlace} from '../../src/data/maps/readingPlace';
import {fieldLocation} from '../../src/data/maps/tripWhere';
import type {GoogleNotePoint} from '../../src/data/noteMap';
import {travelMapsUrl} from '../../src/data/travelRoute';

// Only use the picked cover while it still belongs to this exact link.
export function collectionStop(url:string,point?:GoogleNotePoint){
  const selected=point&&fieldLocation({...point,locationType:point.kind});
  return selected&&travelMapsUrl(selected)===url?selected:undefined;
}

/** Only an explicit map link in the saved material may create a place card. */
export function collectionPlace(text:string) {
  const first=text.trim().split('\n')[0]?.trim()??'';
  const markdown=/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/iu.exec(first);
  const raw=markdown?.[2]??first;
  const place=linkedPlace(raw,markdown?.[1]);
  if(!place?.url)return;
  const url=new URL(place.url),host=url.hostname,query=url.searchParams;
  const google=host==='maps.google.com' || host==='google.com' || host==='www.google.com';
  const osm=host==='openstreetmap.org'||host==='www.openstreetmap.org';
  let point=place.lat!==undefined && place.lon!==undefined?place.lat+', '+place.lon:undefined;
  if(!point){
    const coordinates=(isAmapHost(host)?query.get('position'):host==='maps.apple.com'?query.get('coordinate'):null)?.split(',');
    if(coordinates?.length===2 && coordinates.every(n=>/^-?\d+(?:\.\d+)?$/u.test(n.trim()))){
      const [a,b]=coordinates.map(Number),[lat,lon]=isAmapHost(host)?[b,a]:[a,b];
      if(Math.abs(lat)<=90 && Math.abs(lon)<=180)point=lat+', '+lon;
    }
  }
  let name=query.get('name')||query.get('address')||query.get('keyword')||query.get('query')||query.get('q')||'';
  if(!name && google && url.pathname.startsWith('/maps/place/')){
    try{name=decodeURIComponent(url.pathname.split('/')[3]).replace(/\+/gu,' ');}catch{/* Malformed path keeps the source link only. */}
  }
  if(!point && !name && !((osm && /^\/(node|way|relation)\/\d+\/?$/u.test(url.pathname)) ||
      (host==='maps.app.goo.gl' || host==='surl.amap.com') && url.pathname.length>1))return;
  if(osm && !point && !/^\/(node|way|relation)\/\d+\/?$/u.test(url.pathname))return;
  if(google && host!=='maps.google.com' && !/^\/maps(?:\/|$)/u.test(url.pathname))return;
  if (isAmapHost(host) && host!=='surl.amap.com' &&
      !/^\/(?:marker|search|place|detail)(?:\/|$)/u.test(url.pathname) &&
      !/^\/ssr\/place\/[a-z0-9]+(?:\/poi_detail)?\/?$/iu.test(url.pathname))return;
  const provider=osm?'OpenStreetMap':isAmapHost(host)?'高德地图':host==='maps.apple.com'?'Apple 地图':'Google 地图';
  const label=markdown?.[1] || (name && !/^-?[\d.]+\s*,\s*-?[\d.]+$/u.test(name)?name:undefined);
  return {url:url.href,provider,label:label?.slice(0,180),point};
}
