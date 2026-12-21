import {readAgentTravelReply} from './agentTravelCards';
import {publicImageLink as publicLink} from './publicImageLink';
import {readReferenceFare,unpairedBasis} from './flightReferenceFare';
import type {AgentFlightCard,AgentFlightOffer} from './receiptFlightResults';
import type {Studio,StudioTurn,TravelSource} from './travelStudio';

// Older Agent replies could retain a displayed amount in the terminal block
// while saving only the timetable. Reuse only the very same dated itinerary.
function restoreAmounts(saved:AgentFlightCard[],raw:AgentFlightCard[]){
  const key=(offer:AgentFlightOffer)=>JSON.stringify([offer.segments,offer.returnSegments].map(legs=>
    legs?.map(s=>[s.from,s.to,s.departure,s.arrival,s.airline,s.number])));
  return saved.map(card=>{
    const candidates=raw.filter(c=>c.from===card.from&&c.to===card.to&&c.date===card.date&&
      c.returnDate===card.returnDate&&c.adults===card.adults&&c.cabin===card.cabin);
    const offers=card.offers.map(o=>{
      if(o.price!=null||o.referenceFare||o.startingPrice||!o.segments?.length)return o;
      const match=candidates.flatMap(c=>c.offers.filter(row=>key(row)===key(o)).map(row=>({c,row})));
      if(match.length!==1)return o;
      const {c,row}=match[0];
      const fare=readReferenceFare(row.referenceFare??row,c.sourceUrl);
      if(!fare||fare.sourceUrl!==(o.sourceUrl||card.sourceUrl))return o;
      if(card.returnDate&&!row.returnSegments)fare.priceBasis=unpairedBasis(fare.priceBasis);
      return {...o,referenceFare:{...fare,priceBasis:'历史'+fare.priceBasis}};
    });
    return offers.some((o,i)=>o!==card.offers[i])?{...card,offers}:card;
  });
}

// Before empty return arrays were understood the desktop kept the original
// envelope but saved no cards. A previous response is never a fresh lookup.
function restoredDeparture(turn:StudioTurn,noteId:string):StudioTurn {
  const {result:r,flight:q}=turn;
  if(turn.mode!=='flights'||turn.stopped||turn.dismissed||turn.error||!q?.date||q.round&&!q.returnDate||
    !Array.isArray(q.from)||!Array.isArray(q.to)||r?.mode!=='flights'||r.noteId!==noteId||r.requestId!==turn.id||
    !r.shape||r.shape.flights?.length||!Array.isArray(r.shape.sources)||typeof r.raw!=='string')return turn;
  const saved=r.shape.flightCards;
  if(saved?.length){
    if(!r.raw.includes('"price"')||!saved.some(c=>c.offers.some(o=>!o.referenceFare&&!o.price&&!o.startingPrice)))return turn;
  }else if(!q.round||!/"returnSegments"\s*:\s*\[\s*\]/.test(r.raw))return turn;
  const {reply,travelCards}=readAgentTravelReply(r.raw);
  if(reply!==r.shape.answer||!travelCards)return turn;
  const matching=travelCards.filter((card):card is AgentFlightCard=>card.kind==='flights'&&!!card.from&&!!card.to&&
    q.from.includes(card.from)&&q.to.includes(card.to)&&card.date===q.date&&card.returnDate===q.returnDate&&
    card.adults===q.adults&&card.cabin===q.cabin);
  if(saved?.length){
    const updated=restoreAmounts(saved,matching);
    return updated.some((card,i)=>card!==saved[i])?{...turn,result:{...r,shape:{...r.shape,flightCards:updated}}}:turn;
  }
  const cards:AgentFlightCard[]=[];
  const sources:TravelSource[]=[...r.shape.sources];
  for(const card of matching){
    const offers=card.offers.flatMap(row=>{
      const legs=row.segments;
      const sourceUrl=publicLink(row.referenceFare?.sourceUrl||row.sourceUrl||card.sourceUrl);
      if(!sourceUrl||!legs?.length||row.returnSegments||row.price!=null||row.startingPrice||q.nonstop&&legs.length!==1||
        legs[0].from!==card.from||legs.at(-1)?.to!==card.to||!legs[0].departure.startsWith(q.date+'T')||
        !legs.every(leg=>/^(?!\d\d)[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i.test(leg.number)))return [];
      if(!sources.some(s=>s[2]===sourceUrl))sources.push(['flight'+sources.length,'航班时刻 · '+new URL(sourceUrl).hostname,sourceUrl]);
      return [{airline:legs[0].airline,flightNumber:legs.map(l=>l.number).join(' / '),segments:legs,
        departure:legs[0].departure,arrival:legs.at(-1)!.arrival,stops:legs.length-1,
        durationMinutes:row.durationMinutes,sourceUrl,priceBasis:'历史去程时刻 · 返程待核实',
        ...row.referenceFare&&{referenceFare:{...row.referenceFare,priceBasis:'历史'+row.referenceFare.priceBasis}}}];
    });
    if(offers.length)cards.push({kind:'flights',from:card.from,to:card.to,date:q.date,returnDate:q.returnDate,
      adults:q.adults,cabin:q.cabin,directOnly:q.nonstop,offers});
  }
  return cards.length?{...turn,result:{...r,shape:{...r.shape,sources,flightCards:cards}}}:turn;
}

export function withFlightHistory(studio:Studio,noteId:string):Studio {
  const turns=studio.turns.map(t=>restoredDeparture(t,noteId));
  return turns.some((t,i)=>t!==studio.turns[i])?{...studio,turns}:studio;
}
