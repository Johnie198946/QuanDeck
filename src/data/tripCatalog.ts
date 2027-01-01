import {pinnedAlias,placeCharacters} from '../../desktop/app/travel-place-names.mjs';
import {catalogCardCover,protectedCover} from './tripCardCovers';
import {timeRefs} from '../../desktop/app/travel-timing.mjs';
import {areaOf,articleAlias as article,atlasLabels,destinationArea,freshPlace as fresh,textKey as clean} from '../../desktop/app/travel-query.mjs';
import {lookupTripPlaces,type AtlasReader,type AtlasReply,type AtlasRow} from './tripAtlas';
import {pastedShare,shareSite} from './notePaste';
import {publicImageLink} from './publicImageLink';
import {hasSecret} from './chat/privacy';
import {selectedPlace} from './tripEdits';
import type {StudioPlace,StudioResult,TravelPhotoRef} from './travelStudio';

// Only filter what the reader can already see on the card and its detail
// sheet. Never turn a saved-list filter into a provider query or a join.
const filterText=(text:string)=>placeCharacters(text.normalize('NFKC').toLowerCase()).replace(/開/gu,'开');
export function placeFilter(query:string){
  const terms=[...new Set(filterText(query).split(/\s+/u).filter(Boolean))];
  return (p:StudioPlace)=>{
    if(!terms.length)return true;
    const fields=filterText([p.name,p.local,p.region,p.kind,p.summary,p.profile.address,p.profile.fit?.reason].join('\n'));
    return terms.every(term=>fields.includes(term));
  };
}

// Only offer a name to the person who typed it. It cannot establish an
// area, a match between cards, or a second query without their selection.
export function catalogNameHint(question:string){
  if(!/^\p{Script=Han}{2,6}$/u.test(question)||destinationArea(question))return;
  let hint:ReturnType<typeof destinationArea>;
  for(const label of atlasLabels){
    if(!label.startsWith(question)&&!label.endsWith(question))continue;
    const area=destinationArea(label);
    if(!area||area.city===area.country)continue;
    if(hint&&(area.city!==hint.city||area.country!==hint.country))return;
    hint=area;
  }
  return hint;
}

export function catalogSource(c:NonNullable<StudioResult['catalog']>){
  if(c.providers?.includes('open'))return c.providers.includes('cloud')?'共享地点库与本机地图':'本机 OpenStreetMap';
  return c.local?'本机地点库':c.outline?.local?'地点库及本机快照':'共享地点库';
}

export function catalogSummary(c:NonNullable<StudioResult['catalog']>){
  return (c.providers?.length===2?catalogSource(c)+'合并后共 ':'从'+catalogSource(c)+'取回 ')+c.reused+' 张卡片';
}

// Keep the server's order across the map and the gallery. A name alone
// might recur in more than one city. Only project the selected turn.
export function searchRound(places:StudioPlace[],batch:StudioResult){
  const order=new Map<string,number>();
  const key=(name:string,region:string)=>JSON.stringify([name,region]);
  batch.shape.places.forEach(([,name,region,,,,local],i)=>{
    order.set(key(name,region),i);
    if(local)order.set(key(local,region),i);
  });
  const rank=(p:StudioPlace)=>order.get(key(p.name,p.region))??order.get(key(p.local,p.region))??Infinity;
  return places.filter(p=>p.turn===batch.requestId||p.rounds?.includes(batch.requestId))
    .sort((a,b)=>rank(a)-rank(b));
}

