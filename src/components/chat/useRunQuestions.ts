import {useEffect,useMemo,useRef,useState} from 'react';
import {workspaceConversation} from '../../state/assistantThread';
import {createDesktopDataSource} from '../../data/desktopRepository';
import {hasSecret} from '../../data/chat/privacy';
import {settingsFor} from '../../data/chat/settings';
import type {DesktopHost,RuntimeRunView} from '../../integration/desktop';

export type RunMessage=RuntimeRunView['events'][number]&{provider?:string;after?:string};

// The separate run window must render immediately, even when the workbench
// cannot load. Only an explicit lookup needs a snapshot. Keep it out of the
// protocol event stream that determines approval, acceptance and execution.
export function useRunQuestions(host:DesktopHost,runId:string){
  const [answers,setAnswers]=useState<RunMessage[]>([]);
  const request=useRef<AbortController|undefined>(undefined);
  useEffect(()=>{setAnswers([]);return ()=>request.current?.abort()},[runId]);
  const prepare=useMemo(()=>workspaceConversation(async()=>{
    const api=createDesktopDataSource(host);
    return {api,host,snap:await api.load()};
  },async action=>{
    if(!host.openWorkspaceDestination)throw Error('当前窗口无法打开该功能。');
    if('changes' in action){
      const tool=settingsFor(action.text)[0];
      if(!tool||hasSecret(action.text))throw Error('请在设置里核对这项修改。');
      return host.openWorkspaceDestination({tool,text:action.text});
    }
    if('call' in action)return host.openWorkspaceDestination(action.call);
    const {target}=action;
    return host.openWorkspaceDestination(target.page==='settings'?{tool:target.section}:target);
  }),[host,runId]);
  function ask(run:RuntimeRunView,text:string,parent?:string,after?:string){
    const query=prepare({area:'task',text,parent,context:run.title,origin:{
      projectId:run.projectId??run.workflow?.projectId,taskId:run.taskId??run.workflow?.taskId,itemId:run.workItemId,agentConnectionId:run.connectionId
    }});
    if(!query)return;
    const id=crypto.randomUUID(),at=new Date().toISOString(),controller=new AbortController();
    request.current=controller;
    return query({id,signal:controller.signal}).then(answer=>{
      controller.signal.throwIfAborted();
      const question=hasSecret(text)?'已隐藏可能包含凭据的消息':text;
      setAnswers(rows=>[...rows,
        {id:id+'-user',at,after,message:{id:id+'-user',role:'user',text:question}},
        {id,after,at:new Date().toISOString(),provider:answer.reply.provider||'本机',message:{id,role:'agent',text:answer.text}},
      ]);
    }).finally(()=>{if(request.current===controller)request.current=undefined});
  }
  return {answers,ask};
}
