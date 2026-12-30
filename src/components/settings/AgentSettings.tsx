import { testsModelReply } from '../../integration/contracts';
import { refreshWorkBuddyReceipt } from '../../integration/agentConnectionReplacement';
import { useEffect, useRef, useState } from 'react';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { AgentConnectionSetup } from '../deck/AgentConnectionSetup';
import { AgentWelcome } from './AgentWelcome';
import { ConnectionDiagnostic } from '../deck/ConnectionDiagnostic';
import { DshModelReuse } from '../deck/DshModelReuse';
import { CopyCommand } from '../deck/AgentSetupGuide';
import { codexProgramLabel, diagnoseConnection, type ConnectionDiagnosis, type ConnectionStage } from '../../integration/connectionDiagnostics';
import { Icon } from '../ui/Icon';
import { AgentLogo } from '../ui/AgentLogo';
import { AgentSelect } from '../ui/AgentSelect';
import { useConfiguredAgents, getConfiguredAgents, removeConfiguredAgent, replaceConfiguredAgentConnection, restoreConfiguredAgentConnection, configuredAgentIdentity, type ConfiguredAgent } from '../../integration/configuredAgents';
import { gateway, saveGatewaySettings, requireModelReply, saveTestedConnection } from '../../integration/gateway';
import { TOOL_LABELS, type ConnectionInput, type DshModelSource } from '../../integration/contracts';
import { desktopHost } from '../../integration/desktop';
import { CodexBrowserSetting } from './CodexBrowserSetting';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface ConnectionRetest {
  signature: string; request: number; busy: boolean; operation?: 'restore';
  stage: ConnectionStage | 'done'; diagnosis: ConnectionDiagnosis | null;
  version: string | null; notice: string;
}
const connectionSignature = (config: ConfiguredAgent) => JSON.stringify([config.id, config.tool, config.agentId, config.displayName, config.projectPath, config.binary, config.nodePath, config.codexSystemProxy, config.provider, config.model, config.connectionId, config.dshModelSource, config.previousConnection, config.previousApplicationConnection, config.scope, config.configuredAt]);

