import {useCallback, useEffect, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {desktopHost, type AgentInteraction} from '../../integration/desktop';
import {TOOL_LABELS, type ToolId} from '../../integration/contracts';
import {AgentGate} from './AgentGate';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import {RuntimeRequests} from './RuntimeRequests';
import {useQuestionDraft} from './QuestionSteps';

type Pending=AgentInteraction & {reply:(answer?:unknown)=>void};

// A question belongs to a single window and turn. When its conversation is
// off screen the same form remains reachable through the regular dialog.
const slots=new Map<string,HTMLDivElement>();
const listeners=new Set<()=>void>();
const watch=(change:()=>void)=>{listeners.add(change);return ()=>{listeners.delete(change)}};
export function StudioQuestionSlot({id}:{id:string}){
  const attach=useCallback((node:HTMLDivElement|null)=>{
    if(!node)return;
    slots.set(id,node);
    listeners.forEach(fn=>fn());
    return ()=>{
      if(slots.get(id)===node)slots.delete(id);
      listeners.forEach(fn=>fn());
    };
  },[id]);
  return <div className="qd-studio-question-slot" ref={attach}/>;
}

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
  const permission=pending.find(item=>'permission' in item);
  const active=pending.find(item=>'questions' in item);
  const slot=useSyncExternalStore(watch,()=>active?.studioRequestId?slots.get(active.studioRequestId):undefined);
  return <>
    {active&&(slot||!permission)&&<Question key={active.id} active={active} slot={slot}/>}
    {permission&&<PermissionDialog key={permission.id} {...permission}/>}
  </>;
}

function Question({active,slot}:{active:Extract<Pending,{questions:unknown}>;slot?:HTMLDivElement}){
  // This component survives the move between the thread and its modal.
  const draft=useQuestionDraft();
  const dismiss=()=>active.reply(active.optional?{answers:Object.fromEntries(active.questions.map(q=>[q.id,{answers:[]}]))}:undefined);
  const close=active.optional?'跳过':'取消回答';
  const form=<RuntimeRequests steps={active.studioRequestId && active.optional ? draft : undefined} optional={active.optional} onSkip={dismiss} requests={[{id:active.id,kind:'question',prompt:'',questions:active.questions}]}
      runId={active.id} tool={active.tool} inline compact busy={false} onOpenPermissions={()=>{}}
      onControl={async(action,value)=>{
        const result=value as {requestId:string;answer:unknown};
        if(action!=='reply'||result.requestId!==active.id||!result.answer)return false;
        active.reply(result.answer);
        return true;
      }}/>;
  if(slot&&!slot.closest('[hidden]'))return createPortal(
    <div className="qd-agent-question" aria-label="Agent 提问" role="group">{form}</div>,slot,active.id);
  return <ModalDialog key={active.id} className="qd-agent-question" aria-label="Agent 提问" initialFocus="[data-qd-dismiss]" onDismiss={dismiss}>
    <DialogCloseButton label={close} onClick={dismiss}/>
    {form}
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
      <h2><AgentGate tool={id} source={source}/>{source} 请求授权</h2>
      <DialogCloseButton label="关闭授权请求" onClick={dismiss}/>
    </header>
    <div className="qd-agent-approval-body">
      <p>{short?firstLine:'请核对这次操作的内容和范围。'}</p>
      {detail && <details><summary>查看操作详情</summary><pre tabIndex={0}>{detail}</pre></details>}
      {choices.map(({rule,detailLabel,label},index)=>rule &&
        <details key={index}><summary>{detailLabel||(label.includes('网站')?'查看网站规则':'查看命令规则')}</summary><pre tabIndex={0}>{rule}</pre></details>)}
    </div>
    <footer>
      {choices.map(({label,description,scope},index)=>
        <button type="button" key={index} className="qd-btn ghost" data-scope={scope} aria-description={description}
          title={description} onClick={()=>reply(index)}>{label}</button>)}
      {!choices.some(c=>c.scope==='deny'||c.scope==='cancel') &&
        <button type="button" className="qd-btn ghost" onClick={dismiss}>取消</button>}
    </footer>
  </ModalDialog>;
}
