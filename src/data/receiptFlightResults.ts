import {safeDiscussionUrl} from './discussion';
import {invalidFareBasis,readReferenceFare,tripFareLink,unpairedBasis,type FlightQuote} from './flightReferenceFare';

import type {FlightQuery,FlightSegment} from '../integration/desktop';

export type {FlightQuote} from './flightReferenceFare';
export interface ReceiptFlightOption {
  otherQuotes?:FlightQuote[]; segments?:FlightSegment[];returnSegments?:FlightSegment[];returnDurationMinutes?:number;
  airline:string; flightNumber?:string; departure?:string; arrival?:string; arrivalDayOffset?:number;
  durationMinutes?:number; stops?:number; via?:string; price?:number; currency?:string;
  /** A departure-specific minimum for this party, never a selectable paired fare. */
  startingPrice?:number;
  /** A source's displayed amount. Never use it as the itinerary's price. */
  referenceFare?:FlightQuote;
  priceBasis?:string; additionalPrice?:string; sourceUrl?:string; airlineLogo?:string;
}
export type AgentFlightOffer=ReceiptFlightOption;
export interface AgentFlightCard {
  kind:'flights'; references?:FlightPriceReference[]; checkedAt?:string; from?:string; to?:string; date?:string; returnDate?:string; adults?:number; cabin?:number; directOnly?:boolean; sourceUrl?:string; offers:AgentFlightOffer[];
}
export interface FlightPriceReference {
  airline?:string;
  date?:string;
  returnDate?:string;
  route:string;
  fare:string;
  detail?:string;
  sourceUrl?:string;
}
export interface ReceiptFlightResults {
  queryText?:string;
  references?:FlightPriceReference[];
  checkedAt?:string;
  from?:string; to?:string; date?:string; returnDate?:string; adults?:number; cabin?:number; directOnly:boolean; sourceUrl?:string;
  offers:ReceiptFlightOption[];
}
type ReceiptInput={body:string;request?:string;context?:string;createdAt?:string;structured?:unknown;allowQueryOnly?:boolean};
const obj=(x:unknown):x is Record<string,unknown>=>!!x && typeof x==='object' && !Array.isArray(x);
const str=(v:unknown,max=100)=>typeof v==='string' && v.trim().length<=max ? v.trim()||undefined : undefined;
const integer=(v:unknown,low=0,high=10000)=>typeof v==='number'&&Number.isInteger(v)&&v>=low&&v<=high?v:undefined;
const text=(value:string)=>value.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<br\s*\/?>/gi,' ').replace(/[*_~\x60]/g,'').trim();
const clock=/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;
const flightCode=/\b(?!\d{2})[A-Z0-9]{2}[ -]?\d{1,4}[A-Z]?\b(?![:：]\d\d\b(?![:：]))/g;
const hasFlight=/机票|機票|航班|航线|航線|航司|航空公司|航空直飞|airline|flights?|airfare|nonstop/i;
const viaMarker=/中转|中轉|转机|轉機|经停|轉乘|connect(?:ing|ion)|\bvia\b|layover/i;
const directMarker=/直飞|直飛|直达航班|non[- ]?stop|direct(?:\s+flight)?/i;
const negativeDirect=/不(?:必|限|要求|需要|用|是|只要|限定)(?:只(?:看|要)?)?\s*直[飞飛]|直[飞飛]和(?:中转|转机)|(?:中转|转机)也(?:行|可以)|no direct|not (?:only |necessarily )?(?:direct|nonstop)|(?:no|without) (?:a )?nonstop (?:option|flight)/i;
const onlyDirect=(s:string)=>directMarker.test(s) && !negativeDirect.test(s) && !/(?:有|查[到过]?|确认|提供)直[飞飛](?:吗|么)?$/.test(s.trim()) && !/转机[和或、]直飞/.test(s);

function isoDate(s:unknown) {
  const v=str(s,35)?.slice(0,10);
  if(!v||!/^\d{4}-\d{2}-\d{2}$/.test(v))return;
  const parsed=new Date(v+'T00:00:00Z');
  if(Number.isFinite(+parsed)&&parsed.toISOString().slice(0,10)===v)return v;
}
export function flightDateIn(s:string,createdAt?:string) {
  const cal=/\b(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})(?!\d)(?:日|号)?/.exec(s);
  if(cal)return isoDate([cal[1],cal[2].padStart(2,'0'),cal[3].padStart(2,'0')].join('-'));
  const relative=/(下周|下星期|下礼拜|本周|这周)([一二三四五六日天])|(明天|明日|后天|今天|今日|tomorrow|today)/i.exec(s);
  const reference=createdAt&&new Date(createdAt);
  if(!reference || !Number.isFinite(+reference) || !relative)return;
  const mondayDay=(reference.getDay()+6)%7;
  const weekday=relative[2] ? '一二三四五六日'.indexOf(relative[2]==='天'?'日':relative[2]) : 0;
  const days=relative[1]?weekday-mondayDay+(relative[1].startsWith('下')?7:0)
    : /明|tomorrow/i.test(relative[3])?1:relative[3]==='后天'?2:0;
  const day=new Date(reference.getFullYear(),reference.getMonth(),reference.getDate()+days,12);
  return [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');
}

