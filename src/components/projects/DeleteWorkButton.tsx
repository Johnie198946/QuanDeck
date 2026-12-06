import { pruneTaskWorkbenchLinks } from '../../data/workbenchTaskBrief';
import { mutateKnowledge } from '../../data/knowledgeStore';
import { desktopHost } from '../../integration/desktop';
import { useRef, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import { closeDeletionSession, deletionIssues } from '../../data/deletion';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import { DeleteProjectButton } from './ProjectLifecycle';
import './deletion.css';

/** Project/task identities are captured before opening the confirmation dialog. */
export function DeleteWorkButton({ projectId, taskId, workItemId, title, className = '' }: { projectId: string; taskId?: string; workItemId?: string; title: string; className?: string }) {
  if (!taskId) return <DeleteProjectButton projectId={projectId} title={title} className={className} />;
  return <DeleteTaskButton projectId={projectId} taskId={taskId} workItemId={workItemId} title={title} className={className} />;
}

function DeleteTaskButton({ projectId, taskId, workItemId, title, className = '' }: { projectId: string; taskId: string; workItemId?: string; title: string; className?: string }) {
  const { api, toast, refreshProjects } = useWorkdeck();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  const kind = workItemId ? '子任务' : '任务';
  async function settleExecution() {
    const snapshot = (await api.listProjects()).find(project => project.project.id === projectId);
    if (!snapshot) return;
    const ids = workItemId ? new Set([workItemId]) : undefined;
    if (ids) {
      const items = Object.values(snapshot.orchestrations?.[taskId]?.items ?? {});
      for (const id of ids) for (const item of items) if (item.parentTaskId === id) ids.add(item.id);
    }
    const runtime = api as typeof api & Partial<RuntimeCommands>;
    for (const issue of deletionIssues(snapshot, taskId, ids)) {
      if (issue.planId) await api.setPlanTimer(issue.planId, false, projectId);
      else if (issue.sessionId && issue.canClose && runtime.controlSession) {
        const result = await closeDeletionSession({ listProjects: () => api.listProjects(), controlSession: (id, action) => runtime.controlSession!(id, action) }, projectId, issue.sessionId);
        if (!result.ok) throw new Error(result.message || '等待执行结束后再删除。');
      }
    }
  }
  const remove = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError('');
    try {
      await settleExecution();
      const result = await api.deleteTask(taskId, projectId, workItemId);
      if (!result.ok) throw new Error(result.message || '删除失败，请重试');
      setOpen(false);
      toast(`${kind}已删除`);
      if (!desktopHost()) void api.listProjects().then(projects=>{
        const snapshot=projects.find(project=>project.project.id===projectId);
        if (snapshot) return mutateKnowledge(library=>{pruneTaskWorkbenchLinks(library,snapshot,taskId,workItemId);});
      }).catch(()=>{});
      // Persistence is already committed; a list refresh failure must not report a failed deletion.
      void refreshProjects().catch(() => toast('已删除，项目列表暂未刷新', 'error'));
    } catch (cause) { setError(cause instanceof Error ? cause.message : '删除失败，请重试'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <>
    <button type="button" className={`qd-icon-btn qd-delete-work ${className}`} aria-label={`删除${kind} ${title}`} title={`删除${kind}`} onClick={event => { event.stopPropagation(); setError(''); setOpen(true); }}><Icon name="trash" size={15} /></button>
    {open && <ConfirmDialog destructive className="qd-delete-work-confirm" title={`删除${kind}？`} subject={title}
      text="删除后，工作台及相关位置的任务引用会一并移除。"
      confirmLabel={busy ? '正在删除…' : `删除${kind}`} busy={busy} error={error}
      onConfirm={() => void remove()} onClose={() => { if (!busy) setOpen(false); }}/>
    }

  </>;
}
