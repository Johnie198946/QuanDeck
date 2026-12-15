import {parseFlightQuote as quote, tableCandidates,type Table} from './flightReplyTable';
export {flightEndpoint,parseFlightQuote} from './flightReplyTable';
import {safeDiscussionUrl} from './discussion';
import {airportNames} from './flightAirports';
import type {FlightSegment} from '../integration/desktop';
import type {ReceiptFlightResults} from './receiptFlightResults';

export interface FlightComparison {
  outbound:string;
  returning:string;
  fare:string;
  note:string;
}

export interface FlightReplyPlan {
  title:string;
  comparisonIndex?:number;
  result:ReceiptFlightResults;
  sources:{label:string;url:string}[];
  notes:string[];
  legFares?:string[];
}

export interface FlightReplyPresentation {
  summary?:string;
  conditions?:string;
  comparisons:FlightComparison[];
  plans:FlightReplyPlan[];
  recommendation?:string;
  caveats:string[];
}

interface Section { title:string; lines:string[]; tables:Table[] }
type TimetableRoute={from:string;to:string;date:string};

const plain=(value:string)=>value.replace(/[*_\x60]/g,'').replace(/<br\s*\/?>/gi,' ').trim();
const cells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(cell=>plain(cell).replace(/\\\|/g,'|'));

// Reuse the per-carrier table reader for a run of numbered departures in
// prose. The date, named cities, linked airport pair and this reply's search
// must agree. A subsequent suggestion about ground transport is not a route.
function inlineTimetable(line:string,routes:readonly TimetableRoute[]):Table|undefined {
  const links=[...line.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)];
  if(links.length!==1)return;
  const source=safeDiscussionUrl(links[0][2]);
  if(!source)return;
  const linked=[...new URL(source).pathname.toUpperCase().matchAll(/(?:^|\/)([A-Z]{3})[-_]([A-Z]{3})(?=\/|\.|$)/g)];
  if(linked.length!==1)return;
  const [,from,to]=linked[0];
  const text=plain(line.replace(links[0][0],'')).replace(/^(?:[-+•]|\d+[.、)])\s*/,'').replace(/\s+/g,' ');
  const departure=/^(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*日?\s*(?:从|由)?\s*/.exec(text);
  if(!departure)return;
  const [,year,month,day]=departure;
  const route=/^([\p{L}]{2,20}?)\s*(?:返回|飞往|回到|回|到|至|→|->)\s*([\p{L}]{2,20})\s*[,，：:]\s*/u.exec(text.slice(departure[0].length));
  if(!route||from===to)return;
  const endpoint=(city:string,code:string)=>{
    const name=city.replace(/(?:国际)?机场$/,'');
    return name===code || (name.length>=2 && airportNames[code]?.startsWith(name));
  };
  if(!endpoint(route[1],from)||!endpoint(route[2],to))return;
  const schedule=/^([\p{L} ]{2,30}?)(?:的)?(?:航班)?(?:时刻表?|班次)[^:：。；]{0,20}[:：]\s*([^。\n]+)/u.exec(text.slice(departure[0].length+route[0].length));
  if(!schedule || /中转|经停|转机|示例|例如|取消|未确认|未核实|未查到|没有/.test(schedule[0]))return;
  const [,carrier,slots]=schedule;
  const md=month.padStart(2,'0')+'-'+day.padStart(2,'0');
  const dates=new Set(routes.filter(r=>r.from===from && r.to===to && r.date.slice(5)===md &&
    (!year || r.date.slice(0,4)===year)).map(r=>r.date));
  if(dates.size!==1)return;
  return {caption:[...dates][0]+' '+from+' → '+to,headers:['航司','航班号与起降时间','来源'],
    rows:[[carrier.trim(),slots,links[0][0]]]};
}

