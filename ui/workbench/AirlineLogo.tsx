import {useState} from 'react';
import type {FlightSegment} from '../../src/integration/desktop';
import names from '../../src/assets/airline-logos/names.json';
import {AtlasModeIcon} from './routeAtlasModes';
import {safeAirlineLogo} from './flightItinerary';

// Exact carrier names from Wikidata's public-domain IATA airline designators (P229).
// Flight numbers take precedence when a legacy card contains a translated or abbreviated name.
const nameCodes:Readonly<Record<string,string>>=names;
const offline=Object.fromEntries(Object.entries(import.meta.glob<string>('../../src/assets/airline-logos/*.png',
  {eager:true,import:'default'})).map(([path,url])=>[path.slice(-6,-4),url]));
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export type Carrier=Pick<FlightSegment,'airline'|'number'|'airlineLogo'>;

export function airlineCode(carrier:Carrier) {
  const match=/^([A-Z0-9]{2})\s*[- ]?\s*\d{1,4}[A-Z]?$/i.exec(carrier.number.trim());
  if(match && /[A-Z]/i.test(match[1]))return match[1].toUpperCase();
  // The public list identifies carriers before flight numbers load.
  // Prefer its code to a guess from a short display name such as "THAI".
  const logo=safeAirlineLogo(carrier.airlineLogo);
  const code=logo?.match(/\/flights\/airline_logos\/\d+px\/([A-Z0-9]{2})\.png$/)?.[1];
  if(code)return code;
  const name=normalize(carrier.airline);
  return typeof nameCodes[name]==='string'?nameCodes[name]:undefined;
}

export function AirlineLogo({carrier,offered}:{carrier:Carrier;offered?:string}){
  const [failed,setFailed]=useState<string[]>([]);
  const supplied=safeAirlineLogo(carrier.airlineLogo)||safeAirlineLogo(offered);
  // A connection may only have a listing-level logo until its legs load.
  const code=airlineCode({...carrier,airlineLogo:supplied});
  const standard=code?'https://www.gstatic.com/flights/airline_logos/70px/'+code+'.png':undefined;
  const bundled=code?offline[code]:undefined;
  const urls=[bundled,supplied,standard].filter((v):v is string=>!!v && !v.endsWith('/multi.png'));
  const url=urls.find(candidate=>!failed.includes(candidate));
  return url?<img className="qfc-airline-logo" src={url} alt={(carrier.airline||code)+' 标志'} width="24" height="24"
    loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(previous=>previous.includes(url)?previous:[...previous,url])}/>:<AtlasModeIcon mode="flight" size={19}/>;
}

export function AirlineLogos({segments,offered}:{segments:Carrier[];offered?:string}){
  const carriers=new Map<string,Carrier>();
  for(const leg of segments){
    const key=airlineCode(leg)||normalize(leg.airline)||leg.number;
    if(!carriers.has(key)||(!carriers.get(key)?.airlineLogo && leg.airlineLogo))carriers.set(key,leg);
  }
  return <span className="qfc-airline-logos">{[...carriers.entries()].map(([key,carrier])=><AirlineLogo key={key} carrier={carrier} offered={carriers.size===1?offered:undefined}/>)}</span>;
}
