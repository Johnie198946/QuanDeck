import {guideMark,type GuideMark} from './travelCalendar';
import {MAX_TRIP_DAYS, emptyTripPlan, newTripDay, visitCategories, type TripItem, type VisitCategory} from './tripPlan';
import type {ChatNote} from './projectChatRecords';
import {itineraryDisplayText} from './maps/itineraryText';
import {nextDate} from './timeline';
import {savedFlightEvidence} from './savedFlight';

const columns = {
  destination: ['目的地', '先确定每天的停留城市和游览区域。'],
  activities: ['游玩', '按区域排好游览顺序，核对开放日和预约要求。'],
  food: ['餐饮', '在当天路线附近选定用餐地点，核对营业时间。'],
  stay: ['住宿', '根据次日出发地点确认住宿区域、入住日期和房态。'],
  transport: ['交通', '核对各站之间的交通方式、末班时间和换乘余量。'],
};
type Category = keyof typeof columns;
type Details = Record<Category,string>;
const keys=Object.keys(columns) as Category[];
const textField={type:'string'};
const listField={type:'array',items:textField};
function objectSchema(properties:Record<string,object>){
  return {type:'object',additionalProperties:false,properties,required:Object.keys(properties)};
}
const textFields=(names:string[])=>Object.fromEntries(names.map(key=>[key,textField]));
const guides={
  preparation:['出发准备','按截止日写证件、通信、行李和行前预约，说明依赖和完成状态。'],
  entry:['出入境指南','跨境时写线上或纸质申报、所需材料、首晚信息、办理顺序和官方入口。不要抄录个人证件号。'],
  transfers:['接驳与步行','写机场、车站到住宿的门到门步骤，柜台、站台、出口、步行距离与用时、搬箱寄存、接送与晚到备选。'],
  passes:['交通票券比较','按同一行程比较逐段单买和通票，列覆盖区间、启用日、有效期、未覆盖费用、总价、领取预约规则和取舍依据。'],
  budget:['费用与预算','标明币种、人数、每人或总价、分项上下限和已知小计，列出未计入项。缺价不可按零计算，避免含餐或套票重复计费。'],
  alternatives:['备选方案','按延误、天气、停运或满房等触发条件，说明换哪条路线、截止时间和后续几天要联动调整的预订。'],
};
const stepKeys=['time','timing','category','from','to','activity','transit','cost','note','navigation','booking'] as const;
type Step=Record<typeof stepKeys[number],string>;
export const travelOutcomeSchema=objectSchema({
  dayCount:{type:'integer'},startDate:textField,highlights:objectSchema(textFields(keys)),
  guides:objectSchema(textFields(Object.keys(guides))),pictureIds:listField,
  days:{type:'array',items:objectSchema({
    day:{type:'integer'},...textFields(keys),pictureIds:listField,
    steps:{type:'array',items:objectSchema({
      ...textFields([...stepKeys]),
      time:{type:'string',pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]–(次日)?([01][0-9]|2[0-3]):[0-5][0-9]$'},
      timing:{type:'string',enum:['provided','estimated']},
      category:{type:'string',enum:[...visitCategories]},
    })},
  })},
  suggestions:listField,
});

