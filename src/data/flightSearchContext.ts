import {blockPattern,decodeNoteBlock} from './noteBlocks';
import {fencedBlock} from './sentenceCards';
import {airportNames} from './flightAirports';
import {readAgentFlightCard,type ReceiptFlightResults} from './receiptFlightResults';
import type {FlightQuery} from '../integration/desktop';
type Fields=Record<string,string>;

function airportCode(place?:string) {
  const code=place?.match(/\b[A-Z]{3}\b/)?.[0];
  if(code)return code;
  // A city name alone cannot identify the airport in cities with several terminals/airports.
  if(place==='香港'||place?.toLowerCase()==='hong kong')return 'HKG';
  return Object.keys(airportNames).find(id=>airportNames[id]===place&&/(?:成田|羽田|仁川|金浦|关西|伊丹|浦东|虹桥|肯尼迪|希思罗|戴高乐|廊曼|大兴|阿勒马克图姆)/.test(place))||'';
}
export function receiptSearchFields(result:ReceiptFlightResults):Fields {
  return {category:'航班',from:airportCode(result.from),to:airportCode(result.to),fromCity:result.from||'',toCity:result.to||'',
    date:result.date||'',end:result.returnDate||'',adults:result.adults?String(result.adults):'',cabin:result.cabin?String(result.cabin):'',directOnly:String(result.directOnly)};
}

export function matchesSearch(fields:Record<string,string>,query:FlightQuery) {
  return fields.from===query.from && fields.to===query.to && fields.date?.slice(0,10)===query.date &&
    (fields.end?.slice(0,10)||'')===(query.returnDate||'') && (Number(fields.adults)||1)===(query.adults||1) &&
    (Number(fields.cabin)||1)===(query.cabin||1);
}

export function storedSearchResults(fields:Fields):ReceiptFlightResults|undefined {
  if(!fields.flightReference)return;
  try {
    const card=readAgentFlightCard(JSON.parse(fields.flightReference));
    if(!card?.date)return;
    const result={...card,directOnly:card.directOnly===true};
    const airports=receiptSearchFields(result);
    if(airports.from && airports.to && matchesSearch(fields,{
      from:airports.from,to:airports.to,date:card.date,returnDate:card.returnDate,adults:card.adults,cabin:card.cabin,
    }))return result;
  } catch { /* An older or incomplete snapshot can still be searched again. */ }
}

export function savedReceiptFlightQueries(body:string) {
  const saved=new Map<string,NonNullable<ReturnType<typeof storedSearchResults>>>();
  for(const match of body.matchAll(blockPattern)) {
    const block=decodeNoteBlock(match[1] ?? match[2]);
    if(block?.kind!=='flight' || !/^receipt-flight:[a-f0-9]{64}$/.test(block.id) || !block.fields.flightReference)continue;
    const query=storedSearchResults(block.fields);
    if(query)saved.set(block.id,query);
  }
  return saved;
}

export function flightBlockMarkdown(id:string,fields:Fields){
  return fencedBlock(JSON.stringify({id,kind:'flight',fields,steps:[]}));
}
export function saveReceiptFlightInBody(body:string,key:string,fields:Fields) {
  const id='receipt-flight:'+key;
  const markdown=flightBlockMarkdown(id,fields);
  for(const match of body.matchAll(blockPattern)){
    const block=decodeNoteBlock(match[1] ?? match[2]);
    if(block?.kind==='flight' && block.id===id)
      return body.slice(0,match.index)+markdown+body.slice(match.index!+match[0].length);
  }
  return body+(body && !body.endsWith('\n\n') ? body.endsWith('\n')?'\n':'\n\n' : '')+markdown;
}
