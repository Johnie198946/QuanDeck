import {useRef,useState,type ReactNode} from 'react';
import {parallelView,parallelScope,parallelTaskIssue,type ParallelPlan} from '../../data/parallelTask';
import {currentSessionProgress,parallelMilestones} from '../../data/projections/taskExecutionStream';
import {formatInboxTime} from '../../data/projections/agentInboxData';
import {relayReplyRound} from '../../data/relayRound';
import {FlowDrop,FlowTrace} from './FlowArt';
import {canRetryDispatch} from '../../data/dispatchRecovery';
import type {RuntimeCommands} from '../../data/runtimeContracts';
import type {CommandResult,Snapshot,Task} from '../../data/types';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ChatAgent,taskRecipient} from '../chat/ChatAgent';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';
import {ActivityReply} from '../deck/ActivityReply';
import {TaskWorkspace} from '../runtime/TaskWorkspace';
import {useTaskAgents} from './useTaskAgents';
import {ParallelFlow,type FlowNode} from './ParallelFlow';
import {TaskHandoff} from './TaskHandoff';
import {quotaExhausted} from '../../data/relayHandoff';
import {ParallelPlanEditor,parallelPlanIssue} from './ParallelPlanEditor';
import './parallel-task.css';

type Scope={snapshot:Snapshot;task:Task};
type PanelProps=Scope & {related?:ReactNode;history?:ReactNode;renderReply:(text:string)=>ReactNode};
type View=NonNullable<ReturnType<typeof parallelView>>;

export function ParallelTaskSetup({snapshot,task,titleId,name,agents,plan,change,busy,setBusy,close,started}:Scope & {
  titleId:string;name:string;
  agents:ReadonlyMap<string,string>;plan:ParallelPlan;change:(next:ParallelPlan)=>void;
  busy:boolean;setBusy:(value:boolean)=>void;close:()=>void;started:()=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [error,setError]=useState('');
  const pending=useRef(false);
  const issue=parallelPlanIssue(plan,agents) || parallelTaskIssue(snapshot,task,true);
  const start=async()=>{
    if(pending.current || busy || issue)return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const runtime=api as Partial<RuntimeCommands>;
      if(!runtime.runParallelTask)throw Error('请在桌面版中连接 Agent。');
      const result=await runtime.runParallelTask(snapshot.project.id,task.id,{
        kind:'start',expectedScope:parallelScope(snapshot,task),plan,
      });
      await refreshProjects();
      if(!result.groupId)throw Error(result.message || '未能派发，请核对连接。');
      started();
      toast(result.message || '分工已保存');
    }catch(cause){setError(cause instanceof Error?cause.message:'请在任务中核对派发状态。');}
    finally{pending.current=false;setBusy(false);}
  };
  return <>
    <header className="qd-parallel-title">
      <button className="qd-parallel-dismiss" disabled={busy} type="button" aria-label="取消分工" onClick={close}><Icon name="chevron-left" size={19}/></button>
      <h2 id={titleId}>并行分工</h2>
    </header>
    <div className="qd-parallel-scroll">
      <div className="qd-parallel-subject">
        <span><Icon name="folder" size={14}/>{snapshot.project.name}</span>
        <strong>{name}</strong>
      </div>
      <ParallelPlanEditor agents={agents} plan={plan} busy={busy} change={next=>{change(next);setError('');}}/>
    </div>
    <footer className="qd-parallel-controls">
      {(error || issue && agents.size>=2) && <p role="alert">{error||issue}</p>}
      <button type="button" className="qd-parallel-action" disabled={busy} onClick={close}>取消</button>
      {agents.size>=2 && <button className="qr-primary-action" type="button" disabled={busy||!!issue} onClick={()=>void start()}>
        <Icon name="plane" size={16}/>{busy?'正在派发…':'并行派发 '+plan.assignments.length+' 份'}
      </button>}
    </footer>
  </>;
}

export function ParallelTaskPanel(props:PanelProps) {
  const view=parallelView(props.snapshot,props.task);
  return view ? <Team key={view.group.id} {...props} view={view}/> : null;
}

