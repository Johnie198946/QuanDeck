import {nextDate} from './timeline';
import {readFlightItinerary} from './savedFlight';
import type {ProjectCollectionItem} from './projections/projectSpaceCollection';

export type StayDates={arrival?:string; departure?:string; start?:string; first?:string; last?:string};
export type StayClaim={night:string; place:string; quote:string};

export const validDay=(s?:string):boolean=>!!s && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && nextDate(s,0)===s;
export const monthDay=(date:string)=>validDay(date)?Number(date.slice(5,7))+' 月 '+Number(date.slice(8))+' 日':date;
const unique=(times:string[])=>times.length && new Set(times).size===1 ? times[0] : undefined;

// Arrival at the destination, not the ticket's search date or the first empty calendar slot.
// Two saved alternatives with different dates do not establish a common first night.
export function stayDates(items:ProjectCollectionItem[],start?:string):StayDates {
  const tickets=items.flatMap(row=>{
    const ticket=row.flight && readFlightItinerary(row.flight);
    return ticket?[ticket]:[];
  });
  const arrivals=tickets.map(t=>t.outbound.segments.at(-1)!.arrival.replace(' ','T'));
  const departures=tickets.flatMap(t=>t.returning?[t.returning.segments[0].departure.replace(' ','T')]:[]);
  const first=tickets.length?unique(arrivals.map(t=>t.slice(0,10))):start;
  const back=unique(departures.map(t=>t.slice(0,10)));
  const last=back&&validDay(back)?nextDate(back,-1):undefined;
  const possible=(times:string[])=>{
    const value=unique(times);
    return value && validDay(value.slice(0,10)) && /^T(?:[01]\d|2[0-3]):[0-5]\d/u.test(value.slice(10))?value:undefined;
  };
  return {arrival:possible(arrivals),departure:possible(departures),start:validDay(start)?start:undefined,
    first:validDay(first)?first:undefined,last:!first || (last && last>=first)?last:undefined};
}

const numerals='〇一二三四五六七八九十';
const number=(text:string)=>text==='两'?2:Number(text)||numerals.indexOf(text);
const temporal=/(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{4}-\d{2}-\d{2}|(?:第\s*[\d一二三四五六七八九十]{1,2}\s*[天晚日夜]|day\s*\d{1,2}(?!\d)|抵达日|落地当天|首[晚日夜]|返程前一晚|最后一晚|末晚)/giu;
function dayKey(raw:string,dates:StayDates){
  if(/^\d{4}-/u.test(raw))return validDay(raw)?raw:undefined;
  const date=raw.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})/u);
  if(date){
    const md=date[2].padStart(2,'0')+'-'+date[3].padStart(2,'0');
    const anchor=dates.first??dates.start;
    let year=date[1]||anchor?.slice(0,4);
    if(!year)return validDay('2000-'+md)?md:undefined;
    if(!date[1] && anchor && dates.last && dates.last.slice(0,4)!==year && md<anchor.slice(5))
      year=dates.last.slice(0,4);
    const result=year+'-'+md;
    return validDay(result)?result:undefined;
  }
  if(/返程前|最后|末晚/u.test(raw))return dates.last??'末晚';
  const ordinal=raw.match(/^(?:day|第)([\d一二三四五六七八九十]+)/iu);
  const offset=ordinal?number(ordinal[1])-1:0;
  if(offset<0||offset>89)return;
  const base=/^day/i.test(raw)?dates.start??dates.first:dates.first;
  return base?nextDate(base,offset):offset===0?'首晚':'第 '+(offset+1)+' 晚';
}

function destination(text:string){
  // Match the lodging phrase, never every place named in a route. Other name forms are
  // compared by the organizer against verbatim excerpts rather than inferred here.
  const plain=text.replace(temporal,'·');
  const before=plain.match(/([\p{Script=Han}]{2,24}?)(?:连?住(?:宿)?(?:[一二两三四五六七八九十\d]{1,2}[晚天夜]|酒店|宾馆|旅馆|$)|住宿(?:[，,]|$)|酒店入住)/u)?.[1];
  const after=plain.match(/(?:住在|入住(?:在)?|转住|夜宿|下榻|住宿(?:安排)?[：:]|住(?!宿|酒店)|选择)(?:JR)?([\p{Script=Han}]{2,12})/iu)?.[1];
  const phrase=before?.split(/(?:直接去|直达|前往|改到|转到|选择|回到|抵达|留在|改住|先去|到|在|去|回)/u).at(-1) || after;
  if(!phrase)return;
  const place=phrase.replace(/^(?:建议在|建议|安排在|决定|前往|直接去|在|去|转往)/u,'').split(/附近|车站|駅|站|市区|连住|住|酒店|宾馆|旅馆|两晚|两天|[，。、；]|然后|并|逛|进行|为候选/u)[0];
  if(/^四条河原町/u.test(place))return '京都';
  if(!place || /^(?:院|至|后|到|从|在|了|的|前|建议|待|约|和|游玩|晚|夜|连|接着|一|两|三|四|五|六|七|八|九|最后|中途|可退|可选|标准|确认|预算|先看|方便|目的地|注意|哪里|如何|需求|价格|地点|信息|首选|地址|偏好|费用|要求|原定|推荐)|未定|待定|待确认|待核实|不住|考虑|当日|为主|原计划|附近|再去|安排|可选|候选|未选|原来|上限|计划|要求|时间|后再|即可|条件|酒店|需要|行李|早上|休息|两地|抵达|机场|市中心|前往/u.test(place))return;
  if(/^(?:大阪|梅田|难波|難波|心斋桥|心斎橋)/u.test(place))return '大阪';
  if(/^(?:京都|祇园|祇園)/u.test(place))return '京都';
  if(/^(?:东京|東京|新宿|涩谷|渋谷)/u.test(place))return '东京';
  return /^[\p{Script=Han}]{2,5}$/u.test(place)&& !/(?:住宿|方案|同时|应该|再选|调整|无需|不想|原定|房型|预算|抵达后|上午|下午|晚上)/u.test(place)?place:undefined;
}

