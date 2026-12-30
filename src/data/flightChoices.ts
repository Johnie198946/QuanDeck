import type {AgentFlightCard,ReceiptFlightOption,ReceiptFlightResults} from './receiptFlightResults';
import {airportGroups,flightCity} from './flightAirports';
import {checkInHour} from '../../desktop/app/travel-timing.mjs';
import {intentText} from './requestRouting';
import {safeDiscussionUrl} from './discussion';

export type FlightPreference='price'|'early'|'late'|'return-early'|'return-late';
type Card=AgentFlightCard|ReceiptFlightResults;
type Row=ReceiptFlightOption;
export interface FlightChoice {pick:Row;title:string;reason:string;lowest?:ReadonlySet<Row>}
const time=(value?:string)=>value?.match(/(?:^|T| )((?:[01]\d|2[0-3]):[0-5]\d)$/)?.[1];
const minutes=(clock:string)=>60*Number(clock.slice(0,2))+Number(clock.slice(3));
const length=(n:number)=>[n>=60?Math.floor(n/60)+' 小时':'',n%60?n%60+' 分钟':''].filter(Boolean).join(' ');
const clockOf=(r:Row,back=false)=>time(back?r.returnSegments?.[0]?.departure:r.departure);
const amount=(price:number,currency:string)=>currency+' '+price.toLocaleString('zh-CN',{maximumFractionDigits:2});
const totalTime=(r:Row)=>r.durationMinutes&&(!r.returnSegments?.length||r.returnDurationMinutes)?
  r.durationMinutes+(r.returnDurationMinutes||0):undefined;
const key=(o:Row)=>[o.departure,o.arrival,o.flightNumber||o.airline,
  ...o.returnSegments?.map(s=>s.number+s.departure+s.arrival)??[]].join('|');

