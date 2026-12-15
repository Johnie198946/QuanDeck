import {airportNames} from './flightAirports';
import {flightCarrier} from './receiptFlightResults';
import type {FlightSegment} from '../integration/desktop';

export interface Table { headers:string[]; rows:string[][]; caption?:string }

const datePattern=/^(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*[-/月]\s*(\d{1,2})(?:\s*日)?$/;
function dateOf(value:string,year?:string) {
  const match=datePattern.exec(value);
  if(!match || !(match[1]||year))return;
  const date=[match[1]||year,match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-');
  const time=Date.parse(date);
  if(Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===date)return date;
}

export function flightEndpoint(value:string,day:string) {
  const time=/\b([01]?\d|2[0-3])[:：]([0-5]\d)\b/.exec(value);
  if(!Number.isFinite(Date.parse(day)) || !time || /\d[:：]\d|[\/或]|[+＋]\s*(?!1\b)\d/.test(value.replace(time[0],'')))return;
  const overnight=/次日|翌日|[+＋]\s*1(?:天)?/.test(value);
  const airport=value.replace(time[0],'').replace(/次日|翌日|[（(]?[+＋]\s*1(?:天)?[）)]?/,'').trim();
  const codes=airport.match(/\b[A-Z]{3}\b/g);
  if(codes && (codes.length!==1 || /^(?:TBD|XXX)$/.test(codes[0])))return;
  const name=airport.replace(/(?:国际)?机场$/,'').replace(/^深圳宝安$/,'深圳');
  const id=codes?.[0] ?? Object.keys(airportNames).find(k=>airportNames[k]===name &&
    /^(香港|深圳|新加坡)$|成田|羽田|仁川|金浦|关西|伊丹|浦东|虹桥|肯尼迪|希思罗|戴高乐|廊曼|大兴|阿勒马克图姆/.test(name));
  if(!id)return;
  const date=overnight?new Date(Date.parse(day)+86400000).toISOString().slice(0,10):day;
  return {id,at:date+'T'+time[1].padStart(2,'0')+':'+time[2]};
}

export function parseFlightQuote(value:string,context:string) {
  value=value.trim().replace(/([\d,.]{1,16})\s*(CNY|USD|EUR|RMB|GBP|JPY|HKD|AED|人民币|日元|港元|美元|元)$/i,'$2 $1')
    .replace(/(?:人民币|日元|港元|美元|元)(?=\s*[\d,.]+$)/,name=>({'日元':'JPY','港元':'HKD','美元':'USD'} as Record<string,string>)[name]||'CNY');
  const m=/(US\$|HK\$|USD|AED|CNY|RMB|HKD|EUR|GBP|JPY|CAD|AUD|SGD|CHF|€|£|¥|￥)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*\/人)?$/i.exec(value);
  if(!m || /(?:贵|便宜|差价|补差|省下|节省|另加|加价|增加|减免)\s*$/.test(value.slice(0,m.index)))return;
  const price=Number(m[2].replace(/,/g,'')+'.'+(m[3]||'0'));
  if(!Number.isFinite(price)||price<=0)return;
  const symbol=m[1].toUpperCase();
  const cny=/人民币|CNY|RMB/i.test(context), jpy=/日元|JPY/i.test(context);
  const currency=({'US$':'USD','HK$':'HKD','€':'EUR','£':'GBP',RMB:'CNY'} as Record<string,string>)[symbol]||
    (/[¥￥]/.test(symbol)?(jpy===cny?undefined:jpy?'JPY':'CNY'):symbol);
  if(!currency)return;
  return {currency,price,title:value.slice(0,m.index).replace(/[\s,，:：|｜·（(]+$/,'')};
}


type Amount=NonNullable<ReturnType<typeof parseFlightQuote>>;
interface Candidate {
  out:FlightSegment; back?:FlightSegment; amount?:Amount; legFares?:string[]; lines:string[];
}

const oneWay=/单程|去程价|回程价|返程价|单段|one[- ]?way/i;
const round=/往返|来回|双程|round[- ]?trip/i;
const total=/总价|总计|合计|往返价|total|round[- ]?trip/i;
const price=/价格|票价|报价|单程价|fare|price|cost/i;
const code=/\b(?!\d{2})[A-Z0-9]{2}[ -]?\d{1,4}[A-Z]?\b/gi;
const rejectLeg=/中转|经停|转机|\bvia\b|layover/i;
const route=/\s*(?:→|->|至|飞往|\bto\b|[-–—])\s*/i;
const clock=/\b(?:[01]?\d|2[0-3])[:：][0-5]\d\b/g;

// A schedule often states the date and airport pair once, immediately above
// the table. Never borrow an ambiguous itinerary or the date of another table.
function scheduleHeading(caption:string,year?:string,hints:readonly string[]=[]) {
  const dates=caption.match(/(?<!\d)(?:\d{4}\s*[-/年]\s*)?\d{1,2}\s*[-/月]\s*\d{1,2}(?!\d)(?:\s*日)?/g) || [];
  let day:string|undefined;
  if(dates.length===1 && !/截至|更新于|查询时间|报价时间|checked (?:at|on)/i.test(caption)){
    const raw=dates[0], monthDay=dateOf(raw,'2000')?.slice(5);
    const matches=new Set(hints.filter(s=>/^\d{4}-\d\d-\d\d$/.test(s) && s.slice(5)===monthDay && dateOf(s)));
    day=dateOf(raw) || (matches.size===1?[...matches][0]:matches.size?undefined:dateOf(raw,year));
    const routeText=caption.replace(raw,'').replace(/^[\s：:]+/,'');
    const [origin,dest,extra]=routeText.split(route);
    if(day && origin && dest && !extra && !/[或/]/.test(routeText) && !rejectLeg.test(routeText))
      return {day,origin,dest};
  }
  const pair=/\b([A-Z]{3})\b\s*(?:→|->|至|飞往|\bto\b|[-–—])\s*\b([A-Z]{3})\b/.exec(caption);
  const ports=caption.match(/\b[A-Z]{3}\b/g)?.filter(p=>!['CNY','RMB','USD','JPY','HKD','EUR'].includes(p));
  if(pair && ports?.length===2 && ports[0]===pair[1] && ports[1]===pair[2] && !/[或\/]/.test(caption.replace(dates[0]||'','')))
    return {day,origin:ports[0],dest:ports[1]};
  return {day};
}

function readLeg(headers:string[],row:string[],year?:string,shared?:ReturnType<typeof scheduleHeading>):FlightSegment|undefined {
  const get=(re:RegExp)=>row[headers.findIndex(h=>re.test(h))]||'';
  const stated=get(/^(?:日期|出发日[期]?|起飞日期|date|departure date|travel date)$/i);
  const day=stated?dateOf(stated,year||shared?.day?.slice(0,4)):shared?.day;
  const cell=get(/航班号|班次|flight (?:no|number)/i)||get(/航班|flight/i);
  const flights=cell.toUpperCase().match(code);
  if(!day || flights?.length!==1 || row.some(cell=>rejectLeg.test(cell.replace(/无经停|无中转|无需转机/g,''))))return;
  const number=flights[0].replace(/[ -]/g,'');
  const path=get(/^(?:路线|航线|航段|区间|出发地→目的地|route|sector)$/i).split(route);
  const origin=get(/^(?:出发地|出发机场|起飞机场|始发地|始发机场|始发|from|origin|departure airport)$/i) || path[0];
  const dest=get(/^(?:到达地|到达机场|抵达机场|目的地|目的机场|终点|to|destination|arrival airport)$/i) || path[1];
  const times=get(/^(?:时间|时刻|起降(?:时间|时刻)?|起飞.*到达|当地时间|times?|schedule)$/i).split(route);
  const dep=get(/^(?:起飞|出发|depart(?:ure|s)?|dep)(?:时间|时刻| time|[（(].*)?$/i) || times[0];
  const arr=get(/^(?:降落|到达|抵达|arriv(?:al|es?)|arr)(?:时间|时刻| time|[（(].*)?$/i) || times[1];
  const clocksOnly=[dep,arr].every(s=>s && /^(?:次日|翌日)?\s*\d{1,2}[:：]\d\d(?:\s*[（(]?[+＋]1[）)]?)?$/.test(s));
  const routeFromCaption=!origin && !dest && clocksOnly;
  const from=flightEndpoint([routeFromCaption?shared?.origin:origin,dep].filter(Boolean).join(' '),day);
  const to=flightEndpoint([routeFromCaption?shared?.dest:dest,arr].filter(Boolean).join(' '),day);
  if(!from||!to||from.id===to.id || path.length>2 || times.length>2)return;
  const named=get(/^(?:航司|航空公司|airline|carrier)$/i);
  const label=cell.replace(code,'').replace(/^[\s（(\/]+|[\s）)\/]+$/g,'');
  const airline=flightCarrier(named||(/航空|快运|airlines?|airways|express/i.test(label)?label:''),number);
  return {from:from.id,to:to.id,departure:from.at,arrival:to.at,airline,number};
}

// Packed outbound/return cells must independently identify a dated flight.
// An airport pair, price calendar or shortlist alone does not suffice.
function packedLeg(value:string,year?:string) {
  const date=/(?:\d{4}\s*[-/年]\s*)?\d{1,2}\s*[-/月]\s*\d{1,2}日?/.exec(value)?.[0];
  const rest=date?value.replace(date,''):'';
  const flight=rest.match(code);
  if(!date||flight?.length!==1)return;
  const path=rest.replace(flight[0],'').trim().split(route);
  if(path.length!==2 || path.some(p=>p.match(clock)?.length!==1))return;
  return readLeg(['date','flight','departure','arrival'],[date,flight[0],...path],year);
}

function rowQuote(cell:string,header:string,conditions:string) {
  const currency=header.match(/USD|AED|CNY|RMB|HKD|EUR|GBP|JPY|CAD|AUD|SGD|CHF|人民币|日元|港元|美元|元/i)?.[0];
  const label=currency && /^[\d,.]+$/.test(cell)?currency+' '+cell:cell;
  const amount=parseFlightQuote(label,header+' '+conditions);
  if(amount && !amount.title)return amount;
}

export function tableCandidates({headers,rows,caption}:Table,title:string,conditions:string,year?:string,dates?:readonly string[]) {
  const result:Candidate[]=[];
  const col=(re:RegExp)=>headers.findIndex(h=>re.test(h));
  const group=col(/^(?:方案|选项|组合|编号|option|plan|group|id)$/i);
  const fare=col(price), sum=col(total), direction=col(/^(?:方向|行程|类型|航段|leg|direction|bound)$/i);
  const go=col(/^(?:去程|去程航班|outbound(?: flight)?)$/i), ret=col(/^(?:返程|回程|返程航班|return(?: flight)?|inbound)$/i);
  const details=(r:string[])=>r.filter((_,i)=>/备注|说明|来源|链接|source|notes?|link/i.test(headers[i]));
  const heading=parseFlightQuote(title,conditions);
  const shared=scheduleHeading(caption||title,year,dates);
  const packed=col(/(?:航班|班次|flight).*(?:时间|时刻|起降|time)/i);
  const carrier=col(/^(?:航司|航空公司|airline|carrier)$/i);
  if(packed>=0 && carrier>=0 && shared.day && shared.origin && shared.dest){
    // Each numbered time range in the carrier's cell stands alone. Never
    // distribute a row-level price among flights or infer midnight rollover.
    const seen=new Set<string>();
    const slot=/^((?!\d{2})[A-Z0-9]{2}[ -]?\d{1,4}[A-Z]?)\s*[:：]?\s+(\d{1,2}[:：]\d\d)\s*(?:[-–—~～→]|至|->)\s*((?:次日|翌日)?\s*\d{1,2}[:：]\d\d(?:\s*[（(]?[+＋]1[）)]?)?)$/i;
    for(const row of rows){
      for(const item of row[packed].split(/[;；、，,]|\s+(?=[A-Z][A-Z0-9]\d{1,4}\s)/)){
        const match=slot.exec(item.trim());
        if(!match)continue;
        const out=readLeg(['航司','航班号','起飞','到达'],[row[carrier],match[1],match[2],match[3]],year,shared);
        if(!out || out.arrival<=out.departure)continue;
        const key=[out.number,out.departure,out.arrival].join('|');
        if(seen.has(key))continue;
        seen.add(key);
        const single=slot.test(row[packed].trim()) && fare>=0 && oneWay.test(headers[fare]) &&
          !round.test(headers[fare]) && ret<0 && sum<0;
        const amount=single?rowQuote(row[fare],headers[fare],conditions):undefined;
        result.push({out,amount,lines:details(row)});
      }
    }
    return result;
  }
  function pair(out:FlightSegment|undefined,back:FlightSegment|undefined,amount:Amount|undefined,name:string,lines:string[],legFares?:string[]){
    if(!out||!back||!amount||oneWay.test(title)||/[¥￥]\s*\d.*[¥￥]/.test(title)||
      out.from!==back.to || back.departure<out.arrival)return;
    result.push({out,back,amount:{...amount,title:name||amount.title||out.number+' · '+back.number},legFares,lines});
  }
  if(go>=0 && ret>=0){
    const index=sum>=0?sum:fare;
    if(index<0 || oneWay.test(headers[index]))return [];
    for(const r of rows)pair(packedLeg(r[go],year),packedLeg(r[ret],year),
      rowQuote(r[index],headers[index],conditions),r[group],details(r));
    return result;
  }

  const groups=new Map<string,string[][]>();
  for(const row of rows){
    const key=row[group]||'';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  for(const [name,entries] of groups){
    const legsLabel=entries.map(r=>r[direction]||'');
    const outbound=/^(去程|出发|outbound)$/i, returning=/^(返程|回程|return|inbound)$/i;
    if(group>=0 && !oneWay.test(title) && legsLabel.some(s=>returning.test(s)) &&
      !(entries.length===2 && legsLabel.some(s=>outbound.test(s))))continue;
    const grouped=entries.length===2 && !oneWay.test(title) && (sum>=0 || heading);
    const parsed=entries.map(row=>readLeg(headers,row,year,shared));
    if(grouped){
      const [out,back]=parsed;
      const totals=[...new Set(entries.map(row=>row[sum]).filter(Boolean))];
      const amount=sum>=0?(totals.length===1?rowQuote(totals[0],headers[sum],conditions):undefined):groups.size===1?heading:undefined;
      const fares=fare>=0 && fare!==sum && entries.every(row=>row[fare])?entries.map(row=>row[fare]):undefined;
      const reversed=returning.test(legsLabel[0]) && outbound.test(legsLabel[1]);
      pair(reversed?back:out,reversed?out:back,amount,name||heading?.title||title,entries.flatMap(details),reversed?fares?.reverse():fares);
      continue;
    }
    if(round.test(title)||sum>=0||ret>=0||go>=0 || (heading && entries.length!==1))continue;
    // Independently listed departures may serve different airports. A paired
    // itinerary must never be split up and priced as two individual flights.
    const valid=parsed.filter((item):item is FlightSegment=>!!item);
    if(!oneWay.test(title+' '+headers[fare]) && valid.some(s=>s.to===valid[0].from) &&
      (group>=0 || !legsLabel.every(label=>outbound.test(label)||returning.test(label))))continue;
    entries.forEach((row,i)=>{
      const out=parsed[i];
      const amount=fare>=0?rowQuote(row[fare],headers[fare],conditions):oneWay.test(title)&&groups.size===1?heading:undefined;
      if(!out||round.test(headers[fare])||(!oneWay.test(title) && heading && entries.length===1))return;
      // A flight can have a known schedule even if its fare is not published.
      // Preserve the original price text in the receipt for ambiguous units.
      result.push({out,amount:amount && {...amount,title:name||amount.title||out.number},lines:details(row)});
    });
  }
  return result;
}
