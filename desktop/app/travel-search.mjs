import {catalogSpelling,directLookup,manualName,placeLookup} from './travel-name-lookup.mjs';
import {guideAreaRequest,nameIdentity,nameNotice} from './travel-place-names.mjs';
import {placeSources} from './travel-sources.mjs';
import {readFileSync} from 'node:fs';
import {placeReadIssue,readTravelPage,TravelPageTimeout} from './online-client.mjs';
import {publicVenuePage,selection,visitNotes} from './travel-catalog.mjs';
import {catalogPageSize,catalogWindowKey,catalogWindowPages,filterKey,permitSearch,venueIdentity} from './travel-place-keys.mjs';
import {freshPlace,travelRecordOnly,areaOf,atlasLabel,browseQuery,catalogQuery,manualVenues,catalogTraits,destinationArea,stopName,textKey,routeQuery} from './travel-query.mjs';
import {stopLabels,visitCard} from './travel-visit.mjs';
import {travelTopics,venueTopic,wantsPlaces} from './travel-topics.mjs';
import {guideCard,guideKeys,guideLookup,guidePage,lodgingPlan,mainSubject,pausedTarget} from './travel-guide-routing.mjs';

let gate;
function permissions(){
  return gate??=permitSearch(JSON.parse(readFileSync(new URL('./travel-search-allow.json',import.meta.url),'utf8')));
}
function catalogPlan(question,area){
  // Excluding a known landmark filters the local result set. The service
  // receives the destination key, never the exclusion or the sentence.
  question=question.replace(/除了(?:你|刚才|之前|已经|已|上面|刚刚|这些|推荐|介绍|提到|过|的|地方|地点|景点)+(?:以外|之外)?(?=[,，]|还有|还能|还可以)/u,'');
  let exclude;
  if(question.includes('除了')){
    const part=question.match(/除了\s*(.{2,48}?)(?:以外|之外|[，,]|(?=还有|还能|还可以))/u);
    exclude=part&&placeLookup(part[1],area,gate).keys;
    if(exclude&&!exclude.length)return;
    if(!exclude)return;
    question=question.replace(part[0],'');
  }
  const query=catalogQuery(question,area,true);
  const term=stopName(question);
  const literal=gate.approved('name',term);
  const regional=guideAreaRequest(question);
  const label=atlasLabel(question);
  if(!exclude&&label){
    const paused=pausedTarget(question,gate);
    if(paused)return paused;
  }
  let bath;
  if(!exclude&&!label&&(!literal||regional)){
    const mapping=catalogSpelling(question,area,gate);
    if(mapping){
      // A short alias such as 秋田温泉 may also mean all the baths in
      // the area. Lead with the match and keep the scoped filter active.
      if(!regional||query?.labels.length!==1||query.labels[0]!=='onsen'||query.cities.length!==1||
        query.secluded||!/[温溫]泉[?？!！。]*$/u.test(question))return mapping;
      const target=directLookup(question,area);
      const row=target?.items.length===1&&!target.approximate&&target.items[0];
      const key=row&&guideLookup(row,gate);
      if(!key||!row.region.split('·').includes(query.cities[0]))return mapping;
      bath={key,name:row.name,region:row.region};
    }
    const lodging=lodgingPlan(question,area,gate);
    if(lodging)return lodging;
  }
  if(!literal&&!label){
    const venues=manualVenues(question,area);
    if(venues)return {manual:exclude?{unsupported:true}:venues};
  }
  const mentions=[];
  const names=literal?[literal]:gate.mentions(question,name=>mentions.push(name)).slice(0,4);
  if(names.length&&!label&&!regional&&(literal||!browseQuery(question,area))){
    // A complete published name can contain a different destination (日光岩)
    // or resemble a city plus a theme (北海公园). Only apply a separate
    // geographic qualifier to prose or to aliases such as 京都岚山.
    const rest=literal?'':mentions.reduce((line,part)=>line.replace(part,' '),textKey(question));
    const scope=catalogQuery(rest,area,true);
    if(scope?.unsupported||names.length<new Set(mentions).size)return {manual:{unsupported:true}};
    const city=scope?.explicit&&scope.cities.length===1?scope.cities[0]:undefined;
    const nearby=names.length===1&&rest.match(/(?:附近|周边|周围|一带|旁边)(.*)/u);
    return {keys:names,city,named:true,preferred:areaOf(area),nearby,exclude};
  }
  if(!query?.cities.length)return;
  if(query.unsupported)return {manual:{unsupported:true}};
  const spec=areaPlan(query);
  if(!exclude&&query.cities.length===1&&!query.secluded){
    spec.extra=guideKeys({...spec,extra:true,nearby:/周边|附近|一带/u.test(question)},gate);
    const lead=bath?.key||!query.labels.length&&mainSubject(spec.city,gate);
    if(lead){
      spec.lead=lead;
      spec.subject=bath;
      spec.extra=[lead,...spec.extra.filter(k=>k!==lead)];
    }
  }
  return {...spec,exclude};
}