// Keep the source links, price and rows in the same section. A comparison,
// a code sample or an alternative in a bullet is never a flight segment.
function sections(body:string,routes?:readonly TimetableRoute[]) {
  const lines=body.split(/\r?\n/);
  let current:Section={title:'',lines:[],tables:[]};
  const parts=[current];
  let fence='';
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    const marker=/^(\x60{3,}|~{3,})/.exec(line)?.[1];
    if(marker){
      if(!fence)fence=marker;
      else if(marker.startsWith(fence))fence='';
      continue;
    }
    if(!line || fence || line.startsWith('>'))continue;
    if(routes?.length && /时刻|班次/.test(line) && !line.includes('|')){
      const schedule=inlineTimetable(line,routes);
      if(schedule?.caption){parts.push({title:schedule.caption,lines:[],tables:[schedule]});continue;}
    }
    const heading=/^#{1,6}\s+(.+)$/.exec(line) ?? /^\*\*((?:方案|选项|Option)\s*[A-Z\d].*?)\*\*$/i.exec(line)
      ?? /^\*\*(\d[^|]{0,60}(?:→|->|至|飞往)[^|]{1,60})\*\*$/.exec(line);
    if(heading){
      current={title:plain(heading[1]),lines:[],tables:[]};
      parts.push(current);
    } else if(line.includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[i+1]||'')){
      const headers=cells(line), separator=cells(lines[i+1]);
      if(separator.length!==headers.length || !separator.every(cell=>/^:?-{2,}:?$/.test(cell)))continue;
      const rows:string[][]=[];
      const caption=plain(lines[i-1]?.trim()||lines[i-2]||'').replace(/^#+\s*/,'');
      i++;
      while(lines[i+1]?.includes('|') && !lines[i+1].trimStart().startsWith('#'))rows.push(cells(lines[++i]));
      current.tables.push({headers,rows:rows.filter(row=>row.length===headers.length),caption});
    } else current.lines.push(line);
  }
  return parts;
}

function comparisons({headers,rows}:Table):FlightComparison[] {
  const out=headers.findIndex(x=>/^(去程|出发航线|outbound)/i.test(x));
  const back=headers.findIndex(x=>/^(回程|返程|return)/i.test(x));
  const total=headers.findIndex(x=>/合计|总价|总计|total/i.test(x));
  const note=headers.findIndex(x=>/备注|说明|特点|notes?/i.test(x));
  if([out,back,total].some(i=>i<0))return [];
  return rows.flatMap(row=>row[out] && row[back] && row[total]
    ? [{outbound:row[out],returning:row[back],fare:row[total],note:row[note]||''}] : []);
}

const bullet=/^[-*+•]\s+/;
function planNotes(lines:string[]) {
  const sources:FlightReplyPlan['sources']=[];
  const notes=lines.map(line=>{
    const content=line.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g,(_,label:string,raw:string)=>{
      const url=safeDiscussionUrl(raw);
      if(url && !sources.some(s=>s.url===url))sources.push({label:plain(label),url});
      return url?'':label;
    });
    return plain(content.replace(bullet,'')).replace(/^[·、，\s]+|[·、，\s]+$/g,'');
  }).filter(Boolean);
  return {notes,sources};
}

function matchesRoute(route:string,leg:FlightSegment) {
  const pair=route.split(/\s*(?:→|->|至|飞往)\s*/);
  return pair.length===2 && [leg.from,leg.to].every((code,i)=>pair[i]===code||
    (pair[i].length>=2 && airportNames[code]?.startsWith(pair[i])));
}

// Only explicit, unambiguous code/name pairs from this reply are reusable.
// Flight numbers, routes, dates and prices always remain specific to each plan.
function applyCarrierNames(plans:FlightReplyPlan[]) {
  const carriers=new Map<string,Set<string>>();
  for(const plan of plans){
    const carrier=/^([\u4e00-\u9fff]{2,10}航空(?:公司)?)[，,。、]/.exec(plan.notes[0]||'')?.[1];
    const offer=plan.result.offers[0];
    if(!carrier || offer.airline!==offer.returnSegments?.[0].airline)continue;
    const names=carriers.get(offer.airline) || new Set<string>();
    carriers.set(offer.airline,names.add(carrier));
  }
  function resolve(code:string) {
    const names=carriers.get(code);
    return names?.size===1?[...names][0]:code;
  }
  for(const plan of plans){
    const offer=plan.result.offers[0];
    offer.airline=resolve(offer.airline);
    for(const leg of [...(offer.segments||[]),...(offer.returnSegments||[])])leg.airline=resolve(leg.airline);
  }
}

function closingNotes(parts:Section[]) {
  const suggestions:string[]=[], caveats:string[]=[];
  for(const section of parts){
    let notice=/注意|提示|提醒|须知/.test(section.title);
    if(!notice && !/建议|我的选择|推荐理由/.test(section.title))continue;
    for(const line of section.lines){
      if(/^(?:需要)?注意(?:事项)?[：:]?$/.test(plain(line))){notice=true;continue;}
      if(notice && !bullet.test(line) && /^\*\*/.test(line))notice=false;
      (notice?caveats:suggestions).push(plain(line.replace(bullet,'')));
    }
  }
  return {caveats,recommendation:suggestions.join('\n')||undefined};
}

