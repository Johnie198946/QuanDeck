import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {desktopHost, type AgentInteraction} from '../../integration/desktop';
import {TOOL_LABELS, type ToolId} from '../../integration/contracts';
import type {StudioFollowUp} from '../../data/travelStudio';
import {AgentGate} from './AgentGate';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import {RuntimeRequests} from './RuntimeRequests';
import {useQuestionDraft} from './QuestionSteps';
// The main window also renders requests, rich replies and progress.
import './runtime-console.css';

type Pending=AgentInteraction & {reply:(answer?:unknown)=>void};
type Form=Extract<Pending,{questions:unknown}>;
type SlotProps={
  id:string;
  followUp?:StudioFollowUp;
  canReply?:boolean;
  onReply?:(answers:{index:number;value:string}[])=>void;
};
type Slot=SlotProps & {node:HTMLDivElement};

// Only visible conversations register slots. A public async card has one
// React identity across the live port, the save and the finished message.
let slots=new Map<string,Slot>();
const listeners=new Set<()=>void>();
const watch=(change:()=>void)=>{listeners.add(change);return ()=>{listeners.delete(change)}};
const snapshot=()=>slots;
function publish(id:string,slot?:Slot){
  slots=new Map(slots);
  if(slot)slots.set(id,slot);
  else slots.delete(id);
  listeners.forEach(fn=>fn());
}

export function StudioQuestionSlot({id,followUp,canReply,onReply}:SlotProps){
  const ref=useRef<HTMLDivElement>(null);
  const reply=useRef(onReply);
  useLayoutEffect(()=>{reply.current=onReply},[onReply]);
  useLayoutEffect(()=>{
    const node=ref.current!;
    publish(id,{id,node,followUp,canReply,onReply:values=>reply.current?.(values)});
    return ()=>{if(slots.get(id)?.node===node)publish(id)};
  },[id,followUp,canReply]);
  return <div className="qd-studio-question-slot" ref={ref}/>;
}

// A settled async card can only submit an ordinary user message or be
// dismissed locally. It has no path back to an expired RPC or approval.
function savedForm(slot:Slot,followUp:StudioFollowUp):Form{
  const {questions}=followUp;
  return {id:followUp.id,studioRequestId:slot.id,followUpId:followUp.id,tool:'codex',optional:true,questions,
    reply:input=>{
      if(!slot.canReply||slots.get(slot.id)!==slot)return;
      const {answers}=input as {answers:Record<string,{answers:string[]}>};
      const values=questions.flatMap(({id},index)=>{
        const value=answers[id]?.answers[0]?.trim();
        return value?[{index,value}]:[];
      });
      slot.onReply?.(values);
    }};
}

const formKey=(form:Form)=>form.studioRequestId&&form.followUpId?
  JSON.stringify([form.studioRequestId,form.followUpId]):form.id;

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
  const visible=useSyncExternalStore(watch,snapshot);
  const slot=active?.studioRequestId?visible.get(active.studioRequestId):undefined;
  const forms=[];
  if(active&&(slot||!permission))
    forms.push(<Question key={formKey(active)} active={active} slot={slot?.node}/>);
  for(const view of visible.values()){
    if(!view.followUp||view===slot)continue;
    const form=savedForm(view,view.followUp);
    forms.push(<Question key={formKey(form)} active={form} slot={view.node} saved waiting={!view.canReply}/>);
  }
  return <>
    {forms}
    {permission&&<PermissionDialog key={permission.id} {...permission}/>}
  </>;
}

function Question({active,slot,waiting=false,saved=false}:{active:Form;slot?:HTMLDivElement;waiting?:boolean;saved?:boolean}){
  const draft=useQuestionDraft();
  const id=formKey(active);
  const dismiss=()=>active.reply(active.optional?{answers:Object.fromEntries(active.questions.map(q=>[q.id,{answers:[]}]))}:undefined);
  const close=active.optional?'跳过':'取消回答';
  const form=<RuntimeRequests steps={active.studioRequestId && active.optional ? {...draft,waiting,saved} : undefined}
      optional={active.optional} onSkip={dismiss} requests={[{id,kind:'question',prompt:'',questions:active.questions}]}
      runId={id} tool={active.tool} inline compact busy={false} onOpenPermissions={()=>{}}
      onControl={async(action,value)=>{
        const result=value as {requestId:string;answer:unknown};
        if(waiting||action!=='reply'||result.requestId!==id||!result.answer)return false;
        active.reply(result.answer);
        return true;
      }}/>;
  if(slot&&!slot.closest('[hidden]'))return createPortal(
    <div className="qd-agent-question" aria-label="Agent 提问" role="group">{form}</div>,slot,id);
  return <ModalDialog key={id} className="qd-agent-question" aria-label="Agent 提问" initialFocus="[data-qd-dismiss]" onDismiss={dismiss}>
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