// Project validated server rows into the existing editable trip model.
// No new subject may be inferred from a clipping that only mentions a theme.
function fromRow(row:AtlasRow){
    const place=selectedPlace({label:row.local||row.name,address:row.region+' '+(row.local||row.name),
      lat:row.point?.[1],lon:row.point?.[0],openSource:row.source},row.region,[],'atlas');
    place.name=row.name;
    place.kind=row.kind;
    place.summary=place.profile.play=row.play;
    place.profile.photos=row.photo?[row.photo]:[];
    place.profile.fit={reason:row.reason};
    place.profile.catalogAt=new Date(row.recorded*1000).toISOString();
    place.sources=[['atlas',row.name,row.source]];
    if(row.localPicturesOnly)place.profile.localPicturesOnly=true;
    if(/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9]\d*$/.test(row.source)){
      if(place.point.lat!=null&&place.point.lon!=null)place.point.openSource=row.source;
      if(row.address)place.point.address=place.profile.address=row.address;
      place.profile.hours=row.hours||'';
      place.profile.tips=row.tips||'';
      place.sources.push(['odbl','© OpenStreetMap contributors · ODbL 1.0','https://www.openstreetmap.org/copyright']);
    }
    if(row.timing){
      place.profile.timing=row.timing;
      timeRefs(row.timing).forEach((ref,i)=>place.sources.push(['time'+i,'时间依据 · '+row.name,ref]));
    }
    place.profile.sources=place.sources.map(s=>s[0]).join(',');
    place.added={lookup:false};
    return place;
}
function existingRow(row:AtlasRow,current:StudioPlace[]){
  const old=catalogMatch(row,current);
  if(!old||!row.timing||old.point.openSource!==row.source||old.capture?.pin||
    old.capture?.fields.some(f=>f==='hours'||f==='address')||
    (old.profile.timing?.checked??0)>=row.timing.checked)return old;
  const extra=fromRow(row).sources.filter(s=>!old.sources.some(ref=>ref[2]===s[2]));
  return {...old,profile:{...old.profile,timing:row.timing},sources:[...old.sources,...extra]};
}
export function atlasPlace(row:AtlasRow,current:StudioPlace[]){
  if(fresh(row))return existingRow(row,current)??fromRow(row);
}

// A search is a temporary view. Reuse existing card identities even if
// a recommendation spells the same area as 日本·京都府·京都市.
function catalogMatch(row:AtlasRow,places:StudioPlace[]){
  const region=areaOf(row.region);
  // 「京都岚山」 and 「岚山」 may both be used in the same conversation.
  // Only strip a confirmed regional prefix. Respect private pins, exact
  // coordinates and conflicting public sources before matching a label.
  const local=(value:string)=>{
    const name=clean(value);
    return region&&name.startsWith(region)&&name.length>=region.length+2?name.slice(region.length):name;
  };
  const labels=[row.name,row.local].filter(Boolean).map(local);
  const matches=places.filter(p=>{
    const {openSource,lat,lon,personalPin}=p.point;
    if(personalPin||p.capture?.pin||p.point.placeId)return false;
    // A row without a pin still has an article. Keep distinct article and
    // OSM identities separate, including two stores with the same label.
    const ref=openSource||p.sources.find(s=>s[0]==='atlas')?.[2];
    if(ref&&ref!==row.source)return !!p.profile.catalogAt&&!p.capture&&
      pinnedAlias({...p,source:ref,x:lon??undefined,y:lat??undefined},{...row,x:row.point?.[0],y:row.point?.[1]});
    if(p.region!==row.region&&(!region||areaOf(p.region)!==region))return false;
    if(![p.name,p.local].some(name=>name&&labels.includes(local(name))))return false;
    if(row.point&&lat!=null&&lon!=null){
      if(Math.hypot(lat-row.point[1],lon-row.point[0])>.0005)return false;
      if(lat===row.point[1]&&lon===row.point[0])return true;
    }
    return ref===row.source||p.sources.some(s=>s[2]===row.source)||
      !!row.address&&!!p.profile.address&&clean(row.address)===clean(p.profile.address);
  });
  if(matches.length===1)return matches[0];
}

export type CatalogBatch={
  fresh:StudioPlace[];known:StudioPlace[];nextPage?:number;resumeTarget?:number;
  knownCovers?:ReadonlyMap<string,TravelPhotoRef>;
  city?:string;around?:string;notice?:string;filtered?:boolean;unavailable?:boolean;issue?:AtlasReply['issue'];unrecognized?:boolean;
};

// A saved online card can match the same map object in an offline search.
// The search and its detail sheet get a restricted view of that card. Never
// mutate the original, re-enable lookup or use its remote photo references.
export function catalogView(result:StudioPlace,current?:StudioPlace):StudioPlace{
  if(!current||!result.profile.localPicturesOnly||current.profile.localPicturesOnly)return current??result;
  return {...current,profile:{...current.profile,localPicturesOnly:true,
    photos:protectedCover(current)?[]:result.profile.photos.filter(p=>p.localOnly),photoLinks:undefined,streetScene:undefined}};
}

