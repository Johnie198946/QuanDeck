import {useEffect,useMemo,useRef,useState} from 'react';
import type {TaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import type {Origin} from '../../data/chat/catalog';
import {interleaveAnswers} from '../../data/chat/transcript';
import {hasSecret} from '../../data/chat/privacy';
import {useWorkspaceRequest} from './WorkspaceAssistant';

// Only the view combines these answers with the task timeline. A question is
// neither an execution input, a private note, a submission nor a progress update.
export function useTaskQuestions(scope:string,activity:TaskActivity[]){
  const prepare=useWorkspaceRequest();
  const [answers,setAnswers]=useState<{scope:string;rows:(TaskActivity&{after?:string})[]}>({scope,rows:[]});
  const controller=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>controller.current?.abort(),[scope]);
  const events=useMemo(()=>answers.scope===scope&&answers.rows.length
    ?interleaveAnswers(activity,answers.rows):activity,[activity,answers,scope]);
  function ask(text:string,origin:Origin,context?:string){
    const last=events.at(-1),after=activity.at(-1)?.id;
    const query=prepare({area:'task',origin,text,parent:last?.id,context});
    if(!query)return;
    const request=new AbortController(),id=crypto.randomUUID(),at=new Date().toISOString();
    controller.current=request;
    return query({id,signal:request.signal}).then(({text:body,reply})=>{
      request.signal.throwIfAborted();
      const question=hasSecret(text)?'已隐藏可能包含凭据的消息':text;
      setAnswers(current=>({scope,rows:[...current.scope===scope?current.rows:[],
        {id:id+'-question',at,after,actor:'user',kind:'record',title:'提问',body:question},
        {id,after,at:new Date().toISOString(),actor:'agent',kind:'reply',title:reply.provider||'本机',tool:reply.provider||'本机',body},
      ]}));
    }).finally(()=>{if(controller.current===request)controller.current=undefined});
  }
  return {events,ask};
}
export type TaskQuestion=ReturnType<typeof useTaskQuestions>['ask'];
