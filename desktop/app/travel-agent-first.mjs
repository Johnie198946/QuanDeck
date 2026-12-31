import {recalled} from './travel-catalog.mjs';
import {discoverPlaces,searchPlaces} from './travel-outline.mjs';
import {publicationCards} from './travel-recommendations.mjs';
import {hasGuideInns} from './travel-guide-routing.mjs';
import {placeName,mappedStops,nameNotice} from './travel-place-names.mjs';
import {resolveName,providerName} from './travel-name-lookup.mjs';
import {distinctBranches} from './travel-fusion.mjs';
import {placeSources} from './travel-sources.mjs';
import {lookupPickSources,readPlaceGroups,localPictures} from './travel-place-groups.mjs';
import {placeCommands} from './travel-place-command.mjs';
import {placeReadIssue,TravelPageTimeout} from './online-client.mjs';
import {alongRouteIdeas,areaOf,atlasLabel,broad,normalizeScope,publicAreas,requestedArea,samePrefecturalStop,stopName} from './travel-query.mjs';
import {publicName} from './travel-locations.mjs';

// These are ceilings on optional I/O, never deadlines for an Agent answer.
// A complete, actionable preview releases the input during the final lookup.
const pageBudget=2100,cardBudget=1400,textBudget=350;

function matchingRegion(left,right){
  if(!left||!right)return false;
  if(normalizeScope(left)===normalizeScope(right))return true;
  if(/市$/u.test(left)!==/市$/u.test(right))return false;
  const a=areaOf(left),b=areaOf(right);
  if(!a||!b)return false;
  const countries=new Set([...publicAreas(left),...publicAreas(right)].map(p=>p.country));
  if(countries.size!==1)return false;
  return a===b||broad.has(a)&&atlasLabel(left)===a||broad.has(b)&&atlasLabel(right)===b;
}

function matches(a,b){
  if(distinctBranches([a[1],a[6]],[b[1],b[6]]))return false;
  const x=placeName(a[1],a[2]),y=placeName(b[1],b[2]);
  if(x&&y&&x!==y)return false;
  const names=[a[1],a[6]].filter(Boolean).map(n=>providerName(n,a[2]));
  if(![b[1],b[6]].some(name=>name&&names.includes(providerName(name,b[2]))))return false;
  return samePrefecturalStop(a[2],b[2])??matchingRegion(a[2],b[2]);
}