function areaPlan({cities,labels,secluded}){
  const topics=cities.map(city=>({city,labels,key:labels.length||secluded?
    filterKey({city,labels,secluded}):venueTopic(city,[])}));
  return {keys:topics.map(t=>t.key),topics,city:cities.join('、'),labels,secluded};
}

function plan({question,area='',kind='chat',center}){
  if(!['chat','suggest','material','near','guide','catalog'].includes(kind)||typeof question!=='string'||
    question.length>(kind==='material'?50000:110)||typeof area!=='string'||area.length>640)return;
  // This file only permits public tokens. It has no venue, coordinate,
  // ranking or mapping to a result. Only the HTTPS response supplies rows.
  permissions();
  if(kind==='guide'){
    if(!area||typeof center!=='string'||!publicVenuePage(center))return;
    const identity=venueIdentity({name:question,region:area,source:center});
    const key=gate.approved('guide',identity);
    if(key)return {keys:[key],identity};
    return;
  }
  if(kind==='near'){
    if(typeof center!=='string'||center.length>1200)return;
    const key=gate.approved('near',center);
    if(key)return {keys:[key],limit:24};
    return;
  }
  if(kind==='material')return {keys:gate.mentions(question),limit:16};
  const q=question.trim();
  if(q.length<2)return;
  if(['catalog','suggest','chat'].includes(kind)&&travelRecordOnly(q))return;
  if(kind==='catalog'){
    if(/[\r\n@]|https?:|个人资料|密码|验证码|密钥|电话|住址|我家|[0-9]{7}|不要去|不想去|不去|别去|排除|避开|不要推荐/iu.test(question))return;
    const allow=placeSources(q);
    const match=manualName(q,area,gate,allow);
    if(match)return match;
    if(!allow.cloud){
      const venues=directLookup(q,area)?undefined:manualVenues(q,area);
      return {manual:venues??{named:true}};
    }
    if(/本机/u.test(question))return;
    return catalogPlan(q,area);
  }
  if((kind==='suggest'||kind==='chat')&&!placeSources(q).cloud)return;
  const route=routeQuery(q);
  if(route){
    const topics=[...new Set(route)].map(city=>travelTopics(city+'旅行攻略')?.[0]);
    if(topics.every(t=>t?.key))return {keys:topics.map(t=>t.key),topics,route};
    return;
  }
  const literal=textKey(q.replace(/^(?:请|帮我|我)?(?:查一下|找一下|搜索|搜一下|看看|想去|查查|找找|查|搜|找)/u,'').replace(/[?？。!！]+$/u,''));
  const named=gate.approved('name',literal);
  if(!named&&kind==='suggest'){
    const mapped=catalogSpelling(literal,area,gate);
    if(mapped)return mapped;
  }
  const label=(kind==='suggest'&&destinationArea(q)?.city)||atlasLabel(q);
  const destination=label&&travelTopics(label+'旅行攻略')?.[0];
  if(named){
    // A city and a landmark abroad may share a name (e.g. 眉山).
    return {keys:destination?[destination.key,named]:[named],named:true,preferred:areaOf(area)};
  }
  const filter=browseQuery(q,area);
  if(filter)return {...filter,keys:[filterKey(filter)]};
  if(destination)return {keys:[destination.key],city:destination.city};
  if(kind==='chat'){
    // A public sightseeing question may narrow a saved country to a
    // prefecture. Never fall back to the whole country for a city miss.
    const topics=travelTopics(q);
    if(topics?.length&&wantsPlaces(q,topics)&&topics.every(t=>atlasLabel(t.city))){
      if(topics.length===1)return {keys:[topics[0].key],city:topics[0].city};
      return {keys:topics.map(t=>t.key),topics,route:topics.map(t=>t.city)};
    }
  }
  if(kind==='suggest'){
    const key=gate.approved('start',literal);
    if(key)return {keys:[key],named:true,preferred:areaOf(area)};
    return {keys:gate.mentions(q),named:true};
  }
}

