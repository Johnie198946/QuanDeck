import type {FlightQuery} from '../integration/desktop';

export function flightSearchLinks(query:FlightQuery & {nonstop?:boolean}) {
  const {from,to,date,returnDate,adults=1,cabin=1,nonstop=false}=query;
  const cabinName=['economy','premium economy','business class','first class'][cabin-1];
  const trip=returnDate?'round trip returning '+returnDate:'one way';
  const description=[nonstop?'Nonstop flights':'Flights','from',from,'to',to,'on',date,trip,adults,'adults in',cabinName].join(' ');
  const googleParams=new URLSearchParams({q:description,hl:'en',curr:'CNY'});
  const kayakParams=new URLSearchParams({sort:'price_a'});
  if(nonstop)kayakParams.set('fs','stops=0');
  const segments=[
    from+'-'+to,date,returnDate,['','premium','business','first'][cabin-1],adults>1?adults+'adults':'',
  ].filter(Boolean);
  return {google:'https://www.google.com/travel/flights?'+googleParams,kayak:'https://www.kayak.com/flights/'+segments.join('/')+'?'+kayakParams};
}