// Join by a unique public name AND area, never array position. Keep the
// identity already shown or saved. Only the vetted row supplies evidence.
export function supplementPlaces(result,batch,{onlyStops=false,cloudFirst=false,keepOrder=false,eligible}={}){
  const shape=result.shape,cloud=batch.shape;
  const used=new Set(),ids=new Map(),places=[],profiles=[],priorRefs=new Map();
  const add=(row,profile)=>{places.push(row);profiles.push(profile)};
  const take=(verified,old,fit,agentId)=>{
    const id=old?.[0]??verified[0];
    const row=old?[...old]:[...verified];
    const source=cloud.profiles.find(p=>p.id===verified[0]);
    row[5]=verified[5];
    const current=agentId&&shape.profiles.find(p=>p.id===agentId);
    if(agentId)priorRefs.set(id,[shape.places.find(r=>r[0]===agentId)?.[5],current?.sources]);
    const profile={...source,id,...fit&&{fit}};
    // Keep a user's previously opened images and independently cited evidence.
    if(current?.photoLinks?.length)profile.photoLinks=current.photoLinks;
    if(current?.photos?.length)profile.photos=[...source.photos,...current.photos.filter(p=>!source.photos.some(x=>x.url===p.url))].slice(0,12);
    add(row,profile);
    ids.set(verified[0],id);
    if(result.routePicks&&cloudFirst&&agentId)result.routePicks=result.routePicks.map(key=>key===agentId?id:key);
    used.add(verified[0]);
  };
  for(const row of shape.places){
    const profile=shape.profiles.find(p=>p.id===row[0]);
    const found=cloud.places.filter(r=>matches(r,row));
    if(found.length!==1||shape.places.filter(r=>matches(found[0],r)).length!==1||
      profile?.catalogAt||onlyStops&&row[5]||eligible&&!eligible.has(row[0])){
      add(row,profile);
      continue;
    }
    const [verified]=found;
    if(used.has(verified[0])){add(row,profile);continue}
    take(verified,cloudFirst?undefined:row,profile?.fit,row[0]);
  }
  if(!onlyStops)for(const row of cloud.places){
    if((!keepOrder||result.routePicks)&&places.length>=36)break;
    if(!used.has(row[0]))take(row);
  }
  if(!used.size)return 0;
  if(keepOrder&&cloudFirst){
    // The receipt keeps stable provider references and arrival order.
    // A route recommendation has a separate presentation order.
    const order=new Map(cloud.places.map(([id],i)=>[id,i]));
    const pairs=places.map((row,i)=>({row,profile:profiles[i]}));
    pairs.sort((a,b)=>(order.get(a.row[0])??Infinity)-(order.get(b.row[0])??Infinity));
    places.splice(0,places.length,...pairs.slice(0,36).map(p=>p.row));
    profiles.splice(0,profiles.length,...pairs.slice(0,36).map(p=>p.profile));
  }
  // Existing plan sources may also be called venueRef1. Remap incoming
  // references only; old rows, visit ids and locked times remain unchanged.
  const refs=new Map(),taken=new Set(shape.sources.map(s=>s[0]));
  const kept=new Set(ids.values());
  const needed=new Set(places.filter(r=>kept.has(r[0])).flatMap(r=>r[5].split(',')));
  let next=1;
  for(const [id,title,url] of cloud.sources){
    if(!needed.has(id))continue;
    let ref=shape.sources.find(s=>s[2]===url)?.[0];
    if(!ref){
      ref=id;
      while(taken.has(ref))ref='venueRef'+next++;
      taken.add(ref);
      shape.sources.push([ref,title,url]);
    }
    refs.set(id,ref);
  }
  for(const [i,row] of places.entries())if(kept.has(row[0])){
    const old=(priorRefs.get(row[0])??[]).flatMap(v=>(v||'').split(',')).filter(id=>id&&taken.has(id));
    row[5]=[...new Set([...old,...row[5].split(',').map(id=>refs.get(id)).filter(Boolean)])].join(',');
    profiles[i].sources=row[5];
  }
  shape.places=places;
  shape.profiles=profiles;
  shape.area||=cloud.area;
  if(batch.ground){
    const present=new Set(places.map(r=>r[0]));
    const points=batch.ground.points.filter(p=>present.has(ids.get(p.id))).map(p=>({...p,id:ids.get(p.id)}));
    const prior=result.ground??{...batch.ground,points:[]};
    result.ground={...prior,points:[...(prior.points??[]).filter(p=>!points.some(v=>v.id===p.id)),...points]};
  }
  return used.size;
}

function agentOutline(shape,count){
  if(!Number.isInteger(count)||count<1||count>21||!shape.places.length)return;
  const days=Array.from({length:count},()=>({area:'',label:'',ids:[]}));
  for(const [id,name,area] of shape.places){
    const day=days[(shape.profiles.find(p=>p.id===id)?.fit?.day??0)-1];
    if(!day)return;
    day.area||=area;
    day.label=[day.label,name].filter(Boolean).join(' → ').slice(0,100);
    day.ids.push(id);
  }
  if(days.every(d=>d.ids.length))return {days};
}

// Do not ask for source, photo, fare and route reviews behind an ordinary
// day-by-day request. A completed, editable plan is already visible here.
export async function supplementDraft(input,result,{draftLookup,signal,guard,report}){
  const {shape,planning}=result;
  const visits=new Set(shape.days.flatMap(d=>d.events.filter(e=>e[2]==='visit').map(e=>e[7])));
  const places=shape.places.filter(row=>visits.has(row[0]));
  if(draftLookup.catalog&&places.length){
    guard();
    const job=readStops(input,places,draftLookup.catalog,signal);
    if(job.active){
      planning.sources='running';
      report('checking',{planning:{...planning},travelStep:'matching',update:'正在匹配沿途地点'});
      job.limit(cardBudget);
      const {value,status}=await job.pending;
      guard();
      report('checking',{travelStep:'received',update:undefined});
      const reused=value?.shape?supplementPlaces(result,value,{onlyStops:true}):0;
      result.catalog={reused,saved:0,lookup:reused?'hit':status,...reused&&value?.issue&&{partial:value.issue}};
    }
  }
  planning.sourced=shape.places.filter(r=>visits.has(r[0])&&r[5]).length;
  planning.sources=!places.length?'skipped':planning.sourced===places.length?'done':'partial';
}

