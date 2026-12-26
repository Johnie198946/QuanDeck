import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DialogCloseButton, ModalDialog } from '../ui/ModalDialog';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { saveOutputFile, removeOutputFile, downloadOutputFile, fileSize } from '../../data/outputFiles';
import type { OutputAttachment } from '../../data/types';
import { MAX_ATTACHMENT_BYTES, MAX_TASK_ATTACHMENTS } from '../../data/taskAttachments';
import { Icon } from '../ui/Icon';
import './task-attachments.css';

export function checkPendingFiles(files: File[], existing = 0) {
  if (existing + files.length > MAX_TASK_ATTACHMENTS) throw new Error('每个任务最多添加 20 个附件');
  for (const file of files) if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(`${file.name} 超过 25 MB`);
}

export function TaskAttachmentsPanel({ taskId, workItemId, onClose }: {
  taskId: string; workItemId?: string; onClose?: () => void;
}) {
  const { snap, api } = useWorkdeck();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const [removing, setRemoving] = useState<string>();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [retryDownload, setRetryDownload] = useState<OutputAttachment | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const target = workItemId ? snap.orchestrations?.[taskId]?.items[workItemId] : snap.tasks[taskId];
  const files = target?.attachments ?? [];
  const pending = files.find(file=>file.id === removing);
  const upload = async (selected: File[]) => {
    if (!selected.length || lock.current || !target) return;
    const projectId = snap.project.id, previous = files;
    const created: OutputAttachment[] = [];
    lock.current = true; setBusy(true); setError(''); setRetryDownload(null);
    try {
      checkPendingFiles(selected, previous.length);
      for (const file of selected) created.push(await saveOutputFile(projectId, file));
      const result = await api.setTaskAttachments(projectId, taskId, [...previous, ...created], workItemId, previous.map(file => file.id));
      if (!result.ok) throw new Error(result.message ?? '附件未能关联任务');
    } catch (cause) {
      await Promise.all(created.map(file => removeOutputFile(projectId, file.id).catch(() => {})));
      setError(cause instanceof Error ? cause.message : '上传失败，请重试');
    } finally { lock.current = false; setBusy(false); }
  };
  const remove = async (id: string) => {
    if (lock.current || !target) return;
    lock.current = true; setBusy(true); setError(''); setRetryDownload(null);
    try {
      const result = await api.setTaskAttachments(snap.project.id, taskId, files.filter(file => file.id !== id), workItemId, files.map(file => file.id));
      if (!result.ok) throw new Error(result.message ?? '附件未能移除');
      setRemoving(undefined);
      // Keep original bytes and exported copies for already dispatched sessions.
    } catch (cause) { setError(cause instanceof Error ? cause.message : '移除失败'); }
    finally { lock.current = false; setBusy(false); }
  };
  const download = async (file: OutputAttachment) => {
    if (lock.current || !target) return;
    lock.current = true; setBusy(true); setDownloading(file.id); setError(''); setRetryDownload(null);
    try { await downloadOutputFile(snap.project.id, file); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '下载失败，请重试'); setRetryDownload(file); }
    finally { lock.current = false; setBusy(false); setDownloading(null); }
  };
  const title = <>任务附件{files.length ? ` · ${files.length}` : ''}</>;
  const full = files.length >= MAX_TASK_ATTACHMENTS;
  const panel = <section className="qd-task-attachments" aria-label="任务附件" aria-busy={busy}>
    <header className="qd-task-attachments-head">
      {onClose ? <h2>{title}</h2> : <h3>{title}</h3>}
      <button type="button" className="qd-btn ghost small" disabled={busy || !target || full}
        onClick={() => picker.current?.click()}>
        <Icon name="plus" size={14} />{busy && !downloading ? '保存中…' : '上传附件'}
      </button>
      {onClose && <DialogCloseButton label="关闭任务附件" onClick={onClose} disabled={busy} />}
    </header>
    <input ref={picker} type="file" multiple hidden aria-label="上传任务附件" onChange={event => { const selected = Array.from(event.target.files ?? []); event.target.value = ''; void upload(selected); }} />
    <p className="qd-task-attachments-note">
      {full ? `已达 ${MAX_TASK_ATTACHMENTS} 个附件上限，移除后可继续上传。` :
        `单个文件不超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB。附件变更仅对新派发的任务生效。`}
    </p>
    {!target && <p role="alert" className="qd-task-attachments-error">任务已不存在，请返回任务列表。</p>}
    <ul>{files.map(file => <li key={file.id}><button type="button" className="qd-task-attachment-download" disabled={busy} title={`下载 ${file.name}`} onClick={() => void download(file)}><Icon name="folder" size={15} /><span>{file.name}<small>{fileSize(file.size)}</small></span><span>{downloading === file.id ? '下载中…' : '下载'}</span></button><button type="button" className="qd-icon-btn" disabled={busy} aria-label={`移除任务附件 ${file.name}`}
        title="移除附件" onClick={()=>{ setError(''); setRemoving(file.id); }}><Icon name="trash" size={15}/></button></li>)}</ul>
    {pending && <ConfirmDialog destructive="discard" title="移除附件？" subject={pending.name}
      text="已开始的会话仍保留这个附件。" busy={busy} error={error}
      confirmLabel={busy ? '移除中…' : '移除'} onConfirm={()=>void remove(pending.id)}
      onClose={()=>{ setError(''); setRemoving(undefined); }}/>}
    {error && !pending && <p role="alert" className="qd-task-attachments-error">{error}{retryDownload && <button type="button" className="qd-link" disabled={busy || !target} onClick={() => void download(retryDownload)}>重试下载 {retryDownload.name}</button>}</p>}
  </section>;
  if (!onClose) return panel;
  return createPortal(
    <ModalDialog className="qd-task-attachments-dialog" aria-label="任务附件" onDismiss={onClose}
      busy={busy} dismissOnBackdrop>
      {panel}
    </ModalDialog>, document.body);
}

export function TaskAttachmentsButton({ taskId }: { taskId: string }) {
  const { snap } = useWorkdeck(); const [open, setOpen] = useState(false); const count = snap.tasks[taskId]?.attachments?.length ?? 0;
  return <><button type="button" className="qd-link" onClick={() => setOpen(true)}><Icon name="folder" size={13} />附件{count ? ` ${count}` : ''}</button>{open && <TaskAttachmentsPanel taskId={taskId} onClose={() => setOpen(false)} />}</>;
}
