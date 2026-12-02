import {useEffect,useId,useRef,useState} from 'react';
import {ActivityReply} from '../../src/components/deck/ActivityReply';
import {Icon} from '../../src/components/ui/Icon';
import {waitingQuestion} from '../../src/data/derive';
import {latestConclusion} from '../../src/data/discussion';
import type {ProductAttention} from '../../src/data/productAttention';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import type {Snapshot} from '../../src/data/types';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import './project-space-attention.css';

function AttentionCard({snapshot,reminder,onHandle,onOpenTask}:{
  snapshot:Snapshot; reminder:ProductAttention; onHandle:(id:string)=>void;
  onOpenTask:(id:string,itemId?:string)=>void;
}) {
  const {openSourceSession}=useWorkdeck();
  const [replying,setReplying]=useState(false);
  const panelId=useId(),card=useRef<HTMLElement>(null),panel=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(replying) panel.current?.querySelector<HTMLElement>('textarea, input:not([type=hidden])')?.focus({preventScroll:true});
  },[replying]);
  useEffect(()=>{
    if(!replying)return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node && !card.current?.contains(event.target))setReplying(false);};
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[replying]);
  function collapse() { setReplying(false); requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true})); }
  const session=reminder.entry?.sessionId ? snapshot.sessions[reminder.entry.sessionId] : undefined;
  const response=reminder.kind==='question' || reminder.kind==='permission';
  const plan=reminder.planId ? snapshot.ideaPlans?.[reminder.planId] : undefined;
  const decision=plan && (session ? latestConclusion(plan,session.runtime?.scope || 'root') : plan.discussion?.conclusions.at(-1));
  const question=(response && session && waitingQuestion(session,snapshot)) ||
    (decision && !decision.adopted && (decision.open.filter(Boolean).join('\n') || decision.proposed?.filter(Boolean).join('\n') || decision.summary));
  const message=redactRuntimeText(question || reminder.entry?.detail || reminder.detail);
  const task=reminder.taskId ? snapshot.tasks[reminder.taskId] : undefined;
  const child=reminder.taskId && reminder.itemId ? snapshot.orchestrations?.[reminder.taskId]?.items[reminder.itemId] : undefined;
  const title=child?.title || task?.title || reminder.title;
  const canReply=response && !!session;
  const label=reminder.kind==='question' ? '回复' : reminder.action;
  function act() {
    if(canReply) setReplying(true);
    else onHandle(reminder.id);
  }
  return <article className="qsa-card" ref={card} onKeyDown={event=>{if(replying && event.key==='Escape'){event.stopPropagation();collapse();}}}>
    <div className="qsa-copy">
      <div className="qsa-context"><span className="qsa-context-tag" data-kind={reminder.kind}><Icon name={reminder.kind==='question'?'message':reminder.kind==='permission'?'lock':'alert'} size={12}/>{reminder.label}</span>
        {task ? <button type="button" onClick={()=>onOpenTask(task.id,reminder.itemId)} title={'查看任务：'+title}>{title}<Icon name="chevron-right" size={11}/></button> : <span>{title}</span>}
      </div>
      <h3>{message || reminder.title}</h3>
    </div>
    {!replying && <button ref={trigger} className="qsa-act" type="button" onClick={act} aria-expanded={canReply?false:undefined} aria-controls={canReply?panelId:undefined}>
      {label}<Icon name={reminder.kind==='question'?'reply':'arrow-right'} size={14}/>
    </button>}
    {canReply && session && <div className="qsa-inline-reply" hidden={!replying} ref={panel} id={panelId} aria-label={label}>
      <ActivityReply projectDialog session={session} snapshot={snapshot} onOpen={()=>{
        collapse();
        if(!session.source?.sessionId && !session.runtime?.runId && task) onOpenTask(task.id,reminder.itemId);
        else openSourceSession(session.id);
      }} sourceLabel={!session.runtime?.runId && !session.source?.sessionId && reminder.taskId?'查看任务':'打开原会话'}/>
    </div>}
  </article>;
}

export function ProjectSpaceAttention({snapshot,reminders,onHandle,onOpenTask}:{
  snapshot:Snapshot; reminders:ProductAttention[]; onHandle:(id:string)=>void; onOpenTask:(id:string,itemId?:string)=>void;
}) {
  if(!reminders.length) return null;
  return <section className="qsa" aria-label="等我处理">
    <h2>等我处理 <small className="qspace-count">{reminders.length}</small></h2>
    <div className="qsa-cards">{reminders.map(reminder=><AttentionCard key={reminder.id} snapshot={snapshot}
      reminder={reminder} onHandle={onHandle} onOpenTask={onOpenTask}/>)}</div>
  </section>;
}
