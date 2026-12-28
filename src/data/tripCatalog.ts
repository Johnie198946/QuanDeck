import pages from '../../desktop/app/travel-atlas.json';
import {pastedShare,shareSite} from './notePaste';
import {publicImageLink} from './publicImageLink';
import {hasSecret} from './chat/privacy';
import {selectedPlace} from './tripEdits';
import type {StudioPlace} from './travelStudio';

// A shared, local projection of the same reviewed catalogue pages used in
// the main process. Do not send pasted excerpts, file contents or URLs.
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'')
  .replace(/hirayuonsen/gu,'平汤温泉').replace(/shinhotakaonsen/gu,'新穗高温泉');
// A reviewed article title supplies an alternate spelling (including
// English and Japanese). Never treat arbitrary links, captions or URLs
// embedded in query strings as aliases.
function article(url:URL){
  if(!/^(en|ja|zh)\.wikipedia\.org$/.test(url.host)||!url.pathname.startsWith('/wiki/'))return '';
  return decodeURIComponent(url.pathname.slice(6)).replace(/_/g,' ').trim();
}
const atlas=[...new Map(Object.values(pages).flat().map(p=>[p.source,p])).values()].map(row=>{
  const url=new URL(row.source);
  return {...row,alias:article(url),path:url.origin+url.pathname};
});
const bySource=new Map(atlas.map(row=>[row.path,row]));
const fresh=(row:typeof atlas[number])=>row.recorded*1000>=Date.now()-180*86400000;

function fromRow(row:typeof atlas[number]){
    const place=selectedPlace({label:row.local||row.name,address:row.region+' '+(row.local||row.name),
      lat:row.point[1],lon:row.point[0],openSource:row.source},row.region,[],'atlas');
    place.name=row.name;
    place.kind=row.kind;
    place.summary=place.profile.play=row.play;
    place.profile.photos=[row.photo];
    place.profile.fit={reason:row.reason};
    place.profile.catalogAt=new Date(row.recorded*1000).toISOString();
    place.sources=[['atlas',row.name,row.source]];
    place.profile.sources='atlas';
    place.added={lookup:false};
    return place;
}
export function matchTripPlaces(text:string,current:StudioPlace[],exact=false){
  const input=text.trim().slice(0,50000);
  if(!input||hasSecret(input))return [];
  // Fragments, credentials and arbitrary query parameters are not POI names.
  const q=clean(input.replace(/https?:\/\/\S+/gi,link=>{
    try{
      const url=new URL(link);
      if(url.protocol!=='https:'||url.username||url.password)return ' ';
      const known=bySource.get(url.origin+url.pathname);
      return ' '+(known&&fresh(known)?known.name:article(url))+' ';
    }catch{return ' '}
  }));
  if(q.length<2)return [];
  const matched:{p:StudioPlace;rank:number;name:string}[]=[];
  const names=new Set<string>();
  function add(p:StudioPlace,alias=''){
    const key=clean(p.name)+'|'+clean(p.region);
    if(names.has(key))return;
    const label=[p.name,p.local,alias].map(clean).filter(v=>v.length>1&&q.includes(v)).sort((a,b)=>b.length-a.length)[0];
    if(!label&&(exact||!clean([p.name,p.local,alias,p.region,p.kind,p.summary].join('·')).includes(q)))return;
    if(exact&&label&&/(?:不要去|别去|不去|排除|避开)$/.test(q.slice(0,q.indexOf(label))))return;
    names.add(key);
    matched.push({p,rank:label?q.indexOf(label):q.length,name:label||''});
  }
  current.forEach(p=>add(p));
  for(const row of atlas){
    if(!fresh(row))continue;
    if(![row.name,row.local,row.alias].some(v=>v&&q.includes(clean(v)))&&
      (exact||!clean([row.name,row.local,row.alias,row.region,row.kind,row.play].join('·')).includes(q)))continue;
    const existing=current.find(p=>p.point.openSource===row.source||p.name===row.name&&p.region===row.region);
    if(existing){add(existing,row.alias);continue}
    const place=fromRow(row);
    add(place,row.alias);
  }
  return matched.sort((a,b)=>a.rank-b.rank||b.name.length-a.name.length)
    .filter((r,i,all)=>!exact||!all.some((other,j)=>j!==i&&other.name&&
       (other.name===r.name||other.name.includes(r.name)&&other.rank<=r.rank&&other.rank+other.name.length>=r.rank+r.name.length)))
    .slice(0,exact?16:6).map(r=>r.p);
}