function timing(value:unknown) {
  const v=str(value,40);
  return v && /^(?:(\d{4}-\d\d-\d\d)[ T])?([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(v) &&
    (!/^\d{4}/.test(v)||isoDate(v)) ? v : undefined;
}
const moneyPattern=/(?:US\$|HK\$|USD|AED|CNY|RMB|HKD|EUR|GBP|JPY|CAD|AUD|SGD|CHF|€|£)\s*[\d,]+(?:\.\d{1,2})?/i;
// A carrier code is sufficient to label a flight when its name is absent.
// Keep explicit operator names (e.g. a codeshare) exactly as provided.
export function flightCarrier(airline?:string,number?:string) {
  const code=/^((?!\d{2})[A-Z0-9]{2})[ -]?\d{1,4}[A-Z]?$/i.exec(number?.trim()||'')?.[1].toUpperCase();
  if(airline && airline.toUpperCase()!==code)return airline;
  return code==='HX'?'香港航空':code==='UO'?'香港快运':airline||code||'';
}
function readSegments(value:unknown):FlightSegment[]|undefined {
  if(!Array.isArray(value)||!value.length||value.length>12)return;
  const legs:FlightSegment[]=[];
  for(const row of value){
    if(!obj(row))return;
    const from=str(row.from,3),to=str(row.to,3),departure=timing(row.departure),arrival=timing(row.arrival),number=str(row.number,16)||'';
    const airline=flightCarrier(str(row.airline),number);
    if(!from||!to||!airline||from===to||!/^[A-Z]{3}$/.test(from)||!/^[A-Z]{3}$/.test(to)||
      !departure||!arrival||!/^\d{4}/.test(departure)||!/^\d{4}/.test(arrival))return;
    const stamp=(time:string)=>time.replace(' ','T').replace(/T(\d):/,'T0$1:').slice(0,16);
    const normalizedDeparture=stamp(departure),normalizedArrival=stamp(arrival);
    const previous=legs.at(-1);
    if(previous && (previous.to!==from || previous.arrival>normalizedDeparture))return;
    legs.push({from,to,departure:normalizedDeparture,arrival:normalizedArrival,airline,number,airlineLogo:str(row.airlineLogo,2000)});
  }
  return legs;
}
function referenceOption(item:unknown,round=false,cardUrl?:string,tripCard=false):ReceiptFlightOption|undefined {
  if(!obj(item))return;
  const segments=readSegments(item.segments),returnSegments=readSegments(item.returnSegments);
  // The original flight prompt used [] to mean "return not found". Accept
  // that spelling only alongside a valid outbound. Never salvage a broken leg.
  const emptyReturn=Array.isArray(item.returnSegments)&&!item.returnSegments.length&&!!segments;
  if((item.segments!==undefined&&!segments)||(item.returnSegments!==undefined&&!returnSegments&&!emptyReturn))return;
  const basis=str(item.priceBasis,60);
  const refBasis=obj(item.referenceFare)?str(item.referenceFare.priceBasis,60):undefined;
  const trip=tripCard||item.source==='trip-mcp'||[basis,refBasis].some(label=>
    label&&/trip(?:\.com)?[ -]*mcp|trip\.com\s*(?:缓存|cached)/i.test(label));
  const url=str(item.sourceUrl,2000);
  const source=trip?tripFareLink(url??cardUrl):url??cardUrl;
  const indicative=trip||typeof item.price==='string'||!!basis&&(invalidFareBasis(basis)||/参考|预估|估算|估计|展示价|估价|缓存|cached|estimate|indicative/i.test(basis));
  let referenceFare=readReferenceFare(item.referenceFare??(indicative||round&&emptyReturn?item:undefined),source);
  if(referenceFare&&round&&!returnSegments)referenceFare.priceBasis=unpairedBasis(referenceFare.priceBasis);
  // Cached fares cannot become selectable by changing the amount field or
  // adding another quote. Preserve the timetable even without a public link.
  if(trip){
    const link=tripFareLink(referenceFare?.sourceUrl);
    const label=referenceFare?.priceBasis?.replace(/^Trip(?:\.com)?[ -]*(?:MCP|缓存|cached)(?:参考价)?\s*·?\s*/i,'');
    referenceFare=referenceFare&&link?{...referenceFare,sourceUrl:link,
      priceBasis:['Trip.com 缓存',label].filter(Boolean).join(' · ').slice(0,60)}:undefined;
  }
  const sourceUrl=trip?source??referenceFare?.sourceUrl:safeDiscussionUrl(url)??undefined;
  if(round&&emptyReturn){
    return {airline:segments[0].airline,flightNumber:segments[0].number,segments,
      departure:segments[0].departure,arrival:segments.at(-1)!.arrival,stops:segments.length-1,
      durationMinutes:integer(item.durationMinutes,1),priceBasis:'仅核实去程时刻',
      ...referenceFare&&{referenceFare},
      sourceUrl};
  }
  const airline=str(item.airline)||segments?.[0]?.airline||returnSegments?.[0]?.airline,flightNumber=str(item.flightNumber,16)||segments?.[0]?.number||returnSegments?.[0]?.number;
  if(!airline&&!flightNumber)return;
  const currency=str(item.currency,3)?.toUpperCase();
  const quoted=!indicative&&typeof item.price==='number' && Number.isFinite(item.price) && item.price>=0 && currency && /^[A-Z]{3}$/.test(currency);
  const startingPrice=!trip&&!quoted&&!returnSegments&&currency&&/^[A-Z]{3}$/.test(currency)&&
    str(item.priceBasis,30)?.includes('往返起价')?integer(item.startingPrice,1,999999999):undefined;
  const otherQuotes:FlightQuote[]=(!trip&&Array.isArray(item.otherQuotes)?item.otherQuotes:[]).slice(0,12).flatMap(quote=>{
    if (!obj(quote) || typeof quote.price!=='number' || !Number.isFinite(quote.price) || quote.price<=0) return [];
    const unit=str(quote.currency,3)?.toUpperCase(), url=safeDiscussionUrl(str(quote.sourceUrl,2000));
    return unit && /^[A-Z]{3}$/.test(unit) && url ? [{price:quote.price,currency:unit,sourceUrl:url,priceBasis:str(quote.priceBasis,50)}] : [];
  });
  return {airline:flightCarrier(airline,flightNumber),flightNumber,...(segments&&{segments}),...(returnSegments&&{returnSegments,returnDurationMinutes:integer(item.returnDurationMinutes,1)}),...(otherQuotes.length && {otherQuotes}),departure:segments?.[0]?.departure||timing(item.departure),arrival:segments?.at(-1)?.arrival||timing(item.arrival),
    arrivalDayOffset:integer(item.arrivalDayOffset,-2,7),durationMinutes:integer(item.durationMinutes,1),
    stops:segments || returnSegments ? Math.max(segments?.length??1,returnSegments?.length??1)-1 : integer(item.stops,0,20),via:str(item.via),price:quoted?item.price as number:undefined,currency:quoted?currency:undefined,
    ...!quoted&&!startingPrice&&referenceFare&&{referenceFare},
    ...(startingPrice&&{startingPrice,currency}),priceBasis:trip?undefined:str(item.priceBasis,30),additionalPrice:trip?undefined:str(item.additionalPrice,50),sourceUrl,airlineLogo:str(item.airlineLogo,2000)};
}
function priceReference(row:unknown):FlightPriceReference[] {
  if(!obj(row))return [];
  const route=str(row.route,200),fare=str(row.fare,100);
  if(!route||!fare)return [];
  const airline=str(row.airline,100),date=isoDate(row.date),returnDate=isoDate(row.returnDate);
  return [{route,fare,...(airline && {airline}),...(date && {date}),...(returnDate && {returnDate}),
    detail:str(row.detail,1000),sourceUrl:safeDiscussionUrl(str(row.sourceUrl,2000))??undefined}];
}
function stamp(value:string|undefined,day:string) {
  if(!value)return;
  const match=/^(?:(\d{4}-\d\d-\d\d)[ T])?(\d{1,2}:\d\d)/.exec(value);
  return match && (match[1]||day)+'T'+match[2].padStart(5,'0') || undefined;
}
export function outboundLegs(row:ReceiptFlightOption,from:string,to:string,date:string) {
  if(row.segments)return row.segments;
  if(row.stops!==0 || row.via || !row.arrival)return;
  if(!/^\d{4}-\d\d-\d\d/.test(row.arrival) && row.arrivalDayOffset===undefined)return;
  const arrivalDay=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(+arrivalDay))return;
  arrivalDay.setUTCDate(arrivalDay.getUTCDate()+(row.arrivalDayOffset??0));
  const departure=stamp(row.departure,date),arrival=stamp(row.arrival,arrivalDay.toISOString().slice(0,10));
  if(!departure||!arrival)return;
  return [{from,to,airline:row.airline,number:row.flightNumber||'',departure,arrival,airlineLogo:row.airlineLogo}];
}
export function readAgentFlightCard(raw:unknown):AgentFlightCard|undefined {
  if(!obj(raw)||raw.kind!=='flights')return;
  const trip=raw.source==='trip-mcp';
  // Shared links may be reused by the booking panel for offers that have no
  // individual URL. A mixed card must not lend another site's URL to Trip.
  const tripSource=trip||Array.isArray(raw.offers)&&raw.offers.some(o=>obj(o)&&o.source==='trip-mcp');
  const sourceUrl=tripSource?tripFareLink(str(raw.sourceUrl,2000)):safeDiscussionUrl(str(raw.sourceUrl,2000))??undefined;
  const references=Array.isArray(raw.references)?raw.references.flatMap(row=>{
    const refs=priceReference(row);
    if(!trip&&!(obj(row)&&row.source==='trip-mcp'))return refs;
    const link=tripFareLink(refs[0]?.sourceUrl??sourceUrl);
    return link&&refs.length?[{...refs[0],sourceUrl:link}]:[];
  }):[];
  const rows=raw.offers===undefined && references.length ? [] : raw.offers;
  if(!Array.isArray(rows))return;
  const offers=rows.map(row=>referenceOption(row,!!raw.returnDate,sourceUrl,trip)).filter((item):item is AgentFlightOffer=>!!item);
  if(rows.length&&!offers.length&&!references.length)return;
  const date=isoDate(raw.date), end=isoDate(raw.returnDate);
  // An Agent may describe a direct flight at the offer level. The arrival
  // must carry either its date or a day offset; departure time alone is not enough.
  const from=str(raw.from),to=str(raw.to);
  if(from && to && date && from!==to && /^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to)){
    for(const offer of offers){
      if(offer.segments || offer.returnSegments || !offer.flightNumber)continue;
      const legs=outboundLegs(offer,from,to,date);
      if(legs && legs[0].departure.slice(0,10)===date)offer.segments=legs;
    }
  }
  for(const offer of offers){
    if(offer.startingPrice&&(!date||!end||end<date||!offer.departure||!offer.arrival||
       !offer.sourceUrl&&!safeDiscussionUrl(str(raw.sourceUrl,2000))||offer.priceBasis!==raw.adults+' 人往返起价')){
      delete offer.startingPrice;
      delete offer.currency;
    }
  }
  const checkedAt=str(raw.checkedAt,30);
  return {kind:'flights',...(checkedAt && /^\d{4}-\d\d-\d\dT/.test(checkedAt) && Number.isFinite(Date.parse(checkedAt)) && {checkedAt}),from,to,date,returnDate:end&&(!date||end>=date)?end:undefined,
    adults:integer(raw.adults,1,9),cabin:integer(raw.cabin,1,4),directOnly:raw.directOnly===true,
    sourceUrl,offers,...(references.length && {references})};
}
function stopsIn(value:string) {
  const count=/(?:^|\s)(\d+)\s*(?:次\s*(?:中转|转机)|stops?|connections?)\b/i.exec(value)??/(\d+)\s*次\s*(?:中转|转机)/.exec(value);
  if(count)return integer(Number(count[1]),0,20);
  if(viaMarker.test(value))return;
  if(directMarker.test(value)&&!/不直飞|非直飞|未(?:查到|确认)直飞|not direct|no nonstop/i.test(value))return 0;
}
function legacyOption(carrier:string,times:string,elapsed:string,fare:string,stops:string):ReceiptFlightOption|undefined {
  const clocks=times.match(clock)??[];
  const number=carrier.match(flightCode)?.[0]?.replace(/[ -]/g,'');
  const airline=carrier.split(/[,，；;｜|（(]|直[飞飛]|经.+?转机|转机|中转|\b(?:via|nonstop|non-stop|direct|connecting)\b/i)[0].replace(flightCode,'').trim();
  if(!airline&&!number)return;
  const hours=/(\d+(?:\.\d+)?)\s*(?:小[时時]|hours?|hrs?|h\b|h(?=\d))/i.exec(elapsed);
  const minutes=/(\d+)\s*(?:分(?:钟)?|mins?|minutes?|m\b)/i.exec(elapsed);
  const quotedAmounts=Array.from(fare.matchAll(new RegExp(moneyPattern.source,'gi')),m=>m[0]);
  const amount=quotedAmounts[0],currency=amount?.match(/^[^\d\s]+/)?.[0].toUpperCase();
  const currencies:Record<string,string>={'US$':'USD','HK$':'HKD','€':'EUR','£':'GBP',RMB:'CNY'};
  const offset=times.match(/(?:\(\+|\+)([1-7])\)?/);
  const via=/(?:经|經)\s*([^，,。；;]{1,55}?)\s*(?:转机|中转|轉機)|\bvia\s+([^,;|]{1,55})/i.exec(carrier+' '+stops);
  return referenceOption({airline,flightNumber:number,departure:clocks[0],arrival:clocks[1],
    arrivalDayOffset:offset?Number(offset[1]):/次日|翌日|隔日|next day/i.test(times)?1:undefined,
    stops:stopsIn(carrier+' '+stops),via:(via?.[1]||via?.[2])?.trim() || (viaMarker.test(stops||carrier)?'转机':undefined),
    durationMinutes:hours||minutes?Math.round(Number(hours?.[1]||0)*60+Number(minutes?.[1]||0)):undefined,
    currency:currency&&(currencies[currency]||currency),price:amount?Number(amount.replace(/[^\d.]/g,'')):undefined,
    priceBasis:/起|starting|from/i.test(fare)?'起价':undefined,additionalPrice:quotedAmounts[1]&&(/[约約≈]|approx/i.test(fare)?'约 ':'')+quotedAmounts[1]});
}
const cells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(text);
// A calendar rate, a sum of two one-way prices or a route comparison is
// evidence about a route, never an individual flight or a bookable offer.
export function fareReferences(body:string) {
  const lines=body.split('\n'),rows:FlightPriceReference[]=[];
  const amount=/(?:US\$|HK\$|[$¥￥€£]|USD|CNY|HKD|JPY|EUR|RMB|GBP)\s*\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s*(?:元|美元|日元|港币|人民币|USD|CNY|HKD|JPY|EUR|GBP)/i;
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(!line.includes('|')){
      for(const link of line.matchAll(/\[([^\]\n]{1,240})\]\((https?:\/\/[^\s)]{1,2000})\)/g)){
        const label=text(link[1]),fare=amount.exec(label);
        if(!fare || !/→|往返|单程|回程|返程|去程|航段|航线/i.test(label))continue;
        rows.push(...priceReference({route:label.replace(fare[0],'').trim(),fare:fare[0],sourceUrl:link[2]}));
      }
      continue;
    }
    if(!/^\s*\|?\s*:?-{2,}/.test(lines[i+1]||''))continue;
    const head=cells(line);
    const route=head.findIndex(h=>/航段|航线|路线|行程|组合|方案|route|journey|itinerary|option/i.test(h));
    const total=head.findIndex(h=>/合计|相加|总计|总价|total/i.test(h));
    const fare=total>=0?total:head.findIndex(h=>/参考价|起价|最低价|票价|报价|价格|费用|price|fare/i.test(h));
    const out=head.findIndex(h=>/^(?:去程|出发航线|outbound)/i.test(h));
    const back=head.findIndex(h=>/^(?:回程|返程|return|inbound)/i.test(h));
    const paired=out>=0 && back>=0 && total>=0 && out!==total && back!==total;
    if(fare<0 || (!paired && (route<0 || route===fare)))continue;
    for(i+=2;i<lines.length && lines[i].includes('|');i++){
      const row=cells(lines[i]);
      const label=paired && row[out] && row[back]?[row[out],row[back]].join(' · '):row[route];
      if(row.length!==head.length || !label || !amount.test(row[fare]))continue;
      const links=[...lines[i].matchAll(/\[[^\]]+\]\((https?:\/\/[^\s)]{1,2000})\)/g)];
      const detail=row.flatMap((value,k)=>{
        if(k===fare || !value || (paired?k===out || k===back:k===route))return [];
        if(/^(?:来源说明|说明|备注|来源|来源链接|source|notes?)$/i.test(head[k])){
          const description=links.length===1?value.replace(/(?:查看|点击|打开)(?:价格日历|来源|链接)$/,''):value;
          return description ? [description] : [];
        }
        return [head[k]+' '+value];
      });
      if(/合计|相加|总计|往返|单程|每人|起价|total|round.trip|one.way/i.test(head[fare]))detail.unshift(head[fare]);
      rows.push(...priceReference({route:label,fare:row[fare],detail:detail.join(' · '),
        sourceUrl:links.length===1?links[0][1]:undefined}));
    }
    i--;
  }
  return rows;
}