export function AgentSettings({ onPermissions }: { onPermissions: () => void }) {
  const { snap, api } = useWorkdeck();
  const { agents, configured, profileLabels, reusableProfiles } = useConfiguredAgents(snap.agents);
  const shared = new Set(reusableProfiles.filter(profile => profile.scope === 'application').map(profile => profile.agentId || profile.tool));
  const [connecting, setConnecting] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const [quickWorkBuddy, setQuickWorkBuddy] = useState(false);
  const [editingConfig, setEditingConfig] = useState<ConfiguredAgent | undefined>();
  const [message, setMessage] = useState('');
  const [connectionChecks, setConnectionChecks] = useState<Record<string, ConnectionRetest>>({});
  const testingConnections = useRef(new Map<string, { request: number; signature: string }>());
  const nextConnectionRequest = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; testingConnections.current.clear(); }; }, []);
  const [removing, setRemoving] = useState<ConfiguredAgent>();
  const [removeError, setRemoveError] = useState('');
  const [saving, setSaving] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const connectButton = useRef<HTMLButtonElement>(null);

  function openSetup(button: HTMLButtonElement, config?: ConfiguredAgent, quick = false) {
    opener.current = button;
    setMessage('');
    setEditingConfig(config);
    setQuickWorkBuddy(quick);
    setConnecting(true);
  }

  async function remove() {
    if (!removing || saving) return;
    setSaving(true);
    setRemoveError('');
    try {
      await removeConfiguredAgent(removing.id, removing);
      setRemoving(undefined);
      setMessage(snap.defaultAgent === (removing.agentId || removing.tool) && agents.length>1
        ? '已移除默认连接，历史任务保留。请重新选择默认 Agent。'
        : '已移除配置，历史任务保留');
      requestAnimationFrame(() => connectButton.current?.focus());
    } catch {
      setRemoveError('未能移除。请核对当前配置后再试。');
    } finally {
      setSaving(false);
    }
  }

  async function changeDefault(id: string) {
    if (saving) return;
    setSaving(true);
    setMessage('');
    try {
      await api.setDefaultAgent(id);
      if ((await api.load()).defaultAgent !== id) throw Error('未能核实默认 Agent');
      setMessage('默认 Agent 已更新');
    } catch {
      setMessage('未能更新默认 Agent，请重试');
    } finally {
      setSaving(false);
    }
  }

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
        provider:config.provider, model:config.model, dshModelSource:source ?? config.dshModelSource};
      const receipt = await gateway.testConnection(input);
      if (!current()) return false;
      updateCheck({ version: receipt.cliVersion ?? receipt.desktopVersion ?? null });
      if (receipt.tool !== config.tool || (receipt.agentId || receipt.tool) !== (config.agentId || config.tool) || receipt.projectPath !== config.projectPath) throw Error('连接身份已变化，请重新检查配置。');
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
      const status = config.tool === 'workbuddy' ? receipt.capabilities.dispatch ? '可接收任务' : receipt.note : config.tool === 'dsh' ? '已连通' : config.tool === 'codex' || config.tool === 'antigravity' ? receipt.modelProbe?.message || receipt.note || '连接已验证' : '连接已验证';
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

  return <>
    <div className="qd-agent-intro">
      <div><strong>{configured.length ? '已配置的 Agent' : '连接你的工具'}</strong>
        <p>{configured.length ? '所有项目共用，新任务生效。' : '添加后即可在各项目中提问和派发任务。'}</p></div>
      {!configured.length && <button type="button" className="qd-link" aria-haspopup="dialog" onClick={() => setShowWelcome(true)}>快速开始</button>}
      <button type="button" ref={connectButton} className="qd-btn primary" onClick={event => openSetup(event.currentTarget)}><Icon name="plus" size={15} />配置 Agent</button>
    </div>
    {showWelcome && <AgentWelcome onClose={() => setShowWelcome(false)}/>}
    <p className="qd-setting-feedback" role={message.startsWith('未能')?'alert':'status'}>{message}</p>
    {agents.length > 0 && <div className="qd-setting-row">
      <strong>默认 Agent</strong>
      <AgentSelect agents={agents} label="默认 Agent" placeholder="请选择默认 Agent"
        value={snap.defaultAgent ?? ""} disabled={saving} onChange={id => void changeDefault(id)} />
    </div>}
    {configured.length > 0 && <div className="qd-configured-list">{configured.map(config => {
          const savedCheck = connectionChecks[config.id];
          const check = savedCheck?.signature === connectionSignature(config) ? savedCheck : undefined;
          const agentId = config.agentId || config.tool;
          const identity = agents.find(agent => agent.id === agentId) ?? configuredAgentIdentity(config.tool, config);
          return <div className="qd-config-entry" key={config.id}>
            <div className="qd-setting-row qd-config-row"><div className="qd-setting-agent"><AgentLogo agent={identity} tool={config.tool} /><div><strong>{config.displayName || TOOL_LABELS[config.tool]}</strong>{config.displayName && config.displayName !== TOOL_LABELS[config.tool] && <p>{TOOL_LABELS[config.tool]}</p>}{!shared.has(agentId) && <p>{profileLabels[agentId]}</p>}{config.tool === 'codex' && <p title={config.binary}>{codexProgramLabel(config.binary,check?.version)}{config.codexSystemProxy&&' · 系统代理'}</p>}<span role="status">{check?.busy ? check.operation === 'restore' ? '正在恢复原连接…' : check.stage === 'host' ? '正在连接本机服务…' : '正在检测…' : check?.notice}</span></div></div>
            <div className="qd-agent-actions">
              <button type="button" className="qd-btn ghost" disabled={check?.busy || saving}
                onClick={event => {
                  if (config.tool === 'workbuddy' && !config.agentId && desktopHost()?.connectWorkBuddy) openSetup(event.currentTarget, config, true);
                  else void testConnection(config);
                }}>
                {check?.busy ? check.operation === 'restore' ? '恢复中…' : '检测中…' : config.tool === 'workbuddy' && !config.agentId && desktopHost()?.connectWorkBuddy ? '重新连接' : '测试连接'}
              </button>
              <button type="button" className="qd-link" disabled={check?.busy || saving} onClick={event => openSetup(event.currentTarget, config)}>检查与设置</button>
              <button type="button" className="qd-link qd-remove-agent" disabled={check?.busy || saving}
                aria-label={'移除 ' + (config.displayName || TOOL_LABELS[config.tool]) + ' 配置'}
                onClick={() => { setRemoveError(''); setRemoving(config); }}>移除</button>
            </div>
          </div>
            {check && (config.tool === 'dsh' || config.tool === 'workbuddy' || config.tool === 'antigravity' || check.diagnosis) && check.operation !== 'restore' && <ConnectionDiagnostic key={`${config.id}:${check.request}`} stage={check.stage} diagnosis={check.diagnosis} tool={config.tool} version={check.version} busy={check.busy} />}
            {config.tool === 'dsh' && config.scope==='application' && <DshModelReuse key={connectionSignature(config)} input={config} saved disabled={check?.busy} prepare={async () => { const host=desktopHost(); if(host)saveGatewaySettings(await host.getConnection()); }} onUse={source=>testConnection(config,source)} hasPrevious={!!config.previousConnection || !!config.previousApplicationConnection} onRestore={()=>restoreConnection(config)}/>}
            {config.tool === 'dsh' && <details className="qd-saved-dsh-help"><summary>Windows：DSH 连接检查</summary><p>在 DSH 菜单选择 Manage dsh Command… → Install / Repair，然后新开 PowerShell：</p><CopyCommand command="where.exe dsh" /><CopyCommand command="dsh --version" /><CopyCommand command="Get-Command dsh -All | Select-Object CommandType, Source" /><p>CLI 选择当前 Desktop 安装目录的 dsh.cmd，Node.js 路径留空；项目文件夹只在创建项目时选择。修改配置请使用上方“配置 Agent”。</p><p>检测会先启动 SDK，再等待约 60 秒确认模型回复。QuanDeck 读取 sdk 配置；桌面或网页能聊天，不保证 sdk 有相同模型路由。</p><p>无需填写 API Key 或 DSH 网页地址。排查时只提供路径、版本和诊断摘要，不要粘贴完整配置文件。</p></details>}
          </div>;
        })}</div>}
        {desktopHost()?.connectWorkBuddy && !configured.some(config => config.tool === 'workbuddy' && !config.agentId) && <div className="qd-setting-row"><div className="qd-setting-agent"><AgentLogo agent={configuredAgentIdentity("workbuddy")} /><strong>WorkBuddy</strong></div><button type="button" className="qd-btn" onClick={event => openSetup(event.currentTarget, undefined, true)}>连接 WorkBuddy</button></div>}
    <CodexBrowserSetting />
    <button type="button" className="qd-settings-jump" onClick={onPermissions}>管理工具授权<Icon name="chevron-right" size={16}/></button>
    {removing && <ConfirmDialog destructive title="移除这个 Agent？" subject={removing.displayName || TOOL_LABELS[removing.tool]}
      text="这会移除本机所有项目中该身份的连接配置。历史任务和对话会保留。"
      confirmLabel="移除配置" busy={saving} error={removeError}
      onConfirm={() => void remove()} onClose={() => setRemoving(undefined)} />}
    {connecting && <AgentConnectionSetup initialConfig={editingConfig} initialTool={quickWorkBuddy ? "workbuddy" : undefined}
      autoConnectWorkBuddy={quickWorkBuddy} onClose={() => {
        setConnecting(false);
        setQuickWorkBuddy(false);
        requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : connectButton.current)?.focus());
      }} />}
  </>;
}
