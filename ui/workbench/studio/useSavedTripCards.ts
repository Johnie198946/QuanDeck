import {useEffect,useMemo,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {missingTripCards} from '../../../src/data/tripPlaceScope';
import type {Studio} from '../../../src/data/travelStudio';
import type {AtlasReply} from '../../../src/data/tripAtlas';

// Keep an old notebook's saved text, version, selection and itinerary intact.
// An overlay belongs only to the same unedited response in this workspace.
export function useSavedTripCards(studio:Studio,noteId:string,running:boolean){
  // Only restore the reply that was already here when opening the note.
  // Don't race a live search, or retry it immediately after a timeout.
  const opened=useRef({noteId,turn:running?undefined:studio.turns.at(-1)?.result?.requestId});
  if(opened.current.noteId!==noteId)opened.current={noteId,turn:running?undefined:studio.turns.at(-1)?.result?.requestId};
  const missing=useMemo(()=>missingTripCards(studio,noteId),[studio,noteId]);
  const bound=missing&&missing.result;
  const binding=bound?JSON.stringify([noteId,bound.requestId,bound.revision,bound.shape,bound.ground]):'';
  const requestId=bound?bound.requestId:undefined;
  const [restored,setRestored]=useState<{binding:string;receipt:AtlasReply['receipt']}>();
  useEffect(()=>{
    const read=desktopHost()?.travelPlaces;
    if(!read||!binding||!requestId||running||opened.current.turn!==requestId||restored?.binding===binding)return;
    let open=true;
    // Rapid navigation and remounts should not produce duplicate requests.
    const timer=setTimeout(()=>{
      void read({kind:'receipt',question:'',noteId,requestId}).then(({receipt})=>{
        if(open&&receipt?.noteId===noteId&&receipt.requestId===requestId)setRestored({binding,receipt});
      }).catch(()=>{ /* A missing picture must not block the saved answer. */ });
    },80);
    return ()=>{open=false;clearTimeout(timer)};
  },[binding,noteId,requestId,running,restored]);
  return useMemo(()=>{
    const receipt=restored?.binding===binding&&restored.receipt;
    if(!bound||!receipt||receipt.revision!==bound.revision)return studio;
    return {...studio,turns:studio.turns.map(t=>t.result===bound?{...t,result:{...bound,...receipt}}:t)};
  },[studio,binding,restored,bound]);
}
