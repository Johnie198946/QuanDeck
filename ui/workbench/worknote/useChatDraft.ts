import {useLayoutEffect,useMemo} from 'react';
import {isChannel} from '../../../src/data/chat/channels';
import {sessionValues} from '../../../src/integration/protectedStorage';
import type {ChatDraft} from './Chat';

function restore(key:string):ChatDraft{
  try{
    const d=JSON.parse(sessionValues.getItem(key)||'null');
    if(typeof d?.text==='string'&&(d.channel===undefined||isChannel(d.channel)))return d;
  }catch{/* Private session. */}
  return {text:''};
}

// One store per mounted note. The composer observes each edit. The paper only
// observes marks. Commands always take their snapshot from read(), never from
// the delayed reading preview or the last encrypted session write.
function createDraft(key:string){
  const initial=restore(key);
  let snapshot={draft:initial,preview:initial};
  const listeners=new Set<()=>void>();
  let timer:number|undefined,deadline=0;
  function subscribe(listener:()=>void){
    listeners.add(listener);
    return ()=>{listeners.delete(listener)};
  }
  function publish(draft:ChatDraft,preview:ChatDraft){
    snapshot={draft,preview};
    listeners.forEach(listener=>listener());
  }
  function update(d:ChatDraft){
    clearTimeout(timer);
    timer=undefined;
    try{
      if(d.text||d.action||d.channel||d.direct||d.quote||d.remarks?.length)
        sessionValues.setItem(key,JSON.stringify(d));
      else sessionStorage.removeItem(key);
    }catch{/* Keep editing in memory. */}
    publish(d,d);
  }
  function flush(){
    if(timer!==undefined)update(snapshot.draft);
  }
  function type(text:string){
    const d={...snapshot.draft,text};
    if(!text)return update(d);
    const now=performance.now();
    if(timer===undefined)deadline=now+1500;
    clearTimeout(timer);
    timer=window.setTimeout(flush,Math.min(240,Math.max(0,deadline-now)));
    publish(d,snapshot.preview);
  }
  return {initial,subscribe,read:()=>snapshot.draft,view:()=>snapshot,marks:()=>snapshot.draft.remarks,update,type,flush};
}

export function useChatDraft(noteId:string){
  const store=useMemo(()=>createDraft('work.draft.'+noteId),[noteId]);
  useLayoutEffect(()=>{
    const hide=()=>{if(document.hidden)store.flush()};
    window.addEventListener('pagehide',store.flush);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      window.removeEventListener('pagehide',store.flush);
      document.removeEventListener('visibilitychange',hide);
      store.flush();
    };
  },[store]);
  return store;
}
