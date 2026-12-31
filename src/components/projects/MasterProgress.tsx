import {useRef,useState,type RefObject} from 'react';
import {masterRecord} from '../../data/projections/masterRecord';
import {NODE_ROUNDS,retainedText,verdictLabels,type Assessment} from '../../data/semanticRouting';
import type {RuntimeCommands} from '../../data/runtimeContracts';
import type {Snapshot,Task} from '../../data/types';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ActivityReply} from '../deck/ActivityReply';
import {Icon} from '../ui/Icon';

type Props={snapshot:Snapshot;task:Task};

export function MasterProgress({snapshot,task,details}:Props & {details?:RefObject<HTMLDetailsElement|null>}) {
  const {api,refreshProjects,openSourceSession}=useWorkdeck();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [confirmStop,confirm]=useState(false);
  const pending=useRef(false);
  const master=task.routing?.master;
  const log=masterRecord(snapshot,task);
  if(!master || !log)return null;
  const {board,plan,criteria,reviews}=log;
  const name=snapshot.agents.find(a=>a.id===master.agentId)?.name||master.agentId;
  const session=snapshot.sessions[master.sessionId];
  const active=!task.completion&&!task.manualClosure&&!snapshot.collaboration?.tasks[task.id]?.archived;
  const act=async(stop=false)=>{
    if(pending.current)return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const runtime=api as Partial<RuntimeCommands>;
      const result=stop ? await runtime.controlSession?.(master.sessionId,'cancel') :
        await runtime.runParallelTask?.(snapshot.project.id,task.id,
        {kind:'continue',groupId:master.groupId,turn:master.turn});
      await refreshProjects();
      confirm(false);
      if(!result?.ok)setError(result?.message||'请核对主会话状态。');
    }catch(cause){setError(cause instanceof Error?cause.message:'请核对主会话状态。');}
    finally{pending.current=false;setBusy(false);}
  };
  return <div className="qd-master">
    <details className="qd-parallel-context" ref={details}>
      <summary><Icon name="star" size={14}/><strong>主 Agent · {name}</strong><span>{board.phase}</span><Icon name="chevron-down" size={13}/></summary>
      {plan?<>
        <p><strong>目标</strong>　{plan.objective}</p>
        <p><strong>工作</strong>　{plan.actions}</p>
        <p><strong>方法</strong>　{plan.method}</p>
        {criteria?.map((criterion,i)=><p key={i}><strong>验收 {i+1}</strong>　{criterion}</p>)}
        <p><strong>交叉核对</strong>　{plan.overlap}</p>
      </>:<p>主 Agent 先核对原始要求、方法和验收标准，再决定分工。</p>}
      {reviews?.map((review,i)=><p key={review.turn}><strong>第 {i+1} 次整体评估</strong>　{review.overall}</p>)}
      {board.gaps?.map((gap,i)=><p key={i}><strong>主 Agent 接手</strong>　{gap}</p>)}
      {active && !master.delivered && !master.stopped && master.phase!=='delivery' && session.runtime?.runId && <div className="qf-advice">
        {confirmStop?<><span>停止主会话和全部分工，保留已收到的结果。</span>
        <button type="button" disabled={busy} className="qd-parallel-action" onClick={()=>confirm(false)}>返回</button>
        <button type="button" disabled={busy} className="qd-parallel-action" onClick={()=>void act(true)}>确认停止</button></>:
        <button type="button" disabled={busy} className="qd-parallel-action" onClick={()=>confirm(true)}>{master.halted?'重新核对停止状态':'停止全部'}</button>}
      </div>}
    </details>
    {active && (master.issue||error) && <div className="qd-member-recovery">
      <span role="alert">{error||master.issue}</span>
      {!master.halted && master.issue && !master.uncertain && session.status==='waiting_reply' && !session.runtime?.request &&
        <button type="button" className="qd-parallel-action" disabled={busy} onClick={()=>void act()}>在原会话继续</button>}
    </div>}
    {active && master.phase!=='delivery' && <ActivityReply session={session} snapshot={snapshot} projectDialog requestsOnly
      onOpen={()=>openSourceSession(session.id)}/>}
  </div>;
}

function kept(snapshot:Snapshot,assessment:Assessment) {
  const source=assessment.source;
  const session=snapshot.sessions[source.sessionId];
  const reply=session?.rounds.find(row=>row.id===source.roundId);
  if(!reply || session.runtime?.runId!==source.runId)return;
  try{return retainedText(assessment,reply.reply);}catch{return;}
}

export function NodeReviews({snapshot,task,memberId}:Props & {memberId:string}) {
  const reviews=task.parallel?.reviews?.flatMap(r=>r.assessments.filter(a=>a.source.memberId===memberId));
  return <>{reviews?.map(a=>{
    const parts=kept(snapshot,a);
    return <div className="qd-node-review" key={a.source.sessionId}>
      <p><strong>第 {a.round} 轮 · {verdictLabels[a.verdict]}</strong>　{a.reason}</p>
      {a.verdict==='partial' && (parts?parts.map((part,i)=><blockquote key={i}>采用　{part}</blockquote>):<p>采用片段的来源待核对。</p>)}
      {a.correction && <p><strong>{a.round>=NODE_ROUNDS?'主 Agent 接手':'整改'}</strong>　{a.correction}</p>}
    </div>;
  })}</>;
}
