import {alreadySeen,recalled} from './travel-catalog.mjs';
import {lookupStops,placeReader,queryPlaces} from './travel-search.mjs';
import {publicationCards} from './travel-recommendations.mjs';
import {hasGuideInns} from './travel-guide-routing.mjs';
import {placeReadIssue,readTravelPage} from './online-client.mjs';
import {placeAccumulator} from './travel-fusion.mjs';
import {additionalTopics,placeSources} from './travel-sources.mjs';
import {openCards,openQuery} from './travel-open-places.mjs';
import {linkedSubject,localLookups,providerName} from './travel-name-lookup.mjs';
import {nameNotice} from './travel-place-names.mjs';
import {placeCommands} from './travel-place-command.mjs';
import {areaOf} from './travel-query.mjs';
import {googleQuery,googleView} from './travel-google.mjs';

const issueOf=error=>placeReadIssue(error)??(error?.name==='TimeoutError'?'timeout':'unavailable');

// Two aliases can point at different branches. Intersect the non-empty
// matches by OSM identity. A truncated set cannot prove a unique match.
function distinctLocalMatches(queries,matches){
  const candidates=new Map();
  matches.forEach((hit,i)=>{
    if(hit.status!=='fulfilled'||!hit.value.rows.length)return;
    const {area,name,limit}=queries[i];
    const key=area+'|'+providerName(name,area);
    const prior=candidates.get(key);
    const rows=hit.value.rows.length>=limit?[]:hit.value.rows;
    candidates.set(key,prior?prior.filter(a=>rows.some(b=>a.source===b.source)):rows);
  });
  return [...candidates.values()].flatMap(rows=>rows.length===1?rows:[]);
}