// A lookup owns its timer, cancellation and late replies. A slow or failed
// service cannot replace a completed answer, or outlive its request.
function optionalRead(signal,read){
  const stop=new AbortController();
  const scoped=AbortSignal.any([signal,stop.signal]);
  let started=false,timer,done=false,deadline=Infinity;
  function limit(ms){
    const end=performance.now()+ms;
    if(done||deadline<=end)return;
    deadline=end;
    clearTimeout(timer);
    timer=setTimeout(()=>stop.abort(new TravelPageTimeout()),ms);
  }
  const pending=read(scoped,()=>{started=true;limit(pageBudget)})
    .then(value=>({value,status:!started?undefined:value?.issue||(value?.unavailable?'unavailable':'empty')}))
    .catch(error=>({status:placeReadIssue(error)||(stop.signal.aborted&&error===stop.signal.reason?'timeout':'unavailable'),
      localTimeout:error instanceof TravelPageTimeout&&!stop.signal.aborted}))
    .finally(()=>{done=true;clearTimeout(timer)});
  return {pending,limit,cancel:()=>stop.abort(),get active(){return started}};
}

// Only validated public names may leave the process as approved exact keys.
// No prose, route text, coordinates, saved history or provider IDs are sent.
export function readStops(input,places,catalog,signal,local){
  const safe=places.filter(r=>!r[5]&&publicName(r[1])&&publicName(r[2])&&areaOf(r[2]));
  return optionalRead(signal,async(stop,started)=>{
    let issue,pendingStops;
    const rows=await lookupPickSources(catalog,safe,stop,started,(reason,ids)=>{
      if(!issue){issue=reason;pendingStops=ids}
    },local);
    const ordered=[];
    for(const place of safe){
      const found=rows.filter(c=>matches(place,['',c.name,c.region,,,,c.local]));
      if(found.length===1&&!ordered.includes(found[0]))ordered.push(found[0]);
      if(local?.recommend&&found.length<2){
        const mapped=mappedStops(place[1],place[2]);
        const suggestion=!found.length&&!mapped.length&&resolveName(place[1],place[2]);
        const options=mapped.length>1?mapped:suggestion?.approximate?suggestion.items:[];
        for(const target of options){
          const linked=rows.filter(c=>matches(['',target.name,place[2]],['',c.name,c.region,,,,c.local]));
          if(linked.length===1&&!ordered.includes(linked[0]))ordered.push(linked[0]);
        }
      }
    }
    const partial={...issue&&{issue},...pendingStops&&{pendingStops}};
    if(ordered.length){
      const ids=new Map();
      const receipt=()=>{
        const reply=recalled(input,[],ordered,ids);
        if(ordered.some(c=>c.open))reply.catalog.providers=ordered.some(c=>!c.open||c.refs?.length)?['cloud','open']:['open'];
        return {...reply,...partial};
      };
      if(local?.photos&&!issue&&!stop.aborted&&ordered.some(c=>c.open)){
        local.preview?.(receipt());
        await local.photos(ordered,{signal:stop,question:local.question,cloud:false}).catch(()=>{});
      }
      return receipt();
    }
    if(issue)return {unavailable:true,...partial};
  });
}

