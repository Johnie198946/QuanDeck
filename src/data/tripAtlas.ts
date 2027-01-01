import {timingOn,durationText,referenceTrip,type ReferenceTrip} from '../../desktop/app/travel-timing.mjs';
import type {StudioPlace,StudioResult,TravelPhotoRef,TravelProfile} from './travelStudio';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {placeSources} from '../../desktop/app/travel-sources.mjs';

// The desktop bridge supplies validated rows from a live public response.
// No catalogue, venue fallback, or search result cache in the renderer.
export type VenueTiming={
  checked:number;
  visit?:{low:number;high:number;scope:string;source:string};
  gate?:{scope:string;source:string;closed:string[];periods:GateHours[]};
  sailing?:{scope:string;source:string;closed:string[];periods:{from:string;to:string;departures:string[]}[]};
  access?:{from:string;to:string;line?:string;mode:'walk'|'bus'|'car'|'boat'|'train';minutes:number;source:string}[];
  notice?:{from:string;to:string;text:string;source:string};
};
export type GateHours={from:string;to:string;open:string;close:string;last?:string;cutoff?:'entry'|'ticket'};
export type VisitLocation={
  scope:'site'|'gate'|'area'|'access'|'context';
  label:string;xy:[number,number];system:'WGS84'|'GCJ02';source:string;
};
export type VisitNotes={
  checked:number;food:string;activity:string;transit:string;stay:string;caution:string;
  references:[string,string][];
  location?:VisitLocation;
  gallery?:[string,string];
};
export type AtlasRow={
  tips?:string;address?:string;hours?:string;localPicturesOnly?:true;
  timing?:VenueTiming;
  name:string;local:string;kind:string;region:string;reason:string;play:string;source:string;
  point?:[number,number];photo?:TravelPhotoRef|null;recorded:number;
};
export type VisitCard={
  catalog?:string;
  intro?:{text:string;source:string;credit:string;license?:string;adapted?:boolean};
  photo?:TravelPhotoRef;
  dining?:{city:string;name:string;branch:string;site:string;menu:string;checked:string;
    scope:'branch'|'shared'|'description';description:string};
};
export type AtlasSearch={food?:boolean;anchor?:[number,number];question:string;area?:string;kind:'chat'|'material'|'suggest'|'near'|'guide'|'visit'|'receipt'|'catalog'|'photos';revision?:number;page?:number;center?:string;nearPage?:number;noteId?:string;requestId?:string};
export type AtlasIssue='denied'|'limited'|'timeout'|'unavailable';
export type PlacePhotoAddition={source:string;name:string;region:string;photo?:TravelPhotoRef;photoSource?:string;scene?:TravelProfile['streetScene']};
export type AtlasReply={rows:AtlasRow[];notice?:string;fromMap?:boolean;additions?:PlacePhotoAddition[];issue?:AtlasIssue;supplement?:VisitCard;guide?:VisitNotes;city?:string;around?:string;nextPage?:number;named?:boolean;unrecognized?:boolean;nextNearPage?:number;route?:string[];missing?:string[];unavailable?:boolean;secluded?:boolean;labels?:string[];
  receipt?:Pick<StudioResult,'noteId'|'requestId'|'revision'|'shape'|'ground'|'catalog'>};
export type AtlasReader=(input:AtlasSearch)=>Promise<AtlasReply>;

export function permittedLookup({kind,question,center,area,page}:AtlasSearch){
  if(page!==undefined&&(kind!=='catalog'||!Number.isSafeInteger(page)||page<0))return false;
  if(kind==='visit')return !!area&&area.length<=64&&!hasSecret(area)&&!isLocalOnly(area)&&
    question.length>=2&&question.length<=64&&!hasSecret(question)&&!isLocalOnly(question)&&
    !/https?:|[\r\n@]/i.test(question+area);
  if(kind==='near')return !!center;
  if(kind==='guide')return !!center&&center.startsWith('https://')&&center.length<=1200&&
    !!area&&area.length<=64&&!hasSecret(area)&&!isLocalOnly(area)&&
    question.length>=2&&question.length<=78&&!hasSecret(question)&&!isLocalOnly(question)&&
    !/https?:|[\r\n@]/i.test(question+area);
  if(question.length<2||question.length>(kind==='material'?50000:110)||hasSecret(question)||
    kind!=='material'&&/https?:|[\r\n]/i.test(question))return false;
  if(!isLocalOnly(question))return true;
  // Only a typed, public map search may use this short source prefix.
  // Notes, context and every other lookup retain the local-only boundary.
  if(kind!=='catalog'||!/^(?:仅|只)查本机(?:地图)?[\s，,]/u.test(question.trim()))return false;
  const access=placeSources(question);
  return access.open&&!access.cloud;
}

export async function lookupTripPlaces(input:AtlasSearch,read?:AtlasReader):Promise<AtlasReply>{
  if(!permittedLookup(input))return {rows:[]};
  try{
    const result=await read?.(input);
    if(result&&Array.isArray(result.rows))return result;
  }catch{/* A transport failure must not become an empty successful search. */}
  return {rows:[],unavailable:true};
}

export const timingEndpoint=(p:StudioPlace)=>({name:p.name,country:p.region.split('·')[0],timing:p.profile.timing});

// A saved set has no user-defined order. Show a single sourced example,
// with its direction visible, without treating the set as a booked route.
export function selectedConnection(places:StudioPlace[]){
  const endpoints=places.filter(p=>p.profile.timing?.access?.length).map(timingEndpoint);
  let longest:ReferenceTrip|undefined;
  for(const a of endpoints)for(const b of endpoints){
    if(a===b)continue;
    const ref=referenceTrip(a,b);
    if(ref&&(!longest||ref.minutes>longest.minutes))longest=ref;
  }
  return longest;
}

// Separate membership from sequence. A heart saves a place, not a date,
// route, room or ticket. Only sum the explicitly sourced visit ranges.
export function selectionTime(places:StudioPlace[]){
  const costs=places.map(p=>timingOn(p.profile.timing)?.visit);
  const known=costs.filter((cost):cost is NonNullable<typeof cost>=>!!cost);
  const low=known.reduce((n,c)=>n+c.low,0),high=known.reduce((n,c)=>n+c.high,0);
  return {low,high,known:known.length,total:places.length,
    label:known.length?(known.length===places.length?'停留':known.length+' 处停留')+'约 '+durationText(low)+(low===high?'':' – '+durationText(high)):'',
    pending:places.length-known.length};
}
