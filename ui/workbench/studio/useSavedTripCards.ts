import {useEffect,useMemo,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {savedTripCardBatches} from '../../../src/data/tripPlaceScope';
import type {Studio} from '../../../src/data/travelStudio';
import type {AtlasReply} from '../../../src/data/tripAtlas';

type Receipt=NonNullable<AtlasReply['receipt']>;

// View-only enrichment. Capture the saved responses at open, never start a
// second lookup for the live turn or reapply a response after an edit.
export function useSavedTripCards(studio:Studio,noteId:string,running:boolean){
  const batches=useMemo(()=>savedTripCardBatches(studio,noteId).map(({result})=>({
    result,binding:JSON.stringify([noteId,result.requestId,result.revision,result.shape,result.ground,result.catalog])
  })),[studio,noteId]);
  const opened=useRef<{noteId:string;bindings:Set<string>;tried:Set<string>}|undefined>(undefined);
  if(opened.current?.noteId!==noteId)
    opened.current={noteId,bindings:new Set(running?[]:batches.map(b=>b.binding)),tried:new Set()};
  const {bindings:initial,tried}=opened.current;
  const [restored,setRestored]=useState(new Map<string,Receipt>());
  const saved=batches.filter(b=>initial.has(b.binding));
  const queue=JSON.stringify(saved.map(b=>b.result.requestId));
  useEffect(()=>{
    const read=desktopHost()?.travelPlaces;
    if(!read||running||!saved.length)return;
    let open=true;
    // Share the existing three-worker transport budget across all replies.
    // An empty or failed lookup cannot starve an older set of visible cards.
    const timer=setTimeout(async()=>{
      for(const {result,binding} of saved){
        if(!open)return;
        if(tried.has(binding))continue;
        tried.add(binding);
        const {requestId,revision}=result;
        try{
          const {receipt}=await read({kind:'receipt',question:'',noteId,requestId});
          if(open&&receipt?.noteId===noteId&&receipt.requestId===requestId&&receipt.revision===revision)
            setRestored(prev=>new Map([...prev].filter(([key])=>initial.has(key))).set(binding,receipt));
        }catch{ /* A missing picture must not block the saved answer. */ }
      }
    },80);
    return ()=>{open=false;clearTimeout(timer)};
  },[queue,noteId,running,initial,tried]);
  return useMemo(()=>{
    const updates=new Map(batches.flatMap(({binding,result})=>{
      const receipt=initial.has(binding)&&restored.get(binding);
      return receipt?[[result,{...result,...receipt}] as const]:[];
    }));
    if(!updates.size)return studio;
    return {...studio,turns:studio.turns.map(t=>{
      const result=t.result&&updates.get(t.result);
      return result?{...t,result}:t;
    })};
  },[studio,batches,initial,restored]);
}
