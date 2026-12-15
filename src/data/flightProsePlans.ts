import {flightCarrier} from './receiptFlightResults';
import {safeDiscussionUrl} from './discussion';
import {airportNames} from './flightAirports';
import {flightEndpoint,parseFlightQuote,type FlightReplyPresentation} from './flightReplyPresentation';
import type {FlightSegment} from '../integration/desktop';

// Prose has no reliable section boundaries. Accept only one itinerary with one
// stated fare. Never join alternatives, interpolate a price or assume today's year.
const fare=/(?:US\$|HK\$|USD|AED|CNY|RMB|HKD|EUR|GBP|JPY|CAD|AUD|SGD|CHF|人民币|¥|￥|€|£)\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?!\d|[,.]\d)|(?<![\d:：,.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:CNY|USD|EUR|RMB|GBP|JPY|HKD|AED|人民币)(?![\dA-Z])/gi;
const date=/(?<![\dA-Za-z])(?:(\d{4})\s*[-/年]\s*)?(\d{1,2})\s*[-/月]\s*(\d{1,2})(?!\d)(?:\s*日)?/g;
const clock=/(?<!\d)([01]?\d|2[0-3])[:：][0-5]\d(?!\d)/g;
const flight=/(?<![A-Za-z0-9])(?!\d{2})[A-Z0-9]{2}[ \t]*\d{1,4}[A-Z]?(?![A-Za-z0-9:：])/g;
const names=Object.values(airportNames).sort((a,b)=>b.length-a.length).join('|');
const airport=new RegExp('\\b[A-Z]{3}\\b|'+names,'g');
const namedCode=new RegExp('('+names+')(?:国际)?(?:机场)?\\s*[(（]([A-Z]{3})[）)]','g');
const overnight=/次日|翌日|隔日|next day|[+＋]\s*1(?!\d)/i;

function leg(text:string,day:string):FlightSegment|undefined {
  const numbers=text.match(flight),times=[...text.matchAll(clock)];
  if(numbers?.length!==1 || times.length!==2 || /[+＋]\s*(?!1\b)\d|(?:^|\d)\s*[ap]\.?m\b/i.test(text))return;
  const ports=text.replace(namedCode,(pair,name:string,code:string)=>airportNames[code]===name?code:pair).match(airport);
  if(ports?.length!==2 || !/→|->|至|飞往|抵达|到达|起飞|出发|[-–—]|\b(?:from|to|depart\w*|arriv\w*)\b/i.test(text))return;
  if(overnight.test(text.slice(0,times[0].index)))return;
  const from=flightEndpoint(ports[0]+' '+times[0][0],day);
  const to=flightEndpoint(ports[1]+' '+times[1][0]+(overnight.test(text)?' 次日':''),day);
  if(!from || !to || from.id===to.id || from.at>=to.at)return;
  const number=numbers[0].replace(/\s/g,'');
  return {from:from.id,to:to.id,departure:from.at,arrival:to.at,airline:flightCarrier(undefined,number),number};
}

export function flightProsePlans(body:string):FlightReplyPresentation|undefined {
  if(!body || body.length>16_000 || /\||\x60{3}|~~~|^\s*>/m.test(body))return;
  const sources:{label:string;url:string}[]=[];
  const prose=body.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g,(_,label:string,href:string)=>{
    const url=safeDiscussionUrl(href);
    if(url)sources.push({label,url});
    return ' ';
  }).replace(/[*_\x60]/g,'').replace(/^\s*(?:[-+•]|\d+[.)、])\s*/gm,'');
  if(/备选|可选|或|另有|中转|经停|转机|待核实|未确认|未查到|示例|例如|预算|差价|加价|便宜|贵了?|约为|估算|节省|优惠|起价|单段|单独|附加费|行李费|税费为|另加|补差|加收|另付|\b(?:or|via|alternativ\w*|example|estimated|starting|surcharge|fee|fees|savings?|cheaper|layover)\b/i.test(prose))return;
  const fares=prose.match(fare);
  if(fares?.length!==1 || /[¥￥€£$]\s*\d/.test(prose.replace(fare,'')))return;
  const quote=parseFlightQuote(fares[0],prose);
  if(!quote || /^\s*(?:起|[-~～–—]\s*\d|至\s*\d|to\s*\d)/i.test(prose.split(fares[0])[1]))return;
  const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const text=prose.replace(fare,' ').replace(/人民币|日元|\b(?:CNY|RMB|JPY)\b/gi,' ')
    .replace(/\b([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/gi,(raw,name:string,d:string,y:string)=>{
      const m=months.findIndex(s=>s===name.toLowerCase()||s.slice(0,3)===name.toLowerCase())+1;
      return m?y+'-'+m+'-'+d:raw;
    });
  const dates=[...text.matchAll(date)],flights=[...text.matchAll(flight)];
  const pair=dates.length===2;
  if((!pair && dates.length!==1) || flights.length!==dates.length || text.match(clock)?.length!==dates.length*2)return;
  if(pair && /(?:去程|返程|回程)(?:票价|价格|含税价)|(?:单程|一程)价|单人差价/.test(prose))return;
  const round=/往返|双程|round[ -]?trip/i.test(text);
  const single=/单程|one[ -]?way/i.test(text);
  const returning=/返程|回程|\b(?:inbound|return)\b/i.test(text);
  if(pair ? single || !(round || returning && /合计|总价|总计|\btotal\b/i.test(text)) : round || returning || !single)return;
  const starts=dates.map((d,i)=>Math.min(d.index!,flights[i].index!));
  const legs:FlightSegment[]=[];
  for(const [i,match] of dates.entries()){
    const year=match[1] || dates[0][1];
    if(!year)return;
    const day=[year,match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-');
    if(!Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)return;
    const item=leg(text.slice(starts[i],starts[i+1]).replace(match[0],' '),day);
    if(!item)return;
    legs.push(item);
  }
  const [out,back]=legs;
  if(back && (back.to!==out.from || back.departure<=out.arrival || back.from!==out.to && !returning))return;
  const title=back?'往返航班':'单程航班';
  const perPerson=/每人|\/人|per person/i.test(prose);
  const tax=/含税|including taxes/i.test(prose)&&!/不含税|未含税/.test(prose);
  const priceBasis=[back?'往返':'单程',perPerson?'每人':'',tax?'含税':''].filter(Boolean).join(' · ');
  return {comparisons:[],caveats:[],plans:[{title,notes:[],sources,result:{
    from:out.from,to:out.to,date:out.departure.slice(0,10),returnDate:back?.departure.slice(0,10),directOnly:false,
    offers:[{airline:out.airline,flightNumber:out.number,departure:out.departure,arrival:out.arrival,segments:[out],
      returnSegments:back?[back]:undefined,price:quote.price,currency:quote.currency,priceBasis,
      sourceUrl:sources.length===1?sources[0].url:undefined}]
  }}]};
}

// A dated, directional bullet can stand alone even when there is no fare.
// Parse each line independently so that a return never inherits the outbound.
export function flightBulletPlans(body:string,hints:readonly string[]=[]):FlightReplyPresentation|undefined {
  if(/^\s*(?:\x60{3}|~~~)/m.test(body))return;
  const plans:FlightReplyPresentation['plans']=[];
  for(const line of body.split(/\r?\n/)){
    const sources:{label:string;url:string}[]=[];
    const text=line.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g,(_m,label:string,href:string)=>{
      const url=safeDiscussionUrl(href);
      if(url)sources.push({url,label});
      return ' ';
    }).replace(/[*_\x60]/g,'').replace(/^\s*(?:[-+•]|\d+[.)、])?\s*/,'');
    if(!/^(?:去程|返程|回程|出发|outbound|inbound|return)\s*[:：]/i.test(text) ||
       /取消|中转|经停|转机|未确认|示例|例如|未查到|没有|待核实|备选|或|另有/.test(text))continue;
    const dates=[...text.matchAll(date)];
    if(dates.length!==1)continue;
    const [raw,year,month,d]=dates[0];
    const md=month.padStart(2,'0')+'-'+d.padStart(2,'0');
    const matches=new Set(hints.filter(h=>h.slice(5)===md));
    const day=year?year+'-'+md:matches.size===1?[...matches][0]:undefined;
    if(!day || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)continue;
    const clean=text.replace(raw,' ').replace(fare,' ');
    const carrier=/[:：]\s*([\p{L} ]{2,30}?(?:航空公司|航空|快运|Airways|Airlines))\s*(?=[A-Z0-9]{2}\s*\d)/iu.exec(clean)?.[1];
    const out=leg(carrier?clean.replace(carrier,' '):clean,day);
    if(!out)continue;
    if(carrier)out.airline=carrier.trim();
    const fares=text.match(fare);
    const amount=fares?.length===1 && /单程|one[ -]?way/i.test(text) && !/往返|总价|差价|加价|行李|约|起价|优惠|估算|\d\s*起/.test(text)
      ?parseFlightQuote(fares[0],text):undefined;
    plans.push({title:out.number,notes:[],sources,result:{from:out.from,to:out.to,date:day,directOnly:false,
      offers:[{airline:out.airline,flightNumber:out.number,segments:[out],departure:out.departure,arrival:out.arrival,
        stops:/直飞|nonstop/i.test(text) && !/非直飞|不是直飞/.test(text)?0:undefined,
        price:amount?.price,currency:amount?.currency,priceBasis:amount?'单程':undefined,
        sourceUrl:sources.length===1?sources[0].url:undefined}]}});
  }
  if(plans.length)return {plans,comparisons:[],caveats:[]};
}