// A read-only projection of a response. The original receipt remains authoritative.
// Never pair rows from different tables or compute a new fare from one-way prices.
export function flightReplyPresentation(body:string,dates?:readonly string[],routes?:readonly TimetableRoute[]):FlightReplyPresentation|undefined {
  if((!body.includes('|') && !routes?.length) || !/航班|机票|航空|航司|时刻表|flights?|airlines?/i.test(body))return;
  const parts=sections(body,routes);
  const tables=parts.flatMap(s=>s.tables);
  const compare=tables.flatMap(comparisons);
  const intro=parts[0].lines.map(plain);
  const isCondition=(s:string)=>/\d\s*(?:位|名)?\s*成人|经济舱|商务舱|头等舱|\d{4}\s*(?:年|[-/]\d)|人民币|日元|CNY|JPY|RMB/i.test(s);
  const conditions=intro.filter(isCondition).join('\n');
  // Keep a prose timetable's bullets and source links in the expandable original.
  const summary=intro.find(line=>line && !isCondition(line) && line.length<=160 &&
    !/^(?:[-+•]|\d+[.、)])\s*|https?:\/\//i.test(line));
  const years=[...new Set(conditions.match(/\d{4}(?=\s*(?:年|[-/]\d))/g))];
  const year=years.length===1?years[0]:undefined;
  const adults=Number(/(?:^|\D)([1-9])\s*(?:位|名)?\s*成人/.exec(conditions)?.[1])||undefined;
  const cabin=/高端经济舱/.test(conditions)?2:/经济舱/.test(conditions)?1:/商务舱/.test(conditions)?3:/头等舱/.test(conditions)?4:undefined;
  const perPerson=tables.some(t=>t.headers.some(h=>/(?:合计|总价|总计)\s*\/人/.test(h)));
  const {caveats,recommendation}=closingNotes(parts);
  const plans:FlightReplyPlan[]=[];
  for(const {title,lines,tables} of parts){
    for(const table of tables) {
      const candidates=tableCandidates(table,tables.length===1?title:'',conditions,year,dates);
      const schedule=table.headers.some(h=>/(?:航班|班次|flight).*(?:时间|时刻|起降|time)/i.test(h));
      const sharedNotes=schedule && tables.length===1?lines.filter(s=>/时刻表|班次|航班时间|timetable|schedule/i.test(s)):[];
      for(const {out,back,legFares,amount,lines:rowLines} of candidates){
        const {notes,sources}=planNotes(schedule?[...sharedNotes,...rowLines]:candidates.length===1 && tables.length===1 && title?[...lines,...rowLines]:rowLines);
        const match=!back||!amount?[]:compare.filter(row=>{
          const fare=quote(row.fare,conditions);
          return fare?.price===amount.price && fare.currency===amount.currency &&
            matchesRoute(row.outbound,out) && matchesRoute(row.returning,back);
        });
        const info=[title,notes[0],match.length===1?match[0].note:''].join(' ');
        const direct=(/(?:往返|全程|双程|均为)直飞/.test(info)||schedule && /直飞班次|直飞航班/.test(info))&&!/(?:非|不|没有|未确认)(?:往返|全程|双程|均为)?直飞|中转|转机|经停/.test(info);
        const split=back && out.to!==back.from && caveats.some(s=>/异地进出.*两张单程/.test(s));
        const basis=((perPerson&&match.length>0)||/每人|\/人/.test(title)?'每人':'')+
          (/含税/.test(conditions)&&!/不含税|未含税/.test(conditions)?'含税':'');
        const priceBasis=[basis,!back?'单程':split?'两张单程':'往返'].filter(Boolean).join(' · ');
        const sourceUrl=!split && sources.length===1?sources[0].url:undefined;
        plans.push({title:amount?.title||out.number,comparisonIndex:match.length===1?compare.indexOf(match[0]):undefined,notes,sources,legFares,result:{
          from:out.from,to:out.to,date:out.departure.slice(0,10),returnDate:back?.departure.slice(0,10),adults,cabin,directOnly:false,
          offers:[{airline:out.airline,flightNumber:out.number,departure:out.departure,arrival:out.arrival,
            segments:[out],returnSegments:back?[back]:undefined,stops:direct?0:undefined,sourceUrl,priceBasis:amount?priceBasis:undefined,price:amount?.price,currency:amount?.currency}]
        }});
      }
    }
  }
  if(!plans.length&&!compare.length)return;
  applyCarrierNames(plans);
  return {summary:summary||undefined,conditions:conditions||undefined,plans,comparisons:compare,caveats,recommendation};
}
