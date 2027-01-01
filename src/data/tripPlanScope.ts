import {publicAreas} from '../../desktop/app/travel-query.mjs';
import {stopKind} from '../../desktop/app/travel-timing.mjs';
import {intentText,travelRouteOutput} from './requestRouting';
import {cityOrder} from './tripCityBlocks';
import {travelDay} from './travelTime';
import type {TripBrief} from './tripBrief';
import type {TripPlan} from './tripPlan';
import type {StudioPlace} from './travelStudio';

// Local receipts number days from 1. Only the admission record decides which
// consecutive days those numbers can replace in the actual itinerary.
export interface TripSection {
  area:string; first:number; days:number; tripDays:number; tripStart?:string;
  suggested?:boolean; requested?:number; blocked?:string;
}

export const dayNumber=(s:string)=>{
  if(/^\d+$/.test(s))return Number(s);
  const digit=(d:string)=>'零一二三四五六七八九'.indexOf(d.replace('两','二'));
  const [a,b]=s.split('十');
  return b===undefined?digit(a):(a?digit(a):1)*10+(b?digit(b):0);
};
const number='[0-9零一二两三四五六七八九十]{1,3}';
const dayList=new RegExp('(?:第|D)'+number+'[天日]?(?:[和与及、](?:第|D)?'+number+'[天日]?)+','iu');
const range=new RegExp('(?:第('+number+')(?=[天日到至~–—和与及、-])(?:天|日)?|D(\\d{1,2}))(?:(?:到|至|[-~–—和与及、])(?:第|D)?('+number+')(?:天|日)?)?(?![\\d和与及、])','iu');
const leading=new RegExp('(?:前|头)('+number+')天','u');
const initialDays=new RegExp('(?:只|仅|先)(?:帮我|给我)?(?:安?排|规划|编排)(?:一下|好|下)?(?:连续)?('+number+')天','u');
const length=new RegExp('(?<![第请假休共])('+number+')(?:天|日游)(?![假后前])','u');
const areaDuration=new RegExp('(?:安?排|规划|编排|重排)(?:一?下|好)?([\\p{Script=Han}]{2,8}?)(?:玩|游|的)?'+number+'(?:天|日游)(?:的?行程|吧)?$','u');
const calendar=/(?:(20\d\d)[年./-])?(\d\d?)[月./-](\d\d?)[日号]?(?:(?:到|至|[-~–—])(?:(20\d\d)[年./-])?(?:(\d\d?)[月./-])?(\d\d?)[日号]?)?/u;
const full=/(?:排|做|规划|串联|串起|设计|整理|补齐|完善|调整|重排)(?:好|一下|下|出|这趟|一份|个)?(?:整体|整趟|整段旅程|全程|全部|完整|所有天|剩下|其余)|(?:整体|整趟|全程|完整|全部)(?:的)?(?:行程|路线|日程)/u;
const stitch=/(?:串(?:联|起来|起|好)|连(?:接|起来)|串成环线|走环线|优化(?:整趟|全程|整体)?路线)/u;
const action=/(?:安?排|编排|规划|制定|做|生成|拟定|设计|调整|修改|补齐|完善)/u;
const clean=(text:string)=>intentText(text).replace(/\s/g,'').replace(/(?:等|待).{0,15}(?:确认|确定|定好|定下).*/u,'')
  .replace(/^(?:可以|能否|能不能|能|麻烦你)?((?:请你?|给我|帮我|替我).*(?:安?排|规划).+?)(?:吗|么)?\?$/u,'$1');

