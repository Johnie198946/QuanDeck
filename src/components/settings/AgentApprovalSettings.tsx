import { useEffect, useId, useState } from 'react';
import { desktopHost, type AgentApprovalMode, type AgentApprovalSettingsSnapshot } from '../../integration/desktop';
import { approvalLabels, approvalSummary, toolLabel } from '../../integration/agentApproval';
import { LoadingState } from '../ui/LoadingState';

const modes: AgentApprovalMode[] = ['manual', 'ai', 'full'];

export function AgentApprovalSettings({ configuredTools }: { configuredTools: string[] }) {
  const host = desktopHost();
  const id = useId();
  const [settings, setSettings] = useState<AgentApprovalSettingsSnapshot>();
  const [saving, setSaving] = useState<AgentApprovalMode>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    void host?.getAgentApprovalSettings?.().then(value => {
      if (!active) return;
      if (!value?.agents?.length) throw Error('暂时没有可用设置');
      setSettings(value);
    }).catch(() => { if (active) setError('无法读取授权方式。'); });
    return () => { active = false; };
  }, [host, reload]);

  if (!host?.getAgentApprovalSettings)
    return <p className="qd-settings-hint">请在桌面版中设置全部工具的默认授权方式。</p>;
  if (!host.setAllAgentApprovalMode)
    return <p className="qd-settings-hint">请更新桌面版后统一设置工具授权。</p>;
  if (!settings) return error
    ? <p role="alert">{error} <button type="button" className="qd-link" onClick={() => setReload(n => n+1)}>重试</button></p>
    : <LoadingState size="inline">正在读取授权方式</LoadingState>;

  const external = [...new Set(configuredTools)].filter(tool => !settings.agents.some(row => row.tool === tool));
  const aiTools = settings.agents.filter(row => row.supportedModes.includes('ai')).map(row => toolLabel(row.tool));
  const descriptions = {
    manual: '每次收到工具请求时，由你决定是否允许。',
    ai: aiTools.join('、') + ' 自行判断，其他 Agent 仍由你审批。',
    full: '允许直接读写文件、运行命令。系统或工具仍可能要求确认。',
  };

  async function save(mode: AgentApprovalMode) {
    if (saving || !host?.setAllAgentApprovalMode || mode === settings?.mode) return;
    setSaving(mode); setMessage(''); setError('');
    try {
      const saved = await host.setAllAgentApprovalMode(mode);
      if (saved.mode !== mode || !saved.agents?.length) throw Error('未确认保存');
      setSettings(saved);
      setMessage('已保存，从下一轮生效。等待中的请求仍需单独处理。');
    } catch { setError('未能保存授权方式，请重试。'); }
    finally { setSaving(undefined); }
  }

  return <section aria-label="默认授权方式">
    <div className="qd-setting-row">
      <div><h3>默认授权方式</h3><small>所有 Agent 的全部工具共用此设置。</small></div>
    </div>
    <fieldset className="qd-tool-approval" aria-busy={!!saving} aria-disabled={!!saving}>
      <legend className="sr-only">全部工具的默认授权方式</legend>
      {!settings.mode && <p>{approvalSummary(settings)}</p>}
      {modes.map(mode => <label key={mode}>
        <input type="radio" checked={(saving ?? settings.mode) === mode} name={id} value={mode} onChange={() => void save(mode)} />
        <span><strong>{approvalLabels[mode]}</strong><small>{descriptions[mode]}</small></span>
      </label>)}
      {configuredTools.includes('hermes') && <p>Hermes 仅支持免去普通文件编辑的确认。</p>}
      {configuredTools.includes('dsh') && <p>旧版 DeepSeek Harness 的授权仍由原应用管理。</p>}
      {external.length > 0 && <p>{external.map(toolLabel).join('、')} 的授权由各自的应用管理。</p>}
    </fieldset>
    {error ? <p role="alert">{error}</p> : <p className="qd-setting-feedback" role="status">{saving ? '正在保存…' : message}</p>}
  </section>;
}
