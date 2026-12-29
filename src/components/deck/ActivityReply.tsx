import { useRef, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import { hasDiscussionText, latestConclusion } from '../../data/discussion';
import { executionQuestion, waitingQuestion } from '../../data/derive';
import type { RuntimeAction, RuntimeCommands } from '../../data/runtimeContracts';
import type { Session, Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { RuntimeRequests } from '../runtime/RuntimeRequests';
import { Icon } from '../ui/Icon';
import './activity-reply.css';

export function ActivityReply({ session, snapshot, onOpen, projectDialog=false, requestsOnly=false, confirmTask=false, onAnswered, onBusyChange, sourceLabel='打开会话处理' }: { session: Session; snapshot?: Snapshot; onOpen: () => void; projectDialog?:boolean; requestsOnly?:boolean; confirmTask?:boolean; onAnswered?:()=>void; onBusyChange?:(busy:boolean)=>void; sourceLabel?:string }) {
  const { snap, api, toast, refreshProjects, openPermissionSettings } = useWorkdeck();
  const runtime = session.runtime;
  const host = desktopHost(), commands = api as Partial<RuntimeCommands>;
  const requests = Object.values(runtime?.requests ?? (runtime?.request ? { [runtime.request.id]: runtime.request } : {}));
  const exactSource=!!session.source?.sessionId && !session.linkedAsHistory && !runtime?.workItemId;
  const viaRepository=projectDialog && api.mode==='live' && typeof commands.controlSession==='function';
  const canPrepare=viaRepository && typeof commands.prepareSourceSession==='function' && (exactSource || !!runtime);
  const canSend=(!!runtime?.runId && !!(host || commands.controlSession)) || canPrepare;
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error,setError] = useState('');
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const lock = useRef(false);
  const plan = runtime?.planId && (snapshot ?? snap).ideaPlans?.[runtime.planId];
  const conclusion = plan ? latestConclusion(plan,runtime?.scope ?? 'root') : undefined;
  const question = confirmTask ? executionQuestion(session,snapshot ?? snap) : waitingQuestion(session,snapshot ?? snap);
  const submit = async (action: RuntimeAction, payload?: unknown) => {
    if (lock.current) return false;
    if (!canSend) { setError('这条会话没有可用的 Agent 执行连接。'); return false; }
    const data = {...payload as Record<string, unknown>};
    if (confirmTask && question && !data.requestId) {
      data.expectedTaskQuestion={runId:runtime?.runId,roundId:session.rounds.at(-1)?.id,question};
    }
    const id = typeof data.requestToken === 'string' ? data.requestToken : typeof data.requestId === 'string' ? data.requestId : 'turn';
    if (acknowledged.includes(id)) return false;
    setError(''); setBusy(true); lock.current = true; onBusyChange?.(true);
    try {
      if(!runtime?.runId && canPrepare){
        const connected=await commands.prepareSourceSession!(session.id);
        if(!connected.ok || !connected.runId) throw Error(connected.message || '未能连接原 Agent 会话。');
      }
      const result = viaRepository
        ? await commands.controlSession!(session.id,action,data)
        : host && runtime?.runId ? await host.controlRun(runtime.runId,action,data)
        : await commands.controlSession!(session.id,action,data);
      if (!result?.ok) throw Error(result?.message || '操作未送达，请重试。');
      setAcknowledged(previous => [...previous,id]);
      if(projectDialog) void refreshProjects().catch(()=>{});
      toast(id === 'turn' ? '回复已发送' : '已处理这项请求');
      if (!requests.some(req => (req.token || req.id)!==id && !acknowledged.includes(req.token || req.id))) onAnswered?.();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法发送，请重试。');
      return false;
    } finally { lock.current = false; setBusy(false); onBusyChange?.(false); }
  };
  const taskId = runtime?.taskId ?? session.taskId;
  if (requestsOnly && !requests.length) return null;
  if (taskId && (snapshot ?? snap).tasks[taskId]?.manualClosure) return null;
  if (!requests.length && !question && !acknowledged.includes('turn') && !projectDialog) return null;
  if (!canSend && !projectDialog && !requests.some(request => request.kind === 'permission')) return <button type="button" className="qd-link" onClick={onOpen}>{sourceLabel}</button>;
  const pending=requests.filter(request=>!acknowledged.includes(request.token || request.id));
  const permission=session.status==='waiting_permission' || requests.some(request=>request.kind==='permission');
  const permissionsOnly = requests.length > 0 && requests.every(request => request.kind === 'permission');
  const needsSource=(!canSend && !permissionsOnly) || (permission && !requests.length);
  const sourceButton=<button type="button" className="qd-icon-btn qsa-source-icon" aria-label={sourceLabel} title={sourceLabel} onClick={onOpen}><Icon name="external" size={16}/></button>;
  return <div className="qd-activity-reply">
    {needsSource && !projectDialog && <p className="qsa-transport" role="status">{permission?'请在原 Agent 会话处理这项授权。':requests.length?'原会话暂时无法接收回答。':'原会话暂时无法接收回复。可以先写好回复并复制。'}</p>}
    {requests.length ? pending.length ? <RuntimeRequests compact agent={requestsOnly ? snapshot?.agents.find(agent=>agent.id===session.agentId) : undefined} inline={projectDialog} answerLabel={confirmTask?'确认并继续':undefined} requests={pending} onOpenPermissions={() => openPermissionSettings(runtime?.runId)} runId={runtime?.runId || ''}
      tool={runtime?.connection.tool} busy={busy || !!runtime?.controlPending || !canSend} onControl={(action,payload)=>action==='reply' ? submit(action,payload) : Promise.resolve(false)}/>
      : <p role="status">已处理这项请求</p>
      : acknowledged.includes('turn') ? <p role="status">回复已发送</p> : !permission && <form onSubmit={event => {
        event.preventDefault();
        if ((canSend || projectDialog) && hasDiscussionText(text)) void submit('reply', {prompt:text.trim(), ...(plan ? {expectedVersion:plan.draftVersion, conclusionId:conclusion?.id} : {})});
      }}>
        {!projectDialog && <p style={{whiteSpace:'pre-wrap'}}>{question}</p>}
        {projectDialog && !!session.waitingOptions?.length && <div className="qsa-suggestions">{session.waitingOptions.map((option,index)=>
          <button type="button" key={index} aria-pressed={text===option} onClick={()=>setText(option)}>{option}</button>)}</div>}
        <label>你的回复<textarea value={text} rows={projectDialog?4:2} onChange={event => setText(event.target.value)} /></label>
        <div className={projectDialog?'qsa-reply-actions':undefined}>
          {projectDialog && sourceButton}
          <button type="submit" className="qd-btn primary" disabled={busy || !!runtime?.controlPending || !hasDiscussionText(text)}>{confirmTask?'确认并继续':projectDialog?'回复':'发送回复'}</button>
        </div>
      </form>}
    {projectDialog && !requestsOnly && (!permissionsOnly || !requests.length) && (requests.length>0 || permission || acknowledged.includes('turn')) && sourceButton}
    {needsSource && !projectDialog && <button type="button" className="qd-link" onClick={onOpen}>{sourceLabel}</button>}
    {error && <p className="qd-inline-error" role="alert">{error}</p>}
  </div>;
}
