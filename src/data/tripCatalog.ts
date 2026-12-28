import pages from '../../desktop/app/travel-atlas.json';
import {hasSecret} from './chat/privacy';
import {selectedPlace} from './tripEdits';
import type {StudioPlace} from './travelStudio';

// A shared, local projection of the same reviewed catalogue pages used in
// the main process. Do not send pasted excerpts, file contents or URLs.
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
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
    add(place,row.alias);
  }
  return matched.sort((a,b)=>a.rank-b.rank||b.name.length-a.name.length)
    .filter((r,i,all)=>!exact||!all.some((other,j)=>j!==i&&other.name&&
       (other.name===r.name||other.name.includes(r.name)&&other.rank<=r.rank&&other.rank+other.name.length>=r.rank+r.name.length)))
    .slice(0,exact?16:6).map(r=>r.p);
}
