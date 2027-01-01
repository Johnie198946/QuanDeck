import { readProjectById } from '../../data/projectUpdates';
import { ModalDialog } from '../ui/ModalDialog';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {AUTO_AGENT,TaskAgentPicker} from '../projects/TaskAgentPicker';
import {ParallelEntry} from '../projects/TaskComposer';
import {ParallelPlanEditor,newParallelPlan,parallelPlanIssue} from '../projects/ParallelPlanEditor';
import {parallelScope,type ParallelPlan} from '../../data/parallelTask';
import {useTaskAgents} from '../projects/useTaskAgents';
import {fixedTaskAgent} from '../../data/taskRouting';
import { getTaskHandoff } from '../../data/taskHandoff';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import './task-handoff.css';

/** One modal submission fixes the source through the backend, including on retry. */
export function TaskHandoffDialog({ sourceTaskKey, sourceTitle, onClose }: { sourceTaskKey: string; sourceTitle: string; onClose: () => void }) {
  const { snap, api, toast, openWorkspace } = useWorkdeck();
  const [title, setTitle] = useState(`继续：${sourceTitle}`.slice(0, 200)), [goal, setGoal] = useState('');
  const {runtime,available,defaultId}=useTaskAgents(snap);
  const [choice,select]=useState(AUTO_AGENT);
  const agentId=choice===AUTO_AGENT?defaultId:choice;
  const [plan,change]=useState<ParallelPlan>();
  const issue=plan&&parallelPlanIssue(plan,available);
  const [targetTaskKey, setTargetTaskKey] = useState('');
  const [execute, setExecute] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const source = getTaskHandoff(snap, sourceTaskKey);
  const usable = source?.reviewStatus === 'accepted' && source.current && !source.stale;
  const targets = Object.values(snap.collaboration?.tasks ?? {}).filter(task => {
    if (task.workItemId || task.key === sourceTaskKey || task.archived || !['draft', 'ready', 'blocked'].includes(task.status)) return false;
    const scope = Object.values(snap.collaboration?.tasks ?? {}).filter(item => item.taskId === task.taskId);
    const keys = new Set(scope.map(item => item.key));
    return !scope.some(item => item.activeRunId) &&
      !snap.collaboration?.submissions.some(submission => keys.has(submission.key)) &&
      !Object.values(snap.sessions).some(session => (session.taskId === task.taskId || session.runtime?.taskId === task.taskId) && session.runtime?.purpose !== 'discussion') &&
      !snap.collaboration?.handoffTransfers?.some(transfer => transfer.sourceTaskKey === sourceTaskKey && transfer.targetTaskKey === task.key) &&
      !Object.values(snap.collaboration?.runs ?? {}).some(run => keys.has(run.key) && run.purpose === 'execution');
  });
  function selectTarget(key:string) {
    const existing=snap.tasks[key];
    setTargetTaskKey(key);
    select(existing && fixedTaskAgent(existing) || AUTO_AGENT);
    change(undefined);
    setExecute(false);
    setError('');
  }
  const target = targets.find(task => task.key === targetTaskKey);
  const targetSpec = target ? snap.collaboration?.specs.filter(spec => spec.key === target.key).slice(-1)[0] : undefined;
  const valid = usable && (!targetTaskKey || !!target);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || (!target && !title.trim()) || !valid) return;
    if(issue){setError(issue);return}
    if(execute&&!plan&&!available.has(agentId)){setError('请选择已连接的 Agent，或只保存交接。');return}
    const input = target ? { sourceTaskKey, title: target.title, targetTaskKey: target.key, expectedTargetVersion: target.version, execute } : { sourceTaskKey, title: title.trim(), goal: goal.trim() || undefined, execute };
    if(plan)input.execute=false;
    const recipient=input.execute?{agentId,mode:choice===AUTO_AGENT?'auto' as const:'single' as const}:undefined;
    const fingerprint = JSON.stringify({ ...input, recipient });
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
    setBusy(true); setError('');
    try {
      const result = await api.createTaskFromHandoff(snap.project.id, { ...input, recipient, idempotencyKey: request.current.key });
      // A dispatch failure can follow successful creation. Never invite another create.
      if (result.taskId) {
        if(result.ok&&!result.replayed&&plan){
          try{
            const fresh=await readProjectById(api, snap.project.id);
            const task=fresh?.tasks[result.taskId];
            if(!fresh||!task||!runtime.runParallelTask||!fresh.collaboration?.handoffTransfers?.some(t=>
              t.id===result.transferId&&t.targetTaskKey===task.id&&t.sourceTaskKey===sourceTaskKey))throw Error('交接已变化。');
            const response=await runtime.runParallelTask(fresh.project.id,task.id,{kind:'start',plan,expectedScope:parallelScope(fresh,task)});
            toast(response.message||'交接任务已保存，请核对分工。',response.ok?'info':'error');
          }catch{toast('交接任务已保存，请在原任务中核对分工。','error');}
        }else toast(result.message || (result.ok ? '任务交接已保存' : '交接已保存，请在任务内继续处理'), result.ok ? 'info' : 'error');
        onClose(); openWorkspace(result.taskId, { view: 'tasks', focus: true, pane: 'main', selected: null });
      } else if (!result.ok) setError(result.message || '交接尚未保存，请重试。');
      else setError('未收到新任务编号，请重试核对同一次创建。');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '暂未收到创建结果，请重试核对。'); }
    finally { setBusy(false); }
  };
  return createPortal(<ModalDialog className="qd-handoff-dialog" aria-labelledby="handoff-dialog-title"
    onDismiss={onClose} busy={busy} initialFocus="input">
    <form onSubmit={event => void submit(event)} aria-busy={busy}>
      <header><div><p>使用已验收的任务记忆</p><h2 id="handoff-dialog-title">{targetTaskKey ? '交接给任务' : '交给新任务'}</h2></div><button data-qd-dismiss type="button" className="qd-icon-btn" aria-label="关闭交接" disabled={busy} onClick={onClose}><Icon name="close" size={18} /></button></header>
      <div className="qd-handoff-source"><strong>{sourceTitle}</strong><span>{usable ? `已验收 · 任务要求 v${source.record.specRevision}` : '来源已变化，请先重新核对'}</span><p>{source?.record.content.summary || '这项任务还没有可交接的总结。'}</p></div>
      <label className="qd-handoff-field">交接到<select aria-label="交接到" value={targetTaskKey} disabled={busy} onChange={event => selectTarget(event.target.value)}><option value="">新建任务</option><optgroup label="已有未开始任务">{targets.map(task => <option key={task.key} value={task.key}>{task.title}</option>)}</optgroup></select></label>
      {target ? <div className="qd-handoff-target"><strong>{target.title}</strong><p>{targetSpec?.goal || '沿用该任务已有目标。'}</p><small>将保留已有目标，加入这次来源和依赖。</small></div> : !targetTaskKey ? <>
        <label className="qd-handoff-field">新任务名称<input value={title} maxLength={200} disabled={busy} required onChange={event => setTitle(event.target.value)} /></label>
        <label className="qd-handoff-field">这一步要完成什么<textarea value={goal} rows={3} maxLength={12000} disabled={busy} placeholder="补充新目标；来源总结和规范由系统固定带入。" onChange={event => setGoal(event.target.value)} /></label>
      </> : <p role="alert">目标任务已变化，请重新选择。</p>}
      {plan?<><ParallelPlanEditor agents={available} plan={plan} busy={busy} change={change}/>
        <button type="button" className="qd-btn ghost" disabled={busy} onClick={()=>{change(undefined);setExecute(false);}}>取消分工</button></>:<>
      {runtime.runParallelTask&&<ParallelEntry agents={available} busy={busy} open={()=>{change(newParallelPlan(available,agentId));setExecute(true);}}/>}
      {(available.size>0||execute)&&<label className="qd-handoff-execute"><input type="checkbox" checked={execute}
        disabled={busy} onChange={event=>setExecute(event.target.checked)}/><span>{targetTaskKey?'交接后立即执行':'创建后立即执行'}
        <small>在新任务中开启独立对话。</small></span></label>}
      {execute&&<TaskAgentPicker available={available} defaultId={defaultId} value={choice} change={select}
        label="交接任务执行 Agent" busy={busy}/>}</>}
      <p className="qd-handoff-boundary">将固定来源版本，并建立任务依赖。后续执行沿用这次交接。</p>
      {error && <p className="qd-handoff-error" role="alert">{error}</p>}
      <footer><button type="button" className="qd-btn ghost" disabled={busy} onClick={onClose}>取消</button><button type="submit" className="qd-btn primary" disabled={busy || (!target && !title.trim()) || !valid || (execute&&!plan&&!available.has(agentId))}>{busy ? '正在保存交接…' : targetTaskKey ? execute ? '交接并执行' : '交接给任务' : execute ? '创建并执行' : '创建交接任务'}</button></footer>
    </form>
  </ModalDialog>, document.body);
}