export function stayClaims(source:string,dates:StayDates):StayClaim[]{
  const claims=new Map<string,StayClaim|null>();
  const cleaned=source.slice(0,24000).replace(/[*_`]/gu,'').replace(/\[S\d+\]/gu,'')
    .replace(/(选择\s*(?:JR\s*)?[\p{Script=Han}]{2,8}站附近[^。\n]{0,60})。(?=以下[^。\n]{0,80}入住)/gu,'$1，');
  const parts=cleaned.trim().split(/[\n。！!；;]|[，,](?=\s*(?:第\s*[\d一二三四五六七八九十]{1,2}\s*[天晚日夜]|day\s*\d+|最后一[天晚]|末晚|返程前一晚|\d{1,2}\s*月\s*\d{1,2}\s*[日号](?!\s*退房)))/iu);
  for(const paragraph of parts){
    const line=paragraph.replace(/\s+/gu,'');
    if(!line || /[？?]/u.test(line) || line.length>300 || !/住|酒店|旅馆|夜宿|下榻/u.test(line) ||
      /(?:假如|如果|假设|若|是否|考虑|可能|还没决定|尚未决定|原计划|原方案|旧方案|方案一|方案二|或者|之前|此前|原先|原本|取消|备选|比较|不(?:再|住|建议|安排|考虑|入住|想|要|去|打算|准备|会|计划)|改为不|任选|还是|[或/／]|吗|暂缓|举例|例如|待选择)/u.test(line))continue;
    if(/住[^，,]{0,12}[，,]?(?:想|现在|决定)?改(?:到|成|为|去|住)/u.test(line))continue;
    const anchors=[...line.matchAll(temporal)];
    const checkout=anchors.length===2 && /退房/u.test(line) && /入住/u.test(line) &&
      line.indexOf('入住')<anchors[1].index! && line.slice(anchors[1].index!+anchors[1][0].length).startsWith('退房');
    const isoSpan=line.match(/\d{4}-\d{2}-\d{2}(?:入住)?(?:到|至|[-—–~～])(\d{4}-\d{2}-\d{2})/u);
    const range=line.match(/(\d{1,2})月(\d{1,2})[日号]?(?:入住)?(?:至|到|[-—–~～])(?:(\d{1,2})月)?(\d{1,2})[日号]?(?:退房)?/u);
    if(anchors.length>1 && !range && !checkout && !isoSpan && new Set(anchors.map(a=>dayKey(a[0],dates))).size>1)continue;
    const nights=line.match(/(?:连住|住宿|住)([一二两三四五六七八九十\d]{1,2})[夜晚天]/u);
    const initial=/落地|直达|直接去/u.test(line) ||
      (nights && /^(?:先|抵达后|到达后|行程)?(?:在|住|入住|住宿)?[\p{Script=Han}]{2,8}住(?:宿)?[一二两三四五六七八九十\d]{1,2}[夜晚天]/u.test(line) &&
        !/中段|中途|之后|后半|最后|返程|末尾|途中|到达前|回程/u.test(line));
    const start=anchors.length?dayKey(anchors[0][0],dates):initial && !claims.size && paragraph===parts[0]?dates.first??'首晚':undefined;
    if(!start)continue;
    const place=destination(line);
    if(!place)continue;
    let count=nights?number(nights[1]):1;
    if(isoSpan||checkout){
      const end=dayKey(isoSpan?.[1]??anchors[1][0],{...dates,first:validDay(start)?start:dates.first});
      if(!end||!validDay(end)||!validDay(start))continue;
      count=(Date.parse(end)-Date.parse(start))/86400000;
    }else if(range){
      const end=dayKey((range[3]??range[1])+'月'+range[4]+'日',{...dates,first:validDay(start)?start:dates.first});
      if(!end)continue;
      if(validDay(start)&&validDay(end))count=(Date.parse(end)-Date.parse(start))/86400000;
      else if(!range[3]||range[3]===range[1])count=Number(range[4])-Number(range[2]);
    }
    if(count<1||count>31)continue;
    for(let i=0;i<count;i++){
      const night=validDay(start)?nextDate(start,i):!i?start:start==='首晚'?'第 '+(i+1)+' 晚':'';
      if(!night)continue;
      const existing=claims.get(night);
      if(existing===undefined)claims.set(night,{night,place,quote:paragraph.trim().slice(0,240)});
      else if(existing?.place!==place)claims.set(night,null);
    }
  }
  return [...claims.values()].filter((v):v is StayClaim=>!!v);
}
