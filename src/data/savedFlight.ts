import {safeDiscussionUrl} from './discussion';
import {readReferenceFare,type FlightQuote} from './flightReferenceFare';
import type {FlightFare, FlightSegment} from '../integration/desktop';

export type SavedBound = {segments:FlightSegment[]; minutes?:number; airlineLogo?:string};
export type FlightQuoteInfo = {
  sources:{label:string;url:string}[];
  referenceFare?:FlightQuote;
  legFares?:string[];
  notes:string[];
  caveats:string[];
  conditions?:string;
  direct?:boolean;
};
function readQuote(value?:FlightQuoteInfo):FlightQuoteInfo|undefined {
  if(!value || !Array.isArray(value.sources))return;
  const lines=(items:unknown)=>Array.isArray(items)?items.filter((line):line is string=>typeof line==='string'):[];
  const referenceFare=readReferenceFare(value.referenceFare);
  return {
    ...referenceFare&&{referenceFare},
    sources:value.sources.flatMap(item=>{
      const url=safeDiscussionUrl(item?.url);
      return url && typeof item.label==='string'?[{label:item.label,url}]:[];
    }),
    legFares:lines(value.legFares),notes:lines(value.notes),caveats:lines(value.caveats),
    conditions:typeof value.conditions==='string'?value.conditions:undefined,direct:value.direct===true,
  };
}
export type ItinerarySnapshot = {version:1;quote?:FlightQuoteInfo;outbound:SavedBound;returning?:SavedBound;fare?:Pick<FlightFare,'name'|'price'|'currency'|'provider'|'baggage'> & {sourceUrl?:string;priceBasis?:string;checkedAt?:string}};
function validBound(bound:SavedBound|undefined) {
  return !!bound&&Array.isArray(bound.segments)&&bound.segments.length>0&&bound.segments.every(s=>
    s&&[s.from,s.to,s.airline,s.number,s.departure,s.arrival].every(v=>typeof v==='string')&&/^[A-Z]{3}$/.test(s.from)&&/^[A-Z]{3}$/.test(s.to)
    && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(s.departure)&&/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(s.arrival));
}
export function readFlightItinerary(fields:Record<string,string>):ItinerarySnapshot|undefined {
  if(fields.itinerary)try{
    const value=JSON.parse(fields.itinerary) as ItinerarySnapshot;
    if(value?.version===1 && validBound(value.outbound) && (!value.returning||validBound(value.returning))){
      const fare=value.fare;
      return {...value,quote:readQuote(value.quote),fare:fare&&typeof fare.price==='number'&&Number.isFinite(fare.price)&&fare.price>=0&&typeof fare.currency==='string'&&typeof fare.provider==='string'&&typeof fare.name==='string'&&Array.isArray(fare.baggage)&&fare.baggage.every(x=>typeof x==='string')?{...fare,sourceUrl:safeDiscussionUrl(fare.sourceUrl)||undefined}:undefined};
    }
  }catch{/* Older or incomplete cards retain their saved search. */}
}

/** The organizer sees itinerary facts and quote terms, never runtime IDs or card internals. */
export function savedFlightEvidence(fields:Record<string,string>) {
  const ticket=readFlightItinerary(fields);
  if(!ticket)return;
  const {outbound,returning,fare,quote}=ticket;
  const leg=(bound:SavedBound)=>({
    segments:bound.segments.map(({number,airline,from,to,departure,arrival})=>({number,airline,from,to,departure,arrival})),
    minutes:bound.minutes,
  });
  return {
    status:'已收藏 · 未预订',direction:returning?'往返':fields.direction || '单程',
    adults:fields.adults,cabin:fields.cabin,
    outbound:leg(outbound),returning:returning && leg(returning),
    fare:fare && {price:fare.price,currency:fare.currency,priceBasis:fare.priceBasis,provider:fare.provider,
      baggage:fare.baggage,sourceUrl:fare.sourceUrl,checkedAt:fare.checkedAt},
    quote:quote && {legFares:quote.legFares,sources:quote.sources,conditions:quote.conditions,
      ...quote.referenceFare&&{referenceFare:quote.referenceFare},
      notes:quote.notes.slice(0,5),caveats:quote.caveats.slice(0,5),direct:quote.direct},
  };
}