// Existing receipts stay immutable. Only already-bound public rows can be
// enriched, and a late answer cannot populate a different turn.
export async function restoreTripCards(input,read,catalog){
  const {noteId,requestId}=input;
  const saved=read();
  if(!saved||saved.result.requestId!==requestId||saved.result.noteId!==noteId)return {rows:[]};
  const {revision,shape,ground}=saved.result;
  const job=readStops(saved.result,saved.places,catalog,new AbortController().signal);
  // A view-only read never holds up the conversation. Give it a full page
  // deadline, including when a previous foreground request ran out of time.
  job.limit(pageBudget);
  const {value}=await job.pending;
  if(!value?.shape)return {rows:[]};
  const latest=read();
  if(latest?.result.requestId!==requestId||latest.result.revision!==revision||
    JSON.stringify(latest.result.shape)!==JSON.stringify(shape)||JSON.stringify(latest.result.ground)!==JSON.stringify(ground)||
    JSON.stringify(latest.result.catalog)!==JSON.stringify(saved.result.catalog))return {rows:[]};
  const receipt=structuredClone({noteId,requestId,revision,shape,ground});
  const eligible=new Set(latest.places.map(p=>p[0]));
  const count=supplementPlaces(receipt,value,{onlyStops:true,eligible});
  if(!count)return {rows:[]};
  const original=latest.result.catalog;
  receipt.catalog={...original,lookup:'hit',saved:original?.saved??0,reused:(original?.reused??0)+count};
  delete receipt.catalog.pendingStops;
  if(value.issue)receipt.catalog.partial=value.issue;
  else if(count===eligible.size)delete receipt.catalog.partial;
  return {rows:[],receipt};
}

// A provider may return a route line without a card attachment. Accept
// complete arrow-separated names only. Never infer stops from prose or use
// a broad destination page as a substitute for a specific itinerary.
function routeLine(answer,area){
  if(!area)return [];
  const line=answer.split('\n').find(s=>/→|⇒|->/u.test(s));
  if(!line||line.length>480)return [];
  const stops=line.replace(/^(?:建议路线|路线|行程|D\d+|第.{1,3}天)\s*[:：]\s*/iu,'')
    .replace(/[。.!！]+$/u,'').split(/\s*(?:→|⇒|->)\s*/u);
  if(stops.length>12||!stops.every(publicName))return [];
  return stops.map(name=>['',name,area]);
}

function show(input,options,partial){
  options.signal.throwIfAborted();
  if(!options.current(input.noteId,input.revision))throw Error('旅行条件已更新，请按最新条件继续。');
  options.progress?.({stage:'checking',provider:options.connection.tool,...partial});
}

// A bare destination plus trip length has no category to filter by. Only
// the user's own complete public label can authorize this page. A request
// for a route, a neighbourhood, a preference or an exclusion cannot.
function introductoryArea(text,decision){
  if(!decision||typeof text!=='string'||text.length>80)return;
  text=requestedArea(text);
  const label=text.normalize('NFKC').trim().match(/^(?:我(?:们)?)?(?:过年|春节|寒假|暑假|国庆)?(?:想|打算|准备|计划)?(?:去|到)\s*([\p{L}· ]{2,32}?)(?:玩|旅行|旅游|度假|游玩)?(?:\s*(?:[1-9]\d?|[一二两三四五六七八九十]{1,3})\s*天)?[。!！]?$/u)?.[1];
  if(!label||/市$|不要|避开|不去|不想|仅限|只去/.test(label))return;
  const target=atlasLabel(label.trim());
  if(target&&target===atlasLabel(decision)&&target===areaOf(text))return target;
}

