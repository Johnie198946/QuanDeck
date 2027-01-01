import {recoverCollectionText} from '../collectionReading';
import { KNOWLEDGE_FILES, type KnowledgeLibrary } from '../knowledgeNotes';
import type { GoogleNotePoint, GoogleNoteRoute } from '../noteMap';
import { projectNoteReceipts } from '../noteReceipts';
import { analysisNoteId } from '../projectAnalysisIdentity';
import type { ChatNote } from '../projectChatRecords';
import {referenceLabel} from '../flightReferenceFare';
import {readFlightItinerary} from '../savedFlight';
import { receiptNarrative } from '../receiptNarrative';
import { createResultReader } from '../resultPresentation';
import { referencedImageIds, tripSourceFromTurn, urlImages, type TripSource } from '../tripPlan';
import type { OutputAttachment, Snapshot } from '../types';
import { notePlaces } from '../maps/readingPlace';
import { clipMap, clipMapPictures, routeClipPictures } from '../maps/tripClipGeography';

// Resolve on every read and CAS retry. Keep the legacy project plan authoritative.
// A conversation is the plan owner only when the project has one unambiguous
// trip. No fallback by title, recency, archived membership or sibling subproject.
export function linkedTripNote(library:KnowledgeLibrary,projectId:string) {
  return linkedTrip(library,projectId,analysisNoteId(projectId),library.notes);
}
function linkedTrip(library:KnowledgeLibrary,projectId:string,id:string,candidates:KnowledgeLibrary['notes']) {
  if(!projectId)return;
  const root=library.notes.find(note=>note.id===id) as ChatNote|undefined;
  if(root?.archivedAt||root?.projectTripPlan||library.deletedNoteIds?.includes(id))return;
  const trips=candidates.filter(n=>n.id!==id&&!n.archivedAt&&n.studio?.kind==='travel'&&
    n.studio.work?.owner?.project===projectId&&!library.deletedNoteIds?.includes(n.id));
  const planned=trips.filter(n=>n.projectTripPlan);
  if(planned.length===1)return planned[0];
  return trips.length===1?trips[0]:undefined;
}

// Read projection only. Collection and analysis fields belong to the project's
// own notebook. Never expose the linked conversation, annotations or attachments.
export function projectTripNote(library:KnowledgeLibrary, projectId:string) {
  return tripView(library,analysisNoteId(projectId),linkedTripNote(library,projectId));
}
function tripView(library:KnowledgeLibrary,id:string,linked:ReturnType<typeof linkedTripNote>) {
  const root=library.notes.find(note=>note.id===id && !note.archivedAt) as ChatNote | undefined;
  if(!linked?.projectTripPlan)return root;
  const {createdAt,updatedAt,revision}=linked;
  const shell:ChatNote=root??{id:linked.id,title:linked.projectTripPlan.title,body:'',createdAt,updatedAt,
    revision,attachments:[],expansions:[],history:[]};
  return {...shell,projectTripPlan:linked.projectTripPlan};
}

export interface CollectedProjectSource extends TripSource {
  kind: 'chat' | 'result' | 'note';
  at: string;
  sourceNoteId?: string;
  quoteId?: string;
  taskId?: string;
  itemId?: string;
  outputId?: string;
  sourceId: string;
  files?: OutputAttachment[];
}

