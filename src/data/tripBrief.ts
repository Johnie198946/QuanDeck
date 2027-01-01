import {routeQuery} from '../../desktop/app/travel-query.mjs';
import {durationRole} from '../../desktop/app/travel-timing.mjs';
import {activeTripFields,activeTripSeed,sameTripOwner,tripTurns} from './tripContinuity';
import {onTripCalendar,retainedDays} from './tripRevisions';
import {dayNumber as numeric,directCityPlan,localDuration,sectionStart} from './tripPlanScope';
import type {TripPlan} from './tripPlan';
import type {Studio,StudioTurn,StudioResult} from './travelStudio';
import {clockMinutes,clockLabel,travelDay} from './travelTime';

import {checkWhere,destinationNames,type TripWherePlan} from './maps/tripWhere';

export interface TripBrief {destination:string;when:string;companions:string;start?:string;days?:number;where?:TripWherePlan}
const dateLabel=(year:number,month:number,date:number)=>{
  const proposed=year+'-'+String(month).padStart(2,'0')+'-'+String(date).padStart(2,'0');
  return travelDay(proposed,0)===proposed?proposed:'';
};
export const period=(start:string,days:number)=>start+(days>1?' 至 '+travelDay(start,days-1):'');
// Round-trip gateways are often given before the dates and the actual
// objective. Only promote a direct destination clause in this context,
// never a side trip ("留一天去…") or an airport on the return leg.
function roundTripGoal(text:string){
  const pair=text.match(/^\s*(?:(?:我|计划|想|打算|过年|春节|寒假|暑假|明年|今年)\s*)*(?:从|由|自)\s*[\p{L}· ]{1,24}?\s*(?:往返|来回)\s*([\p{L}· ]{1,24})(?=[，,。；;\n]|$)/u);
  if(!pair)return text;
  const rest=text.slice(pair[0].length);
  const target=rest.match(/(?:^|[，,。；;\n])\s*(?:我|主要|这次|最|我们)*(?:想去|计划去|目的地是|目的地为|打算去)\s*(?!拍|看|吃|找|泡|逛|坐|乘|体验|玩)([\p{L}·、 ]{1,40})/u);
  return target?.[1]?.trim()||pair[1].trim();
}
// Suggestions only. Relative holidays never turn into an invented departure.
export function suggestBrief(seed:string,today=new Date()):TripBrief{
  // CJK date fields copied from formatted documents often contain spaces.
  // Exclude every full date from duration matching, including a later flight.
  const calendar=/(?<!\d)(?:((?:19|20)\d{2})\s*[年./-]\s*)?(\d{1,2})\s*[月./-]\s*(\d{1,2})(?!\d)(?:\s*[日号])?(?:\s*(?:至|到|[-~—～])\s*(?:((?:19|20)\d{2})\s*[年./-]\s*)?(?:(\d{1,2})\s*[月./-]\s*)?(\d{1,2})(?!\d)(?:\s*[日号])?)?/;
  const date=seed.match(calendar);
  // Distinguish the length of the trip from an individual activity, such as
  // “留一天去购物”。 Dates and explicit whole-trip counts take precedence.
  const spans=Array.from(seed.replace(new RegExp(calendar,'g'),' ').matchAll(/(?<![第0-9零一二两三四五六七八九十])([0-9零一二两三四五六七八九十]{1,3})\s*(?:天(?![后前])|日(?![期后前本]))/g))
    .filter(m=>durationRole(m.input!.slice(0,m.index),m.input!.slice(m.index!+m[0].length))!=='part');
  const span=spans.find(m=>/(?:全程|总计|一共|共|总共|旅行|计划|出游|过年去|春节去)\s*$/.test(m.input!.slice(0,m.index)))||spans[0];
  let days=span?numeric(span[1]):0;
  let minimum=span&&durationRole(span.input!.slice(0,span.index),span.input!.slice(span.index!+span[0].length))==='minimum';
  let start='';
  if(date){
    let year=Number(date[1])||today.getFullYear();
    if(!date[1]&&new Date(year,+date[2]-1,+date[3]+1)<=today)year++;
    start=dateLabel(year,+date[2],+date[3]);
    if(start&&date[6]){
      const end=dateLabel(Number(date[4])||year+(date[5]&&+date[5]<+date[2]?1:0),Number(date[5])||+date[2],+date[6]);
      if(end){days=(Date.parse(end)-Date.parse(start))/86400000+1;minimum=false}
    }
  }
  if(!(days>0&&days<=60))days=0;
  const relative=seed.match(/(?:(?<!\d)(?:20)?\d{2}\s*年\s*|明年|今年|下个?|下下)?(?:春节|过年|新年|寒假|暑假|黄金周|国庆|五一|周末|春天|夏天|冬天|秋天|周[一二三四五六日]|[0-1]?\d月)/);
  const people=seed.match(/(?:和|带(?:上|着)?|跟|陪)(?:我[的]?)?(?:家人|小孩|父母|爸妈|小朋友|孩子|老人|朋友|同事|伴侣|爱人|老婆|老公|女朋友|男朋友|闺蜜)/)?.[0]||
    seed.match(/(?:独自|自己一个人|一个人|独行|亲子|情侣|一家[三四五六]口|[0-9一二三四五六七八九十两]{1,3}(?:个?人|大[0-9一二三四五六七八九十两]小|位成人))/)?.[0]||'';
  const place=seed.replace(people,'').replace(date?.[0]||relative?.[0]||'','').replace(span?.[0]||'','');
  // An origin in its own clause is not a destination. Avoid interpreting the
  // second clause of “京都，留一天去大阪” as the main destination.
  const route=roundTripGoal(place).replace(/(?:从|由|自)\s*[\p{L}·\s]{1,26}?(?:出发|启程|起飞|出境|动身|(?=前往|飞往|飞到|去往|去|到))/gu,'')
    .replace(/(?:^|[，,。；;])\s*[\p{L}·\s]{1,20}?(?:出发|启程|起飞)(?=[，,。；;]|$)/gu,'')
    .replace(/^\s*[，,。；;\s]+/,'');
  const cleaned=route.replace(/^(?:帮我|请你?|用\s*ego\s*lite\s*(?:工具)?|查询|看看|看一下|查一下|推荐下|推荐一下|搜一下|规划|策划|安排|计划|做|输出|生成|绘制|画出|给我|一张|一条|一篇|一份|一次|一个|一下|我|想|打算|旅行目的地是|[\s、，,])+/i,'');
  // Strip the question before looking for a destination after “去”. In
  // “古城有哪些好去处” that character belongs to the question itself.
  const first=(cleaned.split(/[，,。！!？?；;：:\n]/).find(p=>p.trim())||'')
    .replace(/^(?:再看一?[下看]|逛一?逛|推荐一?些|推荐|how about |what about |(?:things to do|places to visit|what to see|what to do) in )/iu,'')
    .split(/(?:有(?:哪些|什么|啥)|怎么玩|怎么逛|(?:能|可以)[玩逛看](?:什么|啥)|逛一?逛|值得一?[逛去玩]|(?:的)?(?:热门|小众|必去|值得看的)?景点|附近有|好去处|好玩的地方)/u)[0]
    .replace(/(?:呢|怎样|怎么样|如何|几[处个]|一些|附近|周边)$/u,'').trim();
  const subject=first.match(/(?:想去|计划去|前往|飞往|飞到|去往|打算去|目的地[是为：:]?|去|到|在)\s*(?!拍|看|吃|找|泡|逛|坐|乘|体验|玩)([\p{L}\s·、]{1,34})/u)?.[1]||first;
  const destination=subject?.split(/路线|线路|有哪些|有什么|想|看看|看雪|泡温泉|滑雪|看火车|拍|玩|旅行|旅[游遊]|自由行|行程|攻略|度假|出发|待|赏雪|住|自驾|慢游|过年|观光|出游|安排|参展|出差|参加|出席|参会|拜访|开会|[，。]/)[0].replace(/的$|^(去|到|目的地|来一趟)/g,'').trim()||'';
  const when=start&&!minimum?period(start,days):[start||relative?.[0],days?(minimum?'至少':'')+days+' 天':''].filter(Boolean).join(' · ')||date?.[0]||'';
  return {destination:destination.length<=24?destination:'',when,companions:people,start:start||undefined,days:days||undefined};
}
// Leave optional choices open, using the same values as the explicit “later”
// buttons. The stored brief stays compatible with existing travel notes.
export function openBrief(input:TripBrief){
  return checkedBrief({...input,destination:input.destination.trim()||'一起找目的地',
    when:input.when.trim()||'日期灵活',companions:input.companions.trim()||'稍后决定'});
}
export function checkedBrief(input:TripBrief):TripBrief{
  const where=input.where&&checkWhere(input.where,input.days);
  const destination=where?destinationNames(where.stops):input.destination.trim(),when=input.when.trim(),companions=input.companions.trim();
  if(!destination||!when||!companions)throw Error('请补充目的地、时间和同行人，也可以选择稍后确定。');
  if([destination,when,companions].some(s=>s.length>180))throw Error('请把每项控制在 180 字以内。');
  if(input.start&&travelDay(input.start,0)!==input.start)throw Error('请核对出发日期。');
  if(input.days!=null&&(!Number.isInteger(input.days)||input.days<1||input.days>60))throw Error('请填写 1 至 60 天的行程。');
  return {...input,destination,when,companions,...where&&{where}};
}
// Preserve the original message for the history, even when a date picker
// supersedes it. Never present a change for a flexible or unparsed date.
export function tripDateChange(seed:string,current:TripBrief){
  const original=suggestBrief(seed);
  if(original.days&&current.days&&original.days!==current.days)
    return {before:original.days+' 天',after:current.days+' 天'};
  if(original.start&&current.start&&original.start!==current.start&&/(?:19|20)\d{2}\s*[年./-]/.test(seed))
    return {before:original.start,after:current.start};
}
// Capture explicit corrections from the traveller's own messages. A day
// allocated to a single activity or a flight leg isn't a new trip duration.
// The same provisional dates drive every planning surface and the first
// manual edit. Reading a calendar must not create or approve a plan.
export function tripWindow(studio:Studio,plan?:TripPlan):Pick<TripBrief,'start'|'days'>{
  if(plan)return {start:plan.schedule?.startDate||studio.dates?.start||studio.trip?.start,days:plan.days.length};
  if(studio.kind!=='travel'||studio.fromExisting&&!studio.trip&&!studio.dates)return studio.dates??studio.trip??{};
  const {start,days}=tripBrief(studio);
  return {start,days};
}

