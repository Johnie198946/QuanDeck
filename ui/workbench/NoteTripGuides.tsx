import {useMemo,useState} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {Snapshot} from '../../src/data/types';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {ReceiptAnchor} from '../../src/data/noteReceipts';
import {Icon} from '../../src/components/ui/Icon';
import {getProjectSpaceCollection} from './projectSpaceCollectionData';
import {analysisNoteId} from './projectAnalysisNotes';
import {projectTripSummary,workspaceNoteTemplate} from './projectSpaceGuideData';
import { deferredView } from '../../src/components/layout/PageRenderBoundary';

const TripPlanner = deferredView('行程', () => import('./TripPlanner').then(m => m.TripPlanner), 'panel');

export function useNoteTrips(note:KnowledgeNote,anchors:ReceiptAnchor[],projects:Snapshot[]) {
  const {library}=useKnowledgeLibrary();
  return useMemo(()=>{
    const linked=new Set([
      ...(note.records??[]).map(record=>record.project?.id),
      ...(note.projectQuotes??[]).map(quote=>quote.projectId),
      ...anchors.flatMap(anchor=>[anchor.acknowledged?.projectId,...anchor.receipts.map(row=>row.projectId),...(anchor.sources??[]).map(source=>source.projectId)]),
    ]);
    return projects.flatMap(snapshot=>{
      const project=snapshot.project,id=project.id,owner=analysisNoteId(id);
      if(note.id!==owner && !linked.has(id))return [];
      const trip=projectTripSummary(library.notes.find(row=>row.id===owner&&!row.archivedAt));
      if(workspaceNoteTemplate(snapshot,getProjectSpaceCollection(library,id,snapshot),!!trip)!=='travel')return [];
      return [{snapshot,destination:trip?.destination??'ideas'}];
    });
  },[note,anchors,projects,library]);
}

export function NoteTripGuides({trips,calendar=false}:{trips:ReturnType<typeof useNoteTrips>;calendar?:boolean}) {
  const [opened,setOpened]=useState<string>();
  if(calendar){
    const trip=trips.find(({snapshot})=>snapshot.project.id===opened)??trips[0];
    if(!trip)return <p className="qr-reading-empty">这篇笔记没有关联的旅行行程。</p>;
    return <>{trips.length>1 && <label>选择行程<select aria-label="选择行程" value={trip.snapshot.project.id} onChange={e=>setOpened(e.target.value)}>
      {trips.map(({snapshot})=><option key={snapshot.project.id} value={snapshot.project.id}>{snapshot.project.name}</option>)}</select></label>}
      <TripPlanner key={trip.snapshot.project.id} snapshot={trip.snapshot} entry={null} placement="note-calendar"/></>;
  }
  return <>{trips.map(({snapshot,destination})=>{
    const {id,name}=snapshot.project;
    return <section key={id} className="qn-trip-guide">
      <button type="button" className="qn-trip-toggle" aria-expanded={opened===id} onClick={()=>setOpened(opened===id?undefined:id)}>
        <Icon name="bookmark" size={16}/><strong>{name} · 行程攻略</strong><Icon name={opened===id?'chevron-down':'chevron-right'} size={15}/>
      </button>
      {opened===id && <TripPlanner snapshot={snapshot} entry={null} placement="note" initialDestination={destination} onClose={()=>setOpened(undefined)}/>}
    </section>;
  })}</>;
}
