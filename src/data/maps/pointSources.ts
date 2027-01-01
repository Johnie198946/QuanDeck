import type {GoogleNotePoint} from '../noteMap';

// Checking a saved point needs its source and bounds, never the route datasets.
export const railSource='https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
export const railCredit='国土交通省「国土数値情報（鉄道）2025」加工';
export const railLicence='https://creativecommons.org/licenses/by/4.0/';

export const associationRecord=(source?:string)=>!!source&&/^https:\/\/www\.japan47go\.travel\/ja\/detail\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(source);
export const lodgingRecord=(source?:string)=>!!source&&/^https:\/\/travel\.rakuten\.co\.jp\/HOTEL\/[1-9]\d{1,7}\/rtmap\.html$/.test(source);
export function venueSource(p:GoogleNotePoint){
  if(!p.venueRecord||p.placeId||!p.address||!p.openSource||!/^https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[a-z0-9_.%/-]*)?$/i.test(p.openSource))return;
  const domain=p.openSource.slice(8).split('/')[0];
  if(!/(?:^|\.)(?:google|maps|googleapis|googleusercontent|goo\.gl|apple|amap|baidu)(?:\.|$)/i.test(domain))return p.openSource;
}
function validCoordinates(p:GoogleNotePoint){
  return Number.isFinite(p.lat)&&Math.abs(p.lat!)<=85.05&&Number.isFinite(p.lon)&&Math.abs(p.lon!)<=180;
}
export function usableOpenPoint(p:GoogleNotePoint):p is GoogleNotePoint&{lat:number;lon:number}{
  return !!p.openSource&&!p.placeId&&(p.openSource===railSource||
    ((associationRecord(p.openSource)||lodgingRecord(p.openSource)||venueSource(p))&&p.lat!>=24&&p.lat!<=46&&p.lon!>=122&&p.lon!<=154)||/^https:\/\/(?:www\.openstreetmap\.org\/(?:node|way|relation)\/\d+$|(?:[a-z]{2}\.wikipedia|www\.wikidata)\.org\/wiki\/)/.test(p.openSource))
    &&validCoordinates(p);
}
export function usableTripPoint(p:GoogleNotePoint):p is GoogleNotePoint&{lat:number;lon:number}{
  return usableOpenPoint(p)||p.personalPin===true&&!p.openSource&&!p.placeId&&
    validCoordinates(p);
}