// Only a draft lookup may include its current, unanswered message. Other
// readers still wait for a receipt before changing the provisional dates.
export function tripBrief(studio:Studio,plan?:TripPlan,pending?:StudioTurn){
  if(!activeTripFields(studio))studio={...studio,trip:undefined,dates:undefined};
  const seed=activeTripSeed(studio);
  const info=studio.trip?{...studio.trip}:suggestBrief(seed);
  // Partially filled records can lack a date description or a companion.
  // Repair the view only, without inferring new preferences from the seed.
  for(const field of ['destination','when','companions'] as const)
    if(typeof info[field]!=='string')info[field]='';
  if(!studio.trip){
    const area=studio.turns.find(t=>t.id===studio.activePlanId&&!t.planSection&&sameTripOwner(studio,t))?.result?.shape.area;
    const route=routeQuery(seed);
    if(area?.trim())info.destination=area.trim();
    else if(route)info.destination=route.join(' → ');
  }
  for(const t of tripTurns(studio,pending)){
    const q=t.question;
    const festival=q.match(/20\d\d\s*年\s*(?:过年|春节|农历新年)(?:前后|期间)?(?:\s*[（(]\s*(?:1[0-2]|0?[1-9])\s*月\s*[）)])?/u);
    const flexible=!studio.trip?.when||/^(?:日期灵活|过年|春节|农历新年)(?:\s*·\s*\d+\s*天)?$/.test(studio.trip.when);
    if(festival&&flexible&&!info.start&&!info.when.includes('至少')&&!/如果|假如|可能|不去|[？?]/u.test(q))
      info.when=festival[0].replace(/\s+/g,'');
    if(q===studio.seed||/比如|举例|假如|如果|可能|要不要|还是|不去|不想|改天|改签/.test(q))continue;
    // A duration in its own clause can precede a question about one city.
    // “11 天，京都几天？” gives a total. “11 天够吗？” does not.
    const total=q.match(/(?:^|[，,。；;\n])\s*(?:全程|一共|总共|总计|行程|共|旅行|出游|改为|改成)?\s*([0-9一二两三四五六七八九十]{1,3})\s*(?:天|日游)\s*(?=[，,。；;\n]|$)/u);
    if(t.planSection||!total&&(/[?？]/.test(q)||localDuration(q,info))||
      total&&total.index!==0&&!/(?:一共|全程|总共|总计|共计|旅行|改为|改成)/.test(total[0])&&localDuration(q,info))continue;
    const duration=/(?:待|玩|留在|一共|全程|总共|总计|旅行|出游|改为|改成|行程|共|^)\s*[0-9一二两三四五六七八九十]{1,3}\s*(?:天|日游)/u.test(q);
    const range=/\d{1,2}\s*[月./-]\s*\d{1,2}\s*[日号]?\s*(?:到|至|[-~—～])\s*\d/.test(q);
    if(!total&&!duration&&!range)continue;
    const parsed=suggestBrief(q,new Date(t.at));
    const days=total&&!range?numeric(total[1]):parsed.days;
    if(!days||days<1||days>60)continue;
    if(!info.days||!studio.trip&&!studio.dates)info.days=days;
    if(range&&parsed.start&&!studio.trip?.start&&!studio.dates)info.start=parsed.start;
  }
  const start=plan?.schedule?.startDate||studio.dates?.start||info.start;
  const days=plan?.days.length||studio.dates?.days||info.days;
  const exact=plan||studio.dates||!info.when.includes('至少');
  return {...info,start,days,when:start&&exact?period(start,days||1):info.when};
}

