import {readAgentFlightCard,isFlightQuery,type AgentFlightCard,type ReceiptFlightOption,type ReceiptFlightResults} from './receiptFlightResults';
import {flightReplyPresentation} from './flightReplyPresentation';
import {flightProsePlans} from './flightProsePlans';

// The runtime owns the terminal quandeck-travel envelope. For a plain JSON reply
// or a JSON fence in the prose, validate a display copy and preserve the original.
export function embeddedFlightCards(body:string,request:string):AgentFlightCard[] {
  if(!isFlightQuery(request) || body.length>120000 || !body.includes('"offers"'))return [];
  const blocks=Array.from(body.matchAll(/^[ \t]*\x60{3}(?:json|quandeck-travel)?[ \t]*\r?\n([\s\S]*?)^[ \t]*\x60{3}[ \t]*\r?$/gmi),m=>m[1]);
  if(!blocks.length)blocks.push(body);
  const cards:AgentFlightCard[]=[];
  for(const text of blocks.slice(0,24)){
    try {
      const obj:unknown=JSON.parse(text);
      if(!obj || typeof obj!=='object')continue;
      if('version' in obj && obj.version!==1)continue;
      const rows='cards' in obj ? obj.cards : Array.isArray(obj)?obj:[obj];
      if(!Array.isArray(rows))continue;
      for(const row of rows.slice(0,24)){
        if(!row || typeof row!=='object' || !Array.isArray(row.offers))continue;
        const card=readAgentFlightCard({kind:'flights',...row});
        if(card?.offers.some(o=>o.segments?.length))cards.push(card);
        if(cards.length===24)return cards;
      }
    }catch{ /* A partial or malformed result is still readable in the original message. */ }
  }
  return cards;
}

export function textFlightPlans(body:string) {
  if(body.length>120000)return;
  const table=flightReplyPresentation(body);
  return table?.plans.length?table:flightProsePlans(body);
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
    return card?.offers.some(o=>completeFlightOffer(card,o));
  }))return false;
  return !textFlightPlans(body)?.plans.length;
}