function legacyTables(body:string):ReceiptFlightOption[] {
  const lines=body.split('\n'),options:ReceiptFlightOption[]=[];
  for(let i=0;i<lines.length-2;i++){
    if(!lines[i].includes('|')||!/^\s*\|?\s*:?-{2,}/.test(lines[i+1]))continue;
    const h=cells(lines[i]),column=(p:RegExp)=>h.findIndex(x=>p.test(x));
    const name=column(/航司|航空公司|airline|carrier/i), no=column(/航班|班次|flight/i);
    const carrier=name>=0?name:no>=0?no:column(/航空|选[择擇]|方案|option/i);
    const date=column(/^(?:日期|出发日期?|起飞日期|date|departure date)$/i);
    const times=column(/当地时间|起降|^起[飞飛](?!机场|日期)|^[出启]发(?:时间|时刻)?$|^depart(?!ure (?:date|airport))|local times?|schedule|^时间$|^时刻$/i),arrival=column(/^(?:抵达|降落|到[达達]|arriv)(?!机场|日期)/i);
    const elapsed=column(/时长|時長|用时|duration|总耗时/i),fare=column(/价格|票价|单程价|报价|总价|price|fare|cost/i),stops=column(/转机|中转|经停|stops?|connection/i);
    if(carrier<0 || [times,elapsed,fare,stops].every(v=>v<0))continue;
    for(i+=2;i<lines.length && lines[i].includes('|');i++){
      const row=cells(lines[i]);
      const air=[...new Set([carrier,no])].map(i=>row[i]).filter(Boolean).join(' ');
      if(!air||air.length>130||(air.match(flightCode)?.length||0)>1)continue;
      if(name<0 && !carrierWords.test(air) && !air.match(flightCode))continue;
      const timingCells=[...new Set([times,arrival])].map(c=>row[c]||'').join(' ').replace(/：/g,':');
      if((timingCells.match(clock)?.length||0)>2)continue;
      const option=legacyOption(air,timingCells,row[elapsed]||'',row[fare]||'',row[stops]||'');
      if(option && (option.flightNumber || option.departure || option.arrival)){
        const stated=flightDateIn(row[date]||'');
        if(stated && option.departure)option.departure=stamp(option.departure,stated);
        if(!option.priceBasis && /单程|one.way/i.test(h[fare]||''))option.priceBasis='单程参考价';
        if(!option.priceBasis && /往返|round.trip/i.test(h[fare]||''))option.priceBasis='往返参考价';
        options.push(option);
      }
    }
    i--;
  }
  return options;
}