// A later instruction to plan the whole trip can fill missing days. It does
// not in itself approve any of the days or authorise a route reshuffle.
export function connectTrip(text:string){
  const q=clean(text);
  const confirmation=q.split(/[,。;!]/u).find(v=>/(?:确认|确定|敲定|定好|定下|定了|选好|没问题)/.test(v));
  if(confirmation&&(cities(confirmation).length||range.test(confirmation)||/这段|这几天|前几天|最后几天/.test(confirmation))&&
    !/全部(?:日程|行程|安排)|全程|整趟|所有日期|所有天|整个行程/.test(confirmation))return false;
  return !/(?:不要|无需|暂不|先不|别|不用|不想|不必).{0,6}(?:串|连接|环线|优化)|[?？]/u.test(text)&&
    !/不|没|未|假如|如果|举例|比如|是否|怎么|如何|等到|以后|之后再|再确认/u.test(q.replace(/不走回头路|没问题/g,''))&&
    /(?:都|全[部程]|所有|整个|整趟|各天|每天|行程)(?:的|行程|安排|路线|内容|地点|日期|已|已经|都|全|我|现已)*(?:确定|确认|敲定|定好|定下|定了|选好|没问题)|(?:确认|确定)(?:好|了)?(?:全部|所有|整趟|全程|整个)(?:的)?(?:行程|安排|天数)/u.test(q)&&
    (stitch.test(q)||full.test(q));
}

export function sectionAction(text:string){
  const q=clean(text);
  if(!q||/假如|如果|举例|比如|翻译|之前|上次|刚才排|排队|排查|怎么|如何|是否|[?？]/u.test(q))return false;
  if(connectTrip(text)||full.test(q))return true;
  const task=q.split(/[,。;!]/u).find(part=>action.test(part));
  if(!task||/改到|挪到|加到|移到|放在|放进|几点|某一站|这个景点|这家|这一项|酒店|班次|车票|门票|航班|机票/u.test(task))return false;
  return initialDays.test(task)||/(?:先|只|仅|帮我|给我|请|再|接着|^)(?:安?排|规划|编排|重排)(?:一下|好|下)?(?:第[一二两三四五六七八九十\d]+[天日到至和与及、~-]|D\d|[头前][一二两三四五六七八九十\d]+天)/iu.test(task)||
    /(?:先|只|仅|帮我|给我|请|再|接着)(?:安?排|规划|重排)/u.test(task)&&calendar.test(task)||
    /^(?:请|先|再|仅|只|帮我|给我|就|接着)*(?:安?排|规划|重排)(?:一下|下)?[\p{L}\d]{2,14}(?:吧)?$/u.test(task)&&
    !!cityOf(task)&&(/(?:先|只|再|仅|接着)(?:安?排|规划|重排)/.test(task)||length.test(task));
}
function cities(text:string){
  return [...new Set(publicAreas(text).flatMap(a=>a.city!==a.country?[a.city]:[]))];
}
function cityOf(q:string){
  const targets=cities(q);
  if(targets.length===1)return targets[0];
  if(targets.length)return '';
  // Also accept an explicit place outside the public catalogue. Do not infer
  // a city from a generic request, a transport hub or a traveller's name.
  const raw=q.match(areaDuration)?.[1]??q.match(/(?:安?排|规划|编排|设计)(?:一?下|好)?([\p{Script=Han}]{2,8}?)(?:市|县|镇|区)?(?:的)?(?:行程|日程|这段|段行程)$/u)?.[1];
  if(raw&&/连续|最后|开头|头几|前面|后面|中间|接下|余下|空余|第一|第几|空出|轻松|休息|滑雪|温泉|购物|看雪|用餐|自由|活动|度假|多留|多玩|会议|工作|酒店|机场/.test(raw))return '';
  if(!raw||publicAreas(raw).length||/天|日|假|一|全|整|各|每|这|那|总|个|我们|适合|旅行|路线|收藏|建议|地点|顺路|所有|剩|条件|已有|新的|后续|交通|具体|详细|推荐|轻松|慢游|计划|优化|亲子|我的|本次|周末|起来|好|份|当地|附近|城市|出行|想去|已选|当前|以前|以上|根据|按照|旅游|直接|现有|原来|生成|自由行|自驾|公共交通|蜜月|沿途/u.test(raw))return '';
  return raw;
}

