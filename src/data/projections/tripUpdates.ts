import type {KnowledgeNote} from '../knowledgeNotes';
import {catalogSummary} from '../tripCatalog';
import type {StudioTurn} from '../travelStudio';
import {sameTripRequest} from '../tripContinuity';
import {checkScopes,findingLead,findingStatus,findingSummary,turnFocus} from '../tripRecheck';
import {serviceNames} from '../tripBookings';

export const tripUpdateId=(note:string,id:string)=>JSON.stringify(['trip',note,id]);
export function currentUpdate(note:KnowledgeNote,t:StudioTurn){
  return !!t.updateView&&!!note.studio&&sameTripRequest(note.studio,t)&&!t.dismissed&&!t.stopped&&
    (!t.result||t.result.noteId===note.id&&t.result.requestId===t.id)&&
    (!(t.operation||t.bookingFor)||t.basedOnPlan===(note.projectTripPlan?.revision??0));
}
export function updateTitle(t:StudioTurn){
  const focus=turnFocus(t);
  return focus?checkScopes[focus.scope]+'核对':t.bookingFor?serviceNames[t.bookingFor.category]+'推荐':
    t.updateView==='schedule'?'行程核对':t.updateView==='map'?'第 '+t.operation?.day+' 天路线核对':
    t.originalId?'素材识别':t.updateView==='explore'?'地点探索':'旅行想法';
}
export function updateSummary(t:StudioTurn){
  if(t.error)return '未完成 · '+t.error;
  if(t.findings)return findingSummary(t.findings);
  const s=t.result?.shape;
  if(t.result?.catalog?.reused&&!t.addedPlaces)return (t.result.catalog.providers?.length===2?'':'已')+catalogSummary(t.result.catalog);
  if(t.addedPlaces!==undefined)return t.addedPlaces?'新增 '+t.addedPlaces+' 处地点':'这次没有新增地点';
  if(t.bookingFor?.category==='transport'&&s?.legs.length)return '收到 '+s.legs.length+' 段交通建议';
  return s?.check.length?s.check.length+' 项待确认':'查看核对结果';
}
// Keep a link to the existing turn. A read marker never acknowledges an
// external booking, a project task, or an itinerary alternative.
export function tripUpdates(note:KnowledgeNote){
  if(note.studio?.kind!=='travel'||note.archivedAt)return [];
  const read=new Set(note.readReceiptIds);
  const handled=new Set<string>();
  return [...note.studio.turns].reverse().flatMap(t=>{
    if(!currentUpdate(note,t)||!t.result&&!t.error)return [];
    if(t.originalId&&!note.studio?.collected?.some(m=>m.id===t.originalId&&!m.archived))return [];
    const id=tripUpdateId(note.id,t.id);
    const category=JSON.stringify([t.updateView,turnFocus(t)?.stamp,t.bookingFor,t.originalId,t.operation?.day]);
    const needsAttention=!handled.has(category)&&!!(t.error||t.findings?.some(f=>findingStatus(f)!=='same')||t.result?.shape.check.length||
      t.result?.alternatives?.length);
    handled.add(category);
    const lead=t.findings&&findingLead(t.findings);
    return [{id,turn:t.id,at:t.result?.at??t.at,heading:updateTitle(t),title:[lead,updateSummary(t)].filter(Boolean).join(' · '),unread:needsAttention&&!read.has(id)}];
  });
}
export const unreadTripCount=(n:KnowledgeNote)=>tripUpdates(n).filter(row=>row.unread).length;
