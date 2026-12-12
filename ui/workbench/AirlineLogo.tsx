import {useState} from 'react';
import type {FlightSegment} from '../../src/integration/desktop';
import names from '../../src/assets/airline-logos/names.json';
import emirates from '../../src/assets/airline-logos/EK.png';
import korean from '../../src/assets/airline-logos/KE.png';
import oman from '../../src/assets/airline-logos/WY.png';
import singapore from '../../src/assets/airline-logos/SQ.png';
import {AtlasModeIcon} from './routeAtlasModes';
import {safeAirlineLogo} from './flightItinerary';

// Exact carrier names from Wikidata's public-domain IATA airline designators (P229).
// Flight numbers take precedence when a legacy card contains a translated or abbreviated name.
const nameCodes:Readonly<Record<string,string>>=names;
const offline:Readonly<Record<string,string>>={EK:emirates, KE:korean, WY:oman, SQ:singapore};
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
type Carrier=Pick<FlightSegment,'airline'|'number'|'airlineLogo'>;

function airlineCode(carrier:Carrier) {
  const match=/^([A-Z0-9]{2})\s*[- ]?\s*\d{1,4}[A-Z]?$/i.exec(carrier.number.trim());
  if(match && /[A-Z]/i.test(match[1]))return match[1].toUpperCase();
  const name=normalize(carrier.airline);
  return typeof nameCodes[name]==='string'?nameCodes[name]:undefined;
}

function Logo({carrier,offered}:{carrier:Carrier;offered?:string}){
  const [failed,setFailed]=useState<string[]>([]);
  const code=airlineCode(carrier);
  const supplied=safeAirlineLogo(carrier.airlineLogo)||safeAirlineLogo(offered);
  const standard=code?'https://www.gstatic.com/flights/airline_logos/70px/'+code+'.png':undefined;
  const bundled=code?offline[code]:undefined;
  const urls=[supplied===standard?bundled:undefined,supplied,bundled,standard].filter((v):v is string=>!!v && !v.endsWith('/multi.png'));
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
  return <span className="qfc-airline-logos">{[...carriers.entries()].map(([key,carrier])=><Logo key={key} carrier={carrier} offered={carriers.size===1?offered:undefined}/>)}</span>;
}
