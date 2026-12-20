import {useEffect,useRef} from 'react';
import type {Origin} from '../../data/chat/catalog';
import type {ConversationArea} from '../../data/chat/commands';
import {useWorkspaceRequest} from './WorkspaceAssistant';

// One-shot reply forms already own their pending state and feedback slot.
// Never turn a read into a review decision, execution receipt or task input.
export function useFormQuestion(scope:string,area:ConversationArea='task'){
  const prepare=useWorkspaceRequest();
  const pending=useRef<AbortController|undefined>(undefined);
  const parent=useRef<string|undefined>(undefined);
  useEffect(()=>()=>{pending.current?.abort();parent.current=undefined},[scope]);
  function ask(text:string,origin:Origin,context?:string,explicitOnly=false){
    const request=prepare({area,text,origin,context,parent:parent.current,explicitOnly});
    if(!request){parent.current=undefined;return}
    const id=crypto.randomUUID(),controller=new AbortController();
    pending.current=controller;
    return request({id,signal:controller.signal}).then(answer=>{
      controller.signal.throwIfAborted();
      parent.current=id;
      return {...answer,id};
    }).finally(()=>{if(pending.current===controller)pending.current=undefined});
  }
  return {ask,clear:()=>{parent.current=undefined}};
}
