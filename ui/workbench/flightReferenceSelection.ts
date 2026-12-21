import type {FlightFare, FlightOffer, FlightQuery, FlightSegment} from '../../src/integration/desktop';
import {outboundLegs, type ReceiptFlightOption, type ReceiptFlightResults} from '../../src/data/receiptFlightResults';
import {safeDiscussionUrl} from '../../src/data/discussion';

export type SelectedFlight = Omit<FlightOffer,'minutes'> & {minutes?:number};
export type SourcedFare = FlightFare & {sourceUrl?:string;priceBasis?:string;checkedAt?:string};
export type ReferenceSelection = {offer:SelectedFlight; returning?:SelectedFlight; fares:SourcedFare[]};
export function quoteProvider(url:string) {
  const parsed=new URL(url), host=parsed.hostname.replace(/^www\./,'');
  if((host==='google.com'||host==='google.com.hk') && parsed.pathname.startsWith('/travel/flights'))return 'Google Flights';
  if(host==='ctrip.com'||host.endsWith('.ctrip.com'))return '携程';
  if(host==='trip.com'||host.endsWith('.trip.com'))return 'Trip.com';
  if(/^kayak\.(?:com|co\.jp|com\.hk|co\.uk|com\.tw|cn)$/.test(host))return 'KAYAK';
  return host;
}
export function quoteLabel(fare:SourcedFare,adults:number) {
  if(!fare.sourceUrl || adults===1 || /总价|合计|total for/i.test(fare.priceBasis||''))return '总价';
  return /每人|单人|per (?:adult|person)/i.test(fare.priceBasis||'')?'每人报价':'来源展示价';
}
function fromSegments(segments:FlightSegment[]|undefined,from:string,to:string,day:string,fare:SourcedFare,minutes?:number):SelectedFlight|undefined {
  if(!segments?.length)return;
  const first=segments[0],last=segments[segments.length-1];
  if(first.from!==from || last.to!==to || first.departure.slice(0,10)!==day)return;
  return {id:JSON.stringify(segments.map(s=>[s.airline,s.number,s.from,s.to,s.departure,s.arrival])),segments,stops:segments.length-1,minutes,
    airline:[...new Set(segments.map(s=>s.airline))].join(' / '),number:segments.map(s=>s.number).filter(Boolean).join(' / '),airlineLogo:first.airlineLogo,
    departure:first.departure,arrival:last.arrival,price:fare.price,currency:fare.currency};
}
export function selectReference(result:ReceiptFlightResults, row:ReceiptFlightOption, fields:Pick<FlightQuery,'from'|'to'>):ReferenceSelection|undefined {
  const date=result.date,{from,to}=fields;
  if(row.startingPrice || row.referenceFare || !date || !/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from===to)return;
  const quotes=[{price:row.price,currency:row.currency,sourceUrl:row.sourceUrl||result.sourceUrl,priceBasis:row.priceBasis},...(row.otherQuotes||[])];
  const fares:SourcedFare[]=[];
  for(const quote of quotes) {
    const sourceUrl=safeDiscussionUrl(quote.sourceUrl);
    const roundFare=/往返|round[ -]?trip|return fare/i.test(quote.priceBasis||'');
    if(!sourceUrl || roundFare!==!!result.returnDate || !quote.currency || !/^[A-Z]{3}$/.test(quote.currency) || !(typeof quote.price==='number' && Number.isFinite(quote.price) && quote.price>0))continue;
    if(fares.some(f=>f.sourceUrl===sourceUrl && f.currency===quote.currency && f.price===quote.price && f.priceBasis===quote.priceBasis))continue;
    fares.push({id:'reference-'+fares.length,provider:quoteProvider(sourceUrl),name:'公开报价',price:quote.price,currency:quote.currency,
      baggage:[],billingCurrencies:[],canBook:false,sourceUrl,priceBasis:quote.priceBasis,checkedAt:result.checkedAt});
  }
  if(!fares.length || (!result.returnDate && row.returnSegments?.length))return;
  const offer=fromSegments(outboundLegs(row,from,to,date),from,to,date,fares[0],row.durationMinutes);
  if(!offer || (row.stops!==undefined && row.stops!==offer.stops) || (result.directOnly && offer.stops))return;
  const returning=result.returnDate?fromSegments(row.returnSegments,to,from,result.returnDate,fares[0],row.returnDurationMinutes):undefined;
  if(result.returnDate && (!returning || (result.directOnly && returning.stops) || returning.departure.replace(' ','T')<offer.arrival.replace(' ','T')))return;
  return {offer,returning,fares};
}
export function matchingReturns(result:ReceiptFlightResults|undefined,choice:ReferenceSelection,fields:Pick<FlightQuery,'from'|'to'>) {
  if(!choice.returning || !result)return [];
  return result.offers.flatMap(row=>{
    const paired=selectReference(result,row,fields);
    return paired?.offer.id===choice.offer.id && paired.returning?[paired]:[];
  });
}