export const travelOutcomeInstructions=[
  '旅行攻略填写标准（仅 travel 使用）。按以下栏目逐项对照来源，采用简短、有出处的行程手册写法。无资料的字段返回空串或空数组，不编造、不把收藏和查价当成已预订。',
  'body 只写概览、已有安排和未排期线索。说明旅行目标、人数、日期范围、行李、偏好、路线方向和约束。highlights 归纳目的地和吃住行玩各自特色。未定日期的素材只放概览。',
  'dayCount 填有依据的总天数，未知填 0。startDate 为明确的出发日 YYYY-MM-DD。days 只写能对应到某一天的资料，day 从 1 起，同一天合并。仅有地点或主题时返回空数组。已有手动行程优先。各天会自动汇成行程总表，正文勿重复制表。',
  '已收藏的机票是用户选中的备选，未预订、未锁价。交通和预算优先参考票卡的航班号、当地起降时间、币种与报价条件。备选之间不累加费用，不要把缺价写成免费。票卡由应用保留，不要重制。',
  '每天与 highlights 分别填 destination（城市、停留区、起讫路线），activities（游玩顺序、看点、机位、季节和开放限制），food（餐次、特色、店名、营业和末单、订位、备店），stay（住宿地、酒店、房型、含餐、入住截止、接送和房态），transport（航班、班次、上下车站、用时及换乘余量）。各项保留 [S1] 等来源，未核实须标注。返程确实不住宿时写明当日返程。',
  'days[].steps 按当地时间顺序逐段填 time 时段、from 出发地、to 目的地、activity 活动或餐宿、transit 交通方式及耗时、cost 币种与费用上下限、note 注意事项和来源编号，navigation 导航和 booking 预约或时刻表填资料里的原始 http(s) URL。每天只要有活动线索就必须排入日历，只有日期而没有活动的空日才留空。',
  '每日行程日历必须按时间段填写。将交通、换乘、步行、参观、用餐和入住拆成独立活动。activity 用简短名称。time 用当地时间 HH:mm–HH:mm，跨夜写 23:30–次日01:00。不能只写一个时刻、上午、下午或全天。同一天按时间排序，不重叠，给换乘留余量。',
  '你负责估算每项活动的起止时间和用时。先固定用户的手动安排、预约和已知班次，再排其他活动。已知开始时间就估结束，已知用时就保留用时。两者都未知时，结合距离、游览强度、用餐习惯和前后衔接给出可行的时段。散步也要估时，例如湖边散步 10:00–10:40，约 40 分钟。别把乘车用时当作散步用时。',
  '日历按 category 分类着色。交通和换乘填 transport，景点、散步及游览填 activity，用餐填 food，入住和住宿填 stay，其他填 other。已有的手工行程保留其分类。',
  '起止时间均有依据时（含已知开始时刻加明确时长）timing 填 provided，任一时间需要估算都填 estimated，并在 note 简述估算依据或需核对的条件。不能用估算时间冒充官方班次、营业时间或已预约时间。手动项目保留原名称和时间，勿重复。冲突写入建议，备选线路保留在备选栏目。',
  'guides 各专页用简短 Markdown 步骤或比较表，不重复标题。只写适用且有资料的专页，保留来源和可点击的官方链接。',
  ...Object.entries(guides).map(([key,[title,rule]])=>key+'（'+title+'）'+rule),
  '优先给具体景点、餐厅和酒店选图。按游览日和地点归属选择代表性的实景，酒店可分别用外观、房型与设施，图片和对应介绍放在同一天。to 只写具体目的地名称，描述放 activity 与 note。',
  'pictureIds 仅选 pictures 目录里归属明确的 ID，按顺序放在对应日或总览，可用多角度实景、地图、站内图、票据示意。目录只有名称，不能推断图片内容，不可编造链接。',
  '校验目标日期、逐日五项、换乘衔接、订房订餐、时间冲突、费用、导航、来源时效和现场图证。suggestions 按影响排序写具体哪天缺什么、如何核实、有什么替代，尤其是已有部分信息但仍不可执行的安排。界面会汇总空栏，无需重复。',
].join('\n');

function flightDetails(fields:Record<string,string>) {
  if(fields.collectionStatus==='saved')return savedFlightEvidence(fields) ?? {status:'已收藏 · 未预订',title:fields.title,date:fields.date};
  const {from,to,date,end,title,airline,departure,arrival,itinerary,flightAnswer}=fields;
  return {status:itinerary ? '已录入航段' : '查询条件',from,to,date,end,title,airline,departure,arrival,flightAnswer:flightAnswer?.slice(0,1200),itinerary:itinerary?.slice(0,1800)};
}

function tripDetails(item:TripItem){
  return {
    title:itineraryDisplayText(item.title).slice(0,160),
    body:itineraryDisplayText(item.body).slice(0,800),
    places:item.routeAtlas?.route.stops.map(stop=>stop.label) ?? item.map?.stops?.map(stop=>stop.label) ?? item.place?.label,
    time:item.visitTime,category:item.category,flight:item.flight && flightDetails(item.flight),
  };
}

