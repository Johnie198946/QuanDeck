import {airportGroups} from '../flightAirports';
import {routeLegs,routeStops,type GoogleNoteRoute} from '../noteMap';

// OurAirports airports.csv, public domain, 2026-12-31. Only the airports in
// the flight picker. Airport reference points are NOT terminal or road fixes.
export const airportSource='https://ourairports.com/data/';
const airports:Record<string,[string,number,number]>={
  AUH:['OMAA',54.649237,24.440966],
  BKK:['VTBS',100.747002,13.6811],
  CAN:['ZGGG',113.299004,23.392401],
  CDG:['LFPG',2.554117,49.00896],
  CKG:['ZUCK',106.651895,29.712254],
  CNX:['VTCC',98.962600708,18.766799926799997],
  CTU:['ZUUU',103.945966,30.558257],
  DMK:['VTBD',100.607002,13.9126],
  DOH:['OTHH',51.608056,25.273056],
  DWC:['OMDW',55.16235,24.896171],
  DXB:['OMDB',55.370992,25.24979],
  EWR:['KEWR',-74.170545,40.6894],
  GMP:['RKSS',126.791,37.5583],
  HGH:['ZSHC',120.428865,30.23609],
  HKG:['VHHH',113.914862,22.31184],
  HKT:['VTSP',98.3174,8.113257],
  HND:['RJTT',139.786958,35.549678],
  ICN:['RKSI',126.450996,37.469101],
  IST:['LTFM',28.732136,41.274874],
  ITM:['RJOO',135.440829,34.780853],
  JFK:['KJFK',-73.779317,40.639447],
  KIX:['RJBB',135.244003,34.427299],
  KMG:['ZPPP',102.936743,25.110313],
  LCY:['EGLC',0.055278,51.505299],
  LGA:['KLGA',-73.872597,40.777199],
  LGW:['EGKK',-0.185739,51.148744],
  LHR:['EGLL',-0.459909,51.470748],
  LTN:['EGGW',-0.368333,51.874699],
  MCT:['OOMS',58.285268,23.600218],
  NKG:['ZSNJ',118.865949,31.735032],
  NRT:['RJAA',140.388714,35.76858],
  ORY:['LFPO',2.358963,48.729499],
  PEK:['ZBAA',116.596702,40.077349],
  PKX:['ZBAD',116.413967,39.501289],
  PVG:['ZSPD',121.805,31.1434],
  SAW:['LTFJ',29.3092,40.898602],
  SHA:['ZSSS',121.33426,31.198104],
  SHJ:['OMSJ',55.5172,25.3286],
  SIN:['WSSS',103.994003,1.35019],
  STN:['EGSS',0.235,51.884998],
  SZX:['ZGSZ',113.803262,22.639474],
  TFU:['ZUTF',104.441284,30.31252],
  TSN:['ZBTJ',117.346000671,39.124401092499994],
  WUH:['ZHHH',114.213723,30.774798],
  XIY:['ZLXY',108.762385,34.442207],
  XMN:['ZSAM',118.127454,24.543889],
  ZRH:['LSZH',8.548056,47.458056],
};
const codes=new Map<string,string>([
  ['香港國際機場','HKG'],['関西国際空港','KIX'],['関西空港','KIX'],['關西國際機場','KIX'],
  ['东京国际机场','HND'],['羽田空港','HND'],['成田空港','NRT'],['成田国際空港','NRT']
]);
for(const g of airportGroups)for(const [code,full] of g.airports){
  const name=full.replace(/国际/u,'');
  for(const alias of [code,full,name,g.city+full,g.city+name])codes.set(alias,code);
}
export function airportCode(label:string){
  const name=label.normalize('NFKC').trim();
  const suffix=/^(.+?)\s*\(([A-Z]{3})\)$/u.exec(name);
  if(suffix)return codes.get(suffix[1])===suffix[2]?suffix[2]:undefined;
  return codes.get(name);
}
export function flightPins(route:GoogleNoteRoute){
  const pins=new Map<number,{lat:number;lon:number;source:string}>();
  if(!route.itinerary)return pins;
  const stops=routeStops(route);
  for(const leg of routeLegs(route)){
    if(leg.crossing!=='flight'||leg.googleOnly)continue;
    for(const index of [leg.from,leg.to]){
      const stop=stops[index];
      if(!stop||stop.placeId||stop.personalPin||stop.openSource||stop.address||stop.lat!=null||stop.lon!=null)continue;
      const code=airportCode(stop.label);
      if(!code||!Object.prototype.hasOwnProperty.call(airports,code))continue;
      const [id,lon,lat]=airports[code];
      pins.set(index,{lon,lat,source:'https://ourairports.com/airports/'+id+'/'});
    }
  }
  return pins;
}