export async function agentFirst(input,options,generate,web=false){
  const {signal,discovery,route,publicTrip}=options;
  signal.throwIfAborted();
  if(!options.current(input.noteId,input.revision,true))throw Error('旅行条件已更新，请按最新条件继续。');
  const scope=discovery||publicTrip&&{question:input.question,catalog:publicTrip.catalog};
  const commands=placeCommands(scope);
  const sources=placeSources(scope?.question??input.question);
  if(sources.open&&commands.localMenu&&options.placeProviders?.open?.prepare){
    // Overlap process startup with inference. A cold handshake has no input
    // and cannot emit a place, an error, or an alternate query for this turn.
    void Promise.resolve().then(()=>{if(!signal.aborted)return options.placeProviders.open.prepare()}).catch(()=>{});
  }
  const sourceOnly=sources.explicit&&!web;
  const liveOnly=sourceOnly&&sources.google&&!sources.open&&!sources.cloud;
  const along=alongRouteIdeas(input.question);
  const compact=!web&&!route?.days&&!along&&!/行程|路线|走法|安排|顺序|换乘|自驾|游览顺序|日游|[一二两三四五六七八九十0-9]天|route|itinerary/iu.test(input.question)&&commands.compact;
  const guide=[sourceOnly&&'只用用户指定的来源。按菜单发送标记后由客户端展示已获授权的结果，不另附猜测的地点卡或声称工具已命中。'+
    (liveOnly?'Google 内容只在本轮的独立列表出现，不转述、拼入附件或写入笔记。':''),along&&'沿途推荐时，正文、表格和分城市清单里建议游览的每个地点，都须在 picks 中按首次推荐顺序各列一次。不要只列途经城市或挑几个示例。多站线路可用一条 places.v1 指令同时列出本轮可选的沿线地区。仅作为备选的景点不标天序，不改变原行程。',route?.days&&'如果本轮在排路线，按本趟 '+route.days+' 天给出顺序，地点卡用 D1、D2 等对应每一天。',
    discovery?.more&&'延续上一轮问题「'+discovery.question+'」，避开已有地点。'].filter(Boolean).join('\n');
  let decision,page,extra,publication=false,visible=false,finished=false,closed=false;
  let grouped=false,agentResult,selected;
  // The legacy bare marker introduces advice alongside a catalog lookup.
  // A newly recognized alias must not turn that advice into a list-only reply.
  function restrictReply(){
    const legacyName=compact?.named&&decision?.kind==='places'&&!decision.instruction&&!decision.area;
    return sourceOnly||!!compact?.venues&&!legacyName;
  }
  function select(rows){
    if(restrictReply()&&decision?.kind==='picks'&&!discovery?.more)
      selected=rows.filter(row=>{
        if(!commands.allowedArea(areaOf(row[2])))return false;
        if(!compact?.named)return true;
        const expected=compact.named.map(name=>providerName(name,row[2]));
        const offered=resolveName(row[1],row[2])?.items.map(i=>i.name)??[row[1]];
        return offered.some(name=>expected.includes(providerName(name,row[2])));
      }).slice(0,6);
  }
  function previewBatch(value){
    if(closed||signal.aborted||!options.current(input.noteId,input.revision)||!value?.shape)return;
    if(agentResult&&!visible){
      const preview=structuredClone(agentResult);
      supplementPlaces(preview,structuredClone(value),{cloudFirst:visible,keepOrder:grouped&&visible});
      show(input,options,{text:preview.shape.answer,preview});
    }else{
      show(input,options,{...agentResult&&{text:agentResult.shape.answer},preview:{...structuredClone(value),coverOnly:true,catalog:{...value.catalog,ready:true}}});
      visible=true;
    }
  }
  // An area is a consistency check, not authority to invent a search. Only
  // a complete decision from the Agent may start the parallel lookup.
  function decide(next){
    if(finished||decision||signal.aborted)return;
    decision=next;
    show(input,options,{stage:'searching',travelStep:'understood'});
    if(next.kind!=='places'||web&&!next.instruction)return;
    const choice=next.instruction?commands.resolve(next.instruction):
      options.placeProviders&&next.area&&introductoryArea(scope?.question??input.question,next.area)&&
        commands.resolve({areas:next.area,terms:'all'});
    if(next.instruction&&!choice){
      // An invalid command cannot authorize a second, implicit name read.
      decision={kind:'answer'};
      return;
    }
    if(!scope&&!route?.discovery||!options.current(input.noteId,input.revision))return;
    const q=scope?.question??input.question;
    const target=areaOf(q)||areaOf(scope?.area);
    if(next.area&&(!atlasLabel(next.area)||target&&!matchingRegion(next.area,target)))return;
    page=optionalRead(signal,async(stop,started)=>{
      let sent=false;
      const onLookup=()=>{
        if(sent)return;
        sent=true;
        started();
        show(input,options,{stage:'searching',travelStep:'matching',update:'正在匹配地点'});
      };
      // A typed request is complete. Never reinterpret the prose, or
      // substitute an inn list for a requested activity or an empty page.
      const single=choice&&(choice.city||choice.cities?.length===1&&choice.cities[0]);
      if(choice?.groups||single&&(options.placeProviders||!sources.cloud||choice?.subject||
        choice?.publication==='温泉'&&hasGuideInns(single,options.recommendationCatalog,input.expandIdeas?.seen))){
        grouped=true;
        const groups=choice.groups?choice:{city:single,groups:[choice]};
        return readPlaceGroups(input,scope,groups,options.recommendationCatalog,stop,onLookup,previewBatch,
          options.placeProviders,googlePlaces=>{
            if(!closed&&!stop.aborted&&options.current(input.noteId,input.revision))show(input,options,{googlePlaces});
          });
      }
      if(!sources.cloud)return;
      if(choice&&!choice.publication)return searchPlaces(input,{...scope,onLookup,choice},stop);
      const initial=!discovery?.more&&introductoryArea(q,next.area);
      const hit=!choice&&scope&&await searchPlaces(input,{...scope,onLookup,initial},stop);
      if(!sent&&scope&&!discovery?.more&&options.recommendationCatalog){
        const cards=await publicationCards(q,options.recommendationCatalog,stop,()=>{
          publication=true;
          onLookup();
        },choice);
        if(cards.length)return recalled(input,[{city:choice?.city||target}],cards);
      }
      if(choice)return;
      if(!sent&&route?.discovery&&route.statements?.length===1&&route.statements[0]===input.question)
        return discoverPlaces(input,route.catalog,stop,onLookup);
      return hit;
    });
    page.pending.then(({value})=>{
      if(closed||!page.active||signal.aborted||!options.current(input.noteId,input.revision))return;
      show(input,options,{stage:finished?'checking':'searching',travelStep:'received',update:undefined});
      if(!finished&&!grouped)previewBatch(value);
    }).catch(()=>{ /* A closed renderer cannot accept another preview. */ });
  }
  try{
    let result;
    try{result=await generate(input,{...options,catalogJob:{agentFirst:true,web,sourceOnly,get resultsOnly(){return restrictReply()},
      compact,datedRoute:!!route?.days,commands:commands.guide,guide,decide,select}})}
    catch(error){
      signal.throwIfAborted();
      if(!page?.active)throw error;
      // A cold local service may still be preparing the only usable
      // response. Once cards are visible, retain the short closing budget.
      page.limit(grouped&&!visible?cardBudget:textBudget);
      const {value}=await page.pending;
      signal.throwIfAborted();
      if(!visible||!value?.shape||!options.current(input.noteId,input.revision))throw error;
      return {...value,coverOnly:true,catalog:{...value.catalog,advice:'failed',lookup:'hit',
        ...value.issue&&{partial:value.issue}}};
    }
    finished=true;
    signal.throwIfAborted();
    if(!options.current(input.noteId,input.revision))throw Error('旅行条件已更新，请按最新条件继续。');
    if(result.followUp||decision?.kind==='answer')return result;
    if(along)result.routePicks=result.shape.places.map(row=>row[0]);
    const {shape}=result;
    const itinerary=decision?.kind==='route'||!decision&&!!route?.days;
    if(result.review?.left.some(issue=>issue.kind==='backtrack'))return result;
    const outline=itinerary&&agentOutline(shape,route?.days);
    if(outline)result.catalog={reused:0,saved:0,outline};
    const actionable=!!shape.places.length;
    const byName=decision?.kind==='picks'&&sources.open&&options.placeProviders?.open?.find;
    const mayMatch=(sources.cloud||byName)&&!web&&!!(discovery||route||publicTrip)&&!discovery?.more;
    if(grouped)agentResult=result;
    // Without a decision stream a bound list is still an Agent choice.
    // Never start a speculative lookup from just the question or a delta.
    if(!visible&&(page?.active||mayMatch&&(actionable||itinerary))){
      show(input,options,{text:shape.answer,...actionable&&{preview:structuredClone(result)}});
      signal.throwIfAborted();
    }
    // A fast, text-only completion does not revoke a structured request.
    // Let the other batches land while the first cards remain actionable.
    const budget=grouped||actionable||sourceOnly||selected?.length?cardBudget:textBudget;
    const deadline=performance.now()+budget;
    page?.limit(budget);
    const {value,status:pageStatus,localTimeout}=await page?.pending??{};
    signal.throwIfAborted();
    if(!options.current(input.noteId,input.revision))throw Error('旅行条件已更新，请按最新条件继续。');
    let status=value?.liveOnly?undefined:pageStatus,pendingStops,providers=value?.catalog?.providers;
    let reused=value?.shape?supplementPlaces(result,value,{cloudFirst:visible,keepOrder:grouped&&visible}):0;
    // A region or publication page answers a different question from an
    // exact lookup. Even a successful page can miss some or all of the
    // Agent's picks. Only bind missing rows, inside the same final budget.
    const remaining=deadline-performance.now();
    // The short publication deadline can expire before this turn's budget.
    // Never retry it or follow an HTTP rejection with extra requests.
    const canFill=pageStatus==='empty'||publication&&localTimeout;
    if(mayMatch&&remaining>0&&(!page?.active||actionable&&canFill)){
      const catalog=discovery?.catalog||route?.catalog||publicTrip?.catalog;
      const stops=selected??(actionable?shape.places:itinerary&&routeLine(shape.answer,areaOf(input.question)||areaOf(scope?.area)));
      const local=decision?.kind==='picks'&&{open:byName&&options.placeProviders.open,allow:commands.localArea,only:!sources.cloud,recommend:!itinerary,
        photos:!sources.explicit&&!sources.localOnly&&options.placeProviders?.photos,question:scope?.question??input.question,
        preview:batch=>{
          if(!options.current(input.noteId,input.revision)||signal.aborted)return;
          const preview=structuredClone(result);
          supplementPlaces(preview,batch);
          show(input,options,{preview});
        }};
      if(stops?.length)extra=readStops(input,stops,catalog,signal,local);
      if(extra?.active){
        extra.limit(remaining);
        show(input,options,{travelStep:'matching',update:local?'正在核对地点资料':'正在匹配云端地点'});
        const exact=await extra.pending;
        show(input,options,{travelStep:'received',update:undefined});
        status=exact.status;
        if(actionable)pendingStops=exact.value?.pendingStops;
        if(exact.value?.shape){
          if(sources.localOnly)localPictures(exact.value.shape);
          const count=supplementPlaces(result,exact.value,{onlyStops:actionable&&!local?.recommend});
          if(count&&exact.value.catalog?.providers)providers=exact.value.catalog.providers;
          reused+=count;
        }
      }
    }
    signal.throwIfAborted();
    if(!options.current(input.noteId,input.revision))throw Error('旅行条件已更新，请按最新条件继续。');
    if(restrictReply()){
      const namedResponse=compact?.named&&nameNotice(compact,shape.places.map(([,name,region])=>({name,region})));
      shape.answer=reused&&namedResponse?namedResponse:reused?(sourceOnly?'已从指定来源找到 '+reused+' 处地点。':value?.shape?.answer||'已核对 '+reused+' 处地点。'):
        value?.liveOnly?'Google Maps 地点仅在本轮显示。':
        status&&status!=='empty'?'这次没能读取指定的地点来源。':
        !page?.active&&!extra?.active?'没有符合本轮条件的可用查询。':'没有找到符合这些条件的地点。';
      result.raw=shape.answer;
    }
    if(status||reused)result.catalog={...result.catalog,reused,saved:0,lookup:reused?'hit':status,
      ...reused&&status&&status!=='empty'&&{partial:status},
      ...pendingStops&&{pendingStops},
      ...providers&&{providers},
      ...!itinerary&&value?.catalog?.search&&{search:true}};
    return result;
  }finally{
    closed=finished=true;
    page?.cancel();
    extra?.cancel();
  }
}
