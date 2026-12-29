import {blankNote,type KnowledgeLibrary} from './knowledgeNotes';
import {studioMethodPlan} from './requestMethods';
import {studioInput} from './studioIntents';
import {newStudio,studioContext,type StudioRequest} from './travelStudio';
import {tripOwner} from './tripContinuity';

export function discoveryNote(id:string,question:string){
  return {...blankNote(id),title:question.slice(0,36),body:question,studio:newStudio(question,true)};
}

// The desktop rebuilds the one permitted, unowned turn from the author's text.
// No renderer-supplied history, scope or reference enters a temporary lookup.
export function admitDiscovery(input:StudioRequest){
  const {noteId,requestId,question}=input;
  const allowed=new Set(['discovery','noteId','requestId','mode','revision','question','dialogue','context','agentConnectionId']);
  if(input.discovery!==true||input.mode!=='ideas'||input.dialogue!==true||input.revision!==1||
    ![noteId,requestId].every(id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))||
    Object.entries(input).some(([key,value])=>value!==undefined&&!allowed.has(key))||
    typeof question!=='string'||question!==question.trim()||question.length>64||!studioInput(question).discovery)
    throw Error('请从首页或帮你记重新探索地点。');
  const note=discoveryNote(noteId,question),s=note.studio;
  s.turns.push({id:requestId,agentConnectionId:input.agentConnectionId,mode:'ideas',question,dialogue:true,at:note.createdAt,tripOwner:tripOwner(s),
    basedOnBrief:0,basedOnPlan:0,methodPlan:studioMethodPlan(s,question,{mode:'ideas'})});
  return {note,context:studioContext(note,'ideas',undefined,question)};
}

// Never let a preview act as a fallback for an archived or deleted note.
export function discoverySource(library:KnowledgeLibrary|undefined,preview:ReturnType<typeof discoveryNote>){
  if(library?.deletedNoteIds?.includes(preview.id))return;
  const saved=library?.notes.find(n=>n.id===preview.id);
  if(!saved)return preview;
  if(!saved.archivedAt&&saved.studio?.turns.some(t=>t.id===preview.studio.turns[0].id))return saved;
}