export async function searchCatalog(question:string,area:string,places:StudioPlace[],read:AtlasReader|undefined,
  active:()=>boolean,prior?:CatalogBatch):Promise<CatalogBatch>{
  if(prior&&prior.nextPage===undefined&&!prior.unavailable)return prior;
  const freshPlaces=[...prior?.fresh??[]],known=[...prior?.known??[]];
  const covers=new Map(prior?.knownCovers);
  let page=prior?.nextPage??0;
  // Fill the initial pane across known results. On scroll, stop at the
  // first useful page so an excluded row cannot double the photo burst.
  const target=prior?.resumeTarget??(freshPlaces.length?freshPlaces.length+1:6);
  let batch:CatalogBatch={...prior,fresh:freshPlaces,known,unavailable:false,issue:undefined};
  // Skip seen-only pages. Bound the work of one gesture even if the
  // service keeps repeating a full page, without truncating the search.
  for(let reads=0;reads<6&&active();reads++){
    const reply:AtlasReply=await lookupTripPlaces({kind:'catalog',question,area,page},read);
    if(!active())break;
    const {nextPage}=reply;
    if(reply.unavailable||nextPage!==undefined&&(!Number.isSafeInteger(nextPage)||nextPage!==page+1)){
      return {...batch,nextPage:page,unavailable:true,issue:reply.issue,resumeTarget:target};
    }
    if(reply.unrecognized)return {...batch,unrecognized:true,notice:reply.notice};
    for(const row of reply.rows){
      if(!fresh(row)||catalogMatch(row,freshPlaces)||catalogMatch(row,known))continue;
      const old=catalogMatch(row,places);
      if(old){
        known.push(row.localPicturesOnly?catalogView(fromRow(row),old):old);
        const entry=catalogCardCover(old,row);
        if(entry)covers.set(...entry);
      }
      else freshPlaces.push(fromRow(row));
    }
    batch={fresh:freshPlaces,known,nextPage,...covers.size&&{knownCovers:covers},city:reply.city,around:reply.around,...reply.notice&&{notice:reply.notice},
      filtered:!reply.fromMap&&!reply.rows.some(r=>r.localPicturesOnly)&&!!(reply.labels?.length||reply.secluded||reply.named)};
    // A map page holds three per category. Return them immediately and
    // fetch the next offset only on an explicit request for more.
    if(nextPage===undefined||freshPlaces.length>=target||reply.fromMap&&freshPlaces.length>(prior?.fresh.length??0))break;
    page=nextPage;
  }
  return batch;
}

export function matchTripPlaces(text:string,current:StudioPlace[],exact=false,rows:AtlasRow[]=[]){
  const input=text.trim().slice(0,50000);
  if(!input||hasSecret(input))return [];
  if(!exact&&rows.length)return rows.slice(0,6).flatMap(row=>atlasPlace(row,current)??[]);
  // Fragments, credentials and arbitrary query parameters are not POI names.
  const q=clean(input.replace(/https?:\/\/\S+/gi,link=>{
    try{
      const url=new URL(link);
      if(url.protocol!=='https:'||url.username||url.password)return ' ';
      const known=rows.find(row=>row.point&&row.source===url.origin+url.pathname);
      return ' '+(known?known.name:article(url))+' ';
    }catch{return ' '}
  }));
  if(q.length<2)return [];
  const matched:{place:StudioPlace;rank:number;name:string}[]=[];
  const keys=new Set<string>();
  function add(labels:string[],match:string,resolve:()=>StudioPlace){
    const label=labels.filter(v=>v.length>1&&q.includes(v)).sort((a,b)=>b.length-a.length)[0];
    if(!label&&(exact||!match.includes(q)))return;
    if(label&&/(?:不要去|别去|不去|排除|避开)$/.test(q.slice(0,q.indexOf(label))))return;
    const place=resolve();
    if(keys.has(place.key))return;
    keys.add(place.key);
    matched.push({place,rank:label?q.indexOf(label):q.length,name:label||''});
  }
  for(const p of current){
    let alias='';
    if(p.point.openSource)try{alias=article(new URL(p.point.openSource))}catch{/* Keep manual pins. */}
    add([p.name,p.local,alias].map(clean),clean([p.name,p.local,p.region,p.kind,p.summary].join('·')),()=>p);
  }
  for(const row of rows){
    if(!fresh(row))continue;
    const labels=[row.name,row.local,article(new URL(row.source))].map(name=>clean(name));
    add(labels,'',()=>existingRow(row,current)??fromRow(row));
  }
  return matched.sort((a,b)=>a.rank-b.rank||b.name.length-a.name.length)
    .filter((r,i,all)=>!exact||!all.some((other,j)=>j!==i&&other.name&&
       (other.name===r.name||other.name.includes(r.name)&&other.rank<=r.rank&&other.rank+other.name.length>=r.rank+r.name.length)))
    .slice(0,exact?16:6).map(r=>r.place);
}

