import type {AgentTravelCard} from '../agentTravelCards';
import type {FlightSegment} from '../../integration/desktop';
import {blockTypes,blockPattern,decodeNoteBlock,type Properties} from '../noteBlocks';
import {readableDocument} from '../documentText';
import {storedSearchResults} from '../flightSearchContext';
import {referenceLabel,type FlightQuote} from '../flightReferenceFare';
import {savedFlightEvidence} from '../savedFlight';

const line=(...values:(string|undefined)[])=>values.filter(v=>typeof v==='string'&&v).join(' · ');
// Older imports may contain partial cards. Salvage the other records without rendering serialized payloads.
const entries=<T extends object>(list?:readonly T[])=>Array.isArray(list)?list.filter(v=>v&&typeof v==='object') as T[]:[];
const displayed=(fare?:FlightQuote)=>fare&&line(referenceLabel(fare),fare.currency,String(fare.price));
const segment=(v:FlightSegment)=>line(v.airline,v.number,v.from,v.departure,v.to,v.arrival);

/** Visible descriptions and itinerary facts only. Leave image payloads, provider links and internal identifiers in the cards. */
export function cardEvidence(cards?:readonly AgentTravelCard[]){
  return entries(cards).map(card=>{
    if(card.kind==='route')return line('历史路线',card.title,entries(card.stops).map(s=>line(s.region,s.label,s.address)).join(' → '),
      entries(card.legs).map(l=>line(l.label,l.minutes!=null?l.minutes+' 分钟':undefined,l.detail)).filter(Boolean).join('，'));
    if(card.kind==='places')return line('历史推荐',card.title,...entries(card.places).map(p=>line(p.area,p.name,p.address,p.description)));
    if(card.kind!=='flights')return '';
    return line('历史候选航班，未核价',card.from,card.to,card.date,card.returnDate,
      ...entries(card.offers).map(o=>line(o.airline,o.flightNumber,o.departure,o.arrival,o.via,
        entries(o.segments).map(segment).join(' → '),entries(o.returnSegments).map(segment).join(' → '),
        o.price!=null?line(o.currency,String(o.price),o.priceBasis):displayed(o.referenceFare))),
      ...entries(card.references).map(r=>line(r.route,r.date,r.fare,r.detail)));
  }).filter(Boolean).join('\n');
}

export function flightEvidence(fields?:Properties){
  if(!fields)return '';
  const ticket=savedFlightEvidence(fields);
  if(ticket)return line(fields.collectionStatus==='saved'?ticket.status:'已录入航段',
    ...ticket.outbound.segments.map(segment),...ticket.returning?.segments.map(segment)||[],
    ticket.fare?line('历史报价',ticket.fare.currency,String(ticket.fare.price),ticket.fare.priceBasis):displayed(ticket.quote?.referenceFare));
  const saved=storedSearchResults(fields);
  return line('航班查询',fields.from||fields.fromCity,fields.to||fields.toCity,fields.date,fields.end,fields.title,
    fields.airline,fields.departure,fields.arrival,fields.flightAnswer,saved&&cardEvidence([{...saved,kind:'flights'}]));
}

/** Use the editor's own decoder, including inline ideas and older saved flight queries. */
export function chatDocument(body:string){
  if(!body.includes('quandeck'))return body;
  return readableDocument(body).replace(blockPattern,(raw,fenced,inline)=>{
    const block=decodeNoteBlock(fenced??inline);
    if(!block||block.kind==='sentence')return raw;
    const f=block.fields;
    if(block.kind==='flight'||block.kind==='booking'&&(!f.category||f.category==='航班'))return flightEvidence(f);
    return line(blockTypes[block.kind],f.category,f.title,f.text,f.description,f.method,f.deliverable,f.owner,
      f.priority,f.date,f.end,f.address,f.from,f.to,f.note,...block.steps.map(s=>line(s.title,s.description)));
  });
}