function targetClause(text:string){
  const input=clean(text);
  if(/(?:逐天|逐日|一天一天|逐个日期)(?:排|安排|补|填|完善)/u.test(input)&&!cities(input).length)return '';
  const q=input.split(/(?:然后|之后|后面|稍后|再排整体|再排全程|再排整趟)/u)[0];
  if(full.test(q)||/假如|如果|举例|比如|是否|[?？]/u.test(q))return '';
  const parts=q.split(/[,。;!]/u);
  const task=parts.find(p=>(action.test(p)||travelRouteOutput(p,true))&&!/(?:保持|不要|不再|不动|不改|不变|不调|接驳|起飞|往返|落地|出发|返程)/.test(p));
  if(!task)return '';
  const dates=parts.find(p=>p!==task&&(range.test(p)||leading.test(p)||calendar.test(p))&&
    !/(?:保留|固定|不动|不变|锁定|已订|已定|往返|出发|返程|航班|落地|到达|原定|改|换|调|排|旅馆|酒店|门票|餐|游玩|休息)/.test(p));
  const city=parts.find(p=>p!==task&&cities(p).length===1&&/^(?:先|只|仅)?[\p{L}]{2,8}(?:这段|这几天)?$/u.test(p)&&!/(?:去|回|飞|往返|出发|落地|抵达|不|留|订)/.test(p));
  const duration=parts.find(p=>p!==task&&length.test(p)&&p===p.match(length)?.[0]&&parts.indexOf(p)>parts.indexOf(task));
  return [!cities(task).length&&city,task+(duration||''),dates].filter(Boolean).join(',');
}

// Used while reading earlier user turns as well as at admission. In
// particular “京都玩两天” cannot shorten an established multi-city trip.
export function localDuration(text:string,trip:TripBrief){
  const q=clean(text);
  if(/(?:全程|一共|总共|总计|共计|改为|改成|旅行共)/.test(q))return false;
  if(dayList.test(q)||range.test(q)||leading.test(q))return true;
  const area=cityOf(targetClause(text)||q);
  return !!area&&!!trip.destination&&differentCity(area,trip.destination);
}
function differentCity(area:string,destination:string){
  const all=cities(destination);
  return all.length?all.length!==1||all[0]!==area:!destination.includes(area);
}
export function inSection(p:StudioPlace,area:string){
  const region=cities(p.region);
  if(region.length)return region.includes(area);
  return [p.region,p.name,p.local,p.profile.address].some(v=>v?.includes(area)||v&&cities(v).includes(area));
}
function cityDays(q:string,area:string){
  const part=q.split(/[,。;!]/u).find(p=>cityOf(p)===area&&length.test(p)&&
    !/请假|放假|全程|一共|总共|天假|不去|如果|可能|还是|改天|够吗|往返|落地|起飞|[?？]/.test(p));
  return part?dayNumber(part.match(length)![1]):0;
}
function datedRange(q:string,start?:string){
  if(!start)return;
  const dates=q.match(calendar);
  if(!dates)return;
  const year=Number(dates[1]||start.slice(0,4))+Number(!dates[1]&&Number(start.slice(5,7))===12&&+dates[2]===1);
  function offset(y:number,m:number,d:number){
    const date=new Date(Date.UTC(y,m-1,d));
    if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return 0;
    return (date.getTime()-Date.parse(start!))/86400000+1;
  }
  const first=offset(year,+dates[2],+dates[3]);
  const last=dates[6]?offset(Number(dates[4])||year+Number(+dates[5]<+dates[2]),Number(dates[5]||dates[2]),+dates[6]):first;
  return {first,last};
}