export const nextProposal=(studio:Studio)=>{
  // A stopped or incomplete run must not bring an old, undone offer back to
  // the top of the itinerary. Past proposals remain accessible in chat.
  const t=[...studio.turns].reverse().find(t=>t.mode==='plan');
  const result=t?.result??t?.candidates;
  if(!t||t.applied||t.dismissed||t.stopped||!result?.shape.days.length||
    result.planning&&result.shape.days.length!==result.planning.total)return;
  return t.result?t:{...t,result};
};
// Only the writer of a new itinerary may accept a validated prefix. A preview
// or an explicit replacement still needs the entire proposed trip.
export function checkProposal(studio:Studio,plan:TripPlan|undefined,turn:StudioTurn,action:'adopt'|'fill'='adopt'){
  if(!sameTripOwner(studio,turn))return '关联项目已变化，请在当前项目重新排。';
  if(turn.selectedKeys&&JSON.stringify(turn.selectedKeys)!==JSON.stringify(studio.favorites))return '想去清单已更改，请按最新收藏重新排。';
  const r=turn.result,s=r?.shape;
  const total=r?.planning?.total??s?.days.length??0;
  if(r?.planning&&(!Number.isInteger(total)||total<1||total>60||r.shape.days.length>total))return '请核对行程天数。';
  if(action==='adopt'&&r?.planning&&r.shape.days.length!==total)
    return '已排好 '+r.shape.days.length+' / '+r.planning.total+' 天，全部排好后可采用。';
  if(!s?.days.length||s.days.some(d=>!d.events.length))return '还有日期没有安排，已保留现有日程。';
  const conflict=r?.review?.left.find(q=>q.level>=40);
  if(conflict){
    const label=conflict.day?'第 '+conflict.day+' 天 · ':'';
    const reason=conflict.why.split(/。|请查实|请先|建议窗口/)[0];
    return label+(reason||'固定安排之间时间不足')+'。这版保留为草稿。';
  }
  const revision=action==='fill'&&turn.filledDays?turn.planRevision:turn.basedOnPlan;
  if(revision!=null&&revision!==(plan?.revision??0)||turn.basedOnBrief!==undefined&&turn.basedOnBrief!==(studio.briefRevision||0))
    return '你已经修改过行程或旅行条件。请基于当前版本重新梳理。';
  for(const [index,day] of s.days.entries()){
    let previous=0;
    for(const [start,end,,title] of day.events){
      const from=clockMinutes(start),to=clockMinutes(end);
      if(!(to>from))return '第 '+(index+1)+' 天「'+title+'」缺少有效起止时间，已保留原日程。';
      if(from<previous)return '第 '+(index+1)+' 天「'+title+'」与前一项重叠，已保留原日程。';
      previous=to;
    }
  }
  const part=turn.planSection;
  if(JSON.stringify(part)!==JSON.stringify(r?.planning?.section))return '排程范围已变化，请按当前日期重新排。';
  if(part){
    if(part.blocked)return part.blocked;
    if(action==='fill'&&(!turn.fillItinerary||!directCityPlan(turn.question,part)||s.days.length!==total)||
      part.days!==total||part.first<1||part.first+total-1>part.tripDays||
      part.tripDays>60||part.tripDays<1||sectionStart(part)!==s.start||
      plan&&(plan.days.length!==part.tripDays||(plan.schedule?.startDate||'')!==(part.tripStart||'')))
      return '这段安排超出原行程或日期已变，请核对后再采用。';
    const missing=retainedStops(plan,onTripCalendar(r!)).filter(x=>!x.match&&x.i>=part.first-1&&x.i<part.first-1+part.days);
    if(missing.length)return '这段安排与已确认或锁定的项目冲突，已保留原行程。';
    return '';
  }
  const expected=action==='fill'?tripBrief(studio,plan):studio.trip;
  if(expected?.days&&total!==expected.days)return '当前计划是 '+expected.days+' 天，建议稿有 '+total+' 天。请核对天数。';
  if(expected?.start&&expected.start!==s.start)return '出发日期与选择不符。请先核实日期。';
  const keep=action==='adopt'?retainedDays(plan,turn):new Set<number>();
  if(turn.keptDayIds?.some(id=>!plan?.days.some(d=>d.id===id)))return '已采用的日期发生变化，请重新补齐行程。';
  if(keep.size&&plan){
    if(total!==plan.days.length||(plan.schedule?.startDate??'')!==(s.start||''))return '只调整部分日期时，请保留原来的出发日和天数。';
    if(keep.size===total)return '所有日期都要求保留，请说明想调整哪一天。';
  }
  const missing=retainedStops(plan,r!).filter(x=>!x.match&&!keep.has(x.i));
  if(missing.length)return '已保留已确认或锁定的安排（'+missing.map(x=>x.item.title).join('、')+'），这版未写入。';
  return '';
}

