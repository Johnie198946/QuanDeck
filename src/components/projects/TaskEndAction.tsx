import { useRef, useState } from 'react';
import { taskEndIssue } from '../../data/taskClosure';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';

interface Props {
  snapshot: Snapshot;
  taskId: string;
  draft: () => string;
  onConfirmationChange: (open:boolean) => void;
}

export function TaskEndAction({snapshot,taskId,draft,onConfirmationChange}: Props) {
  const {api,refreshProjects,toast} = useWorkdeck();
  const [confirmation,setConfirmation] = useState<{note:string; version?:number}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const pending = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const task = snapshot.tasks[taskId];
  const ledger = snapshot.collaboration?.tasks[taskId];
  if (!task || task.manualClosure || (!confirmation && (task.completion || ledger?.status === 'done' || ledger?.status === 'cancelled'))) return null;
  const issue = taskEndIssue(snapshot,taskId);

  function cancel() {
    if (pending.current) return;
    setConfirmation(undefined);
    onConfirmationChange(false);
    setError('');
    requestAnimationFrame(()=>trigger.current?.focus());
  }

  async function finish() {
    if (!confirmation || pending.current || issue) return;
    pending.current=true;
    setBusy(true);
    setError('');
    try {
      const result = await api.endTask(snapshot.project.id,taskId,confirmation.note.trim(),confirmation.version);
      if (!result.ok) throw Error(result.message || '结束任务失败');
      toast('任务已结束');
      await refreshProjects();
      setConfirmation(undefined);
      onConfirmationChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '未能保存，请重试。');
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }

  return <div className="qi-task-end">
    {confirmation ? <section className="qi-end-confirm" aria-label="结束任务"
      onKeyDown={event=>{
        if (event.key==='Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}>
      <p>任务将移入「已完成」，说明会保存到任务记录。</p>
      <label>结束说明（可选）<textarea rows={2} maxLength={10000} autoFocus value={confirmation.note} disabled={busy}
        onChange={event=>setConfirmation({...confirmation,note:event.target.value})}/></label>
      {(error || issue) && <p role="alert">{error || issue}</p>}
      <div className="qi-end-buttons">
        <button className="qd-btn ghost" type="button" disabled={busy} onClick={cancel}>取消</button>
        <button className="qd-btn primary" type="button" disabled={busy || !!issue} onClick={()=>void finish()}>{busy?'正在结束…':'确认结束'}</button>
      </div>
    </section> : <>
      <button type="button" className="qd-btn ghost qi-end-trigger" ref={trigger} disabled={!!issue} onClick={()=>{
        setConfirmation({note:draft(),version:ledger?.version});
        onConfirmationChange(true);
      }}><Icon name="check-circle" size={15}/>结束任务</button>
      {issue && <small className="qi-end-issue">{issue}</small>}
    </>}
  </div>;
}