export function wantsFlightChoice(question:string){
  const asked=intentText(question);
  if(/(?:不|没|无须|无需|别|禁止)[^，,。!?！？\n]{0,8}(?:推荐|代选|选一|挑一|帮我选|替我选)|只(?:查|列|看)|\b(?:no|do not|don't) recommend/iu.test(asked))return false;
  return /推荐|(?:帮我|替我|给我|你来|你会|应该)(?:挑|选)|哪(?:个|班|一班|趟).{0,9}(?:好|合适|划算)|怎么选|选哪|建议(?:哪|选|买)|\brecommend\b/iu.test(asked);
}

// The last segment, in its own local calendar, determines how much evening
// remains. These are sort bands, never a promised door-to-door arrival.
function returnRisk(r:Row){
  const back=r.returnSegments;
  const arrival=back?.at(-1)?.arrival;
  const at=time(arrival);
  if(!back?.length||!at||!arrival)return 0;
  if(arrival.length>5&&back[0].departure.length>5&&arrival.slice(0,10)>back[0].departure.slice(0,10))return 3;
  const n=minutes(at);
  return n<300||n>=21*60?2:n>=19*60?1:0;
}
// A feasible start takes priority over optimizing the return. With no
// exact commute, prefer room for the airport journey and check-in, without
// filtering out tight flights or options just after midnight.
function workRisk(r:Row){
  const leave=clockOf(r);
  if(!leave)return 1;
  const start=minutes(leave);
  return start<5*60||start>=20*60?0:start>=18*60?1:2;
}
function outboundRisk(r:Row,card:Card){
  const at=time(r.arrival),leave=clockOf(r);
  if(!at||!leave)return 0;
  const end=minutes(at);
  if(end<5*60||end>=22*60)return 2;
  const country=airportGroups.find(g=>g.airports.some(([code])=>code===card.to))?.region;
  return !!country&&end>=(checkInHour(country)+5)*60?1:0;
}
const timingOrder=(a:Row,b:Row,card:Card,afterWork:boolean)=>
  (afterWork?workRisk(a)-workRisk(b):0)||returnRisk(a)-returnRisk(b)||outboundRisk(a,card)-outboundRisk(b,card);

// A ticket price is comparable only inside a single search with the same
// passenger, currency, cabin and journey basis. Missing prices stay missing.
export function fareScope(row:Row,card:Card){
  const basis=row.priceBasis?.trim();
  if(row.startingPrice||row.referenceFare||!row.currency||!(row.price&&Number.isFinite(row.price)&&row.price>0)||!basis||
    /补差|差价|估算|估计|预估|起价|起售|参考区间|estimate|starting|from\s/i.test(basis)||
    (!!card.returnDate!==!!row.returnSegments?.length)||
    (!!card.returnDate!==/往返|来回|round[ -]?trip|return fare/i.test(basis)))return;
  const quantity=basis.match(/(\d+)\s*(?:位|人|名|名成人|adults?)/i);
  if(quantity&&Number(quantity[1])!==card.adults)return;
  if(!/每人|单人|总价|合计|total|per (?:adult|person)/i.test(basis))return;
  return [row.currency,card.adults,card.cabin,basis.replace(/\s/g,'')].join('|');
}

// Keep the first real fare visible while its return is checked. Once
// confirmed pairs arrive, append those in provider order. All departures
// still contribute to search progress and remain available in the result.
export function previewFlights<T extends Card>(cards:readonly T[]):readonly T[]{
  if(!cards.some(c=>c.offers.some(o=>o.startingPrice)))return cards;
  const confirmed=cards.flatMap(card=>{
    const offers=card.offers.filter(o=>fareScope(o,card));
    return offers.length?[{...card,offers}]:[];
  });
  if(confirmed.length)return confirmed;
  for(const card of cards){
    const first=card.offers.find(o=>o.startingPrice);
    if(first)return [{...card,offers:[first]}];
  }
  return cards;
}

// Keep confirmed fares above schedule-only rows on the first screen. With
// equal totals show different departures before repeating one for its returns.
export function displayFlights(card:Card,pick?:Row,preference?:FlightPreference,afterWork=false){
  const first=pick&&card.offers.includes(pick)?[pick]:[];
  const seen=new Set<string>(),pending:Row[]=[];
  const fares=[...first,...card.offers.filter(r=>r!==pick)].flatMap(row=>{
    const scope=fareScope(row,card);
    if(!scope){pending.push(row);return []}
    const id=[scope,row.price,row.flightNumber||row.airline,row.departure,row.arrival].join('|');
    const repeat=seen.has(id);
    seen.add(id);
    return [{row,scope,repeat}];
  });
  const comparable=new Set(fares.map(f=>f.scope)).size===1;
  const order=(a:Row,b:Row)=>preference?0:timingOrder(a,b,card,afterWork);
  fares.sort((a,b)=>order(a.row,b.row)||(comparable?a.row.price!-b.row.price!||Number(a.repeat)-Number(b.repeat):0));
  return [...first,...fares.map(f=>f.row).filter(r=>r!==pick),...pending.filter(r=>r!==pick).sort((a,b)=>
    Number(!!b.referenceFare||!!b.startingPrice)-Number(!!a.referenceFare||!!a.startingPrice)||order(a,b))];
}

export function flightChoice(cards:readonly Card[],preference?:FlightPreference,afterWork=false):FlightChoice|undefined {
  const groups=new Set<string>();
  const seen=new Set<string>();
  const rows=cards.flatMap(card=>{
    if(!card.date||!card.from||!card.to)return [];
    groups.add([flightCity(card.from),flightCity(card.to),card.date,card.returnDate,card.adults,card.cabin].join('|'));
    return card.offers.flatMap(row=>{
      const back=row.returnSegments?.[0];
      if(!safeDiscussionUrl(row.sourceUrl||card.sourceUrl||'')||!clockOf(row)||!time(row.arrival)||
         row.stops==null&&!row.segments?.length||row.departure!.length>5&&!row.departure!.startsWith(card.date!)||
         back&&(!card.returnDate||!clockOf(row,true)||!back.departure.startsWith(card.returnDate)))return [];
      const id=card.from+'|'+card.to+'|'+key(row);
      if(seen.has(id))return [];
      seen.add(id);
      return [{row,scope:fareScope(row,card),complete:!card.returnDate||!!back}];
    });
  });
  if(groups.size!==1||rows.length<2)return;
  const whole=rows.filter(r=>r.complete);
  if(whole.length<2&&rows.some(r=>r.row.startingPrice||r.row.referenceFare))return;
  if(!preference&&whole.length===1&&whole[0].scope&&whole[0].row.returnSegments?.length){
    const pick=whole[0].row;
    const back=pick.returnSegments!;
    const title=[pick.flightNumber||pick.airline,back.map(s=>s.number||s.airline).join(' / ')].join(' + ');
    const nonstop=pick.stops===0&&back.length===1;
    return {pick,title,reason:(nonstop?'往返直飞，':'')+'已核实去返程和总价，其他班次暂时只有去程时刻。'};
  }
  const scheduleOnly=whole.length<2;
  if(scheduleOnly&&preference?.startsWith('return-'))return;
  const outboundOnly=scheduleOnly&&cards.some(c=>c.returnDate);
  const candidates=scheduleOnly?rows:whole;
  const priced=candidates.filter(r=>r.scope);
  const comparable=priced.length>=2&&new Set(priced.map(r=>r.scope)).size===1;
  if(preference==='price'&&!comparable)return;
  const byTime=!!preference&&preference!=='price';
  const priceFirst=comparable&&!byTime;
  const options=(priceFirst?priced:candidates).map(r=>r.row);
  const lowest=comparable?Math.min(...priced.map(r=>r.row.price!)):undefined;
  const hasHigher=lowest!=null&&priced.some(r=>r.row.price!>lowest);
  const returning=preference?.startsWith('return-');
  const late=preference?.endsWith('late');
  const departure=(r:Row)=>minutes(clockOf(r,returning)!);
  const stops=(r:Row)=>(r.stops??r.segments!.length-1)+(outboundOnly?0:Math.max(0,(r.returnSegments?.length||1)-1));
  const travel=(r:Row)=>(outboundOnly?r.durationMinutes:totalTime(r))??Infinity;
  const returnTime=(r:Row)=>outboundOnly?undefined:clockOf(r,true);
  const offHours=(r:Row)=>{
    const departures=[clockOf(r),returnTime(r)].filter((t):t is string=>!!t);
    const arrivals=[time(r.arrival),!outboundOnly?time(r.returnSegments?.at(-1)?.arrival):undefined].filter((t):t is string=>!!t);
    return departures.filter(t=>minutes(t)<360||minutes(t)>=1320).length+
      arrivals.filter(t=>minutes(t)<300||minutes(t)>=1380).length;
  };
  const ranked=options.slice().sort((a,b)=>
    (!preference?timingOrder(a,b,cards[0],afterWork):0)||
    (byTime?(departure(a)-departure(b))*(late?-1:1):0)||
    (priceFirst?a.price!-b.price!:0)||stops(a)-stops(b)||offHours(a)-offHours(b)||
    travel(a)-travel(b)||(returnTime(b)||'').localeCompare(returnTime(a)||'')||clockOf(a)!.localeCompare(clockOf(b)!));
  const [pick,second]=ranked;
  const tied=priceFirst&&pick.price===second.price;
  const at=clockOf(pick,returning);
  const ret=returnTime(pick);
  const saving=priceFirst&&second.price!-pick.price!;
  const names=[pick.flightNumber||pick.airline,ret&&(pick.returnSegments?.map(s=>s.number).filter(Boolean).join(' / ')||'返程 '+ret)].filter(Boolean);
  const title=names.join(' + ');
  const reasons:string[]=[];
  if(byTime&&ranked.some(r=>departure(pick)!==departure(r))){
    reasons.push((returning?'返程':'去程')+' '+at+' 起飞，在这些方案中最'+(late?'晚':'早'));
  }else if(!preference&&afterWork&&workRisk(pick)<workRisk(second)){
    reasons.push('去程 '+clockOf(pick)+' 起飞，更方便下班后出发，仍需计入到机场和办理值机的时间');
  }else if(!preference&&ret&&returnRisk(pick)<returnRisk(second)){
    reasons.push('返程 '+time(pick.returnSegments!.at(-1)!.arrival)+' 落地，给出关和回家留出更多时间');
  }else if(!preference&&outboundRisk(pick,cards[0])<outboundRisk(second,cards[0])){
    reasons.push('去程 '+time(pick.arrival)+' 落地，减少深夜起降和接驳压力');
  }else if(saving&&saving>0){
    reasons.push('比下一档少 '+amount(saving,pick.currency!));
  }else if(stops(pick)<stops(second)){
    reasons.push('少中转 '+(stops(second)-stops(pick))+' 次');
  }else if(offHours(pick)<offHours(second)){
    reasons.push(offHours(pick)?'清晨或深夜起降的次数更少':'避开清晨或深夜起降');
  }else if(Number.isFinite(travel(second))&&travel(pick)<travel(second)){
    reasons.push('行程用时少 '+length(travel(second)-travel(pick)));
  }else if(ret&&clockOf(second,true)&&pick.departure===second.departure&&ret>clockOf(second,true)!){
    reasons.push('返程 '+ret+' 起飞，可以多留 '+length(minutes(ret)-minutes(clockOf(second,true)!)));
  }else if(clockOf(pick)!<clockOf(second)!){
    reasons.push('去程 '+clockOf(pick)+' 起飞，比另一班早 '+length(minutes(clockOf(second)!)-minutes(clockOf(pick)!)));
  }else if(tied&&hasHigher){
    reasons.push('在已核实的报价中并列最低');
  }else return;
  if(stops(pick)===0)reasons.unshift(ret?'往返直飞':'直飞');
  if(tied&&!(hasHigher&&reasons.at(-1)?.includes('最低')))reasons.unshift('同价');
  if(!priceFirst&&!byTime)reasons.unshift(outboundOnly?'只按时刻选去程':'按时刻选');
  if(comparable&&pick.price&&pick.price>lowest!&&priced.some(p=>p.row===pick)){
    reasons.push('比最低报价多 '+amount(pick.price-lowest!,pick.currency!));
  }
  return {pick,title,reason:reasons.join('，')+'。',
    lowest:hasHigher?new Set(priced.filter(r=>r.row.price===lowest).map(r=>r.row)):undefined};
}