export function tripSection(text:string,trip:TripBrief,places:StudioPlace[],plan?:TripPlan,history:string[]=[]):TripSection|undefined{
  const q=targetClause(text);
  if(!q)return;
  const list=q.match(dayList)?.[0].match(new RegExp(number,'gu'))?.map(dayNumber);
  const match=q.match(range),head=q.match(leading),date=datedRange(q,trip.start);
  // A dated whole-trip request and a single-day correction of an existing
  // itinerary retain their established flows.
  if(!head&&!match&&!date&&/(?:生成|做|安排|规划)?(?:一份|一个)?(?:完整|全程|整体)/.test(q))return;
  const area=cityOf(q),local=area&&differentCity(area,trip.destination);
  const partial=!area&&trip.days&&q.match(initialDays)?.[1];
  const explicit=!!(list||match||head||date);
  if(!explicit&&!partial&&!local&&!(area&&/(?:先|仅|只).*(?:这段|这几天|部分|天|日游)/.test(q)))return;
  if(!explicit&&!trip.days&&!plan&&!trip.destination)return;
  if(!explicit&&(!trip.destination||trip.destination==='一起找目的地')&&!/(?:先|只|仅)/u.test(q))return;
  if(!explicit&&!/(?:行程|这段|日程|路线|段|天|日游|规划)/u.test(q)&&!sectionAction(text))return;
  if(!explicit&&/(?:机场|往返|出发|抵达|落地|返程|回程|进出|换乘|路过)/u.test(q))return;
  const first=list?list[0]:match?dayNumber(match[1]||match[2]):date?.first??1;
  const last=list?list.at(-1)!:match?.[3]?dayNumber(match[3]):head?dayNumber(head[1]):date?.last??first;
  const picks=area?places.filter(p=>inSection(p,area)&&!/(?:餐厅|酒店|旅馆|住宿|小吃|咖啡|车站|机场)/u.test(p.kind)&&stopKind('visit',p.kind,p.name)==='visit'):[];
  const stay=trip.where?.stops.find(p=>p.days&&(p.label===area||cities(p.label).includes(area)));
  const stated=partial?dayNumber(partial):area&&(cityDays(q,area)||stay?.days||[...history].reverse().map(s=>cityDays(clean(s),area)).find(n=>n>0));
  const needed=explicit?last-first+1:stated||Math.max(1,Math.ceil(picks.length/2));
  const tripDays=trip.days??Math.max(1,Math.min(60,explicit?last:needed));
  const invalid=first<1||first>tripDays||needed<1;
  const days=Math.max(1,Math.min(needed,tripDays-first+1,60));
  let slot=first,blocked='';
  if(invalid)blocked='指定日期超出或不符合本次 '+tripDays+' 天的行程，请核对起止日期。';
  else if(list?.some((day,i)=>day!==first+i))blocked='这几天不连续，请分段安排，中间日期会保留。';
  else if(!explicit){
    const offset=area?cityOrder(trip,places,plan,[...history,text],area).offset:0;
    const free=plan?.days.map(d=>!d.items.length&&!d.title&&!d.advice&&!d.routeCard&&!d.allowance)??Array(tripDays).fill(true);
    const gap=free.map((_,i)=>i).filter(i=>i+days<=tripDays&&free.slice(i,i+days).every(Boolean))
      .sort((a,b)=>Math.abs(a-offset)-Math.abs(b-offset))[0]??-1;
    if(gap<0)blocked='现有行程没有连续 '+days+' 天空档。请指定要调整的日期，或减少地点、延长行程。';
    else slot=gap+1;
  }
  if(!local&&first===1&&needed===tripDays&&!blocked)return;
  return {area:area||trip.destination,first:invalid?1:slot,days,tripDays,tripStart:trip.start,
    ...!explicit&&{suggested:true},...needed>days&&{requested:needed},...blocked&&{blocked}};
}

export function sectionLabel(section:TripSection){
  return '第 '+section.first+(section.days>1?'–'+(section.first+section.days-1):'')+' 天';
}

export const sectionStart=(section:TripSection)=>travelDay(section.tripStart,section.first-1);

// A direct city itinerary may use an inferred, free slot. A specified range,
// partial request or a question still needs the traveller to choose the dates.
export function directCityPlan(text:string,part:TripSection){
  if(!part.suggested||part.blocked||part.requested)return false;
  // Only the literal request is eligible. clean() also removes conditions
  // such as “等我确认” when detecting the scope of a suggestion.
  const city=text.normalize('NFKC').replace(/\s/g,'').match(/^(?:请你?|帮我|替我|给我|麻烦你|直接)*(?:安?排|编排|规划)(?:一?下|好)?([\p{L}]{2,12}?)(?:的)?(?:行程|日程)[吧啊!。]*$/u)?.[1];
  return city===part.area;
}