const carrierWords=/航空|航司|快运|国泰|阿联酋|flydubai|airlines?|airways|emirates|qantas|lufthansa|cathay|easyjet|ryanair|jetblue|vueling|avianca|aeroflot|air\s+[a-z]/i;
const negativeService=/无法|没有|未(?:查到|找到|确认|核实)|不(?:是|再|提供)|不确定|尚待|无直飞|no (?:direct|nonstop)|cannot|not confirmed|unknown/i;
function flightBullets(body:string) {
  const list:ReceiptFlightOption[]=[];
  let directList=false;
  for(const raw of body.split('\n')){
    const line=text(raw);
    if(!line)continue;
    const item=/^(?:[-+•]|\d{1,4}[.、)])\s*(.+)$/.exec(line);
    if(!item){directList=directMarker.test(line)&&!negativeService.test(line)&&/(?:航司|航空公司|航班|airlines?|carriers?|flights?)/i.test(line)&&!/转机|中转|可否|是否|[?？]/.test(line);continue;}
    const numbers=item[1].match(flightCode) || [];
    const scheduled=numbers.length===1 && item[1].match(clock)?.length===2;
    if(numbers.length>1 || (!scheduled && !carrierWords.test(item[1])) || negativeService.test(item[1].replace(/没有(?:报价|价格)|未查到(?:票价|报价)/g,'')))continue;
    const head=item[1].split(/[：:｜|，,（(]/,1)[0].replace(/\s*[–—]\s*.+$/,'').trim();
    if(!head||head.length>70)continue;
    const name=scheduled?head.split(numbers[0])[0].trim():'';
    const carrier=scheduled?[carrierWords.test(name)?name:'',numbers[0]].join(' '):head;
    const o=legacyOption(carrier,item[1],'',item[1],item[1]); if(!o)continue;
    if(!o.flightNumber && !o.departure && !directList)continue;
    const day=flightDateIn(item[1]);
    if(day && o.departure)o.departure=stamp(o.departure,day);
    if(directList && o.stops===undefined && !o.via)o.stops=0;
    o.sourceUrl=safeDiscussionUrl(/\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/.exec(raw)?.[1])??undefined;
    list.push(o);
  }
  return list;
}
function relatedTableSource(body:string) {
  const ends=Array.from(body.matchAll(/^\s*\|[^\n]+(?:\n[^\S\n]*\|[^\n]+)+/gm));
  if(ends.length!==1)return;
  const end=ends[0],start=end.index||0;
  const following=body.slice(start+end[0].length).trimStart().split(/\n\s*\n/,1)[0];
  const preceding=body.slice(0,start).trimEnd().split(/\n\s*\n/).at(-1)||'';
  for(const p of [following,preceding]){
    if(!/^(?:这(?:两项|些|几)|以上|上述|以下|来源|资料来源|数据来源|Source|Both (?:options|flights))/i.test(p))continue;
    const urls=Array.from(p.matchAll(/\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/g));
    if(urls.length===1)return safeDiscussionUrl(urls[0][1])??undefined;
  }
}
function routeIn(s:string) {
  // Capture explicit routes. Keep city names when the answer did not identify an airport.
  const codes=/\b([A-Z]{3})\s*(?:[-–—→]|至|到|\bto\b)\s*([A-Z]{3})\b/.exec(s);
  if(codes)return {from:codes[1],to:codes[2]};
  const labeled=/\bfrom\s+([A-Z][\p{L} .'-]{1,45}?)\s+to\s+([A-Z][\p{L} .'-]{1,45}?)(?=\s+(?:on|for|in|at|departing)\b|[,.;!?\n]|$)/iu.exec(s);
  if(labeled)return {from:labeled[1].trim(),to:labeled[2].trim()};
  const known='香港|迪拜|杜拜|阿布扎比|新加坡|大阪|京都|北京|上海|广州|深圳|首尔|东京|台北|曼谷|巴黎|伦敦|纽约|伊斯坦布尔|Dubai|Hong Kong|Singapore|Seoul|Osaka|Tokyo|London|Paris';
  const pair=new RegExp('('+known+')\\s*(?:[-–—→]|至|到|飞往|飞|回|\\bto\\b)\\s*('+known+')','i').exec(s);
  if(pair)return {from:pair[1],to:pair[2]};
  const from=/(?:出发地|出发城市|出发机场|origin)\s*[:：]\s*([^\s,，。;；|、\n]{2,40})/i.exec(s)?.[1];
  const to=/(?:目的地|到达城市|到达机场|destination)\s*[:：]\s*([^\s,，。;；|、\n]{2,40})/i.exec(s)?.[1];
  return {from,to};
}
// Preserve an explicit source restriction through the editable flight form.
// Only the fixed choice crosses IPC. The original conversation stays in place.
export function flightSourceForRequest(request:string):FlightQuery['sourceOnly'] {
  const text=request.normalize('NFKC');
  if(/(?:不用|不要|不许|禁止|别|排除|不要使用|不要用|不使用|不通过)\s*trip(?:\.com)?(?:[ -]*mcp)?\b|(?:只|仅|限)用(?:网页|浏览器)/i.test(text))return 'browser';
  if(/\btrip(?:\.com)?[ -]*mcp\b|\bsearch_flights\b|(?:使用|用|通过|via|use)\s*trip(?:\.com)?\b/i.test(text))return 'trip-mcp';
}
export const isFlightQuery=(request:string)=>/机票|機票|航班|airfare|\bflights?\b/i.test(request)||/(?:查|搜|看|有|列).{0,50}(?:飞机|飛機)|(?:飞机|飛機).{0,25}(?:有|列|全部|航司|选择)/.test(request);
const flightAction=String.raw`(?:请|帮我|麻烦|我想|先|只|单独|\s)*(?:查询?|搜(?:索)?|找|看看?|预订|订|买)`;
const ticket='(?:机票|航班)';
export const startsFlightRequest=new RegExp('^'+flightAction+String.raw`[^，。！？；\n]{0,22}`+ticket,'u');
export const directFlightRequest=new RegExp('^(?:(?:重新)?'+flightAction+'(?:一下)?'+ticket+'|'+ticket+'(?:查一下|搜一下|看一下|查查|看看))$','u');
const passengers=String.raw`([1-9一二两三四五六七八九])\s*(?:位|个)?(?:成人|大人|人)`;
const passengerCount=new RegExp(String.raw`(?:^|[^\d一二两三四五六七八九十百千万])`+passengers);
export const flightParty=new RegExp('^'+passengers+'$');

