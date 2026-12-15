import type {SelectedFlight} from './flightReferenceSelection';
import type {ItinerarySnapshot,SavedBound} from '../../src/data/savedFlight';
export {readFlightItinerary,type FlightQuoteInfo,type ItinerarySnapshot,type SavedBound} from '../../src/data/savedFlight';

export {airportNames} from '../../src/data/flightAirports';
export const flightCabins = ['经济舱','高端经济舱','商务舱','头等舱'];
export const fareText=(amount:number,currency:string)=>currency+' '+amount.toLocaleString('zh-CN',{minimumFractionDigits:Number.isInteger(amount)?0:2,maximumFractionDigits:2});
export const durationText=(minutes:number)=>[Math.floor(minutes/60)?Math.floor(minutes/60)+' 小时':'',minutes%60?minutes%60+' 分':''].filter(Boolean).join(' ')||'0 分';
export function safeAirlineLogo(raw?:string){
  try{const url=new URL(raw||'');if(url.protocol==='https:'&&(url.hostname==='www.gstatic.com'||url.hostname==='www.google.com')&&url.pathname.startsWith('/flights/'))return url.href;}catch{/* A logo is optional. */}
}
export function boundFromOffer(offer:SelectedFlight):SavedBound {
  return {segments:offer.segments,minutes:offer.minutes,airlineLogo:safeAirlineLogo(offer.airlineLogo)};
}
export function savedFlightFields(snapshot:ItinerarySnapshot,fields:Record<string,string>={}):Record<string,string>{
  const first=snapshot.outbound.segments[0],last=snapshot.outbound.segments[snapshot.outbound.segments.length-1];
  return {...fields,category:'航班',from:first.from,to:last.to,date:first.departure.slice(0,10),end:snapshot.returning?.segments[0].departure.slice(0,10)||'',
    title:[...new Set(snapshot.outbound.segments.map(s=>s.number).filter(Boolean))].join(' / '),
    airline:[...new Set(snapshot.outbound.segments.map(s=>s.airline).filter(Boolean))].join(' / '),departure:first.departure,arrival:last.arrival,
    price:snapshot.fare?String(snapshot.fare.price):'',currency:snapshot.fare?.currency||'',itinerary:JSON.stringify(snapshot)};
}
