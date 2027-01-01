import {nextDate} from './timeline';
import {hashText} from './contentHash';
import type {TravelOutcome} from './travelOutcome';
import type {ChatNote} from './projectChatRecords';
import type {ProjectCollectionItem} from './projections/projectSpaceCollection';
import {monthDay,stayClaims,stayDates,validDay,type StayDates} from './stayChoices';

// An edition's S numbers are transient. Resolve quotes to a specific live material revision.
export type Evidence={id:string; stamp:string; quote:string; value:string};
export type Comparison={topic:string; night?:string; options:Evidence[]; advice:string};
export type CollectionReview={sourceKey:string; comparisons:Comparison[]; held?:boolean; basis?:string};
export type CollectionChoice={at:string;revision:string;selected?:string; parallel?:boolean; compared:string[]};
export type ReviewItem=Comparison & {key:string;fingerprint:string;revision?:string;selected?:Evidence;parallel?:boolean};
export type CollectionDecisions=Record<string,CollectionChoice>;

const text=(s:string)=>s.replace(/[*_`\s]/gu,'');
const digest=(parts:unknown)=>hashText(JSON.stringify(parts));
export const optionId=({id,stamp,value}:Evidence)=>digest([id,stamp,value]);
export const itemStamp=(item:ProjectCollectionItem,note?:ChatNote)=>
  digest([item.id,item.title,item.text,note?.collectionEdits?.[item.id]?.revision]);

export function visibleCollection(items:ProjectCollectionItem[],note?:ChatNote){
  const hidden=new Set(note?.projectTripPlan?.hiddenSourceIds);
  return items.filter(row=>!hidden.has(row.id)&&!hidden.has(row.id.replace(/^saved:/,'')));
}

type Material={id:string; materialId?:string; body:string; title:string};
export const comparisonSchema={
  type:'array',items:{type:'object',additionalProperties:false,required:['topic','night','options','advice'],
    properties:{topic:{type:'string'},night:{type:'string'},advice:{type:'string'},
      options:{type:'array',items:{type:'object',additionalProperties:false,required:['id','quote','value'],
        properties:{id:{type:'string'},quote:{type:'string'},value:{type:'string'}}}}}},
};
export const comparisonInstructions=[
  'comparisons 只写同一决策、同一有效范围内不能同时执行的不同收藏。没有填 []。不同日期、并列候选、不同用途、同一方案的新细节、引用已放弃的旧案不冲突。不要仅凭新旧判定胜负。',
  '每项 topic 是简短具体的争议点（含适用日期或范围），只有住宿用 night 表示实际入住夜 YYYY-MM-DD，不能确定则空串。分开判断每一晚，退房日不算。只比较有 materialId 的收藏，每项 options 含 2 至 4 个不同来源，id 写对应 S 编号，quote 逐字摘录 4 至 180 字原文，value 是该原文包含的简短选项（1 至 32 字）。',
  'advice 用 160 字以内，说明支持两方的证据、建议和改变建议的条件。结合当前约束列出可比较的代价、不确定性，只问最影响决定的缺口。不编造时长、价格、预订或用户选择。资料不足就说明原因。已确认取舍适用于指定议题，其他段落继续有效。',
].join('\n');

// A malformed optional comparison must never discard an otherwise valid report.
export function readComparisons(raw:unknown,sources:Material[],stamps:Map<string,string>):Comparison[]{
  if(!Array.isArray(raw))return [];
  return raw.slice(0,16).flatMap(row=>{
    if(!row||typeof row.topic!=='string'||!row.topic.trim()||row.topic.length>72 ||
      typeof row.advice!=='string'||!row.advice.trim()||row.advice.length>400||
      !Array.isArray(row.options)||row.options.length<2||row.options.length>4)return [];
    const options:Evidence[]=[];
    for(const part of row.options){
      const source=sources.find(s=>s.id===part?.id);
      const id=source?.materialId;
      const stamp=id && stamps.get(id);
      if(!source||!id||!stamp||typeof part.quote!=='string'||typeof part.value!=='string')return [];
      const quote=part.quote.trim(),value=part.value.trim();
      if(text(quote).length<4||quote.length>180||!text(value)||value.length>32||
        !text(quote).includes(text(value))||!text(source.body).includes(text(quote))||
        options.some(other=>other.id===id||text(other.value)===text(value)))return [];
      options.push({id,stamp,value,quote});
    }
    const night=typeof row.night==='string'&&validDay(row.night)?row.night:undefined;
    return [{topic:row.topic.trim(),night,options,advice:row.advice.trim()}];
  });
}

// A previous answer can be read while adding a clipping, but a retracted or rewritten
// source must not find its way back through the older report.
export function materialBasis(items:ProjectCollectionItem[],note?:ChatNote) {
  return items.map(item=>itemStamp(item,note)).sort();
}

function stayAdvice(night:string,dates:StayDates,options:Evidence[],next?:string){
  const first=night===dates.first||night==='首晚';
  const arrival=first && dates.arrival?.slice(11,16);
  const early=arrival&&Number(arrival.slice(0,2))<11;
  const cities=options.map(x=>x.value);
  const alternate=cities.find(city=>city!==next);
  const condition=next && cities.length===2 && cities.includes(next)&&alternate?
    '若次晚也住'+next+'，建议连住两晚，少搬一次行李。若次日主要在'+alternate+'，可直达'+alternate+'，再核对次晚住宿。':
    '建议先看次日第一站，再比较到店换乘和拖箱距离。';
  return [
    arrival?'候选航班 '+arrival+' 抵达，未预订。':'',
    condition,early?'若想早到补觉，先确认能否提前入住。':'再确认入住时间和退改成本。',
  ].join('');
}

export function collectionReview(items:ProjectCollectionItem[],note?:ChatNote){
  const plan=note?.projectTripPlan;
  const start=plan?.schedule?.startDate ?? (plan?.schedule?.dateSource==='cleared'?undefined:note?.projectOutcome?.travel?.startDate);
  const dates=stayDates(items,start);
  const stamps=new Map<string,string>();
  const revisions:string[]=[];
  const slots=new Map<string,Map<string,Evidence>>();
  // Oldest first for a stable "existing vs new" reading order. Neither wins by recency.
  for(let i=items.length-1;i>=0;i--){
    const item=items[i];
    const stamp=itemStamp(item,note);
    // A flight contributes to the source revision, never a lodging choice.
    // Keep duplicates even when two materials have the same ID.
    revisions.push(stamp);
    if(item.flight)continue;
    stamps.set(item.id,stamp);
    const content=item.text.trim()||item.title;
    for(const {night,place,quote} of stayClaims(content,dates)){
      const options=slots.get(night)??new Map<string,Evidence>();
      if(!options.has(place))options.set(place,{id:item.id,stamp,quote,value:place});
      slots.set(night,options);
    }
  }
  const groups=new Map<string,Comparison>();
  for(const [night,map] of slots){
    const key='stay:'+night;
    if(map.size<2 && !note?.collectionChoices?.[key]?.selected)continue;
    const options=[...map.values()];
    const next=/^\d{4}-/.test(night)?slots.get(nextDate(night)):undefined;
    groups.set(key,{night,topic:monthDay(night)+'住宿',options,
      advice:stayAdvice(night,dates,options,next?.size===1?[...next.keys()][0]:undefined)});
  }
  const basis=digest([revisions.sort(),dates]);
  const adviceCurrent=!note?.collectionReview?.basis || note.collectionReview.basis===basis;
  for(const row of note?.collectionReview?.comparisons??[]){
    if(!row.options.every(o=>stamps.get(o.id)===o.stamp))continue;
    const lodging=!!row.night||/住宿|住哪|酒店|首晚/u.test(row.topic);
    if(lodging){
      const anchored=row.options.map(o=>stayClaims(o.quote,dates).map(c=>c.night)).filter(nights=>nights.length);
      if(row.night ? anchored.some(nights=>!nights.includes(row.night!)) :
        anchored.length>1&&!anchored[0].some(night=>anchored.every(nights=>nights.includes(night))))continue;
    }
    const pair=row.options.map(o=>o.id).sort();
    const existing=[...groups.values()].find(g=>g.night && (row.night===g.night ||
      (!row.night && lodging)) && pair.every(id=>g.options.some(o=>o.id===id)));
    if(existing){
      if(adviceCurrent && existing.options.length===row.options.length)existing.advice=row.advice;
      continue;
    }
    const key='comparison:'+digest([row.night??row.topic,pair]);
    if(!groups.has(key))groups.set(key,adviceCurrent?row:{...row,advice:'项目资料有变化，请按两份收藏的生效范围核对，或重新整理报告获取建议。'});
  }
  const issues:ReviewItem[]=[];
  for(const [key,row] of groups){
    const saved=note?.collectionChoices?.[key];
    const ids=row.options.map(optionId).sort();
    const current=saved && ids.every(id=>saved.compared.includes(id));
    const selected=current?row.options.find(o=>optionId(o)===saved.selected):undefined;
    const parallel=!!(current&&saved.parallel);
    if(row.options.length<2&&!selected)continue;
    issues.push({...row,key,selected,parallel,revision:saved?.revision,
      fingerprint:digest([note?.id,key,ids,saved?.revision,dates,row.advice])});
  }
  return {dates,issues,stamps,basis};
}

export const unresolved=(row:ReviewItem)=>!row.selected&&!row.parallel;

export function choiceSummary(issues:ReviewItem[]){
  return issues.map(row=>({topic:row.topic,night:row.night,options:row.options.map(o=>o.value),
    status:row.selected?'用户已选择，仅此项生效':row.parallel?'用户要求并列保留，未选定':'待用户选择，先比较，勿当作已确认',
    selected:row.selected?.value}));
}

export function appliedChoices(issues:ReviewItem[]){
  const resolved=issues.filter(row=>!unresolved(row)).map(row=>[row.key,row.selected?.value,!!row.parallel])
    .sort(([a],[b])=>String(a).localeCompare(String(b)));
  return resolved.length?digest(resolved):undefined;
}

// Reject an explicit contrary stay in the active itinerary. Free-form alternatives and
// out-of-scope mentions are not a basis for automatically overwriting a user's choice.
export function oppositeStay(issues:ReviewItem[],dates:StayDates,travel?:TravelOutcome){
  const start=dates.start??travel?.startDate;
  if(!travel || !start || !validDay(start))return;
  for(const day of travel.days){
    const date=nextDate(start,day.day-1);
    const decision=issues.find(row=>row.key==='stay:'+date && row.selected);
    if(!decision?.selected)continue;
    const stay=day.text.match(/^(?:-\s*)?(?:\*\*)?住宿(?:\*\*)?[\s：:]+([^\n]+)/mu)?.[1]?.trim();
    if(!stay || stay.includes(decision.selected.value) || /原先|原定|已放弃|旧方案|取消|未选|不再|排除|备选|未定|不住/u.test(stay))continue;
    const claim=stayClaims(date+' 住宿：'+stay,dates)[0];
    if(claim && claim.place!==decision.selected.value && decision.options.some(o=>o.value===claim.place))
      return decision;
  }
}