export function collectTripSources(library:KnowledgeLibrary,projectId:string,snapshot?:Snapshot):CollectedProjectSource[] {
  return tripSources(library.notes,projectId,projectTripNote(library,projectId),snapshot);
}
function tripSources(candidates:KnowledgeLibrary['notes'],projectId:string,note:ChatNote|undefined,snapshot?:Snapshot):CollectedProjectSource[] {
  const ids=new Set(note?.projectCollectedReplies ?? []);
  const sources=new Map<string,CollectedProjectSource>();
  for (const turn of note?.projectAnalysisChat ?? []) {
    if (ids.has(turn.id) && turn.reply) sources.set(turn.id,{
      ...tripSourceFromTurn(turn,note?.projectCollectionNames?.[turn.id]),kind:'chat',at:turn.at,sourceId:turn.id,
      files:turn.materials?.flatMap(material=>material.kind==='link'?[]:[material.file]),
    });
  }
  if (snapshot?.project.id===projectId && [...ids].some(id=>id.startsWith('result:'))) {
    const resultReader=createResultReader(snapshot);
    for (const task of Object.values(snapshot.tasks)) {
      for (const {record} of resultReader.entries(task.id,null)) {
        const id='result:'+record.id;
        if (ids.has(id)) sources.set(id,{id,title:note?.projectCollectionNames?.[id] || record.title,text:record.text,
          kind:'result',at:record.at,files:record.attachments,sourceId:record.id,taskId:task.id,itemId:record.itemId,outputId:record.outputId,
          images:(record.attachments ?? []).filter(file=>file.type.startsWith('image/')).map(file=>({name:file.name,file}))});
      }
    }
  }
  const collected=[...ids].reverse().flatMap(id=>sources.get(id) ?? []);
  for (const sourceNote of candidates) {
    if (sourceNote.archivedAt) continue;
    for (const quote of sourceNote.projectQuotes ?? []) {
      if (quote.projectId!==projectId) continue;
      const text=quote.markdown || quote.text;
      const referenced=referencedImageIds(text);
      const files=sourceNote.attachments.filter(file=>referenced.has(file.id));
      collected.push({id:'note:'+JSON.stringify([sourceNote.id,quote.id]),title:sourceNote.title || '笔记片段',text,
        kind:'note',at:quote.at,sourceNoteId:sourceNote.id,sourceId:quote.id,quoteId:quote.id,files,
        images:[...urlImages(text),...files.filter(file=>file.type.startsWith('image/')).map(file=>({name:file.name,file,storageId:KNOWLEDGE_FILES,noteId:sourceNote.id}))]});
    }
  }
  return collected;
}

export type CollectionSource = 'project' | 'note' | 'chat' | 'result';
export interface ProjectCollectionItem {
  /** References an existing project original. Removing a filing must never delete this file. */
  projectFile?:true;
  answerSnapshot?:import('../knowledgeNotes').NoteRecord['answerSnapshot'];
  flight?:Record<string,string>;
  tripMap?:GoogleNoteRoute;
  tripPictures?:TripSource['images'];
  id: string;
  title: string;
  text: string;
  at: string;
  source: CollectionSource;
  noteId?: string;
  noteTitle?: string;
  files?: OutputAttachment[];
  sourceId: string;
  recordId?: string;
  quoteId?: string;
  taskId?: string;
  itemId?: string;
  outputId?: string;
}

// A saved ticket lives in one place at a time. Project its existing fields even
// for older saves, so moving a ticket never changes its folder or duplicates it.
export function savedFlights(note:ChatNote|undefined,projectId:string) {
  const items=new Map<string,ProjectCollectionItem>();
  if(!note)return [];
  const add=(id:string,flight?:Record<string,string>)=>{
    if(!flight || flight.collectionStatus!=='saved' || (flight.sourceProjectId && flight.sourceProjectId!==projectId) || items.has(id))return;
    const ticket=readFlightItinerary(flight);
    if(!ticket)return;
    const {outbound,returning,fare}=ticket;
    const display=fare||ticket.quote?.referenceFare;
    const segments=[...outbound.segments,...returning?.segments??[]];
    const title=[outbound,returning].flatMap(bound=>bound?[bound.segments[0].from+' → '+bound.segments.at(-1)!.to]:[]).join(' · ');
    const text=[
      ...segments.map(s=>[s.airline,s.number,s.departure.replace('T',' '),s.from,'→',s.arrival.replace('T',' '),s.to].join(' ')),
      [display?display.currency+' '+display.price:'价格待核对',fare?fare.priceBasis:ticket.quote?.referenceFare&&referenceLabel(ticket.quote.referenceFare),'已收藏 · 未预订'].filter(Boolean).join(' · '),
    ].join('\n');
    items.set(id,{id:'flight:'+id,sourceId:id,source:'project',title,text,flight,
      taskId:flight.sourceTaskId,noteId:note.id,at:flight.collectedAt || note.updatedAt});
  };
  for(const item of note.projectFlights??[])add(item.id,item.fields);
  for(const item of note.projectTripPlan?.ideas??[])add(item.id,item.flight);
  for(const day of note.projectTripPlan?.days??[])for(const item of day.items)add(item.id,item.flight);
  return [...items.values()];
}

export function projectFileItem(file:OutputAttachment,at=''):ProjectCollectionItem {
  return {id:'attachment:'+file.id,title:file.name,text:'',files:[file],source:'project',sourceId:file.id,projectFile:true,at};
}