/** Prefill a new search only with conditions the user stated. A city is not a confirmed airport. */
export function flightRequestDraft(text:string):ReceiptFlightResults{
  const route=routeIn(text);
  const count=text.match(passengerCount)?.[1];
  const adults=count?Number(count)||'零一二三四五六七八九'.indexOf(count.replace('两','二')):undefined;
  const cabin=/头等/.test(text)?4:/商务|公务/.test(text)?3:/高端经济|超经/.test(text)?2:/经济舱/.test(text)?1:undefined;
  return {...route,adults,cabin,offers:[],directOnly:onlyDirect(text)};
}

export function receiptFlightResults({body,request='',context='',createdAt,structured,allowQueryOnly}:ReceiptInput):ReceiptFlightResults|undefined {
  const card=readAgentFlightCard(structured);
  const requested=isFlightQuery(request);
  if(!card&&!requested&&!hasFlight.test([request,context,body].join(' ')))return;
  let offers=card?.offers??legacyTables(body);
  if(!card){
    const bullets=flightBullets(body);
    if(!offers.length)offers=bullets;
    else offers.push(...bullets.filter(o=>o.flightNumber && o.departure && !offers.some(row=>
      row.flightNumber===o.flightNumber && row.departure===o.departure)));
  }
  if(!card&&!offers.length&&onlyDirect(request)&&/(?:上轮|上一轮|刚才|上述|previous results?)/i.test(body)&&!negativeService.test(body)){
    // A follow-up may explicitly refer to a named option in the same query.
    offers=legacyTables(context).filter(o=>o.stops===0 && !!o.airline && body.includes(o.airline));
  }
  const allFlights=/(?:全部|所有|每一?班|都列|all flights?)/i.test(request);
  const directOnly=onlyDirect(request) || (!allFlights&&!negativeDirect.test(request)&&card?.directOnly===true);
  const references=card?.references ?? (!offers.length && (requested||hasFlight.test(body)) ? fareReferences(body) : []);
  if(!offers.length && (references.length || (!card && allowQueryOnly && requested && body.trim()))){
    // A return leg mentioned in prose is not necessarily the requested outbound.
    // Never default a multi-city query to the first route, date or passenger count.
    return {offers:[],queryText:card?.from && card?.to ? undefined : request,directOnly,...(references.length && {references}),
      from:card?.from,to:card?.to,date:card?.date,returnDate:card?.returnDate,
      adults:card?.adults,cabin:card?.cabin,checkedAt:card?.checkedAt,sourceUrl:card?.sourceUrl};
  }
  if(!card&&!offers.length && !(directOnly&&negativeService.test(body)&&directMarker.test(body)))return;
  const primary=routeIn(request+'\n'+text(body)), previous=routeIn(context);
  const route={from:primary.from||previous.from,to:primary.to||previous.to};
  function resolvedEndpoint(side:'from'|'to') {
    const stated=str(card?.[side])||primary[side], known=route[side];
    const airportCue=side==='from'?/\b([A-Z]{3})\s*(?:出发|起飞|depart\b)|(?:出发机场|depart(?:ing)?\s+from)\s*[:：]?\s*\b([A-Z]{3})\b/:
      /\b([A-Z]{3})\s*(?:抵达|到达)|(?:抵达|到达|到达机场|arriv(?:ing|es)?\s+(?:in|at))\s*[:：]?\s*\b([A-Z]{3})\b/;
    // Only carry an airport across turns when this turn did not change that endpoint.
    const previousAllowed=!stated || stated===previous[side];
    const match=airportCue.exec(request)||airportCue.exec(body)||(previousAllowed?airportCue.exec(context):undefined);
    const explicit=match?.[1]||match?.[2];
    if(stated && /^[A-Z]{3}$/.test(stated))return stated;
    if(explicit && (!stated || stated===known || context.includes(stated+' '+explicit)))return explicit;
    return stated||known;
  }
  const travelDate=card?.date||flightDateIn(request,createdAt)||flightDateIn(context,createdAt)||flightDateIn(body,createdAt);
  const query=[request,text(body),context].join('\n');
  const adults=query.match(/\b([1-9])\s*(?:名|位|个)?\s*(?:成人|成年人|adults?\b)/i)?.[1];
  const fareClass=query.match(/(?:高端|超级|特选|豪华)经济舱|超经舱|经济舱|商务舱|头等舱|\bpremium economy\b|\beconomy (?:class|cabin)\b|\bbusiness class\b|\bfirst class\b/i)?.[0];
  const cabin=fareClass?(/高端|超级|特选|豪华|超经|premium/i.test(fareClass)?2:/商务|business/i.test(fareClass)?3:/头等|first/i.test(fareClass)?4:1):undefined;
  const end=card ? card.returnDate : isoDate(query.match(/(?:返程日期|返程|回程日期|return(?:ing)?(?:\s+date)?)\s*[:：]?\s*(\d{4}-\d{2}-\d{2})/i)?.[1]);
  return {...(references.length && {references}),...(!offers.length && {queryText:request}),...(card?.checkedAt && {checkedAt:card.checkedAt}),from:resolvedEndpoint('from'),to:resolvedEndpoint('to'),date:travelDate,returnDate:end&&(!travelDate||end>=travelDate)?end:undefined,
    adults:card?.adults??(adults?Number(adults):undefined),cabin:card?.cabin??cabin,
    sourceUrl:card?.sourceUrl||relatedTableSource(body),directOnly,
    offers:directOnly?offers.filter(o=>o.stops===0 && !o.via):offers};
}
