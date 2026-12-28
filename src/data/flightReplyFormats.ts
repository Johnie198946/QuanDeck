import {readAgentFlightCard,isFlightQuery,receiptFlightResults,type AgentFlightCard,type FlightPriceReference,type ReceiptFlightOption,type ReceiptFlightResults} from './receiptFlightResults';
import {readAgentTravelReply} from './agentTravelCards';
import {flightReplyPresentation,type FlightReplyPlan} from './flightReplyPresentation';
import {flightProsePlans,flightBulletPlans} from './flightProsePlans';

// The runtime owns the terminal quandeck-travel envelope. For a plain JSON reply
// or a JSON fence in the prose, validate a display copy and preserve the original.
export function embeddedFlightCards(body:string,request:string):AgentFlightCard[] {
  if(!isFlightQuery(request) || body.length>120000 || !body.includes('"offers"'))return [];
  const blocks=Array.from(body.matchAll(/^[ \t]*\x60{3}(?:json|quandeck-travel)?[ \t]*\r?\n([\s\S]*?)^[ \t]*\x60{3}[ \t]*\r?$/gmi),m=>m[1]);
  if(!blocks.length)blocks.push(body);
  const cards:AgentFlightCard[]=[];
  for(const text of blocks){
    try {
      const obj:unknown=JSON.parse(text);
      if(!obj || typeof obj!=='object')continue;
      if('version' in obj && obj.version!==1)continue;
      const rows='cards' in obj ? obj.cards : Array.isArray(obj)?obj:[obj];
      if(!Array.isArray(rows))continue;
      for(const row of rows){
        if(!row || typeof row!=='object' || !Array.isArray(row.offers))continue;
        const card=readAgentFlightCard({kind:'flights',...row});
        if(card?.offers.some(o=>o.segments?.length || o.returnSegments?.length))cards.push(card);
      }
    }catch{ /* A partial or malformed result is still readable in the original message. */ }
  }
  return cards;
}

// Only used for an admitted flight search. Prefer the normal envelope and
// accept the same JSON or table a task reply can show, never double-count it.
export function readAgentFlightReply(answer:string,tripOnly=false) {
  const {reply,travelCards}=readAgentTravelReply(answer);
  const flights=travelCards?.filter(card=>card.kind==='flights')??[];
  if(!flights.length&&!travelCards)flights.push(...embeddedFlightCards(reply,'查询航班'));
  if(!flights.length){
    const table=receiptFlightResults({body:reply,request:'查询航班'});
    if(table)flights.push({...table,kind:'flights'});
  }
  // An explicit MCP query keeps the same price policy if an Agent omits the source tag.
  if(tripOnly)return {reply,flights:flights.flatMap(card=>readAgentFlightCard({...card,source:'trip-mcp'})??[])};
  return {reply,flights};
}

export function textFlightPlans(body:string,dates?:readonly string[],routes?:readonly {from:string;to:string;date:string}[]) {
  if(body.length>120000)return;
  const table=flightReplyPresentation(body,dates,routes);
  const prose=table?.plans.length?table:flightProsePlans(body);
  if(prose?.plans.some(p=>p.result.offers[0].returnSegments))return prose;
  const bullets=flightBulletPlans(body,dates);
  return prose && bullets?{...prose,plans:combineReplyPlans(prose.plans,bullets.plans)}:prose??bullets;
}

export function completeFlightOffer(result:Pick<ReceiptFlightResults,'returnDate'>,row:ReceiptFlightOption) {
  if(!row.segments?.length)return false;
  if(!row.returnSegments?.length && (result.returnDate || /往返|round[ -]?trip/i.test(row.priceBasis||'')))return false;
  if(row.returnSegments?.length && row.returnSegments[0].departure<row.segments.at(-1)!.arrival)return false;
  return [...row.segments,...(row.returnSegments||[])].every(s=>
    /^(?!\d{2})[A-Z0-9]{2,3}[\s-]?\d{1,4}[A-Z]?$/i.test(s.number.trim()) && s.departure && s.arrival);
}

export function needsFlightFormat(request:string,body:string,cards?:readonly {kind:string}[]) {
  if(!body.trim() || !isFlightQuery(request))return false;
  const flights=cards?.filter(c=>c.kind==='flights') || [];
  const source=flights.length?flights:embeddedFlightCards(body,request);
  if(source.some(item=>{
    const card=readAgentFlightCard(item);
    return card && timetableGroups({...card,directOnly:!!card.directOnly}).some(g=>g.offers.some(o=>completeFlightOffer(g,o)));
  }))return false;
  return !textFlightPlans(body)?.plans.length;
}


