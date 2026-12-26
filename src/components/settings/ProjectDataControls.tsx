import { useId, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { desktopHost } from '../../integration/desktop';
import { saveProjectDocument } from '../../integration/projectDocuments';
import type { RevisionPreview } from '../../data/projectionImport';
import { ProjectMemoryButton } from '../projects/ProjectMemoryDialog';
import { DeleteProjectButton } from '../projects/ProjectLifecycle';
import { ProjectGovernanceControls } from './ProjectGovernanceControls';

export function ProjectDataControls() {
  const { snap, api } = useWorkdeck();
  const host = desktopHost();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<{result: RevisionPreview; text: string}>();
  const project = snap.project;
  const [inspectGrants, setInspectGrants] = useState(false);

  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try { setMessage(await action()); }
    catch (cause) { setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method .*?Error: /, '') : '操作未完成，请重试。'); }
    finally { setBusy(false); }
  }

  function discard() {
    setPreview(undefined);
    setError('');
    setMessage('');
  }

  return <details className="qd-settings-group qd-project-data" aria-busy={busy}>
    <summary>当前项目 <span>{project.name}</span></summary>
    <div className="qd-setting-row">
      <div><strong>项目记忆</strong><p>查看项目背景、结论与任务交接。</p></div>
      <ProjectMemoryButton snapshot={snap} label="查看记忆" />
    </div>
    {host?.exportProject && <div className="qd-setting-row">
      <div><strong>导出交接文件</strong><p>在项目文件夹生成可直接阅读的明文副本。</p></div>
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void run(async () => {
        await host.exportProject!(project.id);
        return '已导出当前版本，请妥善保管副本。';
      })}>导出</button>
    </div>}
    <div className="qd-setting-row">
      <div><strong>批量修订任务</strong><p>导出后仅修改目标和验收条件，再预览采用。</p></div>
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void run(async () => {
        const path = await saveProjectDocument({projectId: project.id, title: 'QuanDeck-' + project.name + '-revisions',
          format:'json', text:await api.exportTaskRevisions(project.id)});
        return path ? '已保存到 ' + path : '已发起修订文件下载。';
      })}>导出修订文件</button>
    </div>
    <div className="qd-setting-row">
      <label htmlFor={id}><strong>预览修订文件</strong><small>JSON，最大 2 MB</small></label>
      <input id={id} aria-label="预览修订文件" type="file" accept="application/json,.json" disabled={busy} onChange={event => {
        const file = event.target.files?.[0];
        if (!file) return;
        event.target.value = '';
        discard();
        void run(async () => {
          if (file.size > 2_000_000) throw Error('文件不能超过 2 MB');
          const text = await file.text();
          const result = await api.previewTaskRevisions(project.id, text);
          if (!result.changes.length) return '文件与当前任务一致，无需修订。';
          setPreview({result, text});
          return '';
        });
      }}/>
    </div>
    {preview && <div className="qd-data-preview">
      <strong>{preview.result.changes.length} 项任务修订</strong>
      {preview.result.changes.map(change => <details key={change.key}>
        <summary>{change.title}</summary>
        <dl><dt>原目标</dt><dd>{change.before.goal}</dd><dt>新目标</dt><dd>{change.after.goal}</dd>
          <dt>原验收</dt><dd>{change.before.criteria.join('；')}</dd><dt>新验收</dt><dd>{change.after.criteria.join('；')}</dd></dl>
      </details>)}
      <div className="qd-settings-form-actions">
        <button type="button" className="qd-btn primary" disabled={busy} onClick={() => void run(async () => {
          const result = await api.importTaskRevisions(project.id, preview.text, preview.result.digest);
          if (!result.ok) throw Error(result.message || '未能采用修订，请重新预览。');
          setPreview(undefined);
          return result.message || '已采用修订';
        })}>采用修订</button>
        <button type="button" className="qd-btn ghost" disabled={busy} onClick={discard}>取消</button>
      </div>
    </div>}
    {error ? <p className="qd-setting-feedback" role="alert">{error}</p>
      : <p className="qd-setting-feedback" role="status">{busy ? '正在处理…' : message}</p>}
    <details className="qd-settings-group" onToggle={event => { if (event.currentTarget.open) setInspectGrants(true); }}>
      <summary>成果授权</summary>
      {inspectGrants && <ProjectGovernanceControls/>}
    </details>
    {host?.deleteProjectPermanently && host.previewProjectDeletion && <div className="qd-setting-row">
      <div><strong>删除项目</strong><p>清除本机内容、记忆与托管附件。</p></div>
      <DeleteProjectButton projectId={project.id} title={project.name} label />
    </div>}
  </details>;
}
