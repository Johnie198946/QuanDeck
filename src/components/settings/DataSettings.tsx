import { useState } from 'react';
import { readKnowledge } from '../../data/knowledgeStore';
import { desktopHost } from '../../integration/desktop';
import { saveProjectDocument } from '../../integration/projectDocuments';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { OnlineSettings } from './OnlineSettings';
import { ProjectDataControls } from './ProjectDataControls';
import { ProjectFolderSettings } from './ProjectFolderSettings';
import { StorageFootprint } from './StorageFootprint';

type Action = 'recovery' | 'export' | 'backup' | 'restore' | 'clean';
const failures = {
  recovery: '密钥未保存，请选择新的文件名或位置。',
  export: '导出失败，请检查保存位置和文件扩展名。',
  backup: '备份失败，请检查文件夹权限和磁盘空间。',
  restore: '恢复未完成，请检查备份目录和校验清单。',
  clean: '无法清理，请检查下载目录的访问权限。',
};

export function DataSettings() {
  const host = desktopHost();
  const { snap, api } = useWorkdeck();
  const [busy, setBusy] = useState<Action>();
  const [notice, setNotice] = useState<{ action: Action; message: string; failed?: boolean }>();
  const [inspectStorage,setInspectStorage] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);

  async function run(action: Action) {
    if (busy) return;
    setBusy(action);
    setNotice(undefined);
    try {
      let message: string;
      if (action === 'recovery' && host?.backupRecoveryKey) {
        message = await host.backupRecoveryKey() ? '恢复密钥已另存。请与备份分开保管。' : '已取消另存';
      } else if (action === 'backup' && host?.backupWorkspace) {
        const result = await host.backupWorkspace();
        message = result ? '已备份 ' + result.files + ' 个文件和校验清单至 ' + result.directory : '已取消备份';
      } else if (action === 'restore' && host?.restoreWorkspace) {
        const result = await host.restoreWorkspace();
        message = result ? '恢复已保存，应用将重新启动。' : '已取消恢复';
      } else if (action === 'clean' && host?.cleanInstallers) {
        const result = await host.cleanInstallers();
        message = result.removed.length
          ? '已清理 ' + result.removed.length + ' 个安装包，释放 ' + (result.freedBytes / 1024 / 1024).toFixed(1) + ' MB。'
          : '没有清理安装包。';
        if (result.skipped) message += '已跳过 ' + result.skipped + ' 项，请检查文件类型或权限。';
      } else if (action === 'export') {
        if (host?.exportWorkspaceJson) {
          const path = await host.exportWorkspaceJson();
          message = path ? '已保存到 ' + path : '已取消导出';
        } else {
          const [projects, personalKnowledge] = await Promise.all([api.listProjects(), readKnowledge()]);
          const text = JSON.stringify({format: 'quandeck-projects-v1', exportedAt: new Date().toISOString(), projects, personalKnowledge}, null, 2);
          const path = await saveProjectDocument({title: 'QuanDeck-' + snap.date, format: 'json', text});
          message = path ? '已保存到 ' + path : '已发起 JSON 下载，请在浏览器中确认。';
        }
      } else throw Error('unavailable');
      setNotice({action, message});
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : '';
      const message = action === 'restore' && /备份清单无效/.test(detail) ? '请选择包含 manifest.json 的 QuanDeck 备份文件夹。'
        : action === 'restore' && /完整性检查失败/.test(detail) ? '备份校验失败，当前工作区保持不变。请选择完整备份。'
        : failures[action];
      setNotice({action, message, failed: true});
    } finally {
      setConfirmClean(false);
      setBusy(undefined);
    }
  }

  function feedback(action: Action) {
    return notice?.action === action && <p role={notice.failed ? 'alert' : 'status'} className="qd-setting-feedback">{notice.message}</p>;
  }

  return <>
    {host?.backupRecoveryKey && <div className="qd-setting-row">
      <div><strong>本机记录与附件已加密</strong><p>系统保管本机密钥。请单独保存恢复密钥，以便换机或系统钥匙串不可用时恢复备份。</p>{feedback('recovery')}</div>
      <button type="button" className="qd-btn ghost" disabled={!!busy} onClick={() => void run('recovery')}>另存恢复密钥</button>
    </div>}
    <OnlineSettings key={'online:'+snap.project.id} projectId={snap.project.id} projectName={snap.project.name}/>
    <ProjectFolderSettings/>
    <div className="qd-setting-row">
      <div><strong>导出项目和个人笔记</strong><p>JSON 文件包含明文记录和附件清单。恢复工作区请使用完整备份。</p>{feedback('export')}</div>
      <button type="button" className="qd-btn ghost" disabled={!!busy} onClick={() => void run('export')}>{busy === 'export' ? '导出中…' : '导出 JSON'}</button>
    </div>
    {host?.backupWorkspace && <div className="qd-setting-row">
      <div><strong>备份整个工作区</strong><p>包含加密的记录和附件，以及校验清单。换机需要相应的恢复密钥。</p>{feedback('backup')}</div>
      <button type="button" className="qd-btn ghost" disabled={!!busy} onClick={() => void run('backup')}>{busy === 'backup' ? '备份中…' : '选择备份位置'}</button>
    </div>}
    {host?.restoreWorkspace && <div className="qd-setting-row">
      <div><strong>从备份恢复</strong><p>确认后暂停任务，保留回滚点并重启应用。</p>{feedback('restore')}</div>
      <button type="button" className="qd-btn ghost" disabled={!!busy} onClick={() => void run('restore')}>{busy === 'restore' ? '恢复中…' : '选择备份'}</button>
    </div>}
    {!host && <p className="qd-settings-hint">备份、恢复和存储清理可在桌面版使用。</p>}
    {snap.project.id && <ProjectDataControls key={'data:'+snap.project.id}/>}
    {(host?.storageFootprint || host?.cleanInstallers) && <details className="qd-settings-group" onToggle={event => { if (event.currentTarget.open) setInspectStorage(true); }}>
      <summary>本机存储与清理</summary>
      {inspectStorage && typeof host?.storageFootprint === 'function' && <StorageFootprint host={host}/>}
      {typeof host?.cleanInstallers === 'function' && <div className="qd-setting-row">
        <div><strong>清理旧安装包</strong><p>仅清理下载文件夹中低于当前版本的 QuanDeck 安装包。</p>{feedback('clean')}</div>
        <button type="button" className="qd-btn ghost" disabled={!!busy} onClick={() => setConfirmClean(true)}>清理</button>
      </div>}
    </details>}
    {confirmClean && <ConfirmDialog title="清理旧安装包？" destructive
      text="永久删除下载文件夹里的旧版 QuanDeck 安装包。当前版本、更新版本和个人数据都会保留。"
      confirmLabel={busy ? '正在清理…' : '确认清理'} busy={!!busy} onClose={() => setConfirmClean(false)} onConfirm={() => void run('clean')}/>}
  </>;
}
