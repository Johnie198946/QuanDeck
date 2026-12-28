import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkDeletion } from '../../state/useWorkDeletion';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import { DeleteProjectButton } from './ProjectLifecycle';
import './deletion.css';

/** Project/task identities are captured before opening the confirmation dialog. */
export function DeleteWorkButton({ projectId, taskId, workItemId, title, className = '', menuItem }: { projectId: string; taskId?: string; workItemId?: string; title: string; className?: string; menuItem?: boolean }) {
  if (!taskId) return <DeleteProjectButton projectId={projectId} title={title} className={className} />;
  return <DeleteTaskButton projectId={projectId} taskId={taskId} workItemId={workItemId} title={title} className={className} menuItem={menuItem} />;
}

function DeleteTaskButton({ projectId, taskId, workItemId, title, className = '', menuItem }: { projectId: string; taskId: string; workItemId?: string; title: string; className?: string; menuItem?: boolean }) {
  const { deleteTask } = useWorkDeletion();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  const kind = workItemId ? '子任务' : '任务';
  const remove = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError('');
    try {
      await deleteTask(projectId, taskId, workItemId);
      setOpen(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '删除失败，请重试'); }
    finally { pending.current = false; setBusy(false); }
  };
  const confirmation=open && <ConfirmDialog destructive className="qd-delete-work-confirm" title={`删除${kind}？`} subject={title}
      text={workItemId ? '下级子任务和关联排期会一并移除。' : '停止执行并移除子任务、关联排期和专属待办。保留笔记原文、历史和附件。'}
      confirmLabel={busy ? '正在删除…' : `删除${kind}`} busy={busy} error={error}
      onConfirm={() => void remove()} onClose={() => { if (!busy) setOpen(false); }}/>;
  return <>
    <button type="button" className={`qd-delete-work ${menuItem?'':'qd-icon-btn'} ${className}`} aria-label={`删除${kind} ${title}`} title={`删除${kind}`} onClick={event => { event.stopPropagation(); setError(''); setOpen(true); }}><Icon name="trash" size={15} />{menuItem && '删除'+kind}</button>
    {menuItem && confirmation ? createPortal(confirmation,document.body) : confirmation}
  </>;
}