export function distanceKm(a:StudioPlace,b:StudioPlace){
  return kmTo(a,b.point.lon,b.point.lat);
}
export function kmTo(a:StudioPlace,u?:number,t?:number){
  const {lat:y,lon:x}=a.point;
  if(y==null||x==null||t==null||u==null||![x,y,t,u].every(Number.isFinite))return Infinity;
  const rad=Math.PI/180;
  const h=Math.sin((t-y)*rad/2)**2+Math.cos(y*rad)*Math.cos(t*rad)*Math.sin((u-x)*rad/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}

export function mapCandidates(query:string,places:StudioPlace[],center?:StudioPlace,radius=5,rows:AtlasRow[]=[]){
  if(!center)return matchTripPlaces(query,places,false,rows);
  if(hasSecret(query)||!Number.isFinite(radius)||radius<=0)return [];
  const found=new Map<string,{place:()=>StudioPlace;km:number}>();
  // A chosen centre overrides the trip's general region. Filter on raw
  // coordinates before constructing any cards, including during typing.
  const terms=clean(query).split(/[、,，]/u).filter(Boolean);
  function add(source:string|undefined,name:string,region:string,km:number,match:string,place:()=>StudioPlace){
    if(km>radius||source&&source===center!.point.openSource)return;
    const key=source||clean(name+region);
    if(found.has(key)||km<.01&&clean(name)===clean(center!.name))return;
    if(terms.some(t=>!match.includes(t)))return;
    found.set(key,{place,km});
  }
  for(const p of places)if(p.key!==center.key)add(p.point.openSource,p.name,p.region,distanceKm(center,p),
    clean([p.name,p.local,p.kind,p.summary,p.region].join(' ')),()=>p);
  for(const row of rows){
    if(!fresh(row)||!row.point)continue;
    const match=clean([row.name,row.local,row.region,row.kind,row.play].join('·'));
    add(row.source,row.name,row.region,kmTo(center,row.point[0],row.point[1]),match,()=>existingRow(row,places)??fromRow(row));
  }
  return [...found.values()].sort((a,b)=>a.km-b.km).slice(0,12).map(r=>r.place());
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
  // A name is only a candidate. Do not give a hotel the coordinates of
  // the hot-spring district, even when both appear on the same page.
  const title=detected.split('\n')[0]?.trim();
  const name=provider&&/^\d{1,8}$/.test(provider)&&title?.match(/(?:^|\s)([一-龠々ぁ-んァ-ヶーA-Za-z0-9・]{2,32}(?:荘|館|旅館|ホテル|の宿|庵|亭|宿))(?=\s|[｜|]|$)/u)?.[1];
  if(!name||hasSecret(name))return;
  const ref='https://www.hitou.or.jp/provider/map?providerId='+provider;
  const prior=current.find(p=>p.sources.some(s=>s[2]===ref));
  if(prior)return prior;
  const p=selectedPlace({label:name,address:name},'日本',[],'local');
  p.kind='住宿';p.sources=[['inn',name,ref]];p.profile.sources='inn';
  p.summary=p.profile.play='来自日本秘汤守护协会，地址和住宿条件请在原页核实。';
  return p;
}

export const captureQuery=(body:string,url:string,detected:string)=>
  [body,tripShare(url)?.hitou?'':url,detected].join('\n').trim().slice(0,50000);

export function capturePlaces(body:string,url:string,detected:string,current:StudioPlace[],rows:AtlasRow[]=[]){
  const share=tripShare(url);
  const hotel=share?.hitou&&inn(share.url,detected,current);
  const hits=matchTripPlaces(captureQuery(body,url,detected),current,true,rows);
  return hotel?[hotel,...hits.filter(p=>p.name!==hotel.name&&p.local!==hotel.name)].slice(0,16):hits;
}