function reviewed(items,keys,city,seen,named=false,labels){
  const rows=[];
  for(const key of keys){
    const group=items.filter(row=>row?.atlas===1&&row.key===key&&typeof row.region==='string');
    if(group.length>6)throw Error('Invalid page');
    const guide=guideCard(group,key,gate,seen,named);
    if(guide!==undefined){
      if(guide)rows.push(guide);
      continue;
    }
    for(const item of group){
      const country=city||item.region.split('·')[0];
      if(!country||country.length>64)continue;
      const [card]=selection([item],[{city:country,key,named,labels}],1,seen);
      if(card?.photo&&(card.point||card.unlocated))rows.push(card);
      // Some parks have no single arrival point, and a published campsite
      // list supplies neither coordinates nor a reusable photograph.
      else if(card&&item.point==null&&gate.approved('area',venueIdentity(card))&&visitNotes(item.guide))rows.push(card);
    }
  }
  return rows;
}

// One explicit page per read. Only the approved public keys and page
// reach the service. Known/dismissed places stay on the user's device.
async function catalogPage(catalog,spec,stop,page){
  if(!spec.nearby)return catalogRows(catalog,spec,stop,page);
  // Resolve the public landmark first. Never pick a centre when a name
  // describes multiple branches. Nearby pages use the map's existing keys.
  const found=await catalogRows(catalog,spec,stop,0);
  const center=found.rows.length===1&&!found.nextPage&&found.rows[0];
  const key=center?.point&&gate.approved('near',center.source);
  if(!key)return {...found,rows:[],nextPage:undefined};
  stop.throwIfAborted();
  const city=areaOf(center.region);
  const filters=catalogQuery('附近'+spec.nearby[1],city,true);
  if(!filters||filters.unsupported)return {rows:[],unrecognized:true,notice:'地点库暂时不支持这个附近条件。试试「'+center.name+'附近的博物馆」。'};
  const nearby=await catalogRows(catalog,{keys:[key],exclude:spec.exclude},stop,page);
  const rows=nearby.rows.filter(row=>{
    if(!row.point||row.source===center.source)return false;
    const traits=catalogTraits(row);
    return (!filters.secluded||traits.secluded)&&filters.labels.every(t=>traits.labels.includes(t));
  });
  return {rows,city,around:center.name,named:true,nextPage:nearby.nextPage};
}

async function catalogRows(catalog,spec,stop,page){
  const {topics,city,named,preferred,labels,secluded,exclude}=spec;
  const window=guidePage(spec,page);
  const keys=window.keys.map(key=>catalogWindowKey(key,window.offset));
  if(!keys.length)return {rows:[],city,labels};
  const result=await catalog.search(keys,stop,window.offset%catalogWindowPages);
  if(result?.local||!Array.isArray(result?.items)||result.items.length>keys.length*catalogPageSize)throw Error('Invalid catalogue');
  const isLead=r=>spec.subject?r.name===spec.subject.name&&r.region===spec.subject.region:r.name===city&&r.region.startsWith('日本·');
  const groups=keys.map((key,i)=>{
    if(spec.lead===key)return reviewed(result.items,[key],undefined,undefined,false,labels).filter(isLead);
    const found=reviewed(result.items,[key],spec.guideList?undefined:topics?.[i]?.city||city,undefined,named,labels);
    return spec.lead?found.filter(r=>!isLead(r)):found;
  });
  if(spec.lead&&keys.includes(spec.lead))groups.unshift(...groups.splice(keys.indexOf(spec.lead),1));
  const rows=[];
  for(let i=0;i<catalogPageSize;i++)for(const group of groups)if(group[i])rows.push(group[i]);
  // Check raw counts. A page containing only excluded or already seen
  // records says nothing about whether the next one has new places.
  const more=window.more||keys.some(key=>result.items.filter(r=>r?.atlas===1&&r.key===key).length===catalogPageSize);
  const allowed=exclude?rows.filter(r=>![r.name,r.local].some(s=>s&&exclude.includes(gate.approved('name',stopName(s))))):rows;
  const scoped=preferred&&allowed.filter(row=>row.region.split('·').includes(preferred));
  let found=scoped?.length?scoped:allowed;
  if(spec.suggested)found=found.filter(row=>[row.name,row.local].some(label=>label&&nameIdentity(label,row.region)===nameIdentity(spec.suggested,row.region)));
  if(named)found=[...new Map(found.map(row=>[venueIdentity(row),row])).values()];
  const notice=nameNotice(spec.suggested?{approximate:true,primary:spec.suggested}:spec.target,found);
  return {rows:found,...notice&&{notice},city:city||(named&&found.length===1?areaOf(found[0].region):undefined),
    named,labels,secluded,...more&&{nextPage:page+1}};
}