export function distanceKm(a:StudioPlace,b:StudioPlace){
  const {lat:y,lon:x}=a.point,{lat:t,lon:u}=b.point;
  if(y==null||x==null||t==null||u==null||![x,y,t,u].every(Number.isFinite))return Infinity;
  const rad=Math.PI/180;
  const h=Math.sin((t-y)*rad/2)**2+Math.cos(y*rad)*Math.cos(t*rad)*Math.sin((u-x)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function mapCandidates(query:string,places:StudioPlace[],center?:StudioPlace,radius=5){
  if(!center)return matchTripPlaces(query,places);
  if(hasSecret(query)||!Number.isFinite(radius)||radius<=0)return [];
  const found=new Map<string,{p:StudioPlace;km:number}>();
  const terms=clean(query).split(/[、,，]/u).filter(Boolean);
  function add(p:StudioPlace,alias=''){
    const km=distanceKm(center!,p);
    if(km>radius||p.key===center!.key||p.point.openSource&&p.point.openSource===center!.point.openSource)return;
    const key=p.point.openSource||clean(p.name+p.region);
    if(found.has(key)||km<.01&&clean(p.name)===clean(center!.name))return;
    const text=clean([p.name,p.local,p.kind,p.summary,p.region,alias].join(' '));
    if(terms.some(t=>!text.includes(t)))return;
    found.set(key,{p,km});
  }
  places.forEach(p=>add(p));
  for(const row of atlas){
    if(!fresh(row))continue;
    const existing=places.find(p=>p.point.openSource===row.source||p.name===row.name&&p.region===row.region);
    add(existing??fromRow(row),row.alias);
  }
  return [...found.values()].sort((a,b)=>a.km-b.km).slice(0,12).map(r=>r.p);
}

// Keep platform redirects in the main-process reader. No fetched copy becomes
// a message, or a public catalogue submission. Preserve the user's original URL.
export function tripShare(text:string){
  const share=pastedShare(text);
  if(!share||!publicImageLink(share.url))return;
  const link=new URL(share.url);
  const site=shareSite(link.href);
  const hitou=['www.hitou.or.jp','hitou.or.jp'].includes(link.hostname);
  if(!hitou&&site!=='抖音'&&site!=='小红书')return;
  return {...share,site:hitou?'日本秘汤守护协会':site,hitou};
}

function inn(url:string,detected:string,current:StudioPlace[]){
  const link=new URL(url);
  const provider=link.pathname.startsWith('/provider/')&&link.searchParams.get('providerId');
  const known=provider==='640'||link.pathname==='/hotel'&&link.searchParams.get('planId')==='432';
  // A name is only a candidate. Do not give a hotel the coordinates of
  // the hot-spring district, even when both appear on the same page.
  const title=detected.split('\n')[0]?.trim();
  const name=known?'槍見館':provider&&/^\d{1,8}$/.test(provider)&&title?.match(/(?:^|\s)([一-龠々ぁ-んァ-ヶーA-Za-z0-9・]{2,32}(?:荘|館|旅館|ホテル|の宿|庵|亭|宿))(?=\s|[｜|]|$)/u)?.[1];
  if(!name||hasSecret(name))return;
  const ref=known?'https://www.hitou.or.jp/provider/map?providerId=640':
    'https://www.hitou.or.jp/provider/map?providerId='+provider;
  const prior=current.find(p=>p.sources.some(s=>s[2]===ref));
  if(prior)return prior;
  const area=known?'日本·岐阜·奥飞驒':'日本';
  const p=selectedPlace({label:name,address:known?'岐阜県高山市奥飛騨温泉郷神坂587番地':name},area,[],'local');
  p.kind='住宿';p.sources=[['inn',name,ref]];p.profile.sources='inn';
  p.summary=p.profile.play=known?'新穂高温泉的温泉旅馆。查看协会原页核对交通和住宿条件。':'来自日本秘汤守护协会，地址和住宿条件请在原页核实。';
  return p;
}

export function capturePlaces(body:string,url:string,detected:string,current:StudioPlace[]){
  const share=tripShare(url);
  const hotel=share?.hitou&&inn(share.url,detected,current);
  const hits=matchTripPlaces([body,share?.hitou?'':url,detected].join('\n'),current,true);
  return hotel?[hotel,...hits.filter(p=>p.name!==hotel.name&&p.local!==hotel.name)].slice(0,16):hits;
}
