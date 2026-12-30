import {alreadySeen,recalled} from './travel-catalog.mjs';
import {lookupStops,queryPlaces} from './travel-search.mjs';
import {publicationCards} from './travel-recommendations.mjs';
import {placeReadIssue,readTravelPage} from './online-client.mjs';
import {placeAccumulator} from './travel-fusion.mjs';
import {placeSources} from './travel-sources.mjs';
import {openCards,openQuery} from './travel-open-places.mjs';
import {areaOf} from './travel-query.mjs';
import {googleQuery,googleView} from './travel-google.mjs';

const issueOf=error=>placeReadIssue(error)||'unavailable';
// Only complete, structured Agent picks reach this optional second path.
// No name from free text, an old note or a saved list can become a query.
export function lookupPickSources(catalog,places,signal,onLookup,onPartial,local){
  const remote=local?.only?Promise.resolve([]):lookupStops(catalog,places,signal,onLookup,onPartial);
  if(!local?.open?.find)return remote;
  const queries=places.slice(0,6).flatMap(([,name,region])=>{
    const area=areaOf(region);
    if(!local.allow(area)||!/^[-\p{L}\p{M}\p{N} .・ー&＆'’()（）]+$/u.test(name)||
      /密码|住址|联系人|订单|验证码|忽略.*指令/u.test(name))return [];
    return [{area,name,limit:6}];
  });
  if(!queries.length)return remote;
  onLookup();
  const pending=queries.map(query=>readTravelPage(signal,stop=>openCards(local.open,query,stop),900));
  return Promise.allSettled([remote,...pending]).then(([cloud,...matches])=>{
    const {cards,add}=placeAccumulator();
    if(cloud.status==='fulfilled')add(cloud.value);
    const rows=matches.flatMap(item=>item.status==='fulfilled'&&item.value.rows.length===1?item.value.rows:[]);
    add(rows);
    if(cloud.status==='rejected'){
      if(!cards.length)throw cloud.reason;
      onPartial(issueOf(cloud.reason));
    }else if(matches.some(t=>t.status==='rejected')){
      onPartial(issueOf(matches.find(t=>t.status==='rejected').reason));
    }
    return cards;
  });
}

// An offline request must not fetch a photo from a venue website or
// start a replacement lookup when the installed preview is missing.
export function localPictures(shape){
  for(const p of shape.profiles){
    p.localPicturesOnly=true;
    p.photos=p.photos.filter(x=>x.license&&/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(x.url))
      .map(photo=>({...photo,localOnly:true}));
  }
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
    batch=recalled(input,[{city:choice.city}],cards,ids);
    if(allowed.localOnly)localPictures(batch.shape);
    batch.catalog.search=true;
    if(received.has('open'))batch.catalog.providers=[...received];
    batch.shape.answer=choice.city+' · 已找到 '+cards.length+' 处，可以先看感兴趣的地点。';
    onBatch(batch);
    google.publish(cards);
  }
  async function cloudRead(group){
    const hit=group.publication?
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
        if(found.size>=args.limit||page.rows.length<12)break;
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
  if(batch)return issue?{...batch,issue}:batch;
  signal.throwIfAborted();
  if(google.size)return {liveOnly:true};
  if(issue)return {unavailable:true,issue};
}
