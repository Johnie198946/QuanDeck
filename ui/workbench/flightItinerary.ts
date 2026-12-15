import type {SelectedFlight} from './flightReferenceSelection';
import {safeDiscussionUrl} from '../../src/data/discussion';
import type {FlightFare, FlightSegment} from '../../src/integration/desktop';

export {airportNames} from '../../src/data/flightAirports';
export const flightCabins = ['经济舱','高端经济舱','商务舱','头等舱'];
export type SavedBound = {segments:FlightSegment[]; minutes?:number; airlineLogo?:string};
export type FlightQuoteInfo = {
  sources:{label:string;url:string}[];
  legFares?:string[];
  notes:string[];
  caveats:string[];
  conditions?:string;
  direct?:boolean;
};
function readQuote(value?:FlightQuoteInfo):FlightQuoteInfo|undefined {
  if(!value || !Array.isArray(value.sources))return;
  const lines=(items:unknown)=>Array.isArray(items)?items.filter((line):line is string=>typeof line==='string'):[];
  return {
    sources:value.sources.flatMap(item=>{
      const url=safeDiscussionUrl(item?.url);
      return url && typeof item.label==='string'?[{label:item.label,url}]:[];
    }),
    legFares:lines(value.legFares),notes:lines(value.notes),caveats:lines(value.caveats),
    conditions:typeof value.conditions==='string'?value.conditions:undefined,direct:value.direct===true,
  };
}
export type ItinerarySnapshot = {version:1;quote?:FlightQuoteInfo;outbound:SavedBound;returning?:SavedBound;fare?:Pick<FlightFare,'name'|'price'|'currency'|'provider'|'baggage'> & {sourceUrl?:string;priceBasis?:string;checkedAt?:string}};
export const fareText=(amount:number,currency:string)=>currency+' '+amount.toLocaleString('zh-CN',{minimumFractionDigits:Number.isInteger(amount)?0:2,maximumFractionDigits:2});
export const durationText=(minutes:number)=>[Math.floor(minutes/60)?Math.floor(minutes/60)+' 小时':'',minutes%60?minutes%60+' 分':''].filter(Boolean).join(' ')||'0 分';
export function safeAirlineLogo(raw?:string){
  try{const url=new URL(raw||'');if(url.protocol==='https:'&&(url.hostname==='www.gstatic.com'||url.hostname==='www.google.com')&&url.pathname.startsWith('/flights/'))return url.href;}catch{/* A logo is optional. */}
}
export function boundFromOffer(offer:SelectedFlight):SavedBound {
  return {segments:offer.segments,minutes:offer.minutes,airlineLogo:safeAirlineLogo(offer.airlineLogo)};
}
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
export function savedFlightFields(snapshot:ItinerarySnapshot,fields:Record<string,string>={}):Record<string,string>{
  const first=snapshot.outbound.segments[0],last=snapshot.outbound.segments[snapshot.outbound.segments.length-1];
  return {...fields,category:'航班',from:first.from,to:last.to,date:first.departure.slice(0,10),end:snapshot.returning?.segments[0].departure.slice(0,10)||'',
    title:[...new Set(snapshot.outbound.segments.map(s=>s.number).filter(Boolean))].join(' / '),
    airline:[...new Set(snapshot.outbound.segments.map(s=>s.airline).filter(Boolean))].join(' / '),departure:first.departure,arrival:last.arrival,
    price:snapshot.fare?String(snapshot.fare.price):'',currency:snapshot.fare?.currency||'',itinerary:JSON.stringify(snapshot)};
}
