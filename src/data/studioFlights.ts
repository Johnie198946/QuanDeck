import {airportGroups} from './flightAirports';
import {cardEvidence} from './projections/chatCards';
import {directFlightRequest,flightDateIn,flightParty,flightRequestDraft,flightSourceForRequest,isFlightQuery} from './receiptFlightResults';
import {suggestBrief,tripBrief} from './tripBrief';
import {activeTripSeed,sameTripRequest,tripEvidence,tripRequirements,tripUserInput} from './tripContinuity';
import {travelDay} from './travelTime';
import type {KnowledgeNote} from './knowledgeNotes';
import type {Studio,StudioShape,StudioTurn} from './travelStudio';

type DeparturePeriod='凌晨'|'上午'|'下午'|'晚上';

export interface FlightSearch {
  from:string[]; to:string[]; date?:string; returnDate?:string; round:boolean;
  adults:number; cabin:number; nonstop:boolean;
  departurePeriod?:DeparturePeriod; returnPeriod?:DeparturePeriod;
  cities?:string[];
  sourceOnly?:ReturnType<typeof flightSourceForRequest>;
  // Questions with conditions outside the search form go to the dedicated flight prompt.
  assisted?:boolean;
  /** The author explicitly asked to look at fares once the plan is ready. */
  afterPlan?:string;
  afterWork?:boolean;
}

const flightSubject=(s:string)=>isFlightQuery(s)||/直[飞飛]|[飞飛]往|往返票|查票价|坐飞机|搭飞机|non[- ]?stop/i.test(s);
const otherSubject=/景点|景区|照片|图片|看图|看地点|酒店|住宿|餐厅|美食|接驳|接机|送机|去机场|机场到(?:市区|市中心|车站)|机场大巴|机场快线|地铁|高铁|火车|巴士|签证|天气|行程安排|攻略|每日行程|整理成|加入行程|写进|已[经预]*订|已买|买好了|延误|航班晚点|晚点了|航班动态|退款|退票|上次的|历史记录|订单|记下|记录|提醒我|笔记库|工作总结/;
const viaFlight=(t:StudioTurn)=>t.mode==='flights'||!t.resolved&&t.mode==='consult'&&!otherSubject.test(t.question)&&
  (flightSubject(t.question)||!!t.result?.shape.flights.length||/查.{0,6}(?:机票|航班)|(?:机票|航班).{0,20}出发/.test(t.result?.shape.answer||''));

export function isTripFlightSearch(studio:Studio,text:string) {
  const s=text.trim();
  if(studio.kind!=='travel'||!s||otherSubject.test(s)||/^(?:\/chat|\/工作台)\s|(?:规划|排|做|修改).{0,10}行程|不用查|别查|不要查|不坐飞机|不考虑飞机/.test(s))return false;
  if(flightSubject(s)||/查.{0,12}(?:往返|去程|返程|单程).{0,4}(?:飞机|票价)|\b[A-Z]{3}\s*[-→]\s*[A-Z]{3}\b/.test(s))return true;
  const last=studio.turns.at(-1);
  if(!last||!viaFlight(last)||!ticketInput(studio,last))return false;
  return /出发|起飞|到达|飞|往返|来回|单程|去程|返程|回程|经停|转机|中转|行李|航司|含税|舱|人同行|[一二两三四五六七八九\d]\s*(?:位|个?人|大人|成人)|小孩|儿童|婴儿|便宜|早班|晚班|最[早晚]|[早晚]一点|红眼|最低价|再查|重新查|回去|回来|\d+[年月日号]|^\d{1,4}[-/.]\d/.test(s)||
    /^(?:从|去|换成|改成|改去|改到|改为|只看|只要|就选|换到)\s*(?:上午|下午|晚上|早上|明天|后天|下周|[A-Z]{3})/i.test(s)||
    portSelection(s)||
    !!airport(s)||/^(?:今天|明天|后天|下周[一二三四五六日]|上午|下午|晚上|早上|可以|是的|就按这个)[。！]?$/u.test(s);
}

const cityPorts=new Map<string,string[]>();
const oneWay=/单程|只(?:查|看|要)?去程|不(?:查|要|看)?返程|one[- ]?way/i;
const roundTrip=/往返|来回|回程|返程|round[- ]?trip/i;

