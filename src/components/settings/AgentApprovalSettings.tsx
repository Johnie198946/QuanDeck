import { useEffect, useId, useState } from 'react';
import { desktopHost, type AgentApprovalSetting, type CodexApprovalMode } from '../../integration/desktop';
import { TOOL_LABELS, type ToolId } from '../../integration/contracts';
import { AgentSelect } from '../ui/AgentSelect';
import { LoadingState } from '../ui/LoadingState';

const approvalIdentity = (tool: string) => ({ id: tool, name: TOOL_LABELS[tool as ToolId] ?? tool, color: '#64748b' });
const modes = {
  manual: ['人工逐次审批', '遇到工具请求时，由你在此决定。'],
  ai: ['AI 决策', '由该 Agent 判断每项工具请求。'],
  full: ['完全放开', '允许使用运行环境可访问的文件和工具。部分操作仍需系统或工具确认。'],
};

export function AgentApprovalSettings({ configuredTools }: { configuredTools: string[] }) {
  const host = desktopHost();
  const id = useId();
  const [settings, setSettings] = useState<AgentApprovalSetting[]>();
  const [selected, setSelected] = useState('codex');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    const read = host?.getAgentApprovalSettings?.() ?? host?.getCodexApprovalMode?.().then(mode =>
      [{ tool: 'codex', mode, supportedModes: ['manual','ai','full'] } as AgentApprovalSetting]);
    if (read) void read.then(rows => {
      if (!active) return;
      if (!rows.length) throw Error('暂时没有可用设置');
      setSettings(rows);
      setSelected(current => rows.some(row => row.tool === current) ? current : rows[0].tool);
    }).catch(() => { if (active) setError('无法读取授权方式。'); });
    return () => { active = false; };
  }, [host, reload]);

  if (!host?.getAgentApprovalSettings && !host?.getCodexApprovalMode)
    return <p className="qd-settings-hint">请在桌面版中选择 Agent 的默认授权方式。</p>;
  if (!settings) return error
    ? <p role="alert">{error} <button type="button" className="qd-link" onClick={() => setReload(n => n+1)}>重试</button></p>
    : <LoadingState size="inline">正在读取授权方式</LoadingState>;

  const rows: AgentApprovalSetting[] = [...settings, ...[...new Set(configuredTools)].filter(tool => !settings.some(item => item.tool === tool))
    .map(tool => ({tool, mode: 'manual' as const, supportedModes: []}))];
  const row = rows.find(setting => setting.tool === selected) ?? rows[0];
  const canSave = !!host.setAgentApprovalMode || (row.tool === 'codex' && !!host.setCodexApprovalMode);
  async function save(mode: CodexApprovalMode) {
    if (saving || !canSave || !row.supportedModes.includes(mode)) return;
    setSaving(true); setMessage(''); setError('');
    try {
      if (host?.setAgentApprovalMode) await host.setAgentApprovalMode(row.tool, mode);
      else if (row.tool === 'codex' && host?.setCodexApprovalMode) await host.setCodexApprovalMode(mode);
      else throw Error('unavailable');
      setSettings(previous => previous?.map(item => item.tool === row.tool ? { ...item, mode, inheritsSource: false } : item));
      setMessage('已保存，从下一轮生效。等待中的请求仍需单独处理。');
    } catch { setError('未能保存授权方式，请重试。'); }
    finally { setSaving(false); }
  }

  return <section aria-label="默认授权方式">
    <div className="qd-setting-row"><h3>默认授权方式</h3>
      <AgentSelect agents={rows.map(item => approvalIdentity(item.tool))} label="选择授权 Agent" value={row.tool}
        disabled={saving} onChange={tool => { setSelected(tool); setMessage(''); setError(''); }} />
    </div>
    <fieldset className="qd-codex-approval" disabled={saving || !canSave}>
      <legend className="sr-only">{approvalIdentity(row.tool).name} 工具授权</legend>
      {row.inheritsSource && <p>当前对话沿用 Codex 自身设置。选择后对本机各项目生效。</p>}
      {row.supportedModes.map(mode => <label key={mode}>
        <input type="radio" checked={!row.inheritsSource && row.mode === mode} name={id} value={mode} onChange={() => void save(mode)} />
        <span><strong>{modes[mode][0]}</strong><small>{modes[mode][1]}</small></span>
      </label>)}
      {row.tool === 'dsh' && <p>旧版 DSH 连接的授权请在 DSH 中处理。</p>}
      {!row.supportedModes.length ? <p>请在此 Agent 中设置默认授权方式。</p> : !canSave && <p>请更新桌面版后修改授权方式。</p>}
    </fieldset>
    {error ? <p role="alert">{error}</p> : <p className="qd-setting-feedback" role="status">{saving ? '正在保存…' : message}</p>}
  </section>;
}
