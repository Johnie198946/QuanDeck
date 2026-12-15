import {airportNames} from './flightAirports';
import type {FlightSegment} from '../integration/desktop';

export interface Table { headers:string[]; rows:string[][] }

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
  out:FlightSegment; back?:FlightSegment; amount:Amount; legFares?:string[]; lines:string[];
}

const oneWay=/单程|去程价|回程价|返程价|单段|one[- ]?way/i;
const round=/往返|来回|双程|round[- ]?trip/i;
const total=/总价|总计|合计|往返价|total|round[- ]?trip/i;
const price=/价格|票价|报价|单程价|fare|price|cost/i;
const code=/\b(?!\d{2})[A-Z0-9]{2}\s*\d{1,4}[A-Z]?\b/gi;
const rejectLeg=/中转|经停|转机|\bvia\b|layover/i;
const route=/\s*(?:→|->|至|飞往|\bto\b|[-–—])\s*/i;
const clock=/\b(?:[01]?\d|2[0-3])[:：][0-5]\d\b/g;

function readLeg(headers:string[],row:string[],year?:string):FlightSegment|undefined {
  const get=(re:RegExp)=>row[headers.findIndex(h=>re.test(h))]||'';
  const day=dateOf(get(/^(?:日期|出发日[期]?|起飞日期|date|departure date|travel date)$/i),year);
  const flights=get(/航班|班次|flight/i).toUpperCase().match(code);
  if(!day || flights?.length!==1 || row.some(cell=>rejectLeg.test(cell)))return;
  const number=flights[0].replace(/\s/g,'');
  const path=get(/^(?:路线|航线|航段|区间|出发地→目的地|route|sector)$/i).split(route);
  const origin=get(/^(?:出发地|出发机场|起飞机场|始发地|始发|from|origin|departure airport)$/i) || path[0];
  const dest=get(/^(?:到达地|到达机场|抵达机场|目的地|终点|to|destination|arrival airport)$/i) || path[1];
  const times=get(/^(?:时间|时刻|起降时间|起飞.*到达|times?)$/i).split(route);
  const dep=get(/^(?:起飞|出发|depart(?:ure|s)?|dep)(?:时间|时刻| time|[（(].*)?$/i) || times[0];
  const arr=get(/^(?:降落|到达|抵达|arriv(?:al|es?)|arr)(?:时间|时刻| time|[（(].*)?$/i) || times[1];
  const from=flightEndpoint([origin,dep].filter(Boolean).join(' '),day);
  const to=flightEndpoint([dest,arr].filter(Boolean).join(' '),day);
  if(!from||!to||from.id===to.id || path.length>2 || times.length>2)return;
  const airline=get(/^(?:航司|航空公司|airline|carrier)$/i)||number.slice(0,2);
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

export function tableCandidates({headers,rows}:Table,title:string,conditions:string,year?:string) {
  const result:Candidate[]=[];
  const col=(re:RegExp)=>headers.findIndex(h=>re.test(h));
  const group=col(/^(?:方案|选项|组合|编号|option|plan|group|id)$/i);
  const fare=col(price), sum=col(total), direction=col(/^(?:方向|行程|类型|航段|leg|direction|bound)$/i);
  const go=col(/^(?:去程|去程航班|outbound(?: flight)?)$/i), ret=col(/^(?:返程|回程|返程航班|return(?: flight)?|inbound)$/i);
  const details=(r:string[])=>r.filter((_,i)=>/备注|说明|来源|链接|source|notes?|link/i.test(headers[i]));
  const heading=parseFlightQuote(title,conditions);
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
    if(!oneWay.test(title) && legsLabel.some(s=>returning.test(s)) &&
      !(entries.length===2 && legsLabel.some(s=>outbound.test(s))))continue;
    const grouped=entries.length===2 && !oneWay.test(title) && (sum>=0 || heading);
    const parsed=entries.map(row=>readLeg(headers,row,year));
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
    // Independent fare rows must identify a single direction, never repurpose
    // the price of a round trip or create a return by combining two legs.
    if(entries.length>1 && !oneWay.test(title+' '+headers[fare]) &&
      (!parsed[0] || parsed.some(s=>s?.from!==parsed[0]?.from || s?.to!==parsed[0]?.to)))continue;
    entries.forEach((row,i)=>{
      const out=parsed[i];
      const amount=fare>=0?rowQuote(row[fare],headers[fare],conditions):oneWay.test(title)&&groups.size===1?heading:undefined;
      if(!out||!amount||round.test(headers[fare])||(!oneWay.test(title) && heading && entries.length===1))return;
      result.push({out,amount:{...amount,title:name||amount.title||out.number},lines:details(row)});
    });
  }
  return result;
}
