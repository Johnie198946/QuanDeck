import {createRoot, type Root} from 'react-dom/client';

export type NoteMapView={noteId:string;routeKey:string;variant?:string};
type MapSession={node:HTMLDivElement;root:Root;view:NoteMapView;generation:number};
const maxParked=2;
const parked=new Map<string,MapSession>();
let generation=0;
const listeners=new Set<()=>void>();
export const noteMapGeneration=()=>generation;
export function subscribeNoteMapGeneration(change:()=>void) {
  listeners.add(change);
  return ()=>{listeners.delete(change);};
}
export function invalidateNoteMaps() {
  generation++;
  for(const key of parked.keys())evict(key);
  for(const change of listeners)change();
}
export function retainedNoteMap(key:string) {return parked.has(key);}
export function lastNoteMapView(noteId:string) {
  return Array.from(parked.values()).reverse().find(session=>session.view.noteId===noteId)?.view;
}
export function pruneNoteMaps(noteId:string,routeKeys?:ReadonlySet<string>) {
  for(const [key,{view}] of parked)
    if(view.noteId===noteId && !routeKeys?.has(view.routeKey))evict(key);
}

// Moving a connected subtree with moveBefore preserves its iframe's browsing context.
// appendChild would navigate the single-use map URL again.
type MoveHost=HTMLElement & {moveBefore?:(node:Node,before:Node|null)=>void};
// A locked or failed view has no live map. Reopen it with a fresh silent check.
function liveFrame(session:MapSession) {return session.node.querySelector('iframe[data-note-map-frame]');}

function discard(session:MapSession) {
  session.node.remove();
  // The caller may be in the editor's React commit.
  queueMicrotask(()=>session.root.unmount());
}
function evict(key:string) {
  const entry=parked.get(key);
  if(!entry)return;
  parked.delete(key);
  discard(entry);
}

export function attachNoteMap(slot:MoveHost,key:string,view:NoteMapView):MapSession {
  const entry=parked.get(key);
  if(entry && slot.moveBefore && liveFrame(entry)) {
    parked.delete(key);
    slot.moveBefore(entry.node,null);
    entry.node.hidden=false;
    entry.node.inert=false;
    return entry;
  }
  if(entry)evict(key);
  const node=document.createElement('div');
  node.className='qd-retained-map';
  slot.appendChild(node);
  return {node,root:createRoot(node),view,generation};
}

export function releaseNoteMap(key:string,session:MapSession) {
  const body:MoveHost=document.body;
  if(session.generation!==generation || !body.moveBefore || !session.node.isConnected || !navigator.onLine || !liveFrame(session)) {
    discard(session);return;
  }
  session.node.hidden=true;
  session.node.inert=true;
  body.moveBefore(session.node,null);
  evict(key);
  parked.set(key,session);
  if(parked.size>maxParked)evict(parked.keys().next().value!);
}
