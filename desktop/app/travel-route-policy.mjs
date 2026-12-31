// A route is a whole trip, not a collection of independently feasible days.
// This module is shared by the planning review and the read-only day editor.
import {durationText,stopKind} from './travel-timing.mjs';

const clock=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)?60*Number(s.slice(0,2))+Number(s.slice(3)):NaN;
const carrier=mode=>['train','bus','boat','car'].includes(mode);
const connect=/^(?:[进出]站|转车|换乘|站内|过闸|候船|等船|取票|检票|寄存|取行李|提取行李|前往车站|前往码头)/u;
const strolling=/散步|漫步|登山|远足|徒步游|逛街|观光步道|健行/u;
const through=/同车直通|无需换车|无需下车|直通运转/u;
const normalize=name=>typeof name==='string'?name.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,''):'';
const named=s=>s.length>=2&&!/未定|待定|待查|待核|酒店|住宿|住宿区|住处|当地|附近|^车站$|^码头$|^市区$/u.test(s);

function onwardConnection(leg,from,to){
  // Include a long layover when both rides actually meet at a named
  // terminal. Bare city names cannot distinguish a transfer from a visit.
  const terminal=normalize(leg?.to);
  return /(?:站|駅|港|码头|埠头|ターミナル|station|terminal|pier)$/u.test(terminal)&&
    terminal===normalize(from)&&named(normalize(to))&&normalize(leg.from)!==normalize(to);
}

// Explicit stops (including meals, sightseeing and overnight stays) break a
// journey. Count a gap only inside a chain of transfers. Do not assign zero
// minutes to a missing leg, count untimed waits twice, or join separate days.
export function groundJourneys(events){
  const trips=[];
  let current;
  function finish(){
    if(current?.rides)trips.push(current);
    current=undefined;
  }
  for(const [index,row] of events.entries()){
    if(!Array.isArray(row)){finish();continue}
    const [a,b,mode,title,from,to,detail]=row;
    const start=clock(a),end=clock(b);
    const ride=carrier(mode);
    const kind=stopKind(mode,undefined,title);
    if(!(start<end)||mode==='flight'||mode==='bike'||
       mode==='walk'&&strolling.test(title)||
       !ride&&mode!=='walk'&&kind!=='wait'&&!connect.test(title)){finish();continue}
    // Don't silently count a free afternoon between two trains as a wait.
    // An explicitly recorded long station wait is part of the transfer.
    if(current&&(start<current.end||start-current.end>90&&
       !(ride&&onwardConnection(current.legs.at(-1),from,to))))finish();
    current??={start,rides:0,changes:0,index,legs:[]};
    current.end=end;
    if(ride){
      if(!current.rides){current.from=from;current.index=index}
      else if(current.lastMode!==mode||!through.test(detail))current.changes++;
      current.legs.push({from,to,index});
      current.rides++;
      current.lastMode=mode;
      current.to=to;
    }
  }
  finish();
  return trips;
}

// These thresholds request a comparison. They never make a train unavailable
// or override a traveller's chosen transfer, excursion or fixed reservation.
function transitLoad(trips){
  const long=trips.find(t=>t.end-t.start>=240||t.end-t.start>=180&&t.changes>=2||t.end-t.start>=120&&t.changes>=3);
  const total=trips.reduce((n,t)=>n+t.end-t.start,0);
  if(!long&&total<360)return;
  const focus=long??trips[0];
  const span=long?long.end-long.start:total;
  const where=long&&named(normalize(long.from))&&named(normalize(long.to))?long.from+' → '+long.to:'';
  const lead=long?(where||'连续转场')+' 预留 '+durationText(span)+(long.changes?'，换乘 '+long.changes+' 次':''):'当天各段交通合计 '+durationText(span);
  return {index:focus.index,minutes:span,changes:long?.changes,why:lead+'。比较另一方向或在沿线分住，核对首末班、行李和接驳后再算可游玩时间。必要时单列移动日，别再排满景点。'};
}

