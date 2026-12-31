import {placeSources} from '../../desktop/app/travel-sources.mjs';
import {alongRouteIdeas,areaOf} from '../../desktop/app/travel-query.mjs';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {outsideTrip,privateTripText,sameTripRequest} from './tripContinuity';
import type {Studio,StudioTurn} from './travelStudio';

const safe=(q:string)=>q&&!hasSecret(q)&&!outsideTrip(q)&&!isLocalOnly(q);
const plain=(t:StudioTurn,manual=false)=>['ideas','explore','consult'].includes(t.mode)&&
  !t.stopped&&!t.dismissed&&!t.error&&!t.reference&&!t.workspace&&!t.direct&&!t.media&&!t.imageCount&&!t.originalId&&
  !t.work&&!t.operation&&(!t.channel||manual&&t.channel==='travel')&&!t.bookingFor&&!t.replyTo&&!t.interpret&&!t.continuation&&!t.impact;

// Resolve a local filter only from this trip's own words. Never use a
// generated answer, a project title, an attachment or an imported note.
export function tripSearchArea(s:Studio){
  if(s.kind!=='travel')return '';
  const destination=s.trip?.destination;
  if(destination)return areaOf(destination)||destination;
  if(s.fromExisting)return '';
  const seed=safe(s.seed)?areaOf(s.seed):'';
  if(seed)return seed;
  for(let i=s.turns.length-1;i>=0;i--){
    const t=s.turns[i];
    if(t.result&&sameTripRequest(s,t)&&plain(t)&&safe(t.question)){
      const area=areaOf(t.question);
      if(area)return area;
    }
  }
  // An unknown destination is not permission to drop the requested area.
  return /想去|打算去|准备去|计划去/.test(s.seed)&&!/^我?想去(?:小众|冷门)?温泉[。！]?$/u.test(s.seed)?s.seed:'';
}

// For an explicit “当地” search, a recent destination named by the
// traveller is more useful than the country on the cover. Never inherit
// generated prose, another project, or a turn from before an edit.
export function catalogArea(s:Studio){
  if(s.kind!=='travel')return '';
  for(let i=s.turns.length-1;i>=0;i--){
    const turn=s.turns[i];
    if(!sameTripRequest(s,turn)||!plain(turn,true)||turn.expansion||!safe(turn.question))continue;
    const area=areaOf(turn.question);
    if(area)return area;
  }
  return areaOf(tripSearchArea(s));
}

// A validated plan may reuse only exact public visits from its completed
// days. This never authorizes a topic query or a lookup of the whole brief.
export function tripStopScope(s:Studio,t:StudioTurn){
  return s.kind==='travel'&&s.turns.at(-1)===t&&sameTripRequest(s,t)&&t.mode==='plan'&&!!safe(t.question)&&
    !t.stopped&&!t.dismissed&&!t.result&&!t.error&&!t.work&&!t.bookingFor&&!t.operation&&!t.workspace&&
    !t.reference&&!t.originalId&&!t.media&&!t.imageCount&&!t.channel&&!t.direct&&!t.interpret&&!t.impact&&
    !s.clips?.length&&!s.collected?.length&&!s.work?.refs?.length;
}

// The grid can still show earlier picks after a follow-up. Only consecutive
// completed public lookups for this trip qualify, with one receipt's total
// place budget. Crossing a private or unrelated turn ends the scan.
export function savedTripCardBatches(s:Studio,noteId:string){
  type Result=NonNullable<StudioTurn['result']>;
  const batches:{result:Result;places:Result['shape']['places']}[]=[];
  if(s.kind!=='travel'||s.clips?.length||s.collected?.length||s.work?.refs?.length)return batches;
  let remaining=36;
  for(let i=s.turns.length-1;i>=0&&remaining>0;i--){
    const t=s.turns[i],r=t.result;
    if(!t.dialogue||!r||!placeSources(t.question).cloud||!plain(t)||!sameTripRequest(s,t)||!safe(t.question)||
      !r.catalog?.lookup||r.requestId!==t.id||r.noteId!==noteId||r.mode!==t.mode||
      !r.sourceIds?.includes(noteId+'@'+r.revision)||!r.shape.places.length||r.shape.places.length>remaining)break;
    // A saved denial or rate limit must not become a new automatic read.
    const issue=r.catalog.partial??r.catalog.lookup;
    if(issue==='denied'||issue==='limited')break;
    remaining-=r.shape.places.length;
    const pending=issue==='timeout'&&Array.isArray(r.catalog.pendingStops)?r.catalog.pendingStops:undefined;
    const places=r.shape.places.filter(row=>{
      if(pending&&!pending.includes(row[0]))return false;
      const profile=r.shape.profiles.find(p=>p.id===row[0]);
      return !row[5]&&profile&&!profile.catalogAt&&!profile.photos.length&&!profile.photoLinks?.length&&
        !profile.address&&!profile.mapMarker;
    });
    if(places.length)batches.push({result:r,places});
  }
  return batches;
}

// The itinerary action without an explicit ID still requires the last turn.
export function missingTripCards(s:Studio,noteId:string,requestId=s.turns.at(-1)?.id){
  return savedTripCardBatches(s,noteId).find(b=>b.result.requestId===requestId);
}

// This gate authorizes no network operation. Only the committed latest turn
// may supply a read-only query after a decision or for a guest search.
export function tripPlaceScope(s:Studio,t:StudioTurn){
  if(s.kind!=='travel'||s.turns.at(-1)!==t||!sameTripRequest(s,t)||!plain(t)||t.result||t.candidates||
    t.fillItinerary||t.acceptedDraftId||!safe(t.question)||
    t.question.length>110&&(!alongRouteIdeas(t.question)||t.question.length>640||privateTripText(t.question)))return;
  let origin=t;
  if(t.expansion){
    if(t.mode!=='ideas'||t.updateView!=='ideas'||
      !['再推荐一些没看过的地点。','再推荐一批没看过的地点，每处一句玩法。'].includes(t.question))return;
    const base=s.turns.slice(0,-1).reverse().find(item=>!item.expansion);
    const batch=base?.result??base?.candidates;
    if(!base||!batch?.catalog?.search||batch.requestId!==base.id||!sameTripRequest(s,base)||
      !plain(base)||!safe(base.question)||(base.basedOnPlan??0)!==(t.basedOnPlan??0))return;
    origin=base;
  }
  return {question:origin.question,area:tripSearchArea(s),more:!!t.expansion};
}
