import {readAgentFlightCard, type AgentFlightCard} from './receiptFlightResults';
import {readReceiptPlaces, type ReceiptPlaces} from './maps/receiptPlaces';
import {readReceiptRoute, type AtlasRouteInput} from './maps/confirmedRoute';

export type {AgentFlightCard} from './receiptFlightResults';
export type AgentPlacesCard = ReceiptPlaces;
export type AgentRouteCard = AtlasRouteInput & {kind:'route'};
export type AgentTravelCard = AgentFlightCard | AgentPlacesCard | AgentRouteCard;

/** Parse only the terminal, machine-owned block attached to the public reply. */
export function readAgentTravelReply(raw:string):{reply:string; travelCards?:AgentTravelCard[]} {
  const opener=/(?:^|\r?\n)```quandeck-travel[ \t]*\r?\n/g;
  const start=Array.from(raw.matchAll(opener)).at(-1);
  if (!start || start.index===undefined) return {reply:raw};
  const tail=raw.slice(start.index+start[0].length);
  const end=/\r?\n```[ \t]*\s*$/.exec(tail);
  if (!end || tail.slice(0,end.index).includes('\n```')) return {reply:raw};
  const prose=raw.slice(0,start.index).trimEnd();
  const fallback={reply:prose || raw};
  if (end.index>120000) return fallback;
  try {
    const envelope:unknown=JSON.parse(tail.slice(0,end.index));
    if (!envelope || typeof envelope!=='object' || !('version' in envelope) || envelope.version!==1 ||
        !('cards' in envelope) || !Array.isArray(envelope.cards)) return fallback;
    const cards:AgentTravelCard[]=[];
    // A timetable may use one card per departure. The envelope already has a size limit.
    for (const [index,item] of envelope.cards.entries()) {
      if (!item || typeof item!=='object') continue;
      if (item.kind==='flights') {const card=readAgentFlightCard(item);if(card)cards.push(card);}
      if (index>=24) continue;
      if (item.kind==='places') {const card=readReceiptPlaces(item);if(card)cards.push(card);}
      if (item.kind==='route') {const route=readReceiptRoute(item);if(route)cards.push({...route,kind:'route'});}
    }
    return cards.length ? {reply:prose || '旅行查询结果',travelCards:cards} : fallback;
  } catch { return fallback; }
}