// A matching protected stop retains its local identity, ticket and media.
export function retainedStops(previous:TripPlan|undefined,result:StudioResult){
  return (previous?.days||[]).flatMap((day,i)=>day.items.filter(item=>item.timeLocked||item.confirmedBooking)
    .map(item=>{
      const k=result.shape.days[i]?.events.findIndex(e=>e[3]===item.title&&e[0]===item.visitTime?.start&&
        e[1]===clockLabel(clockMinutes(item.visitTime.start)+item.visitTime.minutes)&&
        (!item.journey||e[2]===item.journey.mode&&e[4]===item.journey.from&&e[5]===item.journey.to))??-1;
      const match=k>=0&&(previous?.schedule?.startDate||'')===(result.shape.start||'');
      return {i,k,item,match};
    }));
}
// A region + label is a search hint, not a conflicting street address.
// Never treat two explicit addresses or different branch IDs as aliases.
function searchHint(item:TripPlan['days'][number]['items'][number]){
  const point=item.map?.from;
  const fold=(s?:string)=>s?.normalize('NFKC').toLowerCase().replace(/\s+/g,'')||'';
  const key=item.journey?.placeKey?.split('|');
  return !!point&&key?.length===2&&fold(point.label)===fold(key[0])&&
    fold(point.address)===fold(key[1]+point.label);
}
export function preserveStops(previous:TripPlan|undefined,result:StudioResult,next:TripPlan,keep:ReadonlySet<number>=new Set()){
  for(const {item,match,i,k} of retainedStops(previous,result)){
    if(match)next.days[i].items[k]=structuredClone(item);
  }
  // Notes belong to a specific stop, never to an array index or a chain name.
  // Only carry them through an explicit replan for an unambiguous same-day visit.
  for(const [i,day] of (previous?.days??[]).entries()){
    const target=next.days[i];
    if(!target)continue;
    if(keep.has(i)){
      next.days[i]=structuredClone(day);
      continue;
    }
    for(const item of day.items){
      if(!item.travelerNote&&!item.userEdited||item.timeLocked||item.confirmedBooking)continue;
      const old=item.journey,a=item.map?.from;
      const matches=(t:typeof item)=>{
        const fresh=t.journey,b=t.map?.from;
        if(fresh?.mode!==old?.mode)return false;
        if(old?.mode!=='visit')return t.title===item.title&&fresh?.from===old?.from&&fresh?.to===old?.to;
        if(a?.placeId&&b?.placeId)return a.placeId===b.placeId;
        if(a?.address&&b?.address&&a.address!==b.address){
          const sameKey=old.placeKey&&old.placeKey===fresh?.placeKey;
          const sameVisit=old.placeKey?.startsWith('map:')&&item.visitTime?.start===t.visitTime?.start&&item.title===t.title;
          if(!(sameKey||sameVisit)||!searchHint(item)&&!searchHint(t))return false;
        }
        if(a?.lat!=null&&b?.lat!=null&&(a.lat!==b.lat||a.lon!==b.lon))return false;
        return old.to&&fresh?.to?old.to===fresh.to:t.title===item.title;
      };
      const same=target.items.filter(matches);
      if(same.length!==1||day.items.filter(matches).length!==1)continue;
      const fresh=same[0];
      if(fresh.timeLocked||fresh.confirmedBooking)continue;
      if(item.travelerNote)fresh.travelerNote=item.travelerNote;
      if(item.userEdited)fresh.userEdited=true;
      if(old?.mode==='visit'&&old.placeKey?.startsWith('map:')&&fresh.journey&&item.map){
        fresh.map=structuredClone(item.map);
        fresh.journey.placeKey=old.placeKey;
        fresh.journey.turn=old.turn;
        fresh.journey.to=old.to;
      }
    }
  }
  if(previous?.preface!=null)next.preface=previous.preface;
  if(keep.size&&previous){
    next.title=previous.title;
    if(previous.hiddenSourceIds)next.hiddenSourceIds=[...previous.hiddenSourceIds];
    if(previous.schedule)next.schedule=structuredClone(previous.schedule);
  }
}