export function getProjectSpaceCollection(library:KnowledgeLibrary,projectId:string,snapshot?:Snapshot):ProjectCollectionItem[] {
  return readProjectCollection(library,projectId,snapshot).items;
}

// Resolve one consistent view for this read. The next read, including any
// save retry, must check the current owner and collection again.
// The batch index narrows only trips, quotes and filed records. Resolve
// the canonical notebook and any receipt bindings against the full library.
export function readProjectCollection(library:KnowledgeLibrary,projectId:string,snapshot?:Snapshot,candidates=library.notes) {
  const ownerId=analysisNoteId(projectId);
  const linked=linkedTrip(library,projectId,ownerId,candidates);
  const note=tripView(library,ownerId,linked);
  const items:ProjectCollectionItem[]=tripSources(candidates,projectId,note,snapshot).map(source=>({
    id:'saved:'+source.id, sourceId:source.sourceId, quoteId:source.quoteId, taskId:source.taskId, itemId:source.itemId, outputId:source.outputId, title:source.title, text:source.text, at:source.at, source:source.kind,
    noteId:source.sourceNoteId, noteTitle:source.kind==='note'?source.title:undefined, files:source.files,
  }));
  items.push(...savedFlights(note,projectId));
  let receipts:ReturnType<typeof projectNoteReceipts>|undefined;
  for (const note of candidates) {
    const sights:GoogleNotePoint[]=[];
    const routeClips:ProjectCollectionItem[]=[];
    if (note.archivedAt) continue;
    for (const record of note.records??[]) {
      if (record.project?.id!==projectId) continue;
      const direct=record.origin==='project' && note.id===ownerId;
      const clip=record.receiptSource;
      let map=record.tripMap;
      if(clip && !map){
        let original:string|undefined;
        if(snapshot && clip.projectId===projectId){
          receipts??=projectNoteReceipts([snapshot],library.notes);
          const receipt=receipts.get(note.id)?.flatMap(anchor=>anchor.receipts)
            .find(row=>row.id===clip.receiptId && row.taskId===clip.taskId && row.projectId===clip.projectId);
          if(receipt)original=note.receiptEdits?.[receipt.id] ?? receiptNarrative(receipt.text).body;
        }
        const locations=notePlaces(note.body);
        const city=locations.length===1 ? locations[0].label : undefined;
        map=clipMap(record.body,clip,original,city);
      }
      const item:ProjectCollectionItem={
        id:'record:'+JSON.stringify([note.id,record.id]), sourceId:record.id, recordId:record.id,
        title:record.title.trim() || record.body.trim().split('\n')[0]?.slice(0,100) || record.attachments?.[0]?.name || '未命名记录',
        text:record.answerSnapshot || direct || record.receiptSource ? record.body : recoverCollectionText(record.body,note.expansions??[]),
        answerSnapshot:record.answerSnapshot, at:record.createdAt, source:direct?'project':'note',
        noteId:note.id, noteTitle:direct?undefined:note.title, files:record.attachments,
        ...(map && {tripMap:map,tripPictures:clipMapPictures(map)}),
      };
      items.push(item);
      if(map?.legs?.length)routeClips.push(item);
      else if(map?.stops?.length===1)sights.push(map.stops[0]);
    }
    for(const item of routeClips) {
      if(!item.tripPictures?.length)item.tripPictures=routeClipPictures(item.text,sights);
    }
  }
  // The project owns these files. Never copy their bytes to a notebook or
  // turn them into a saved conversation. A repeated upload with a real hash
  // may already be filed under a custom name with tags and a user memo.
  if(snapshot?.project.id===projectId && !snapshot.project.deletedAt && snapshot.project.attachments?.length){
    const identity=(file:OutputAttachment)=>file.sha256 && JSON.stringify([file.sha256,file.size,file.name]);
    const seen=new Set(items.flatMap(item=>(item.files??[]).map(identity)).filter(Boolean));
    for(const file of snapshot.project.attachments){
      const key=identity(file);
      if(key&&seen.has(key))continue;
      if(key)seen.add(key);
      items.push(projectFileItem(file,snapshot.project.createdAt));
    }
  }
  items.sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0) || a.id.localeCompare(b.id));
  return {note,items,linked};
}
