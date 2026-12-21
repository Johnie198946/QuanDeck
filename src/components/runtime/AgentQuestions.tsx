import {useEffect, useState} from 'react';
import {desktopHost, type AgentInteraction} from '../../integration/desktop';
import {TOOL_LABELS, type ToolId} from '../../integration/contracts';
import {AgentLogo} from '../ui/AgentLogo';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import {RuntimeRequests} from './RuntimeRequests';

type Pending=AgentInteraction & {reply:(answer?:unknown)=>void};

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
  if('permission' in active)return <PermissionDialog key={active.id} {...active}/>;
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

function PermissionDialog({tool,permission,reply}:Extract<Pending,{permission:unknown}>){
  const {choices,summary}=permission;
  const id=tool.toLowerCase() as ToolId;
  const source=TOOL_LABELS[id]??tool;
  const dismiss=()=>reply();
  const firstLine=summary.split('\n',1)[0];
  const short=firstLine.length<=180;
  const detail=short?summary.slice(firstLine.length+1):summary;
  return <ModalDialog className="qd-agent-question qd-agent-approval" aria-label={source+' 请求授权'}
    initialFocus="[data-qd-dismiss]" onDismiss={dismiss}>
    <header>
      <h2><AgentLogo agent={{id,name:source,color:'#64748b'}} size={20}/>{source} 请求授权</h2>
      <DialogCloseButton label="关闭授权请求" onClick={dismiss}/>
    </header>
    <div className="qd-agent-approval-body">
      <p>{short?firstLine:'请核对这次操作的内容和范围。'}</p>
      {detail && <details><summary>查看操作详情</summary><pre tabIndex={0}>{detail}</pre></details>}
      {choices.map(({rule,detailLabel,label},index)=>rule &&
        <details key={index}><summary>{detailLabel||(label.includes('网站')?'查看网站规则':'查看命令规则')}</summary><pre tabIndex={0}>{rule}</pre></details>)}
    </div>
    <footer>
      {choices.map(({label,description},index)=>
        <button type="button" key={index} className="qd-btn ghost"
          title={description} onClick={()=>reply(index)}>{label}</button>)}
      {!choices.some(c=>c.scope==='deny'||c.scope==='cancel') &&
        <button type="button" className="qd-btn ghost" onClick={dismiss}>取消</button>}
    </footer>
  </ModalDialog>;
}