// These are connected public corridors, not a saved itinerary or a timetable.
// Only compare an actual round trip crossing both sides. Intermediate rail
// stops are not required visits. A day trip and a ferry spur share their hub.
const north=['大阪','京都','敦贺','金泽','高冈','富山'];
const south=['富山','高山','下吕','岐阜','名古屋','大阪'];
const hubs=new Map([...north,...south.slice(1,-1)].map((city,i)=>[city,i]));
const aliases=new Map(Object.entries({
  关西机场:'大阪',关西国际机场:'大阪',大阪关西机场:'大阪',関西空港:'大阪',関西国際空港:'大阪',kix:'大阪',
  新大阪:'大阪',敦賀:'敦贺',金沢:'金泽',高岡:'高冈',新高冈:'高冈',新高岡:'高冈',小牧港:'高冈',
  大牧温泉:'高冈',大牧温泉观光旅馆:'高冈',大牧温泉観光旅館:'高冈',
  飞驒高山:'高山',飛騨高山:'高山',飞騨高山:'高山',平汤:'高山',平汤温泉:'高山',平湯温泉:'高山',
  新穗高:'高山',新穂高:'高山',新穗高缆车:'高山',新穂高ロープウェイ:'高山',下呂:'下吕',下呂温泉:'下吕',下吕温泉:'下吕',
}));
export function travelHub(stop){
  const name=normalize(stop).replace(/(?:车站|站|駅|市)$/u,'');
  const city=aliases.get(name)??name;
  return hubs.has(city)?city:undefined;
}
function hub(stop){
  return hubs.get(travelHub(stop));
}
// User-specified stops keep their order. The comparison is still useful
// to explain a long travel day, but never initiate a rewrite for these.
export const fixedOrder=text=>/顺序不变|按(?:我|原|指定|给定|以下|这个|上述|此).{0,8}(?:顺序|路线|走法)|不(?:要|用|许|能)改(?:线|道|顺序|路线)|固定顺序|(?:必须|要求|就要|全程)原路返回|就要折返|只(?:想|要)?自驾|全程自驾|已订|已锁定|已购票|keep (?:my|this|the) (?:order|route)/iu.test(text);

const northbound='京都经敦贺换乘至金泽，沿北陆到富山，沿高山本线经高山、下吕、岐阜到名古屋，再乘东海道新干线回新大阪';
const accessNotes=text=>[
  /大牧/u.test(text)&&'大牧温泉从高冈一侧接小牧港，往返船班和旅馆预约单独核对。',
  /平[汤湯]|奥飞驒|新[穗穂]高/u.test(text)&&'平汤温泉可从高山往返。'
].filter(Boolean).join('');
export function corridorExample(text){
  if(!/大阪|(?<![东東])京都|关西(?:国际)?机场|関西(?:国際)?空港|\bKIX\b/iu.test(text)||!/飞[驒騨]高山|飛騨高山|高山站|高山[市駅]|奥飞驒|平[汤湯]|新[穗穂]高|大牧温泉|下[吕呂]|(?:去|到|经|→|、|，|\s)高山(?![植物])/u.test(text))return '';
  return '可比较两个方向：'+northbound+'，或反向走。沿途可只换车。'+accessNotes(text);
}
export function corridorHint(text){
  const example=corridorExample(text);
  return example&&!fixedOrder(text)?'只在本次范围涉及关西、北陆与飞驒的多城公共交通时参考。'+example+
    '按本次选点、天数、实际班次和用户更正取舍，不追加无关目的地，不把参考线当作预订。':'';
}

// Ignore international endpoints outside the circuit. A simple loop can be
// travelled in either direction. Repeat visits along an allowed spur collapse
// to one hub. Only signal a reversal, never require every intermediate city.
function corridorReversal(stops){
  const path=[];
  for(const s of stops){
    const index=hub(s.name);
    if(index==null||path.at(-1)?.index===index)continue;
    path.push({...s,index});
  }
  const first=path.findIndex(s=>s.index===0),last=path.findLastIndex(s=>s.index===0);
  if(first<0||last<=first)return;
  const middle=path.slice(first+1,last);
  if(!middle.some(s=>s.index===1)||!middle.some(s=>s.index>=3&&s.index<=5)||!middle.some(s=>s.index===6))return;
  const direction=middle[0].index===1?1:middle.at(-1).index===1?-1:Math.sign(middle.at(-1).index-middle[0].index);
  const crossing=middle.find((s,i)=>i&&direction*(s.index-middle[i-1].index)<0);
  if(!crossing)return;
  return {day:crossing.day,why:'这条跨城线在北陆和飞驒之间折返。优先比较'+northbound+'，或反向走。'+accessNotes(stops.map(s=>s.name).join('、'))};
}

