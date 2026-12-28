import type {TravelPhotoRef} from './travelStudio';
import {hasSecret,isLocalOnly} from './chat/privacy';

// The desktop bridge supplies validated rows from a live public response.
// No catalogue, venue fallback, or search result cache in the renderer.
export type AtlasRow={
  name:string;local:string;kind:string;region:string;reason:string;play:string;source:string;
  point:[number,number];photo:TravelPhotoRef;recorded:number;
};
export type AtlasSearch={question:string;area?:string;kind:'chat'|'material'|'suggest'|'near';center?:string};
export type AtlasReply={rows:AtlasRow[];city?:string;unavailable?:boolean;secluded?:boolean;labels?:string[]};
export type AtlasReader=(input:AtlasSearch)=>Promise<AtlasReply>;

export function permittedLookup({kind,question,center}:AtlasSearch){
  if(kind==='near')return !!center;
  return question.length>=2&&question.length<=(kind==='material'?50000:110)&&
    !hasSecret(question)&&!isLocalOnly(question)&&(kind==='material'||!(/https?:|[\r\n]/i.test(question)));
}

export async function lookupTripPlaces(input:AtlasSearch,read?:AtlasReader):Promise<AtlasReply>{
  if(!permittedLookup(input))return {rows:[]};
  try{
    const result=await read?.(input);
    if(result&&Array.isArray(result.rows))return result;
  }catch{/* A transport failure must not become an empty successful search. */}
  return {rows:[],unavailable:true};
}
