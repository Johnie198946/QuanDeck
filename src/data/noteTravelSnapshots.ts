import {hashText} from './contentHash';
import type {KnowledgeNote} from './knowledgeNotes';
import type {GoogleNotePoint, PlaceGuide} from './noteMap';
import type {JourneyReply} from './noteTimetable';
import {safeDiscussionUrl} from './discussion';

export type PlaceEvidence = {
  kind:'experience'|'access'|'hours'|'booking';text:string;title:string;url:string;
};
export interface CheckResult {facts:PlaceEvidence[];reason?:string}
function source(value:unknown) {
  const raw=typeof value==='string' && value.length<=2048 && safeDiscussionUrl(value);
  if(!raw)return;
  const url=new URL(raw);
  const domain=url.hostname.replace(/\.$/,'');
  if(url.protocol!=='https:' || url.port || !domain.includes('.') || /^[\d.]+$/.test(domain) || domain.startsWith('[') ||
    /(?:^|\.)(?:local|localhost|internal|lan|test|invalid|onion|maps\.app\.goo\.gl|bing\.com|google\.com|google\.co\.jp)$/iu.test(domain) ||
    [...url.searchParams.keys()].some(key=>/auth|token|secret|password|credential|session|signature|key|^sig$|^code$|^x-amz-/i.test(key)))return;
  url.hash='';
  return url.href;
}
const normalize=(name:string)=>name.normalize('NFKC').trim().toLowerCase();

// Only attach attributed facts for the requested place. Unstructured or
// mismatched replies are inconclusive and must not replace earlier evidence.
export function readPlaceCheck(name:string,answer:string):CheckResult|undefined {
  const start=answer.indexOf('{'),end=answer.lastIndexOf('}');
  if(start<0 || end<=start || answer.length>50000)return;
  let result;
  try {result=JSON.parse(answer.slice(start,end+1));}catch{return;}
  if(typeof result?.name!=='string' || normalize(result.name)!==normalize(name) || !Array.isArray(result.facts))return;
  const facts:PlaceEvidence[]=[];
  for(const item of result.facts.slice(0,20)){
    if(!['experience','access','hours','booking'].includes(item?.kind))continue;
    const text=typeof item.text==='string' && item.text.trim();
    const title=typeof item.title==='string' && item.title.trim();
    const url=source(item.url);
    if(!text || text.length>400 || !title || title.length>240 || !url ||
      facts.some(row=>row.kind===item.kind || row.text===text))continue;
    facts.push({kind:item.kind,text,title,url});
  }
  if(result.facts.length && !facts.length)return;
  const reason=typeof result.reason==='string'?result.reason.trim().slice(0,160):undefined;
  return {facts,reason};
}


export type PlaceCheck = {
  checkedAt:string;
  reason?:string;
  facts:PlaceEvidence[];
  status:'ready'|'empty'|'failed';
};
export type GuideCheck = {
  guide?:PlaceGuide;
  issue?:{message:string;unmatched?:boolean};
};
export type SavedMap = {
  pins:Record<number,{lat:number;lon:number;placeId?:string}>;
  journeys:JourneyReply[];
};
export interface NoteTravelSnapshots {
  places?:Record<string,PlaceCheck>;
  guides?:Record<string,GuideCheck>;
  maps?:Record<string,SavedMap>;
  failedRoutes?:Record<string,true>;
}

export function placeCheckKey({label,address,placeId,lat,lon}:GoogleNotePoint) {
  return hashText(JSON.stringify([label.normalize('NFKC').trim(),address?.trim(),placeId,lat,lon]));
}

// Snapshots belong to the note, not the renderer session or a shared place name.
// Merge into the latest record without changing the author's edit time or body revision.
export async function updateTravelSnapshots(noteId:string,update:(snapshots:NoteTravelSnapshots,note:KnowledgeNote)=>void) {
  const {mutateKnowledge}=await import('./knowledgeStore');
  return mutateKnowledge(library=>{
    const owner=library.notes.find(note=>note.id===noteId && !note.archivedAt);
    if(!owner)throw Error('原笔记已移除，未能保存。');
    update(owner.travelSnapshots??={},owner);
  });
}

export function combinePlaceCheck(previous:PlaceCheck|undefined,result:CheckResult|undefined):PlaceCheck {
  const facts=result?.facts;
  return {
    checkedAt:new Date().toISOString(),
    reason:result?.reason,
    facts:facts?.length ? facts : previous?.facts ?? [],
    status:!facts ? 'failed' : facts.length ? 'ready' : 'empty',
  };
}

type Position=[number,number];
type LegPart={coordinates:Position[];walking:boolean};
function validPair(value:unknown):value is Position {
  if(!Array.isArray(value))return false;
  const [x,y]=value;
  return Number.isFinite(x) && Math.abs(x)<=180 && Number.isFinite(y) && Math.abs(y)<=90;
}
function trace(points:unknown,walking:boolean):LegPart[] {
  if(!Array.isArray(points) || points.length<2 || !points.every(validPair))return [];
  // A preview needs the original endpoints and shape, not the full directions payload.
  const every=Math.ceil(points.length/600);
  const coordinates=points.flatMap(([x,y],i)=>i%every && i!==points.length-1 ? [] :
    [[Number(x.toFixed(6)),Number(y.toFixed(6))] as Position]);
  return [{coordinates,walking}];
}

// Persist only the visible geometry and its attribution. No URLs, iframe sessions,
// credential-bearing provider responses, live fares, photos or route instructions.
export function mapGeometry(journeys:JourneyReply[]):JourneyReply[] {
  return journeys.map(journey=>{
    const routes=Array.isArray(journey?.routes)?journey.routes:[];
    const route=routes.find(r=>Array.isArray(r?.routeLabels) && r.routeLabels.includes('DEFAULT_ROUTE')) ?? routes[0];
    const main=trace(route?.polyline?.geoJsonLinestring?.coordinates,false);
    const pieces=main.length ? main :
      (Array.isArray(route?.legs)?route.legs:[]).flatMap(leg=>(Array.isArray(leg?.steps)?leg.steps:[]).flatMap(step=>{
        if(!step)return [];
        const paths=(step as {geometryPaths?:number[][][]}).geometryPaths;
        return (Array.isArray(paths)?paths:[step.polyline?.geoJsonLinestring?.coordinates]).flatMap(p=>trace(p,step.travelMode==='WALK'));
      }));
    const steps=pieces.map(({coordinates,walking})=>({
      polyline:{geoJsonLinestring:{coordinates}},
      ...(walking && {travelMode:'WALK'}),
    }));
    const source=journey?.source==='Google Maps'?'Google Maps':typeof journey?.source==='string' && journey.source.includes('国土交通省')?'日本国土交通省·铁路数据（2024），CC BY 4.0':undefined;
    return {routes:steps.length?[{legs:[{steps}]}]:[],source,...(steps.length && journey.roadReference===true ? {roadReference:true} : {})};
  });
}

export function validMapPins(pins:unknown,count:number):SavedMap['pins'] {
  const result:SavedMap['pins']={};
  if(!Array.isArray(pins))return result;
  pins.slice(0,count).forEach((pin,i)=>{
    if(!validPair(pin))return;
    const [lon,lat]=pin;
    result[i]={lat,lon};
  });
  return result;
}

export function mergeMap(previous:SavedMap|undefined,next:SavedMap):SavedMap {
  return {
    pins:{...previous?.pins,...next.pins},
    journeys:next.journeys.length ? next.journeys.map((leg,i)=>
      leg.routes.length ? leg : previous?.journeys[i] ?? leg) : previous?.journeys ?? [],
  };
}