// Preserve direction even on loops. Rotate the first results across regions
// so the first visible row covers the route, then continue from the same set
// of keys on More. Never fill an absent region with a neighbouring one.
async function alongRoute(catalog,{route,topics,keys},stop,seen){
  const items=[];
  let rows=[];
  for(let page=0;page<(seen?32:1);page++){
    stop.throwIfAborted();
    const result=await catalog.search(keys,stop,page);
    if(result?.local||!Array.isArray(result?.items)||result.items.length>keys.length*6)throw Error('Invalid catalogue');
    const groups=topics.map(topic=>result.items.filter(r=>r?.atlas===1&&r.key===topic.key));
    if(groups.some(g=>g.length>6))throw Error('Invalid page');
    items.push(...groups.flat().filter(r=>r.photo&&r.point));
    rows=selection(items,topics,6,seen).filter(r=>r.point&&r.photo);
    if(rows.length===6||groups.every(g=>g.length<6))break;
  }
  const missing=topics.filter(t=>!rows.some(r=>r.key===t.key)).map(t=>t.city);
  return {rows,city:route.join(' → '),route,missing,labels:[]};
}

// Public search is a read-only operation. No profile, bearer, labels of
// seen places or text is posted. Abort limits the whole lookup including
// additional pages. Distinguish a miss from loss of connectivity.
export async function queryPlaces(catalog,request,signal,seen,onLookup,choice){
  signal?.throwIfAborted();
  const page=request?.page;
  if(page!==undefined&&(request.kind!=='catalog'||!Number.isSafeInteger(page)||page<0))return {rows:[]};
  const labels=request?.kind==='visit'&&stopLabels(request);
  if(request?.kind==='visit'&&!labels)return {rows:[]};
  if(labels||choice)permissions();
  const approved=labels&&gate.approved('visit',labels);
  // A resolved Agent choice is passed separately by the main process.
  // A renderer-supplied request cannot insert a command or a raw key.
  const spec=choice?.publication==='温泉'?
    {keys:guideKeys({city:choice.city,labels:['onsen'],stay:true},gate,seen).slice(0,4),city:choice.city}:
    choice?areaPlan(choice):approved?{keys:[approved]}:request&&plan(labels?{...request,kind:'suggest'}:request);
  if(spec?.manual)return catalog?.manual?.(spec.manual,request,signal)??{rows:[],unrecognized:true};
  if(!spec?.keys.length)return request?.kind==='catalog'?{rows:[],unrecognized:true}:{rows:[]};
  if(choice?.cities?.length===1&&!choice.secluded){
    const extra=guideKeys({...spec,extra:true},gate,seen);
    spec.keys.push(...extra.slice(0,3));
  }
  onLookup?.();
  const {keys,limit=6}=spec;
  const {nearPage}=request;
  if(nearPage!==undefined&&(request.kind!=='near'||!Number.isInteger(nearPage)||nearPage<0||nearPage>3))return {rows:[]};
  const failure={rows:[],unavailable:true};
  if(!catalog)return failure;
  try{
    return await readTravelPage(signal,async stop=>{
      if(choice?.cities?.length>1){
        const {rows}=await alongRoute(catalog,{...spec,route:choice.cities},stop,seen);
        return {rows,city:spec.city,labels:spec.labels,secluded:spec.secluded};
      }
      if(request.kind==='catalog')return catalogPage(catalog,spec,stop,page??0);
      if(labels){
        const batch=keys.slice(0,4);
        const result=await catalog.search(batch,stop);
        if(result?.local||!Array.isArray(result?.items)||result.items.length>batch.length*6)return failure;
        const supplement=visitCard(result.items.filter(r=>batch.includes(r?.key)),request,approved);
        return supplement?{rows:[],supplement}:{rows:[]};
      }
      if(spec.identity){
        const result=await catalog.search(keys,stop);
        if(result?.local||!Array.isArray(result?.items)||result.items.length>6)return failure;
        const group=result.items.filter(row=>row?.atlas===1&&row.key===keys[0]);
        if(group.length!==1||!freshPlace(group[0])||venueIdentity(group[0])!==spec.identity)return {rows:[]};
        const guide=visitNotes(group[0].guide);
        return guide?{rows:[],guide}:{rows:[]};
      }
      if(spec.route)return alongRoute(catalog,spec,stop,seen);
      let nextNearPage;
      const rows=[],sources=new Set();
      for(let start=0;start<keys.length&&rows.length<limit;start+=4){
        const batch=keys.slice(start,start+4);
        const pages=nearPage!==undefined?nearPage+1:seen?32:request.kind==='near'?4:1;
        for(let page=nearPage??0;page<pages;page++){
          stop.throwIfAborted();
          const result=await catalog.search(batch,stop,page);
          if(result?.local||!Array.isArray(result?.items)||result.items.length>batch.length*6)throw Error('Invalid catalogue');
          const cards=reviewed(result.items,batch,spec.city,seen,spec.named,spec.labels);
          // Keep the first regional card and show the independent guide
          // hits before filling all remaining slots with that same topic.
          if(choice?.cities&&batch.length>1&&cards.length>1){
            const rest=cards.splice(1);
            cards.push(...rest.filter(c=>c.key!==batch[0]),...rest.filter(c=>c.key===batch[0]));
          }
          for(const row of cards){
            if(request.kind==='near'&&!row.point)continue;
            const id=venueIdentity(row);
            if(!sources.has(id)){rows.push(row);sources.add(id)}
          }
          if(rows.length>=limit||result.items.filter(r=>r?.atlas===1).length<6)break;
          if(nearPage!==undefined&&page<3)nextNearPage=page+1;
        }
      }
      const scoped=spec.preferred&&rows.filter(r=>r.region.split('·').includes(spec.preferred));
      const found=(scoped?.length?scoped:rows).slice(0,limit);
      const countries=[...new Set(found.map(r=>r.region.split('·')[0]))];
      return {rows:found,...nextNearPage&&{nextNearPage},city:spec.city||countries.join('、'),named:spec.named,
        labels:spec.labels??[],secluded:spec.secluded};
    },2200);
  }catch(error){
    signal?.throwIfAborted();
    const issue=placeReadIssue(error);
    return issue?{...failure,issue}:failure;
  }
}

