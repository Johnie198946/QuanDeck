import {useEffect, useState} from 'react';
import {desktopHost, type RuntimeRequest} from '../../integration/desktop';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import {RuntimeRequests} from './RuntimeRequests';

type Pending={id:string;tool:string;questions:RuntimeRequest['questions'];reply:(answer?:unknown)=>void};

/** Each window owns its queue. Source cancellation also removes a queued form. */
export function AgentQuestions(){
  const [pending,setPending]=useState<Pending[]>([]);
  useEffect(()=>desktopHost()?.onAgentQuestion?.((question,reply)=>{
    if(question.closed===true){
      setPending(queue=>queue.filter(item=>item.id!==question.id));
    }else if(reply){
      setPending(queue=>[...queue,{...question,reply}]);
    }
  }),[]);
  const active=pending[0];
  if(!active)return null;
  const dismiss=()=>active.reply();
  return <ModalDialog key={active.id} className="qd-agent-question" aria-label="Agent 提问" initialFocus="[data-qd-dismiss]" onDismiss={dismiss}>
    <DialogCloseButton label="取消回答" onClick={dismiss}/>
    <RuntimeRequests requests={[{id:active.id,kind:'question',prompt:'',questions:active.questions}]}
      runId={active.id} tool={active.tool} inline compact busy={false} onOpenPermissions={()=>{}}
      onControl={async(action,value)=>{
        const result=value as {requestId:string;answer:unknown};
        if(action!=='reply'||result.requestId!==active.id||!result.answer)return false;
        active.reply(result.answer);
        return true;
      }}/>
    <button type="button" className="qd-btn ghost" onClick={dismiss}>取消回答</button>
  </ModalDialog>;
}