function Team({snapshot,task,view,renderReply,related,history}:PanelProps & {view:View}) {
  const {api,refreshProjects,toast,openSourceSession}=useWorkdeck();
  const {group,rows,sources,omitted,stamp,ready,merge}=view;
  const runtime=api as typeof api & Partial<RuntimeCommands>;
  const [selection,select]=useState<number>();
  const [target,setTarget]=useState<{sessionId:string;agentId:string}>();
  const [expanded,expand]=useState(false);
  const {available}=useTaskAgents(snapshot);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const closed=!!(task.manualClosure || task.completion || snapshot.collaboration?.tasks[task.id]?.archived);
  const frozen=!!group.merge || closed;
  const missing=rows.filter(row=>omitted.includes(row.member.id)).map(row=>row.name).join('、');
  const execute=async(command:()=>Promise<CommandResult>|undefined)=>{
    if(pending.current || closed)return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const result=await command();
      await refreshProjects();
      if (!result?.ok) throw Error(result?.message || '未收到有效回执，请核对进展。');
      if (result.message) toast(result.message);
    }catch(cause){setError(cause instanceof Error?cause.message:'请在原会话核对状态。');}
    finally{pending.current=false;setBusy(false);}
  };
  const attempt=(sessionId:string)=>void execute(()=>runtime.runParallelTask?.(snapshot.project.id,task.id,
      {kind:'retry',groupId:group.id,sessionId}));
  const delivered=!!merge && !!relayReplyRound(merge);
  const members=rows.map(({member,session,name,label,round,retryable},i)=>{
    const agent=snapshot.agents.find(a=>a.id===member.agentId);
    const rt=session?.runtime;
    const stopped=!!rt?.stoppedConfirmed;
    const live=rt?.runId && session?.dispatchPhase==='acknowledged' && !stopped && !frozen;
    const unknown=session?.dispatchPhase==='unknown';
    const chosen=target?.sessionId===session?.id?target?.agentId:undefined;
    const choose=(agentId:string)=>setTarget({sessionId:member.sessionId,agentId});
    const picker=!busy&&!frozen&&!unknown&&session&&!session.linkedAsHistory&&!rt?.request&&
      !Object.keys(rt?.requests??{}).length&&!rt?.controlPending&&['paused','cancelled','failed'].includes(session.status)
      ?taskRecipient(snapshot,available,member.agentId,chosen??'',choose):undefined;
    const step=session && live && !round && session.status==='running' && !rt.request ? currentSessionProgress(session) : undefined;
    const tone=round?'done':retryable||unknown||rt?.request||session?.status==='paused'?'attention':'running';
    return <section key={member.sessionId} className="qd-parallel-member" aria-label={'分工 '+(i+1)+' · '+name}>
      {selection===i && <div className="qd-member-record">
        <header>
          <span className="qd-parallel-logo">{agent && <ChatAgent author={name} recipient={picker}><AgentLogo agent={agent} tool={rt?.connection.tool} size={25}/></ChatAgent>}</span>
          <span className="qd-member-about">
            <strong>{name}</strong>
            <span className="qd-parallel-role">{member.instruction}</span>
            {step && (step.stage || step.amount) && <small>{[step.stage,step.amount].filter(Boolean).join(' · ')}</small>}
            {member.adjustment && <small>{member.adjustment}</small>}
            {rt?.predecessorSessionId && <small>接续 {snapshot.agents.find(a=>a.id===snapshot.sessions[rt.predecessorSessionId!]?.agentId)?.name||'上次执行'} 的进度</small>}
          </span>
          <span data-tone={tone} className="qd-parallel-state">{round?<Icon name="check-circle" size={15}/>:<i/>}{label}</span>
          <button className="qd-parallel-action" type="button" aria-label="收起分工记录" onClick={()=>select(undefined)}><Icon name="close" size={16}/></button>
        </header>
        <div className="qd-member-body">
          {round && <div className="qd-member-answer">{renderReply(round.reply)}</div>}
          {rt?.taskWorkspace && <TaskWorkspace workspace={rt.taskWorkspace}/>}
          <div className="qd-parallel-tools">
            {!!rt?.runId && session?.source && <button className="qd-parallel-action" type="button"
              onClick={()=>openSourceSession(session.id)}><Icon name="external" size={14}/>查看会话</button>}
            {live && !round && <button className="qd-parallel-action" type="button" disabled={busy||!!rt.controlPending}
              onClick={()=>void execute(()=>runtime.controlSession?.(member.sessionId,'cancel'))}>取消此分工</button>}
            {session?.tokens!=null && <span className="qd-parallel-usage">{session.tokens.toLocaleString()} tokens</span>}
          </div>
          {round && !frozen && !stopped && session && <details className="qd-member-follow"><summary>追问 {name}</summary>
            <ActivityReply key={round.id} session={session} snapshot={snapshot} projectDialog onOpen={()=>openSourceSession(session.id)}/>
          </details>}
        </div>
      </div>}
      {!frozen && session && <ActivityReply key={rt?.runId} session={session} snapshot={snapshot} projectDialog requestsOnly
        onOpen={()=>openSourceSession(session.id)}/>}
      {!frozen && session && (session.failure || retryable || unknown || session.status==='paused'||!!picker) && <div className="qd-member-recovery">
        <span role="status">{name} · {quotaExhausted(session)?'额度已用完':session.failure||label}</span>
        {!unknown && <TaskHandoff session={session} agents={available} identities={snapshot.agents} busy={busy} value={chosen} onChange={choose}
          transfer={id=>void execute(()=>runtime.handoffSession?.(session.id,id))}/>}
        {retryable ? <button className="qd-parallel-action" type="button" disabled={busy}
          onClick={()=>attempt(member.sessionId)}><Icon name="refresh" size={14}/>重试此分工</button>
        : unknown ? <button className="qd-parallel-action" type="button" disabled={busy}
          onClick={()=>void execute(()=>api.reconcile(session.id))}>核对受理状态</button>
        : !round && session.status==='paused' && <button className="qd-parallel-action" type="button" disabled={busy}
          onClick={()=>void execute(()=>runtime.controlSession?.(member.sessionId,'resume'))}>继续执行</button>}
      </div>}
    </section>;
  });
  const coordinator=snapshot.agents.find(a=>a.id===group.coordinatorId)?.name||group.coordinatorId;
  const memory=<div className="qd-team-references"><details className="qd-parallel-context">
    <summary><Icon name="folder" size={15}/>项目记忆 · {snapshot.project.name}<Icon name="chevron-down" size={14}/></summary>
    {task.routing?.mode==='auto' && <p>自动安排 · {task.routing.reason}
      {task.routing.planner && <> · {task.routing.planner.tool} 判断分工{task.routing.planner.actualTokens!=null && ' · '+task.routing.planner.actualTokens+' tokens'}</>}</p>}
    {task.routing?.criteria?.map((criterion,index)=><p key={index}>核对项 {index+1} · {criterion}</p>)}
    {group.review && <p>{group.review.receipt.tool} 已检查分工回复{rows.some(r=>r.member.revision) && '，已提出补做要求'}</p>}
    {rows.map(row=><MemoryReceipt key={row.member.id} snapshot={snapshot} task={task} name={row.name} sessionId={row.session?.id}/>)}
    {merge && <MemoryReceipt snapshot={snapshot} task={task} name="汇总" sessionId={merge.id}/>}
  </details>{related}</div>;
  const milestones=parallelMilestones(snapshot,view);
  const lead=rows.find(row=>row.member.agentId===group.coordinatorId && !row.member.initialAgentId) ??
    rows.find(row=>row.member.agentId===group.coordinatorId);
  const nodes:FlowNode[]=rows.map(({member,name,session,label,source})=>{
    const blocked=!session || session.failure || session.runtime?.request || session.runtime?.disconnected ||
      session.dispatchPhase==='unknown' || session.dispatchPhase==='rejected' ||
      ['failed','cancelled','paused','waiting_permission','waiting_reply'].includes(session.status);
    const active=!frozen && !blocked && session?.dispatchPhase==='acknowledged' && session.status==='running' && !session.runtime?.stoppedConfirmed;
    return {key:member.id,agentId:member.agentId,name,lead:member.id===lead?.member.id,
      assignment:member.instruction,...(active && !source ? currentSessionProgress(session) : {}),
      state:source?'ready':blocked?'blocked':active?'running':'waiting',
      caption:!source && quotaExhausted(session)?'额度不足':active && member.revision?'补做中':label};
  });
  const collecting=!!merge && !closed && merge.dispatchPhase==='acknowledged' &&
    (merge.status==='running'||merge.status==='queued') && !merge.runtime?.disconnected;
  const notice=collecting && !milestones.some(row=>row.kind==='merge') ? coordinator+' 正在核对并整理结果' :
    !group.merge && ready && !group.attention ? '正在核对各份结果' : '';
  const flow=<>
    <ParallelFlow nodes={nodes} selected={selection} onSelect={i=>select(selection===i?undefined:i)}
      collecting={collecting} archived={delivered}
      title={collecting?'正在汇总':task.routing?.mode==='auto'?'自动分工':'并行分工'} detail={'已回复 '+sources.length+' / '+rows.length}/>
    {(notice || !!group.merge?.overlaps?.length) && <div className="qf-advice" role="status">
      {notice && <span><Icon name="merge" size={15}/>{notice}</span>}
      {!!group.merge?.overlaps?.length && <span>已对照 {group.merge.overlaps.length} 处同名文件</span>}
    </div>}
    {group.merge && missing && <p>未收到 {missing} 的回复，汇总时已注明。</p>}
    {members}
    {milestones.length>0 && <Milestones events={milestones}/>}
    {memory}
  </>;
  const attention=group.attention?.stamp===stamp && group.attention.message;
  return <section className="qd-parallel qd-parallel-progress" aria-label="并行分工进展">
    {frozen&&!collecting?<details className="qd-parallel-history" onToggle={e=>expand(e.currentTarget.open)}><summary>
      <span className="qd-parallel-logos">{rows.filter((row,i)=>rows.findIndex(r=>r.member.agentId===row.member.agentId)===i).map(({member})=>{
        const agent=snapshot.agents.find(a=>a.id===member.agentId);
        return agent && <AgentLogo agent={agent} size={18} key={member.id}/>;
      })}</span>
      {delivered && <span className="qf-receipt" aria-hidden="true">
        <FlowTrace receipts={rows.map(row=>!!row.source)}/><FlowDrop received/>
      </span>}
      <span>查看分工与过程</span>
      <span className="qf-returned">{sources.length} 份回复{!delivered && group.merge?' · '+coordinator+' 汇总':''}</span>
      <Icon name="chevron-down" size={15}/></summary>
      {expanded && <>{flow}{history}</>}</details>:<div className="qd-team-scroll">{flow}</div>}
    {attention && !closed && <div className="qd-member-recovery"><span role="alert">{attention}</span>
      {ready && !merge && <button type="button" className="qd-parallel-action" disabled={busy}
        onClick={()=>void execute(()=>runtime.runParallelTask?.(snapshot.project.id,task.id,{kind:'merge',groupId:group.id,
          coordinatorId:rows.find(r=>r.source&&r.member.agentId===group.coordinatorId)?.member.agentId ?? rows.find(r=>r.source)!.member.agentId,
          expectedSources:stamp,allowPartial:!!omitted.length}))}>继续整理</button>}
    </div>}
    {!closed && merge && ['failed','paused','cancelled'].includes(merge.status) &&
      <TaskHandoff key={merge.id} agents={available} identities={snapshot.agents} session={merge} busy={busy} transfer={id=>void execute(()=>runtime.handoffSession?.(merge.id,id))}/>}
    {!closed && merge && canRetryDispatch(merge) && <button type="button" className="qd-parallel-action" disabled={busy}
      onClick={()=>attempt(merge.id)}>重试汇总</button>}
    {!closed && merge?.dispatchPhase==='unknown' && <button type="button" className="qd-parallel-action" disabled={busy}
      onClick={()=>void execute(()=>api.reconcile(merge.id))}>核对汇总受理状态</button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

const time=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
function Milestones({events}:{events:ReturnType<typeof parallelMilestones>}) {
  const [all,showAll]=useState(false);
  const rows=all?events:events.slice(0,3);
  const day=new Date(events[0].at).toDateString();
  return <section className="qd-team-milestones" aria-label="分工动态">
    <header><h3>分工动态</h3>
      {events.length>3 && <button type="button" aria-expanded={all} onClick={()=>showAll(!all)}>
        {all?'收起':'全部 '+events.length+' 条'}<Icon name="chevron-down" size={13}/>
      </button>}
    </header>
    <ol>{rows.map(row=>{
      const date=new Date(row.at);
      return <li key={row.key} data-kind={row.kind}>
        <time dateTime={row.at} title={formatInboxTime(row.at)}>{date.toDateString()===day?time.format(date):formatInboxTime(row.at)}</time>
        <span aria-hidden="true"><Icon name={row.kind==='reply'?'check':row.kind==='step'?'chart':row.kind==='split'?'plane':'merge'} size={12}/></span>
        <div><strong>{row.label}</strong>{row.detail&&<span title={row.detail}>{row.detail}</span>}</div>
      </li>;
    })}</ol>
  </section>;
}

function MemoryReceipt({snapshot,task,name,sessionId}:Scope & {name:string;sessionId?:string}){
  const session=sessionId && snapshot.sessions[sessionId];
  const pin=session && session.runtime?.projectInputPin;
  if(!pin || pin.projectId!==snapshot.project.id || pin.taskKey!==task.id) return <p>{name} · 记忆范围待核对</p>;
  const scope=[pin.hasGoal && '项目目标',pin.rules.length && pin.rules.length+' 条规则',
    pin.inputIds.length && pin.inputIds.length+' 条输入',pin.fileIds.length && pin.fileIds.length+' 个文件',
    pin.handoffs?.length && pin.handoffs.length+' 项前置成果',pin.annotationIds?.length && pin.annotationIds.length+' 条批注',
  ].filter(Boolean).join('、');
  const version=pin.indexHash===task.parallel?.memoryHash?'初始版本':'更新版本';
  return <p><strong>{name}</strong> · {session.dispatchPhase==='acknowledged'?'已发送':'已准备'}{version}{scope?' · '+scope:''}</p>;
}
