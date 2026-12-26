import { localValues } from '../../../src/integration/protectedStorage';
import {hashText} from '../../../src/data/contentHash';
import {createRoot, type Root} from 'react-dom/client';

export type NoteMapView={noteId:string;routeKey:string;variant?:string;inline?:boolean;sequence?:boolean};
type MapSession={node:HTMLDivElement;root:Root;view:NoteMapView;generation:number};
// Inline cards come and go while reading. They must not displace a sidebar
// when the reader returns from another note or from the library.
const maxSidebars=2;
const maxInline=1;
const parked=new Map<string,MapSession>();
// Remember only explicit choices across launches. Never persist a frame URL,
// coordinates, credentials or a note's text as a UI preference.
const selectionKey='quandeck.note-map-selection.v1';
const selected=new Map<string,string>();
try {
  const entries:unknown=JSON.parse(localValues.getItem(selectionKey) ?? '[]');
  if(Array.isArray(entries))for(const row of entries.slice(-64)){
    if(Array.isArray(row) && row.length===2 && row.every(value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)))
      selected.set(row[0],row[1]);
  }
} catch { /* Map selection still works in memory. */ }
function saveSelections(){
  try {
    if(selected.size)localValues.setItem(selectionKey,JSON.stringify([...selected]));
    else localStorage.removeItem(selectionKey);
  } catch { /* Local preferences may be disabled. */ }
}
export function rememberRoute(noteId:string,routeKey?:string){
  const id=hashText(noteId);
  if(!selected.delete(id) && !routeKey)return;
  if(routeKey)selected.set(id,hashText(routeKey));
  if(selected.size>64)selected.delete(selected.keys().next().value!);
  saveSelections();
}
export function chosenRoute(noteId:string,options:readonly {key:string}[]) {
  const selection=selected.get(hashText(noteId));
  return selection && options.find(item=>hashText(item.key)===selection)?.key;
}
let generation=0;
const listeners=new Set<()=>void>();
export const noteMapGeneration=()=>generation;
export function subscribeNoteMapGeneration(change:()=>void) {
  listeners.add(change);
  return ()=>{listeners.delete(change);};
}
export function invalidateNoteMaps() {
  generation++;
  selected.clear();
  saveSelections();
  for(const key of parked.keys())evict(key);
  for(const change of listeners)change();
}
export function lastNoteMapView(noteId:string) {
  return Array.from(parked.values()).reverse().find(session=>!session.view.inline && session.view.noteId===noteId)?.view;
}
export function pruneNoteMaps(noteId:string,routeKeys?:ReadonlySet<string>) {
  if(!routeKeys)rememberRoute(noteId);
  for(const [key,{view}] of parked)
    if(view.noteId===noteId && (!routeKeys || !view.inline && !routeKeys.has(view.routeKey)))evict(key);
}

// Moving a connected subtree with moveBefore preserves its iframe's browsing context.
// appendChild would navigate the single-use map URL again.
type MoveHost=HTMLElement & {moveBefore?:(node:Node,before:Node|null)=>void};
// A locked or failed view has no live map. Reopen it with a fresh silent check.
function liveFrame(session:MapSession) {
  return session.node.querySelector('iframe[data-note-map-frame], [data-map-opening]');
}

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
  const layer=view.sequence && !parked.has(key) && Array.from(parked).reverse().find(([,session])=>
    session.view.noteId===view.noteId && session.view.inline===view.inline && session.view.sequence &&
    session.node.querySelector('iframe[data-note-map-frame][data-replaceable]'));
  const prior=layer?layer[0]:key;
  const entry=parked.get(prior);
  if(entry && slot.moveBefore && liveFrame(entry)) {
    parked.delete(prior);
    entry.view=view;
    slot.moveBefore(entry.node,null);
    entry.node.hidden=false;
    entry.node.inert=false;
    return entry;
  }
  if(entry)evict(prior);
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
  const inline=!!session.view.inline;
  const peers=Array.from(parked).filter(([,entry])=>!!entry.view.inline===inline);
  if(peers.length>(inline?maxInline:maxSidebars)){
    // A note may have several non-replaceable views. Prefer the most
    // recent view of each note before giving a second slot to any one.
    const duplicate=peers.find(([,older],i)=>peers.slice(i+1).some(([,newer])=>older.view.noteId===newer.view.noteId));
    evict((duplicate ?? peers[0])[0]);
  }
}
