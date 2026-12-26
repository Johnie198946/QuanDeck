import rareUiLicense from '../ui/ai/RARE-UI-LICENSE.txt?raw';
import {ObsidianLogo} from '../ui/ObsidianLogo';
import {MarkdownVaultSettings} from './MarkdownVaultSettings';
import { testsModelReply } from '../../integration/contracts';
import { refreshWorkBuddyReceipt } from '../../integration/agentConnectionReplacement';
import { useEffect, useId, useRef, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { usePreferences } from '../../state/preferences';
import { readKnowledge } from '../../data/knowledgeStore';
import { AgentConnectionSetup } from '../deck/AgentConnectionSetup';
import { ConnectionDiagnostic } from '../deck/ConnectionDiagnostic';
import { DshModelReuse } from '../deck/DshModelReuse';
import { CopyCommand } from '../deck/AgentSetupGuide';
import { codexProgramLabel, diagnoseConnection, type ConnectionDiagnosis, type ConnectionStage } from '../../integration/connectionDiagnostics';
import { Icon } from '../ui/Icon';
import { AgentLogo } from '../ui/AgentLogo';
import { AgentSelect } from '../ui/AgentSelect';
import { settingsSections as sections } from '../../data/chat/catalog';
import { useConfiguredAgents, getConfiguredAgents, removeConfiguredAgent, replaceConfiguredAgentConnection, restoreConfiguredAgentConnection, configuredAgentIdentity, type ConfiguredAgent } from '../../integration/configuredAgents';
import { gateway, saveGatewaySettings, requireModelReply, saveTestedConnection } from '../../integration/gateway';
import { TOOL_LABELS, type ConnectionInput, type DshModelSource } from '../../integration/contracts';
import './settings.css';
import { desktopHost } from '../../integration/desktop';
import { CodexBrowserSetting } from './CodexBrowserSetting';
import { GoogleMapsSettings } from './GoogleMapsSettings';
import { AgentApprovalSettings } from './AgentApprovalSettings';
import { ExternalSelectionAccess } from './ExternalSelectionAccess';
import { PendingPermissions } from './PendingPermissions';
import { ProjectFolderSettings } from './ProjectFolderSettings';
import { StorageFootprint } from './StorageFootprint';
import { OnlineSettings } from './OnlineSettings';
import { ProjectDataControls } from './ProjectDataControls';
import { ProjectGovernanceControls } from './ProjectGovernanceControls';
import { version as appVersion } from '../../../package.json';

async function profilePhoto(file: File): Promise<string> {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const canvasContext = canvas.getContext('2d');
    if (!canvasContext) throw new Error('无法预览头像');
    const size = Math.min(bitmap.width, bitmap.height);
    canvasContext.fillStyle = '#fff';
    canvasContext.fillRect(0, 0, canvas.width, canvas.height);
    canvasContext.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally { bitmap.close(); }
}

interface ConnectionRetest {
  signature: string; request: number; busy: boolean; operation?: 'restore';
  stage: ConnectionStage | 'done'; diagnosis: ConnectionDiagnosis | null;
  version: string | null; notice: string;
}
const connectionSignature = (config: ConfiguredAgent) => JSON.stringify([config.id, config.tool, config.agentId, config.displayName, config.projectPath, config.binary, config.nodePath, config.codexSystemProxy, config.provider, config.model, config.connectionId, config.dshModelSource, config.previousConnection]);

export function SettingsPage({ embedded = false, initialSection="profile", permissionRunId }: { embedded?: boolean; initialSection?:string; permissionRunId?:string }) {
  const { snap, api } = useWorkdeck();
  const { agents, configured, profileLabels } = useConfiguredAgents(snap.agents);
  const { preferences, update } = usePreferences();
  const [section, setSection] = useState(initialSection);
  useEffect(() => setSection(initialSection), [initialSection, permissionRunId]);
  const [connecting, setConnecting] = useState(false);
  const [quickWorkBuddy, setQuickWorkBuddy] = useState(false);
  const [editingConfig, setEditingConfig] = useState<ConfiguredAgent | undefined>();
  const [name, setName] = useState(preferences.name);
  const [message, setMessage] = useState('');
  const [connectionChecks, setConnectionChecks] = useState<Record<string, ConnectionRetest>>({});
  const testingConnections = useRef(new Map<string, { request: number; signature: string }>());
  const nextConnectionRequest = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; testingConnections.current.clear(); }; }, []);
  const [backupBusy, setBackupBusy] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);
  const connectButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const current = sections.find(item => item.id === section)!;

  async function testConnection(config: ConfiguredAgent, source?: DshModelSource): Promise<boolean> {
    let signature = connectionSignature(config);
    if (!mounted.current || testingConnections.current.get(config.id)?.signature === signature) return false;
    const request = ++nextConnectionRequest.current;
    testingConnections.current.set(config.id, { request, signature });
    const current = () => mounted.current && testingConnections.current.get(config.id)?.request === request && getConfiguredAgents().some(saved => saved.id === config.id && connectionSignature(saved) === signature);
    if (!current()) { testingConnections.current.delete(config.id); return false; }
    let stage: ConnectionStage = desktopHost() ? 'host' : 'handshake';
    setConnectionChecks(previous => ({ ...previous, [config.id]: { signature, request, busy: true, stage, diagnosis: null, version: null, notice: '' } }));
    const updateCheck = (patch: Partial<ConnectionRetest>) => {
      if (current()) setConnectionChecks(previous => ({ ...previous, [config.id]: { ...previous[config.id], ...patch } }));
    };
    try {
      const host = desktopHost();
      if (host) {
        const settings = await host.getConnection();
        if (!current()) return false;
        saveGatewaySettings(settings);
      }
      stage = 'handshake'; updateCheck({ stage });
      const input: ConnectionInput = {tool:config.tool,projectPath:config.projectPath,binary:config.binary,nodePath:config.nodePath,codexSystemProxy:config.codexSystemProxy,agentId:config.agentId,displayName:config.displayName,
        dshModelSource:source ?? config.dshModelSource};
      const receipt = await gateway.testConnection(input);
      if (!current()) return false;
      updateCheck({ version: receipt.cliVersion ?? receipt.desktopVersion ?? null });
      if (config.tool === 'workbuddy' && receipt.status !== 'ready') await refreshWorkBuddyReceipt(config,receipt);
      if (receipt.status === 'needs_login' || !(receipt.status === 'ready' || receipt.discussionOpen) || !receipt.connectionId) throw new Error(receipt.status === 'needs_login' ? 'needs_login' : receipt.note || 'unsupported');
      if (receipt.status === 'ready' && testsModelReply(config.tool)) {
        stage = 'reply'; updateCheck({ stage });
        const probe = await gateway.probeConnection({ connectionId: receipt.connectionId, tool: receipt.tool, requestId: crypto.randomUUID() });
        if (!current()) return false;
        requireModelReply(receipt, probe);
      }
      if (source) {
        const replacement = await replaceConfiguredAgentConnection(api, config, receipt);
        if (mounted.current && testingConnections.current.get(config.id)?.request === request && getConfiguredAgents().some(saved => saved.id === config.id && connectionSignature(saved) === connectionSignature(replacement))) {
          setConnectionChecks(previous => ({...previous,[config.id]:{signature:connectionSignature(replacement),request,busy:false,stage:'done',diagnosis:null,version:receipt.cliVersion??null,notice:'已使用选定模型，连接已更新。'}}));
        }
        return true;
      }
      // Only the exact still-saved configuration can receive a verified test receipt.
      if (config.tool === 'workbuddy' && receipt.status === 'ready') {
        const next = await refreshWorkBuddyReceipt(config, receipt);
        if (!next) throw new Error('连接已被修改，请重新测试');
        signature = connectionSignature(next);
      } else if (receipt.connectionId === config.connectionId) saveTestedConnection(receipt);
      const status = config.tool === 'workbuddy' ? receipt.capabilities.dispatch ? '可接收任务' : receipt.note : config.tool === 'dsh' ? '已连通' : config.tool === 'codex' || config.tool === 'antigravity' ? receipt.modelProbe!.message : '连接已验证';
      updateCheck({ signature, stage: 'done', busy: false, notice: config.tool === 'workbuddy' || receipt.connectionId === config.connectionId ? status : status + '。连接参数已变化，请重新配置后保存。' });
      return true;
    } catch (error) {
      const diagnosis = diagnoseConnection(stage, error, config.tool);
      updateCheck({ stage: diagnosis.stage, diagnosis, busy: false });
      return false;
    } finally {
      if (testingConnections.current.get(config.id)?.request === request) {
        updateCheck({ busy: false });
        testingConnections.current.delete(config.id);
      }
    }
  }


  async function restoreConnection(config: ConfiguredAgent): Promise<boolean> {
    const signature = connectionSignature(config);
    if (!mounted.current || testingConnections.current.has(config.id) || (!config.previousConnection && !config.previousApplicationConnection)) return false;
    const request = ++nextConnectionRequest.current;
    testingConnections.current.set(config.id, {request,signature});
    const current = () => mounted.current && testingConnections.current.get(config.id)?.request === request && getConfiguredAgents().some(saved => saved.id === config.id && connectionSignature(saved) === signature);
    setConnectionChecks(previous => ({...previous,[config.id]:{signature,request,busy:true,operation:'restore',stage:'handshake',diagnosis:null,version:null,notice:''}}));
    try {
      if (!current()) return false;
      const restored = await restoreConfiguredAgentConnection(api, config);
      if (mounted.current && testingConnections.current.get(config.id)?.request === request && getConfiguredAgents().some(saved => saved.id === restored.id && connectionSignature(saved) === connectionSignature(restored))) {
        setConnectionChecks(previous => { const next={...previous}; delete next[config.id]; return next; });
        setMessage('已恢复原连接，请重新测试连接。历史任务保留。');
      }
      return true;
    } catch {
      if (current()) setMessage('未能恢复原连接，当前配置保持不变，请重试。');
      return false;
    } finally {
      if (testingConnections.current.get(config.id)?.request === request) {
        if (current()) setConnectionChecks(previous => ({...previous,[config.id]:{...previous[config.id],busy:false}}));
        testingConnections.current.delete(config.id);
      }
    }
  }

  async function exportData() {
    try {
      const [projectSnapshots, personalKnowledge] = await Promise.all([api.listProjects(), readKnowledge()]);
      const blob = new Blob([JSON.stringify({
        format: 'quandeck-projects-v1', exportedAt: new Date().toISOString(), projects: projectSnapshots, personalKnowledge,
      }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `QuanDeck-${snap.date}.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('项目和个人笔记已导出');
    } catch (error) { setMessage(error instanceof Error ? error.message : '导出失败，请重试'); }
  }

  async function backupWorkspace() {
    const host = desktopHost();
    if (!host || backupBusy) return;
    setBackupBusy(true); setMessage('');
    try {
      const result = await host.backupWorkspace();
      if (result) setMessage(`工作区备份已保存：${result.directory}（${result.files} 个文件及校验清单）`);
    } catch (error) { setMessage(error instanceof Error ? error.message : '备份失败，请重试'); }
    finally { setBackupBusy(false); }
  }

  return <div className={`qd-settings ${embedded ? 'is-embedded' : ''}`}>
    {!embedded && <h1 className="qd-settings-page-title">我的设置</h1>}
    <aside className="qd-settings-sidebar">
      <div className="qd-settings-tabs" ref={tabs} role="tablist" aria-label="设置分类" onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const index = sections.findIndex(item => item.id === section);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : (index + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + sections.length) % sections.length;
        setSection(sections[next].id); setMessage('');
        tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
      }}>
        {sections.map(item => <button type="button" role="tab" key={item.id} id={`${id}-${item.id}-tab`} aria-selected={section === item.id} aria-controls={`${id}-${item.id}-panel`} tabIndex={section === item.id ? 0 : -1} className={section === item.id ? 'is-active' : ''} onClick={() => { setSection(item.id); setMessage(''); }}>{item.id==='library'?<ObsidianLogo/>:<Icon name={item.icon} size={17} />}<span>{item.label}</span></button>)}
      </div>
      <small className="qd-settings-version">QuanDeck {appVersion}</small>
    </aside>
    <section className="qd-settings-panel" role="tabpanel" tabIndex={0} id={`${id}-${section}-panel`} aria-labelledby={`${id}-${section}-tab`}>
      <h2>{current.label}</h2>
      {section === 'profile' && <>
        <div className="qd-profile-preview"><span className="qd-profile-initial" aria-hidden="true">{preferences.avatar ? <img alt="" src={preferences.avatar} /> : preferences.name.slice(0, 1)}</span><div><strong>{preferences.name}</strong>
          <div className="qd-profile-photo-actions"><label>更换头像<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="选择头像" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            void profilePhoto(file).then(avatar => { update({ avatar }); setMessage('头像已保存'); })
              .catch(error => setMessage(error instanceof Error ? error.message : '头像未保存'));
          }} /></label>
          {preferences.avatar && <button type="button" className="qd-link" onClick={() => { update({ avatar: undefined }); setMessage('已恢复默认头像'); }}>恢复默认头像</button>}
          </div></div>
        </div>
        <form className="qd-profile-form" onSubmit={event => {
          event.preventDefault();
          if (name.trim()) { update({ name: name.trim() }); setName(name.trim()); setMessage('名称已保存'); }
        }}>
          <label htmlFor={`${id}-profile-name`}>显示名称</label>
          <input id={`${id}-profile-name`} maxLength={40} value={name} onChange={event => { setName(event.target.value); setMessage(''); }} required />
          <div className="qd-settings-form-actions"><button className="qd-btn primary" type="submit" disabled={!name.trim() || name.trim() === preferences.name}>保存</button><span role="status">{message}</span></div>
        </form>
        <label className="qd-setting-row qd-motion-setting">
          <div><strong>减弱动态效果</strong><p id={`${id}-motion-help`}>开启后，页面和控件直接切换到新状态。关闭时跟随系统设置。</p></div>
          <input type="checkbox" role="switch" aria-label="减弱动态效果" aria-describedby={`${id}-motion-help`} checked={preferences.reduceMotion}
            onChange={event => update({reduceMotion: event.target.checked})}/>
        </label>
        <div className="qd-motion-credits">
          <span>部分 AI 交互动效来自 <a href="https://rareui.com" target="_blank" rel="noreferrer">Rare UI</a></span>
          <details><summary>查看许可</summary><pre>{rareUiLicense}</pre></details>
        </div>
      </>}
      {section === 'agents' && <>
        <div className="qd-setting-row qd-setting-intro"><div><strong>连接你的工具</strong><p>本机配置一次，所有项目共用</p></div><button ref={connectButton} className="qd-btn primary" onClick={() => { setEditingConfig(undefined); setConnecting(true); }}><Icon name="plus" size={15} />配置 Agent</button></div>
        {desktopHost()?.connectWorkBuddy && !configured.some(config => config.tool === 'workbuddy' && !config.agentId) && <div className="qd-setting-row"><div className="qd-setting-agent"><AgentLogo agent={configuredAgentIdentity("workbuddy")} /><strong>WorkBuddy</strong></div><button type="button" className="qd-btn" onClick={() => { setEditingConfig(undefined); setQuickWorkBuddy(true); setConnecting(true); }}>连接 WorkBuddy</button></div>}
        {configured.length === 0 ? <div className="qd-settings-empty"><Icon name="box" size={28} /><p>还没有配置 Agent</p><span>添加后即可从任务发起讨论与委派。</span></div> : <div className="qd-configured-list">{configured.map(config => {
          const savedCheck = connectionChecks[config.id];
          const check = savedCheck?.signature === connectionSignature(config) ? savedCheck : undefined;
          const agentId = config.agentId || config.tool;
          const identity = agents.find(agent => agent.id === agentId) ?? configuredAgentIdentity(config.tool, config);
          return <div className="qd-config-entry" key={config.id}>
            <div className="qd-setting-row qd-config-row"><div className="qd-setting-agent"><AgentLogo agent={identity} tool={config.tool} /><div><strong>{config.displayName || TOOL_LABELS[config.tool]}</strong><p>{profileLabels[agentId]}</p>{config.tool === 'codex' && <p title={config.binary}>{codexProgramLabel(config.binary,check?.version)}{config.codexSystemProxy&&' · 系统代理'}</p>}<span role="status">{check?.busy ? check.operation === 'restore' ? '正在恢复原连接…' : check.stage === 'host' ? '正在连接本机服务…' : '正在检测…' : check?.notice}</span></div></div><button type="button" className="qd-btn ghost" disabled={check?.busy} onClick={() => { if(config.tool === 'workbuddy' && !config.agentId && desktopHost()?.connectWorkBuddy){setEditingConfig(config);setQuickWorkBuddy(true);setConnecting(true);}else if(config.scope!=='application'){setEditingConfig(config);setConnecting(true);}else void testConnection(config); }}>{check?.busy ? check.operation === 'restore' ? '恢复中…' : '检测中…' : config.tool === 'workbuddy' && !config.agentId && desktopHost()?.connectWorkBuddy ? '重新连接' : '测试连接'}</button><button className="qd-link" disabled={check?.busy} onClick={() => { setEditingConfig(config); setConnecting(true); }}>检查与设置</button><button className="qd-link" disabled={check?.busy} aria-label={`移除 ${config.displayName || TOOL_LABELS[config.tool]} 的 ${config.projectPath} 配置`} onClick={() => { void removeConfiguredAgent(config.id).then(() => { if (mounted.current) setMessage('已移除配置，历史任务保留'); }).catch(() => { if (mounted.current) setMessage('移除失败，请重试'); }); }}>移除</button></div>
            {check && (config.tool === 'dsh' || config.tool === 'workbuddy' || config.tool === 'antigravity' || check.diagnosis) && check.operation !== 'restore' && <ConnectionDiagnostic key={`${config.id}:${check.request}`} stage={check.stage} diagnosis={check.diagnosis} tool={config.tool} version={check.version} busy={check.busy} />}
            {config.tool === 'dsh' && config.scope==='application' && <DshModelReuse key={connectionSignature(config)} input={config} saved disabled={check?.busy} prepare={async () => { const host=desktopHost(); if(host)saveGatewaySettings(await host.getConnection()); }} onUse={source=>testConnection(config,source)} hasPrevious={!!config.previousConnection || !!config.previousApplicationConnection} onRestore={()=>restoreConnection(config)}/>}
            {config.tool === 'dsh' && <details className="qd-saved-dsh-help"><summary>Windows：DSH 连接检查</summary><p>在 DSH 菜单选择 Manage dsh Command… → Install / Repair，然后新开 PowerShell：</p><CopyCommand command="where.exe dsh" /><CopyCommand command="dsh --version" /><CopyCommand command="Get-Command dsh -All | Select-Object CommandType, Source" /><p>CLI 选择当前 Desktop 安装目录的 dsh.cmd，Node.js 路径留空；项目文件夹只在创建项目时选择。修改配置请使用上方“配置 Agent”。</p><p>检测会先启动 SDK，再等待约 60 秒确认模型回复。QuanDeck 读取 sdk 配置；桌面或网页能聊天，不保证 sdk 有相同模型路由。</p><p>无需填写 API Key 或 DSH 网页地址。排查时只提供路径、版本和诊断摘要，不要粘贴完整配置文件。</p></details>}
          </div>;
        })}</div>}
        <CodexBrowserSetting />
        <div className="qd-setting-row"><strong>工具授权</strong><button type="button" className="qd-btn" onClick={() => setSection('permissions')}>管理工具授权</button></div>
        {agents.length > 0 && <div className="qd-setting-row">
          <span>默认 Agent</span>
          <AgentSelect agents={agents} label="默认 Agent" placeholder="请选择默认 Agent"
            value={snap.defaultAgent ?? ""}
            onChange={id => { void api.setDefaultAgent(id).then(() => setMessage('默认 Agent 已更新')).catch(() => setMessage('未能更新默认 Agent，请重试')); }}
          />
        </div>}
        <p className="qd-setting-feedback" role="status">{message}</p>
      </>}
      {section === 'permissions' && <><PendingPermissions focusRunId={permissionRunId} /><AgentApprovalSettings configuredTools={configured.map(agent => agent.tool)} /><ExternalSelectionAccess /></>}
      {section === 'library' && <MarkdownVaultSettings/>}
      {section === 'maps' && <GoogleMapsSettings />}
      {section === 'notifications' && <>
        <label className="qd-setting-row"><div><strong>桌面提醒</strong><p>日程提前 1 小时和到点时提醒。逾期未完成，在 08:00 和 18:00 提醒。关闭窗口后仍有效，完全退出后会在下次打开时补提醒。</p></div><input type="checkbox" role="switch" aria-label="桌面提醒" checked={preferences.notifications} onChange={event => update({notifications:event.target.checked})}/></label>
        {([
          ['alertImportant', '需要回复或授权'],
          ['alertExceptions', '执行异常与切换'],
          ['alertStalled', '执行久未更新'],
        ] as const).map(([key, title]) => <label key={key} className="qd-setting-row"><strong>{title}</strong>
          <input type="checkbox" role="switch" checked={preferences[key] !== false} disabled={!preferences.notifications} onChange={event => update({[key]:event.target.checked})}/>
        </label>)}
      </>}
      {section === 'data' && <>
        {desktopHost()?.backupRecoveryKey && <div className="qd-setting-row"><div><strong>本机记录与附件已加密</strong><p>本机系统保管密钥。换电脑或重装系统前，请把恢复密钥保存到独立的离线介质。</p></div><button type="button" className="qd-btn ghost" disabled={backupBusy} onClick={() => {
          setBackupBusy(true);
          void desktopHost()!.backupRecoveryKey!().then(ok=>{if(ok)setMessage('恢复密钥已另存。请与备份分开保管。');})
            .catch(()=>setMessage('密钥未保存，请选择新的文件名或位置。')).finally(()=>setBackupBusy(false));
        }}>另存恢复密钥</button></div>}
        <OnlineSettings key={snap.project.id} projectId={snap.project.id} projectName={snap.project.name}/>
        <ProjectFolderSettings/>
        {snap.project.id && <details><summary>项目历史设置</summary><ProjectGovernanceControls key={`governance:${snap.project.id}`}/></details>}
        <ProjectDataControls key={snap.project.id}/>
        {desktopHost()?.storageFootprint && <StorageFootprint host={desktopHost()!}/>}
        <div className="qd-setting-row"><div><strong>导出项目和个人笔记</strong><p>导出明文记录和附件清单，请妥善保管</p></div><button className="qd-btn ghost" onClick={exportData}>导出 JSON</button></div>
        {desktopHost() && <div className="qd-setting-row"><div><strong>备份整个工作区</strong><p>保存加密记录与附件。其他设备恢复时需要原工作区的恢复密钥。</p></div><button type="button" className="qd-btn ghost" disabled={backupBusy} onClick={() => void backupWorkspace()}>{backupBusy ? '备份中…' : '选择备份位置'}</button></div>}
        {desktopHost() && <div className="qd-setting-row"><div><strong>清理旧安装包</strong><p>仅删除下载目录中旧版 QuanDeck 安装包</p></div><button className="qd-btn ghost" onClick={() => { void desktopHost()!.cleanInstallers().then(result => setMessage(`已清理 ${result.removed.length} 个安装包，释放 ${(result.freedBytes / 1024 / 1024).toFixed(1)} MB`)).catch(error => setMessage(error.message)); }}>清理</button></div>}
        <p role="status" className="qd-setting-feedback">{message}</p>
      </>}
    </section>
    {connecting && <AgentConnectionSetup initialConfig={editingConfig} initialTool={quickWorkBuddy ? "workbuddy" : undefined} autoConnectWorkBuddy={quickWorkBuddy} onClose={() => { setConnecting(false); setQuickWorkBuddy(false); requestAnimationFrame(() => connectButton.current?.focus()); }} />}
  </div>;
}