export function travelContext(note?:ChatNote) {
  const plan=note?.projectTripPlan;
  const flights=note?.projectFlights?.map(row=>flightDetails(row.fields));
  if(!plan && !flights?.length)return;
  const days=plan?.days.map((day,index)=>({day:index+1,title:day.title,items:day.items.map(tripDetails)}));
  const dayCount=plan?.schedule?.dayCount;
  const hasVisits=days?.some(day=>day.title || day.items.length);
  // Generated dates and blank day shells are output, not new evidence for the next update.
  const startDate=plan?.schedule?.dateSource==='guide' ? undefined : plan?.schedule?.startDate;
  if(!hasVisits && !dayCount && !startDate && !plan?.ideas.length && !flights?.length)return;
  return {startDate,dayCount,days,ideas:plan?.ideas.map(tripDetails),flights};
}

export type GuideStop={name:string;category:'activity'|'food'|'stay';description:string;time:string};
export type TravelOutcome={
  startDate?:string;
  dayCount:number;
  pictureIds?:string[];
  days:{day:number;dayId?:string;text:string;pictureIds?:string[];marks?:GuideMark[];places?:GuideStop[]}[];
};

// The calendar reads generated marks from the same edition as the daily text.
// Explicit dates are shared with the trip controls. Setting dayCount here would
// trigger wishlist scheduling and move the user's unplanned collection entries.
export function bindOutcomeDays(note:ChatNote,projectName:string,travel:TravelOutcome) {
  if(!travel.days.length && !travel.dayCount && !note.projectTripPlan)return travel;
  const plan=note.projectTripPlan ?? emptyTripPlan(projectName);
  const days=[...plan.days];
  while(days.length<travel.dayCount)days.push(newTripDay());
  let schedule=plan.schedule;
  const canSync=schedule?.dateSource==='guide' || (!schedule?.startDate && schedule?.dateSource!=='cleared');
  if(canSync && travel.startDate!==schedule?.startDate){
    schedule={automaticIds:[],heldIdeaIds:[],...schedule,startDate:travel.startDate,dateSource:'guide'};
  }
  if(!note.projectTripPlan || days.length!==plan.days.length || schedule!==plan.schedule){
    note.projectTripPlan={...plan,days,schedule,revision:plan.revision+1};
  }
  return {...travel,days:travel.days.map(row=>({...row,dayId:days[row.day-1].id}))};
}

function details(value:unknown): Details {
  const row=value as Partial<Details> | null;
  const result={} as Details;
  for(const key of keys){
    const text=row?.[key];
    if(typeof text!=='string' || text.length>2000)throw Error('旅行攻略的每日栏目格式不完整，请重新整理。');
    result[key]=/^(?:待补充|暂无|未知|未提供|待定|待确认|暂无资料|无资料|待核实)[。.]?$/.test(text.trim()) ? '' : text.trim();
  }
  return result;
}

function formatDetails(row:Details) {
  return keys.filter(key=>row[key]).map(key=>'- **'+columns[key][0]+'**　'+row[key]).join('\n');
}

function dayRanges(numbers:number[]) {
  const parts:string[]=[];
  for(let i=0;i<numbers.length;i++){
    const start=numbers[i];
    while(numbers[i+1]===numbers[i]+1)i++;
    parts.push(start===numbers[i]?String(start):start+'–'+numbers[i]);
  }
  return 'Day '+parts.join('、');
}