// Some agents group individual departures under one round-trip query. Use each
// leg's own endpoints and date, never the query's outbound date for an inbound.
// Keep paired offers intact. Never turn a package price into a single-leg fare.
export function timetableGroups(result:ReceiptFlightResults):ReceiptFlightResults[]{
  const groups=new Map<string,ReceiptFlightResults>();
  const remaining:ReceiptFlightOption[]=[];
  const references:FlightPriceReference[]=[...result.references??[]];
  for(const offer of result.offers){
    const inbound=!offer.segments && !!offer.returnSegments;
    const legs=inbound?offer.returnSegments:offer.segments;
    if(!legs?.length || (!inbound && (!result.returnDate || offer.returnSegments))){
      remaining.push(offer);
      continue;
    }
    const first=legs[0],last=legs.at(-1)!;
    const date=inbound || (first.departure.slice(0,10)===result.returnDate && last.to===result.from)
      ?result.returnDate:result.date;
    const key=JSON.stringify([first.from,last.to,date,inbound]);
    const group=groups.get(key)??{...result,from:first.from,to:last.to,date:date||first.departure.slice(0,10),
      returnDate:undefined,references:undefined,offers:[] as ReceiptFlightOption[]};
    const single=/单程|one[ -]?way|去程价|返程价/i.test(offer.priceBasis||'') && !/往返|round[ -]?trip/i.test(offer.priceBasis||'');
    const row={...offer,segments:legs,returnSegments:undefined,returnDurationMinutes:undefined,
      airline:first.airline,flightNumber:first.number,departure:first.departure,arrival:last.arrival,
      durationMinutes:inbound?offer.returnDurationMinutes??offer.durationMinutes:offer.durationMinutes,stops:legs.length-1};
    if(!single){
      if(offer.price!==undefined && offer.currency){
        references.push({route:[result.from,result.to].filter(Boolean).join(' → ') || first.from+' → '+last.to,
          fare:[offer.currency,offer.price,offer.priceBasis].filter(Boolean).join(' '),
          airline:offer.airline,detail:'缺少完整报价航段，未分摊到单班。',
          sourceUrl:offer.sourceUrl||result.sourceUrl});
      }
      row.price=undefined;row.currency=undefined;row.priceBasis=undefined;row.otherQuotes=undefined;row.additionalPrice=undefined;
    }
    group.offers.push(row);
    groups.set(key,group);
  }
  if(!groups.size)return [result];
  const split=[...(remaining.length?[{...result,offers:remaining}]:[]),...groups.values()];
  split[0].references=references;
  return split;
}

function itineraryKey(plan:FlightReplyPlan){
  const offer=plan.result.offers[0];
  return JSON.stringify([offer.segments,offer.returnSegments].map(legs=>legs?.map(leg=>
    [leg.from,leg.to,leg.number.replace(/[ -]/g,'').toUpperCase(),leg.departure,leg.arrival])));
}

// Only a unique match of every dated leg can fill a missing fare. Never borrow
// a paired price for a single departure or attach a different cabin's quote.
export function combineReplyPlans<T extends FlightReplyPlan>(cards:T[],text:FlightReplyPlan[]=[]):(T|FlightReplyPlan)[]{
  const matches=new Map<string,FlightReplyPlan[]>();
  for(const plan of text){
    const key=itineraryKey(plan);
    matches.set(key,[...matches.get(key)??[],plan]);
  }
  const known=new Set(cards.map(itineraryKey));
  const merged=cards.map(plan=>{
    const found=matches.get(itineraryKey(plan));
    const row=plan.result.offers[0];
    if(row.price!==undefined || row.referenceFare || found?.length!==1)return plan;
    const quote=found[0],fare=quote.result.offers[0];
    if(fare.price===undefined || !fare.currency || (['adults','cabin'] as const).some(k=>
      plan.result[k] && quote.result[k] && plan.result[k]!==quote.result[k]))return plan;
    return {...plan,comparisonIndex:quote.comparisonIndex,legFares:quote.legFares,
      notes:[...plan.notes,...quote.notes],sources:[...quote.sources,...plan.sources],
      result:{...plan.result,sourceUrl:quote.result.sourceUrl,checkedAt:quote.result.checkedAt,
        offers:[{...row,price:fare.price,currency:fare.currency,priceBasis:fare.priceBasis,sourceUrl:fare.sourceUrl}]}};
  });
  return [...merged,...text.filter(plan=>!known.has(itineraryKey(plan)))];
}

// A single-date card can be a return leg, including a return from a different city.
// Require a later date and travel back to a known origin before inferring it.
export function orderTimetable(plans:FlightReplyPlan[],returnDates:ReadonlySet<string>){
  const origins=new Map<string,string>();
  const inbound=new Set<FlightReplyPlan>();
  for(const p of plans){
    const start=p.result.offers[0].segments![0];
    if(!origins.has(start.from) || start.departure<origins.get(start.from)!)origins.set(start.from,start.departure);
  }
  for(const p of plans){
    const row=p.result.offers[0],legs=row.segments!;
    if(row.returnSegments)continue;
    const earlier=origins.get(legs.at(-1)!.to);
    const day=legs[0].departure.slice(0,10);
    if(earlier ? earlier.slice(0,10)<day : returnDates.has(day))inbound.add(p);
  }
  const order=(p:FlightReplyPlan)=>p.result.offers[0].returnSegments?2:inbound.has(p)?1:0;
  if(inbound.size || returnDates.size)plans.sort((a,b)=>order(a)-order(b) || (order(a)===2?0:
    a.result.offers[0].segments![0].departure.localeCompare(b.result.offers[0].segments![0].departure)));
  return inbound;
}