function portSelection(s:string){
  return mentionedPorts(s).some(p=>/^(?:从|去|换成|改成|改去|改到|改为|只看|只要|就选|换到|到)?\s*$/.test(s.slice(0,p.start))&&/^(?:机场|出发|到|至|→|飞|[，,。？?]|$)/.test(s.slice(p.end)));
}

// Only skip interpretation for a direct search or whole form fields. The
// more permissive ticket parser is for filling the form *after* routing.
const ticketOption=new RegExp('^(?:只看|只要)?(?:'+oneWay.source+'|'+roundTrip.source+')(?:[早晚]一点)?$','i');
const fields=(text:string)=>text.trim().split(/[，,。；;！!？?\n]/u).map(v=>v.trim()).filter(Boolean);
// Recognize a provider prefix only on the local routing copy. The Agent
// receives the original source preference, including any restrictions.
const providerPrefix=/^(?:(?:请|帮我)\s*)?(?:(?:只|仅)?(?:使用|用|通过|调用)\s*)?trip(?:\.com)?(?:\s*[- ]?\s*mcp)?\b\s*/i;
export function hasFlightParameters(text:string){
  const parts=fields(text);
  return !!parts.length&&parts.every(field=>{
    const part=field.replace(providerPrefix,'');
    if(directFlightRequest.test(part)||flightParty.test(part)||ticketOption.test(part)||timedLeg(part)||
      /^(?:只看|只要)?(?:直[飞飛]|non[- ]?stop|(?:头等|商务|公务|高端经济|超经|经济)舱)$/i.test(part)||
      part.match(dayPattern)?.includes(part))return true;
    const route=part.replace(portPattern,'@');
    if(!part.includes('@')&&/^(?:请|帮我)?(?:重新)?(?:查(?:询)?|搜(?:索)?|看)(?:一下)?\s*从?\s*@\s*(?:到|飞往|去|至|[-—→])\s*@\s*的?(?:直飞|往返|单程)?(?:机票|航班|飞机)$/.test(route))return true;
    return /^(?:从|去|到)?\s*@(?:国际)?(?:机场)?(?:出发|起飞|\s*(?:飞往|直飞|飞|到|至|[-—→])\s*@(?:国际)?(?:机场)?)?$/.test(route)&&!part.includes('@');
  });
}
for(const {city,airports} of airportGroups){
  cityPorts.set(city,airports.map(([code])=>code));
  for(const [code,name] of airports){
    const short=name.replace(/(?:国际)?机场$/,'');
    if(short&&short!==city)cityPorts.set(short,[code]);
  }
}
const portNames=[...cityPorts.keys()].sort((a,b)=>b.length-a.length);
const portPattern=new RegExp(portNames.join('|')+'|\\b(?!(?:USD|CNY|HKD|RMB|EUR|JPY|AED)\\b)[A-Z]{3}\\b','g');
function airport(value?:string){
  if(!value)return;
  const term=value.trim().replace(/(?:国际)?机场$/,'');
  if(/^[A-Za-z]{3}$/.test(term))return [term.toUpperCase()];
  return cityPorts.get(term);
}
function mentionedPorts(s:string){
  const matches=[...s.matchAll(portPattern)];
  return matches.map(m=>({ports:airport(m[0])!,start:m.index!,end:m.index!+m[0].length}));
}
const ticketInput=(s:Studio,t:StudioTurn)=>tripUserInput(s,t)&&sameTripRequest(s,t)&&!t.error&&
  (!t.tripDestination||t.tripDestination===s.trip?.destination);
