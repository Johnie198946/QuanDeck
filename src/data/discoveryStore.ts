import {emptyKnowledge,type KnowledgeLibrary,type KnowledgeNote} from './knowledgeNotes';
import {mutateKnowledge} from './knowledgeStore';
import {discoveryNote} from './tripDiscovery';
import {desktopHost} from '../integration/desktop';

// One in-memory owner for both destination previews and explicit temporary
// conversations. Keep the identity on first deliberate save, never on send.
type Preview={note:KnowledgeNote;visits:number;saving?:Promise<KnowledgeLibrary>;saved?:boolean;beforeSave?:Edit};
const previews=new Map<string,Preview>();
const listeners=new Set<()=>void>();
export const watchDiscovery=(notify:()=>void)=>{listeners.add(notify);return ()=>{listeners.delete(notify)}};
export const readDiscovery=(id?:string)=>id?previews.get(id)?.note:undefined;
export function beginPreview(note:KnowledgeNote,beforeSave?:Edit){
  if(previews.has(note.id))throw Error('临时记录已打开。');
  previews.set(note.id,{note,visits:0,beforeSave});
  return note;
}
export function beginDiscovery(question:string){
  return beginPreview(discoveryNote(crypto.randomUUID(),question));
}

// A late reply to an ended conversation must not fall through to mutateKnowledge.
export function replacePreview(note:KnowledgeNote){
  const preview=previews.get(note.id);
  if(!preview||preview.saving||preview.saved)return false;
  preview.note=note;
  for(const cb of listeners)cb();
  return true;
}

export function visitDiscovery(id:string,stop:()=>void){
  const preview=previews.get(id);
  if(!preview)return;
  preview.visits++;
  return ()=>{
    preview.visits--;
    // React can immediately reattach effects to the same editor.
    queueMicrotask(()=>{
      if(preview.visits||previews.get(id)!==preview)return;
      previews.delete(id);
      const last=preview.note.studio?.turns.at(-1);
      if(last?.result?.shape.places.length)void desktopHost()?.stopAssistant?.(last.id).catch(()=>{});
      if(!preview.saved&&!preview.saving)stop();
      for(const cb of listeners)cb();
    });
  };
}

type Edit=(library:KnowledgeLibrary)=>void;
export async function mutateStudio(id:string,change:Edit,passive=false,mapSave=false):Promise<KnowledgeLibrary>{
  const preview=previews.get(id);
  if(!preview||preview.saved)return mutateKnowledge(change,id,mapSave?{mapSave:id,passive}:undefined);
  if(preview.saving){
    // If saving races a receipt, apply that receipt after the compare succeeds
    // (or back in the preview if it fails). Never replay the Agent request.
    await preview.saving.catch(()=>{});
    return mutateStudio(id,change,passive,mapSave);
  }
  if(passive){
    const library=emptyKnowledge();
    library.notes.push(structuredClone(preview.note));
    change(library);
    preview.note=library.notes[0];
    for(const cb of listeners)cb();
    return library;
  }
  // Insert and apply the first deliberate edit in the same compare. A failed
  // edit or conflicting window cannot leave behind a half-created note.
  preview.saving=mutateKnowledge(library=>{
    if(library.deletedNoteIds?.includes(id)||library.notes.some(n=>n.id===id))throw Error('笔记已变化，请重新打开。');
    preview.beforeSave?.(library);
    library.notes.unshift(structuredClone(preview.note));
    change(library);
  },id,mapSave?{mapSave:id}:undefined);
  try{
    const saved=await preview.saving;
    preview.saved=true;
    return saved;
  }finally{
    delete preview.saving;
  }
}
export function saveDiscovery(id:string){
  const preview=previews.get(id);
  if(preview&&!preview.saved)return preview.saving??mutateStudio(id,()=>{});
}