function checkedText(raw:unknown,limit=4000){
  if(raw===undefined)return '';
  if(typeof raw!=='string' || raw.length>limit)throw Error('旅行攻略栏目格式无效，请重新整理。');
  return raw.trim();
}
function externalLink(raw:string,label:string){
  if(!/^https?:\/\//i.test(raw))return '';
  try{
    const url=new URL(raw);
    if(url.username || url.password)return '';
    return '['+label+'](<'+url.href+'>)';
  }catch{return '';}
}
function timeline(raw:unknown,marks:GuideMark[],places:GuideStop[]) {
  if(raw===undefined)return '';
  if(!Array.isArray(raw) || raw.length>100)throw Error('旅行攻略的分时行程无效，请重新整理。');
  const lines:string[]=[];
  for(const value of raw){
    const step=Object.fromEntries(stepKeys.map(key=>[key,checkedText(value?.[key],1200)])) as Step;
    const route=[step.from,step.to].filter(Boolean).join(' → ');
    // Older editions can contain a single time or an undated period. For new steps
    // the Agent must provide a complete interval and distinguish estimates from facts.
    const mark=guideMark(step.activity || route || step.transit,step.time);
    if(step.timing && (!mark.minutes || !mark.title || !['provided','estimated'].includes(step.timing))){
      throw Error('日历活动需要有效的起止时间和预估标记。');
    }
    if(step.timing==='estimated')mark.estimated=true;
    if(visitCategories.some(category=>category===step.category))mark.category=step.category as VisitCategory;
    const duration=mark.minutes ? (mark.estimated?'预估 ':'')+mark.minutes+' 分钟' : '';
    const main=[step.time && '**'+step.time+'**',duration,route,step.activity].filter(Boolean).join(' · ');
    if(!main)continue;
    if(mark.title)marks.push(mark);
    if(['activity','food','stay'].includes(step.category)&&step.to.trim()&&step.to.length<=90){
      places.push({name:step.to.trim(),category:step.category as GuideStop['category'],
        description:step.activity.trim(),time:step.time});
    }
    const other=[step.transit,step.cost,step.note,externalLink(step.navigation,'导航'),externalLink(step.booking,'预约／时刻')].filter(Boolean);
    lines.push('1. '+main+(other.length?'  \n   '+other.join(' · '):''));
  }
  return lines.length ? '### 分时行程\n\n'+lines.join('\n') : '';
}

function tripTable(numbers:number[],startDate:string,rows:Map<number,Details>) {
  const cell=(text:string)=>text.replace(/\[S\d+\]/g,'').replace(/\r?\n/g,' ').replace(/\|/g,'\\|').trim() || '—';
  const lines=numbers.map(day=>{
    const row=rows.get(day);
    const label='Day '+day+(startDate?' · '+nextDate(startDate,day-1).slice(5).replace('-','/'):'');
    if(!row || !formatDetails(row))return '| '+label+' | 待补充 | — | — | — | — |';
    return '| '+label+' | '+keys.map(key=>cell(row[key])).join(' | ')+' |';
  });
  return ['## 行程总表','','| 日期 | 去哪里 | 怎么玩 | 吃什么 | 住哪里 | 交通 |','| --- | --- | --- | --- | --- | --- |',...lines].join('\n');
}

export function readTravelOutcome(value:unknown, context:ReturnType<typeof travelContext>,pictures:{id:string}[]=[]) {
  const data=value as {days?:unknown;dayCount:number;startDate:string;highlights:unknown;suggestions:unknown;
    pictureIds?:unknown;guides?:Record<string,unknown>};
  const available=new Set(pictures.map(pic=>pic.id));
  const selectPictures=(ids:unknown)=>Array.isArray(ids)
    ? [...new Set(ids.filter((id):id is string=>typeof id==='string' && available.has(id)))] : [];
  if(!Array.isArray(data?.days) || data.days.length>MAX_TRIP_DAYS || !Number.isInteger(data.dayCount) ||
      data.dayCount<0 || data.dayCount>MAX_TRIP_DAYS || typeof data.startDate!=='string' ||
      !Array.isArray(data.suggestions) || data.suggestions.some(item=>typeof item!=='string')) {
    throw Error('旅行攻略缺少有效的分日信息，请重新整理。');
  }
  const highlights=details(data.highlights);
  const startDate=context?.startDate || data.startDate;
  if(startDate && (!/^\d{4}-\d\d-\d\d$/.test(startDate) || !Number.isFinite(Date.parse(startDate)) || nextDate(startDate,0)!==startDate)) {
    throw Error('旅行攻略的出发日期无效，请重新整理。');
  }
  const rows=new Map<number,Details>();
  const schedules=new Map<number,string>();
  const destinations=new Map<number,GuideStop[]>();
  const calendar=new Map<number,GuideMark[]>();
  const images=new Map<number,string[]>();
  // Only an explicit trip length is a hard limit. A few planned visits can be part of a longer trip.
  const lastVisit=context?.days?.reduce((last,row)=>row.title || row.items.length ? row.day : last,0) ?? 0;
  let count=context?.dayCount || Math.max(data.dayCount,lastVisit);
  for(const row of data.days){
    const day=row?.day;
    if(!Number.isInteger(day) || day<1 || day>(context?.dayCount || data.dayCount || MAX_TRIP_DAYS) || rows.has(day)) {
      throw Error('旅行攻略的日期重复或超出行程范围，请核对天数后重新整理。');
    }
    const fields=details(row);
    rows.set(day,fields);
    const marks:GuideMark[]=[];
    const places:GuideStop[]=[];
    const times=timeline(row.steps,marks,places);
    if(places.length)destinations.set(day,places);
    if(!marks.length){
      const overview=[fields.destination,fields.activities].filter(Boolean).join(' · ') || fields.transport || fields.food || fields.stay;
      if(overview)marks.push(guideMark(overview));
    }
    calendar.set(day,marks);
    if(times)schedules.set(day,times);
    const ids=selectPictures(row.pictureIds);
    images.set(day,ids);
    if(formatDetails(fields) || times || ids.length)count=Math.max(count,day);
  }
  const numbers=Array.from({length:count},(_,i)=>i+1);
  const days:TravelOutcome['days']=[];
  const gaps:string[]=[];
  if(!startDate)gaps.push('**出发日期**　确定出发日后，再核对交通班次和营业日。');
  if(!context?.dayCount && !data.dayCount)gaps.push('**旅行天数**　确认返程日期和总天数，再分配每天的停留时间。');
  for(const key of keys){
    const missing=numbers.filter(day=>!rows.get(day)?.[key]);
    if(!missing.length && (count || highlights[key]))continue;
    const [label,tip]=columns[key];
    gaps.push('**'+label+'**　'+(count?dayRanges(missing)+' 缺少安排。':'')+tip);
  }
  for(const day of numbers){
    const row=rows.get(day);
    if(!row)continue;
    const text=[formatDetails(row),schedules.get(day)].filter(Boolean).join('\n\n');
    const pictureIds=images.get(day);
    // A labelled station map or reservation photo can be the only record for this day.
    if(!text && !pictureIds?.length)continue;
    const missing=keys.filter(key=>!row[key]).map(key=>columns[key][0]);
    const reminder=missing.length ? '待补充　'+missing.join('、') : '';
    days.push({day,pictureIds,...(destinations.has(day)&&{places:destinations.get(day)}),marks:calendar.get(day),text:[text,reminder].filter(Boolean).join('\n\n')});
  }
  if(!days.length && !count){
    gaps.push('**每日行程**　将已有线索对应到具体日期，再安排各站的先后顺序。');
  }
  const suggestions=data.suggestions.map(text=>checkedText(text,1200)).filter(Boolean);
  const sectionsByTopic=Object.entries(guides).map(([key,[heading]])=>{
    const text=checkedText(data.guides?.[key],8000);
    return text && '## '+heading+'\n\n'+text;
  });
  const pictureIds=selectPictures(data.pictureIds);
  if(days.length){
    const unplanned=days.filter(row=>!schedules.has(row.day)).map(row=>row.day);
    if(unplanned.length)gaps.push('**分时行程**　'+dayRanges(unplanned)+' 还需补齐时段、移动用时与衔接。');
    if(!checkedText(data.guides?.budget,8000))gaps.push('**费用**　补齐交通、餐宿与门票的币种和价格区间，再核算总额。');
    if(!pictureIds.length && !days.some(row=>row.pictureIds?.length))gaps.push('**现场资料**　收藏站内图、步行路线或目的地实景，便于途中查阅。');
  }
  const summary=formatDetails(highlights) || (!days.length ? '现有资料还没有明确的吃住行玩安排。' : '');
  const sections=[
    days.length && tripTable(numbers,startDate,rows),
    summary && '## 吃住行玩特色\n\n'+summary,
    ...sectionsByTopic,
    gaps.length && '## 攻略缺项\n\n'+gaps.map(item=>'- '+item).join('\n'),
    suggestions.length && '## 建议与待核实事项\n\n'+suggestions.map(item=>'- '+item).join('\n'),
  ].filter(Boolean).join('\n\n');
  const travel:TravelOutcome={startDate:startDate || undefined,dayCount:count,pictureIds,days};
  return {travel,sections};
}