function repeatedTrunk(stops){
  // A → B → C and later C → B → A repeat a corridor. A → B → A and
  // A → C → A can be independent excursions. Collapse known access spurs.
  const outbound=new Set();
  let a,b;
  for(const stop of stops){
    const raw=normalize(stop.name);
    const c=hub(raw)??raw;
    if(stop.breakBefore||!named(raw))a=b=undefined;
    if(!named(raw)||c===b)continue;
    if(a!=null&&a!==c){
      if(outbound.has(JSON.stringify([c,b,a])))return {day:stop.day,why:'返回「'+stop.name+'」会重复去程的两段路。比较从另一侧接回程枢纽，保留确有必要的支线和指定往返。'};
      outbound.add(JSON.stringify([a,b,c]));
    }
    a=b;b=c;
  }
}

export function routeConflict(stops){
  return corridorReversal(stops)??repeatedTrunk(stops);
}

// Plain travel discussion stays text-only. Check a proposed route only
// when the author requested one, never on a quoted plan or a saved wish.
export function requestsRouteAdvice(question){
  const q=String(question??'').normalize('NFKC')
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\n]*\x60|^[ \t]*>[^\n]*|https?:\/\/[^\s，。]+|[《「“‘"][^》」”’"\n]+[》」”’"]/gmu,' ');
  return !/(?:先不|别|暂不|不用|不要|不需要).{0,8}(?:设计|规划|安排|改线|排程|排行程)|只(?:需|要)?(?:记下|记录|保存)/u.test(q)&&
    /(?:安排|设计|规划|重排|调整|优化|改|排|给|做).{0,10}(?:行程|路[线線]|环线|走法|顺序)|怎么走|如何走|改线|路线不对|少走回头路|(?:plan|adjust|revise) (?:the |my |an? )?(?:route|itinerary)/iu.test(q);
}

// Only the first clearly proposed route line can trigger a repair. The
// caller checks the Agent's decision. Never infer a trip from quoted prose.
export function proposedRoute(answer){
  const line=answer.trimStart().split('\n',1)[0]?.replace(/\*\*/gu,'').trim();
  if(!line||line.length>480||/^(?:>|[「“]|旧|原|不|避免|如果|例如|比如|放弃|取消|排除)|不建议|不推荐|不走|别走|不要|不可取|太绕|反例/u.test(line))return [];
  const parts=line.replace(/^(?:我)?(?:建议|推荐|优先)?(?:的)?(?:走法|走|采用|路线|行程|线路|选择|按|主线|环线)?(?:是|为)?\s*[：:]?\s*/u,'')
    .split(/[，,。；;！!?？]/u,1)[0].split(/\s*(?:→|⇒|->)\s*/u);
  if(parts.length<4||parts.length>24||parts.some(name=>!/^[-\p{L}\p{M} ·ー]{1,32}$/u.test(name)))return [];
  return parts.map(name=>({name,day:0}));
}

// A revision must be a comparable proposal with the same gateways. Never
// "fix" a detour by silently dropping a place in the submitted brief.
export function comparableRoute(previous,answer,brief){
  const next=proposedRoute(answer);
  if(!previous.length||!next.length||routeConflict(next))return false;
  const same=(a,b)=>normalize(a.name)===normalize(b.name);
  if(!same(previous[0],next[0])||!same(previous.at(-1),next.at(-1)))return false;
  const text=normalize(brief),body=normalize(answer);
  return previous.every(s=>!text.includes(normalize(s.name))||body.includes(normalize(s.name)));
}

export function routeAudit(days){
  const issues=[],stops=[],bases=[];
  for(const [i,day] of days.entries()){
    const events=Array.isArray(day?.events)?day.events:[];
    const journeys=groundJourneys(events);
    const load=transitLoad(journeys);
    if(load)issues.push({kind:'transitLoad',day:i+1,why:load.why,level:4});
    for(const trip of journeys){
      if(trip.end-trip.start<45&&hub(trip.from)==null&&hub(trip.to)==null)continue;
      for(const leg of trip.legs){
        if(normalize(stops.at(-1)?.name)!==normalize(leg.from))
          stops.push({name:leg.from,day:i+1,breakBefore:true});
        stops.push({name:leg.to,day:i+1});
      }
    }
    if(day?.base)bases.push({name:day.base,day:i+1});
  }
  const reversal=routeConflict(stops)??routeConflict(bases);
  if(reversal)issues.unshift({kind:'backtrack',...reversal,level:8});
  return issues;
}
