import {useEffect,useMemo,useRef,useState} from 'react';
import {desktopHost} from '../../../src/integration/desktop';
import {savedTripCardBatches} from '../../../src/data/tripPlaceScope';
import type {Studio} from '../../../src/data/travelStudio';
import type {AtlasReply} from '../../../src/data/tripAtlas';

type Receipt=NonNullable<AtlasReply['receipt']>;

// Capture saved responses at open. Only an exact read cut short by the
// client's own deadline may finish in the current view, once per request.
export function useSavedTripCards(studio:Studio,noteId:string,running:boolean){
  const batches=useMemo(()=>savedTripCardBatches(studio,noteId).map(({result})=>({
    result,binding:JSON.stringify([noteId,result.requestId,result.revision,result.shape,result.ground,result.catalog])
  })),[studio,noteId]);
  const opened=useRef<{noteId:string;bindings:Set<string>;tried:Set<string>}|undefined>(undefined);
  if(opened.current?.noteId!==noteId)
    opened.current={noteId,bindings:new Set(running?[]:batches.map(b=>b.binding)),tried:new Set()};
  const {bindings:initial,tried}=opened.current;
  const [restored,setRestored]=useState(new Map<string,Receipt>());
  const saved=batches.filter(({binding,result})=>{
    if(initial.has(binding))return true;
    const c=result.catalog;
    return result===studio.turns.at(-1)?.result&&(c?.partial??c?.lookup)==='timeout'&&
      Array.isArray(c?.pendingStops)&&c.pendingStops.length>0;
  });
  const queue=JSON.stringify(saved.map(b=>[b.result.requestId,b.result.revision]));
  useEffect(()=>{
    const read=desktopHost()?.travelPlaces;
    if(!read||running||!saved.length)return;
    let open=true;
    // Share the existing three-worker transport budget across all replies.
    // An empty or failed lookup cannot starve an older set of visible cards.
    const timer=setTimeout(async()=>{
      for(const {result,binding} of saved){
        if(!open)return;
        const {requestId,revision}=result;
        if(tried.has(requestId))continue;
        tried.add(requestId);
        try{
          const {receipt}=await read({kind:'receipt',question:'',noteId,requestId});
          if(open&&receipt?.noteId===noteId&&receipt.requestId===requestId&&receipt.revision===revision)
            setRestored(prev=>new Map([...prev].filter(([key])=>batches.some(b=>b.binding===key))).set(binding,receipt));
        }catch{ /* A missing picture must not block the saved answer. */ }
      }
    },80);
    return ()=>{open=false;clearTimeout(timer)};
  },[queue,noteId,running,initial,tried]);
  return useMemo(()=>{
    const updates=new Map(batches.flatMap(({binding,result})=>{
      const receipt=restored.get(binding);
      return receipt?[[result,{...result,...receipt}] as const]:[];
    }));
    if(!updates.size)return studio;
    return {...studio,turns:studio.turns.map(t=>{
      const result=t.result&&updates.get(t.result);
      return result?{...t,result}:t;
    })};
  },[studio,batches,initial,restored]);
}