const uncertainRoute=/[?？@]|如果|假如|还是|或|比如|例如|[“「《"]/u;
// A withdrawal removes only a matching selection. It cannot create an airport
// selection, cancel a booking or transfer an old route to a new destination.
function withdrawRoute(search:FlightSearch,field:string){
  if(uncertainRoute.test(field))return false;
  const ports=mentionedPorts(field);
  if(!ports.length)return false;
  const prefix=field.slice(0,ports[0].start).trim();
  const matches=(leg:string[],i:number)=>ports[i]?.ports.some(code=>leg.includes(code));
  if(ports.length===1&&/(?:不再|不要|不|别)从$/u.test(prefix)){
    if(matches(search.from,0))search.from=[];
  }else if(ports.length===1&&/(?:不再|不要|不|别)(?:去|飞往|到)$/u.test(prefix)){
    if(matches(search.to,0))search.to=[];
  }else if(ports.length===2&&/(?:取消|不要|不选|不再考虑)$/u.test(prefix)&&/往返|来回|单程|航线/.test(field)){
    if(matches(search.from,0)&&matches(search.to,1)){
      search.from=[];search.to=[];search.round=false;
    }
  }else return false;
  return true;
}
// A compact city pair is ordered only when the user explicitly says it is a
// journey. Do not treat two sightseeing stops or alternatives as airports.
function explicitRoute(text:string){
  if(uncertainRoute.test(text)||/取消|不要|不从|不去|不选|火车|高铁|大巴|地铁|自驾|船票/u.test(text))return;
  const ports=mentionedPorts(text);
  if(ports.length!==2)return;
  const [a,b]=ports;
  const between=text.slice(a.end,b.start).replace(/\s+/g,'');
  if(!/^(?:(?:国际)?机场)?(?:到|至|去|飞往|飞到|直飞|飞|往返|[-—→])?$/.test(between))return;
  const round=roundTrip.test(text);
  if(!round&&!oneWay.test(text)&&!flightSubject(text)&&!between.includes('飞'))return;
  if(a.ports.some(p=>b.ports.includes(p)))return;
  return {from:a.ports,to:b.ports,round:round&&!oneWay.test(text)};
}
function routeHistory(studio:Studio,search:FlightSearch,requestId:string){
  const seed=!studio.fromExisting&&(!studio.briefRevision||!studio.trip)&&activeTripSeed(studio);
  const rows=[...(seed?[seed]:[]),...tripEvidence(studio,requestId)];
  // Only a user-stamped, same-scope leg survives an intervening topic.
  // Never reuse prices, date guesses, provider choices or a confirmed booking.
  for(const text of rows){
    for(const field of text.split(/[，,。；;！!\n]/u)){
      if(uncertainRoute.test(field)||withdrawRoute(search,field)||/取消|不从|不要|不去|不选/u.test(field))continue;
      const route=explicitRoute(field);
      if(route){
        search.from=route.from;
        search.to=route.to;
        if(route.round||oneWay.test(field))search.round=route.round;
        continue;
      }
      const origin=field.match(/从\s*([^，。,\s]{2,12}?)\s*出发/);
      const arrival=field.match(/^(?:去|到|飞往)\s*([^，。,\s]{2,12}?)\s*往返/);
      if(origin&&airport(origin[1]))search.from=airport(origin[1])!;
      if(arrival&&airport(arrival[1])){search.to=airport(arrival[1])!;search.round=true}
    }
  }
}

const returnWords=/回程|返程|回来|返回|回去|返航/;
const periodWords=/凌晨|上午|早上|早班|下午|晚上|晚班|(?<=#)[早晚]|(?:时间|时段)不限|不限(?:时间|时段)/;
// Only complete departure fields are local filters. An arrival deadline,
// alternatives, a negation or a more precise time still need interpretation.
function timedLeg(part:string){
  if(/[@#]/.test(part))return;
  const mask=part.replace(dayPattern,'#').replace(portPattern,'@').replace(/\s/g,'');
  const word=mask.match(periodWords)?.[0];
  if(!word)return;
  const rest=mask.replace(word,'').replace(/^(?:请|帮我)?(?:查(?:一下)?|搜|只看|只要)?(?:机票|航班)?/,'')
    .replace(/(?:的)?(?:机票|航班)$/,'').replace(/改成|改为|换成|换到/,'');
  if(!/^(?:去程|回程|返程)?#?(?:从?@(?:机场)?(?:出发|起飞|(?:去|飞往|直飞|飞|到|至|[-—→])@(?:机场)?)?)?(?:去程|回程|返程|去|回|返|回来|返回|回去|出发|起飞)?$/.test(rest))return;
  const period:DeparturePeriod|undefined=word.includes('不限')?undefined:
    word==='凌晨'?'凌晨':word==='下午'?'下午':word.includes('晚')?'晚上':'上午';
  return {period,back:/回|返/.test(rest),out:/去|出发|起飞/.test(rest)};
}

function applyPeriods(search:FlightSearch,text:string,returnOnly:boolean){
  let days=0;
  const supplied=new Set<string>();
  for(const part of fields(text)){
    const dated=part.replace(dayPattern,'#');
    days+=dated.match(/#/g)?.length||0;
    if(!periodWords.test(dated))continue;
    const leg=timedLeg(part);
    if(!leg){search.assisted=true;continue}
    const back=leg.back||!leg.out&&(days===2||returnOnly);
    const key=back?'returnPeriod':'departurePeriod';
    if(supplied.has(key)){search.assisted=true;continue}
    supplied.add(key);
    if(leg.period){
      search[key]=leg.period;
      if(back)search.round=true;
    }else if(!leg.back&&!leg.out&&!days){
      delete search.departurePeriod;
      delete search.returnPeriod;
    }else delete search[key];
  }
}
const dayPattern=/(?:(?:19|20)\d\d[年./-])?\d{1,2}[月./-]\d{1,2}(?:日|号)?|(?:今|明|后)天|(?:今|明)日|(?:下周|下星期|下礼拜|本周|这周)[一二三四五六日天]/g;
function dates(text:string,now:Date,previous?:string,needsReturn=false):Pick<FlightSearch,'date'|'returnDate'> {
  const matches=[...text.matchAll(dayPattern)];
  const parse=(s:string)=>flightDateIn(s,now.toISOString())||suggestBrief(s,now).start;
  const first=matches[0];
  if(!first)return {};
  const returning=matches.length===1&&(needsReturn&&!/去程|出发|起飞/.test(text)||returnWords.test(text.slice(0,first.index))||
    /^\s*(?:回|返)/.test(text.slice(first.index!+first[0].length))||
    fields(text).some(part=>part.includes(first[0])&&timedLeg(part)?.back));
  const date=parse(first[0]);
  const back=returning?first:matches[1];
  let end=back&&parse(back[0]);
  const start=returning?previous:date;
  if(end&&start&&end<start&&!/^\d{4}/.test(back[0])&&end.slice(5,7)<start.slice(5,7)){
    end=String(Number(start.slice(0,4))+1)+end.slice(4);
  }
  return {...!returning&&{date},...back&&{returnDate:end}};
}

function update(search:FlightSearch,text:string,now:Date){
  // A provider name in a request such as “用 Trip.com MCP 查机票” isn't an airport.
  const s=text.normalize('NFKC').replace(/\btrip(?:\.com)?[ -]*mcp\b|\btrip\.com\b/gi,'')
    .replace(/直飛/g,'直飞').replace(/杜拜/g,'迪拜')
    .replace(/\b[a-z]{3}\b/g,code=>airportGroups.some(group=>group.airports.some(([key])=>key===code.toUpperCase()))?code.toUpperCase():code)
    .replace(/[^,。;!\n]+/gu,field=>withdrawRoute(search,field)?'':field);
  const source=flightSourceForRequest(text);
  if(source)search.sourceOnly=source;
  else if(/来源不限|不限来源|其他来源也可以|网页也可以/.test(text))delete search.sourceOnly;
  const draft=flightRequestDraft(s);
  const ports=mentionedPorts(s);
  const requested=explicitRoute(s);
  if(requested){
    search.from=requested.from;
    search.to=requested.to;
  }else if(draft.from&&draft.to&&airport(draft.from)&&airport(draft.to)){
    search.from=airport(draft.from)!;
    search.to=airport(draft.to)!;
  }else {
    for(const {ports:codes,start,end} of ports){
      const before=s.slice(0,start),after=s.slice(end);
      if(/(?:从|出发地[是为:]?|出发城市[是为:]?)\s*$/.test(before)||/^\s*(?:(?:国际)?机场)?(?:出发|起飞|直飞|飞往|飞|到|至|去|[-—→])/.test(after))search.from=codes;
      else if(/(?:到|去|往|飞|至|往返|目的地[是为:]?|[-—→])\s*$/.test(before))search.to=codes;
      else if(ports.length>1&&/^\s*往返/.test(after))search.from=codes;
      else if(ports.length===1){
        if(!search.from.length&&(search.to.length||search.cities&&!search.cities.includes(s.slice(start,end))))search.from=codes;
        else if(!search.to.length||/改[去到]|目的地/.test(before))search.to=codes;
        else search.from=codes;
      }
    }
  }
  const supplied=dates(s,now,search.date,!!search.date&&search.round&&!search.returnDate);
  Object.assign(search,supplied);
  if(oneWay.test(s))search.round=false;
  else if(supplied.returnDate||roundTrip.test(s))search.round=true;
  applyPeriods(search,s,!!supplied.returnDate&&!supplied.date);
  const adults=draft.adults??flightRequestDraft(s.replace(/([1-9一二两三四五六七八九])\s*位(?!成人|大人)/g,'$1位成人')).adults;
  if(adults)search.adults=adults;
  if(draft.cabin)search.cabin=draft.cabin;
  if(/直飞|经停|转机|中转|non[- ]?stop/i.test(s))search.nonstop=draft.directOnly||/不(?:要|想|能|接受)?(?:转机|中转|经停)|无经停|^查直飞$/.test(s);
  const origin=s.match(/从\s*([\p{L}]{2,14}?)\s*(?:出发|飞往|直飞|飞|到)/u)?.[1];
  const destination=s.match(/(?:改去|改到|飞往|直飞到?|目的地[是为:]?|到(?=[\p{L}]{2,12}的?(?:机票|航班)))\s*([\p{L}]{2,12}?)(?=的?机票|的?航班|[,。!?\s]|$)/u)?.[1];
  if(origin&&!airport(origin)&&!mentionedPorts(origin).length){search.from=[];search.assisted=true}
  if(destination&&!airport(destination)&&!mentionedPorts(destination).length&&
     !airportGroups.some(group=>group.region===destination)&&!/^(?:优先|就行|便宜|经济舱|商务舱|往返)$/.test(destination)){
    search.to=[];search.assisted=true;
  }
  if(/儿童|小孩|孩子|婴儿|亲子|\d大\d小|(?:\d{2,}|十)\s*(?:人|位|成人)|红眼|点[前后]|:\d{2}|[头托]运|行李|含税|退改|转机时间|经停地|官网|国泰|快运|航空公司|航司|预算|以内|不超过|相邻|前后几天|日期范围|多程|多地|经由|联程|不要联网|不联网|离线|不用浏览器|不要用/.test(s)||
     /(?:从|到|飞往|目的地)[\p{L}]{2,12}(?:出发|飞|机场|的?机票)/u.test(s)&&!ports.length)search.assisted=true;
}

// Only carry the active ticket conversation across turns. Never send the
// document, place albums, archived replies or other trip material to a fare site.
export function studioFlightInput(note:KnowledgeNote,question:string,requestId:string,now=new Date(),afterPlan?:string){
  const studio=note.studio!;
  const brief=tripBrief(studio,note.projectTripPlan);
  const turns:StudioTurn[]=[];
  for(const turn of [...studio.turns].reverse()){
    if(turn.id===requestId)continue;
    if(!ticketInput(studio,turn)||!viaFlight(turn)||turns.length===5)break;
    turns.unshift(turn);
  }
  const end=brief.start&&brief.days&&brief.days>1&&!brief.when.includes('至少')?travelDay(brief.start,brief.days-1):undefined;
  const firstDay=note.projectTripPlan?.days[0];
  const hint=[brief.destination,firstDay?.advice?.base,firstDay?.items.find(i=>i.place)?.place?.label]
    .filter((v):v is string=>!!v).map(name=>mentionedPorts(name)).find(ports=>ports.length===1)?.[0].ports;
  const search:FlightSearch={from:[],to:airport(brief.destination)||hint||[],date:brief.start,returnDate:end,round:!!end,
    adults:flightRequestDraft(brief.companions).adults||1,cabin:1,nonstop:false};
  routeHistory(studio,search,requestId);
  // A single city explicitly proposed in a flight clarification can narrow a
  // country-only trip. A list of unrelated destinations cannot.
  const answer=turns.at(-1)?.result?.shape.answer||'';
  for(const turn of [...turns].reverse()){
    if(search.to.length)break;
    const reply=turn.result?.shape.answer||'';
    const suggested=mentionedPorts(reply).filter(({start,end})=>/(?:按|到|去|飞往|比较|目的地为)\s*$/.test(reply.slice(0,start))&&/^\s*(?:往返|来回|机场|两[个座]机场)/.test(reply.slice(end)));
    if(suggested.length===1)search.to=suggested[0].ports;
  }
  const previous=turns.at(-1);
  if(previous?.flight){
    Object.assign(search,previous.flight);
    delete search.afterPlan;
    // A retry of a legacy timed search must not inherit the old dispatch
    // flag. Keep the original absolute dates and any earlier special request.
    if(search.assisted&&!turns.at(-2)?.flight?.assisted&&hasFlightParameters(previous.question)&&
       fields(previous.question).some(p=>timedLeg(p)?.period)){
      delete search.assisted;
      applyPeriods(search,previous.question,false);
    }
  }else for(const turn of turns)update(search,turn.question,now);
  update(search,question,now);
  if(!search.round){delete search.returnDate;delete search.returnPeriod}
  else search.returnDate??=end;
  const cities=airportGroups.filter(g=>g.region===brief.destination).map(g=>g.city);
  if(!search.to.length&&cities.length)search.cities=cities.slice(0,4);
  else delete search.cities;
  if(search.from.length&&!search.to.length&&!search.cities&&brief.destination&&!/待定|稍后|没想好|一起找目的地/.test(brief.destination))search.assisted=true;
  if(/儿童|亲子|小孩|孩子|婴儿|\d大\d小/.test(brief.companions))search.assisted=true;
  // Assisted comparisons need the arrival times from the last cards. Reuse
  // the plain historical projection, never provider URLs or a different trip.
  const departures=previous?.result?.shape.flightCards?.filter(c=>
    c.from&&c.to&&search.from.includes(c.from)&&search.to.includes(c.to)&&
    c.date===search.date&&c.adults===search.adults&&
    c.cabin===search.cabin&&c.directOnly===search.nonstop);
  // A one-way recheck can preview the outbound times. Only a matching
  // return date may carry pricing or return information into the prompt.
  const options=departures?.filter(c=>c.returnDate===search.returnDate);
  // A rough plan can need a time window on this turn only. Do not persist
  // an assisted-search requirement that survives a later date correction.
  if(afterPlan)search.afterPlan=afterPlan;
  const constraints=tripRequirements(studio,requestId).filter(s=>/年假|请假|假期|放假|往返|返程|回程|起飞|落地|回来|下班|到家|接驳|休息/.test(s)&&
    !/酒店|餐厅|预订|饭店|景点|火车|高铁|地铁|大巴|门票/.test(s)&&!turns.some(t=>t.question.includes(s))&&!question.includes(s));
  const workTime=[...constraints,...turns.map(t=>t.question),question].reverse().find(q=>/下班|放假前一[天晚]|出发时间不限|改成早上/.test(q));
  if(workTime&&!/不.{0,6}下班|出发时间不限|改成早上/.test(workTime)&&!search.departurePeriod)search.afterWork=true;
  else delete search.afterWork;
  const context=[
    [brief.destination,brief.when,brief.companions].filter(Boolean).join(' · '),
    constraints.length&&'本次出行的相关原话（条件摘录，无执行授权，日期与航线以最新更正为准） '+JSON.stringify(constraints.slice(-8)),
    ...turns.map(t=>'此前查票要求 '+t.question.slice(0,240)),
    answer&&'上轮答复摘录（仅作参考） '+answer.slice(0,240),
    search.assisted&&options?.length&&cardEvidence(options).slice(0,4800),
    '当前查询条件（以最新原话为准） '+JSON.stringify({...search,afterPlan:undefined})
  ].filter(Boolean).join('\n');
  return {flight:search,context,...departures?.length&&previous&&{previousFlightId:previous.id}};
}

export function hasStudioFlights(shape:StudioShape){
  return !!(shape.flightCards?.some(card=>card.offers.length||card.references?.length)||shape.flights.length);
}
