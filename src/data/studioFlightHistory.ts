import {readAgentTravelReply} from './agentTravelCards';
import {publicImageLink as publicLink} from './publicImageLink';
import type {AgentFlightCard} from './receiptFlightResults';
import type {Studio,StudioTurn,TravelSource} from './travelStudio';

// Before empty return arrays were understood the desktop kept the original
// envelope but saved no cards. Recover *only* sourced departure schedules for
// that request. A previous response is never a new quote or a fresh lookup.
function restoredDeparture(turn:StudioTurn,noteId:string):StudioTurn {
  const {result:r,flight:q}=turn;
  if(turn.mode!=='flights'||turn.stopped||turn.dismissed||turn.error||!q?.round||!q.date||!q.returnDate||
    !Array.isArray(q.from)||!Array.isArray(q.to)||r?.mode!=='flights'||r.noteId!==noteId||r.requestId!==turn.id||
    !r.shape||r.shape.flightCards?.length||r.shape.flights?.length||!Array.isArray(r.shape.sources)||
    typeof r.raw!=='string'||!/"returnSegments"\s*:\s*\[\s*\]/.test(r.raw))return turn;
  const {reply,travelCards}=readAgentTravelReply(r.raw);
  if(reply!==r.shape.answer||!travelCards)return turn;
  const cards:AgentFlightCard[]=[];
  const sources:TravelSource[]=[...r.shape.sources];
  for(const card of travelCards){
    if(card.kind!=='flights'||!card.from||!card.to||!q.from.includes(card.from)||!q.to.includes(card.to)||
      card.date!==q.date||card.returnDate!==q.returnDate||card.adults!==q.adults||card.cabin!==q.cabin)continue;
    const offers=card.offers.flatMap(row=>{
      const legs=row.segments;
      const sourceUrl=publicLink(row.sourceUrl||card.sourceUrl);
      if(!sourceUrl||!legs?.length||row.returnSegments||row.price!=null||row.startingPrice||q.nonstop&&legs.length!==1||
        legs[0].from!==card.from||legs.at(-1)?.to!==card.to||!legs[0].departure.startsWith(q.date+'T')||
        !legs.every(leg=>/^(?!\d\d)[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i.test(leg.number)))return [];
      if(!sources.some(s=>s[2]===sourceUrl))sources.push(['flight'+sources.length,'航班时刻 · '+new URL(sourceUrl).hostname,sourceUrl]);
      return [{airline:legs[0].airline,flightNumber:legs.map(l=>l.number).join(' / '),segments:legs,
        departure:legs[0].departure,arrival:legs.at(-1)!.arrival,stops:legs.length-1,
        durationMinutes:row.durationMinutes,sourceUrl,priceBasis:'历史去程时刻 · 返程待核实'}];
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