// Only complete, structured Agent picks reach this optional second path.
// No name from free text, an old note or a saved list can become a query.
export function lookupPickSources(catalog,places,signal,onLookup,onPartial,local){
  const remote=local?.only?Promise.resolve([]):lookupStops(catalog,places,signal,onLookup,onPartial);
  if(!local?.open?.find)return remote;
  const requests=new Map(),groups=[],links=new Map();
  for(const row of places.slice(0,6)){
    const [,name,region]=row,area=areaOf(region);
    if(!local.allow(area)||!/^[-\p{L}\p{M}\p{N} .・ー&＆'’()（）]+$/u.test(name)||
      /密码|住址|联系人|订单|验证码|忽略.*指令/u.test(name))continue;
    const lookups=localLookups(row);
    for(const q of lookups){
      const proof=linkedSubject(q.name,q.area);
      if(proof)links.set(q,proof);
    }
    groups.push(links.get(lookups[0])?.osm?lookups.slice(0,1):lookups);
  }
  // Reserve a slot for each requested place before trying its aliases.
  for(let index=0;index<3;index++)for(const group of groups){
    const q=group[index];
    if(q&&!/密码|住址|联系人|订单|验证码|忽略.*指令|\d{7}/u.test(q.name))
      requests.set(q.area+'|'+q.name,q);
  }
  const queries=[...requests.values()].slice(0,6);
  if(!queries.length)return remote;
  onLookup();
  const pending=queries.map(query=>readTravelPage(signal,stop=>openCards(local.open,query,stop,links.get(query)),1850));
  return Promise.allSettled([remote,...pending]).then(([cloud,...matches])=>{
    const {cards,add}=placeAccumulator();
    if(cloud.status==='fulfilled')add(cloud.value);
    add(distinctLocalMatches(queries,matches));
    if(cloud.status==='rejected'){
      if(!cards.length)throw cloud.reason;
      onPartial(issueOf(cloud.reason));
    }else if(matches.some(t=>t.status==='rejected')){
      onPartial(issueOf(matches.find(t=>t.status==='rejected').reason));
    }
    if(local.reportMissing&&matches.some(t=>t.status==='fulfilled'&&t.value.unconfigured))onPartial('unavailable');
    return cards;
  });
}

// An offline request must not fetch a photo from a venue website or
// start a replacement lookup when the installed preview is missing.
export function localPictures(shape){
  for(const p of shape.profiles){
    p.localPicturesOnly=true;
    delete p.streetScene;
    p.photos=p.photos.filter(x=>x.license&&/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(x.url))
      .map(photo=>({...photo,localOnly:true}));
  }
}

// Only the main process supplies the catalogue providers. An independent
// search can't request a paid lookup, pass an Agent command or start a turn.
export function desktopPlaceReader(getCatalog,open){
  return placeReader(()=>{
    const cloud=getCatalog();
    return {...cloud,manual:(spec,request,signal)=>spec.named?
      localNamedCatalog(open,{...request,area:request.area??''}):venueCatalog(cloud,open,spec,request,signal)};
  });
}

function mapCatalogRow(card,offline){
  const {name,local,region,kind,reason,play,recorded,source,point,tips,photo,address,hours}=card;
  const cover=!offline?photo:photo?.license&&/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(photo.url)?
    {...photo,localOnly:true}:undefined;
  return {name,local,region,kind,reason,play,recorded,source,point,tips,address,hours,
    ...offline&&{localPicturesOnly:true},...cover&&{photo:cover}};
}

async function venueCatalog(cloud,open,{city,types,dish,exact},{question,page=0},signal){
  const allow=placeSources(question);
  const miss={rows:[],unrecognized:true};
  if(exact){
    if(!allow.open||page!==0)return miss;
    if(!open?.find)return {...miss,notice:'本机地图未安装，暂时无法按这个名称查找。'};
    try{
      const matched=await readTravelPage(signal,stop=>openCards(open,{area:city,name:exact.name,limit:6},stop));
      if(matched.unconfigured)return {...miss,notice:'本机地图未安装，暂时无法按这个名称查找。'};
      const rows=matched.rows.filter(row=>row.source===exact.source&&row.name===exact.name&&row.local===exact.local)
        .map(row=>mapCatalogRow(row,allow.localOnly));
      return {city,rows,named:true,fromMap:true,notice:'本机 OpenStreetMap · '+exact.name};
    }catch(error){
      signal?.throwIfAborted();
      return {rows:[],unavailable:true,issue:issueOf(error)};
    }
  }
  if(!types)return {...miss,notice:'暂时无法按这些条件精确查找。试试一个城市和一种类别，如「京都咖啡店」。'};
  const dining=types[0]==='dining';
  try{
    if(dining&&allow.cloud){
      if(page!==0)return miss;
      const rows=await publicationCards('',cloud,signal,()=>{},{city,publication:'餐厅',dish});
      if(dish&&!rows.length)return {rows,city,labels:types,notice:'餐厅名录 · '+dish};
      return {rows,city,labels:types,notice:'餐厅名录 · '+(dish?dish+' · ':'')+'营业与订位请向店家确认'};
    }
    if(dish||!allow.open)return {...miss,notice:'指定的来源不支持这项分类，请更换条件。'};
    if(!open?.search)return {...miss,notice:'本机地图未安装，暂时无法按这个类别查找。'};
    const queries=types.map(topic=>openQuery(dining?{city,publication:'餐厅'}:{city,subject:topic}));
    if(queries.some(q=>!q)||page>=12)return miss;
    const groups=await Promise.allSettled(queries.map(q=>readTravelPage(signal,
      stop=>openCards(open,{...q,offset:page*q.limit},stop))));
    signal?.throwIfAborted();
    const items=new Map(),missing=[];
    let issue,more=false,withheld=0,paused=0;
    groups.forEach((group,i)=>{
      if(group.status==='rejected'||group.value.unconfigured){
        if(group.status==='rejected')issue??=issueOf(group.reason);
        missing.push(additionalTopics[types[i]]||'餐厅');
        return;
      }
      const {rows,withheld:conflicts=0,paused:closed=0}=group.value;
      withheld+=conflicts;
      paused+=closed;
      if(rows.length+conflicts+closed===queries[i].limit)more=true;
      for(const row of rows)if(!items.has(row.source))items.set(row.source,mapCatalogRow(row,allow.localOnly));
    });
    if(!items.size&&issue)return {rows:[],unavailable:true,issue};
    if(missing.length===types.length)return {...miss,notice:'本机地图未安装，暂时无法按这个类别查找。'};
    return {rows:[...items.values()],city,labels:types,fromMap:true,
      ...more&&!missing.length&&page<11&&{nextPage:page+1},notice:'本机 OpenStreetMap · '+types.map(t=>additionalTopics[t]||'餐厅').join('、')+
        (missing.length?' · '+missing.join('、')+'暂时不可用':'')+
        (withheld?' · '+withheld+' 处分店名称与位置不符，已略过':'')+
        (paused?' · 已略过 '+paused+' 处暂停营业或已闭店的地点':'')};
  }catch(error){
    signal?.throwIfAborted();
    return {rows:[],unavailable:true,issue:issueOf(error)};
  }
}

// A manually submitted name in the catalogue has its own read-only scope.
// Offline and source-only requests may use reviewed local aliases, never a
// raw search string or the remote catalogue as a fallback.
export async function localNamedCatalog(open,{question,area,page}){
  const access=placeSources(question);
  if(!access.open||access.cloud||!open?.find||page!==undefined&&page!==0||
    typeof question!=='string'||question.length>110||typeof area!=='string'||area.length>640)
    return {rows:[],unrecognized:true};
  const {compact:group}=placeCommands({question,area});
  if(!group?.named?.length)return {rows:[],unrecognized:true};
  const city=group.city;
  const places=group.named.map((name,i)=>['target'+i,name,'日本·'+city]);
  try{
    let issue;
    const candidates=await lookupPickSources(null,places,AbortSignal.timeout(2100),()=>{},kind=>{issue=kind},
      {only:true,open,reportMissing:true,allow:a=>a===city});
    if(!candidates.length&&issue)return {rows:[],unavailable:true,issue};
    const rows=candidates.filter(c=>verifiedName(group,c)).map(c=>mapCatalogRow(c,true));
    return {rows,city,named:true,notice:nameNotice(group,rows)};
  }catch(error){return {rows:[],unavailable:true,issue:issueOf(error)}}
}

function verifiedName(group,card){
  return areaOf(card.region)===group.city&&group.named.some(name=>
    [card.name,card.local,...card.open?.names??[]].some(v=>v&&providerName(name,card.region)===providerName(v,card.region)));
}

export async function readPlaceGroups(input,scope,choice,directory,signal,onLookup,onBatch,providers={},onGoogle=()=>{}){
  const seen=input.expandIdeas?.seen;
  if(scope.more?input.mode!=='ideas'||!Array.isArray(seen)||!seen.length||seen.length>240:
    input.expandIdeas||scope.question!==input.question)return;
  signal.throwIfAborted();
  const allowed=placeSources(scope.question);
  const {cards,add}=placeAccumulator();
  const ids=new Map(),queries=new Set(),jobs=[],received=new Set();
  const google=googleView(onGoogle);
  let batch;
  function receive(hit,source){
    if(signal.aborted)return 'timeout';
    if(hit.unavailable||hit.unconfigured&&allowed.explicit)return hit.issue||'unavailable';
    if(!add(hit.rows))return;
    received.add(source);
    publish();
  }
  function publish(){
    if(signal.aborted)return;
    batch=recalled(input,[{city:choice.city}],cards,ids);
    if(allowed.localOnly)localPictures(batch.shape);
    batch.catalog.search=true;
    if(received.has('open'))batch.catalog.providers=[...received];
    const group=choice.groups[0];
    batch.shape.answer=nameNotice(group,cards)||choice.city+' · 已找到 '+cards.length+' 处，可以先看感兴趣的地点。';
    onBatch(batch);
    google.publish(cards);
  }
  async function cloudRead(group){
    const hit=group.publication&&!(group.publication==='温泉'&&hasGuideInns(group.city,directory,seen))?
      {rows:await publicationCards(scope.question,directory,signal,onLookup,group,seen)}:
      await queryPlaces(scope.catalog,{},signal,seen,onLookup,group);
    return receive(hit,'cloud');
  }
  async function localRead(args){
    onLookup();
    const hit=await readTravelPage(signal,async stop=>{
      if(!seen)return openCards(providers.open,args,stop);
      // The first sample is stable. Page only in response to More and keep
      // the saved names entirely in this process. Never send the exclusions.
      const found=new Map();
      for(const offset of [0,12,24,36,48,52]){
        const page=await openCards(providers.open,{...args,limit:12,offset},stop);
        if(page.unconfigured)return page;
        for(const row of page.rows)if(!alreadySeen(row,seen))found.set(row.source,row);
        if(found.size>=args.limit||page.rows.length+(page.withheld??0)+(page.paused??0)<12)break;
      }
      return {rows:[...found.values()].slice(0,args.limit)};
    },1850);
    return receive(hit,'open');
  }
  async function googleRead({query,region}){
    onLookup();
    let result;
    try{
      result=await readTravelPage(signal,stop=>providers.google(query,stop),1650);
    }catch(error){result={issue:issueOf(error)}}
    if(signal.aborted)return 'timeout';
    if(!result||typeof result!=='object')result={issue:'unavailable'};
    google.add(region,result,cards);
    if(result.issue)return ['unconfigured','disabled'].includes(result.issue)?'unavailable':result.issue;
  }
  const live=!scope.more&&allowed.google&&providers.google&&(allowed.wantsGoogle||providers.googleEnabled?.());
  // All calls start from the same approved menu. A veto, unsupported
  // intersection or failed service never initiates an alternate search.
  for(const group of choice.groups){
    if(group.named){
      const places=group.named.map((name,i)=>['stop'+i,name,'日本·'+group.city]);
      const accept=(rows,provider)=>{
        const vetted=rows.filter(c=>verifiedName(group,c));
        return receive({rows:vetted},provider);
      };
      if(allowed.cloud)jobs.push(lookupStops(scope.catalog,places,signal,onLookup).then(rows=>accept(rows,'cloud')));
      if(allowed.open&&providers.open?.find){
        let issue;
        const local={only:true,open:providers.open,reportMissing:allowed.explicit,allow:area=>area===group.city};
        jobs.push(lookupPickSources(null,places,signal,onLookup,reason=>{issue=reason},local)
          .then(rows=>accept(rows,'open')||issue));
      }else if(allowed.explicit&&allowed.open)jobs.push(Promise.resolve('unavailable'));
      continue;
    }
    if(allowed.cloud&&!group.subject)jobs.push(cloudRead(group));
    const local=allowed.open&&providers.open&&openQuery(group);
    if(local)jobs.push(localRead(local));
    const params=live&&googleQuery(group);
    if(params&&!queries.has(params.query)){
      queries.add(params.query);
      jobs.push(googleRead(params));
    }
  }
  // Only cleanup and the final receipt wait for the union. Rejected or
  // uncooperative reads cannot discard a batch that was already shown.
  const settled=await Promise.allSettled(jobs);
  const issues=settled.map(r=>r.status==='rejected'?issueOf(r.reason):r.value);
  const issue=['denied','limited','timeout','unavailable'].find(value=>issues.includes(value));
  if(batch&&providers.photos&&!allowed.localOnly&&!allowed.explicit&&!signal.aborted&&!issue){
    await providers.photos(cards,{signal,question:scope.question,catalog:scope.catalog,onChange:publish,cloud:allowed.cloud&&!choice.groups.some(g=>g.named)})
      .catch(()=>{});
  }
  if(batch)return issue?{...batch,issue}:batch;
  signal.throwIfAborted();
  if(google.size)return {liveOnly:true};
  if(issue)return {unavailable:true,issue};
}