// Resolve only complete names from a bound receipt. Do not scan provider
// prose for partial matches or transmit the user's route or saved labels.
export async function lookupStops(catalog,places,signal,onLookup,onPartial){
  const allow=permissions();
  const targets=places.flatMap(([id,name,region,,,,local])=>
    placeLookup(name,region,allow,local).keys.map(key=>({id,key})));
  const keys=[...new Set(targets.map(t=>t.key))];
  if(!keys.length)return [];
  onLookup?.();
  if(!catalog)throw Error('Missing catalogue');
  // Keep completed groups even if one connection hangs. The owner still
  // checks cancellation and the turn revision before applying any results.
  const groups=[];
  let cursor=0,failed,blocked=false;
  async function worker(){
    while(cursor<keys.length&&!signal?.aborted&&!blocked){
      const start=cursor;
      cursor+=4;
      const batch=keys.slice(start,cursor);
      try{
        const result=await readTravelPage(signal,stop=>catalog.search(batch,stop));
        if(result?.local||!Array.isArray(result?.items)||result.items.length>batch.length*6)throw Error('Invalid catalogue');
        groups[start/4]=reviewed(result.items,batch,undefined,undefined,true);
      }catch(error){
        // A local deadline is the only reason a *newly saved* turn may
        // finish its outstanding batches in the view. Preserve HTTP errors
        // even if another worker times out in the same turn.
        if(signal?.reason===error&&error instanceof TravelPageTimeout)return;
        if(!blocked||['denied','limited'].includes(placeReadIssue(error)))failed=error;
        if(['denied','limited','timeout'].includes(placeReadIssue(error))||error?.status===503)blocked=true;
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,Math.ceil(keys.length/4))},worker));
  const rows=groups.flat();
  if(!rows.length&&failed)throw failed;
  if(failed)onPartial?.(placeReadIssue(failed)||'unavailable');
  else if(signal?.reason instanceof TravelPageTimeout){
    const missing=new Set(keys.filter((_,i)=>!groups[Math.floor(i/4)]));
    const ids=targets.filter(t=>missing.has(t.key)).map(t=>t.id);
    if(ids.length)onPartial?.('timeout',ids);
  }
  return [...new Map(rows.map(card=>[venueIdentity(card),card])).values()];
}

// Independent lookups can share a pending transport only. A new action after
// completion always goes back to the server, even for the exact same key.
export function placeReader(getCatalog){
  const pending=new Map();
  return (request,signal)=>{
    const key=JSON.stringify(request);
    if(pending.has(key))return pending.get(key);
    const job=queryPlaces(getCatalog(),request,signal).finally(()=>pending.delete(key));
    pending.set(key,job);
    return job;
  };
}
