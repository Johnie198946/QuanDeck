import { useEffect, useId, useState } from 'react';
import { desktopHost, type AgentApprovalSetting, type CodexApprovalMode } from '../../integration/desktop';
import { TOOL_LABELS, type ToolId } from '../../integration/contracts';
import { AgentLogo } from '../ui/AgentLogo';
import { AgentSelect } from '../ui/AgentSelect';

const approvalIdentity = (tool: string) => ({ id: tool, name: TOOL_LABELS[tool as ToolId] ?? tool, color: '#64748b' });

const modes = {
  manual: ['人工逐次审批', 'Agent 需要工具授权时在此询问。'],
  ai: ['AI 决策', '由该 Agent 判断每项工具请求。'],
  full: ['完全放开', '允许该 Agent 使用其运行环境可访问的文件和工具。部分操作仍可能需要系统或工具确认。'],
};

export function AgentApprovalSettings({ configuredTools }: { configuredTools: string[] }) {
  const host = desktopHost();
  const id = useId();
  const [settings, setSettings] = useState<AgentApprovalSetting[]>([]);
  const [selected, setSelected] = useState('codex');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    const read = host?.getAgentApprovalSettings?.() ?? host?.getCodexApprovalMode?.().then(mode =>
      [{ tool: 'codex', mode, supportedModes: ['manual','ai','full'] } as AgentApprovalSetting]);
    if (read) void read.then(rows => {
      if (active) { setSettings(rows); setSelected(current => rows.some(row => row.tool === current) ? current : rows[0]?.tool || ''); setMessage(''); }
    }).catch(() => { if (active) setMessage('无法读取授权方式。'); });
    return () => { active = false; };
  }, [host, reload]);

  const rows = [...settings, ...[...new Set(configuredTools)].filter(tool => !settings.some(item => item.tool === tool))
    .map(tool => ({tool, mode: 'manual' as const, supportedModes: [] as CodexApprovalMode[]}))];
  const row = rows.find(setting => setting.tool === selected);
  async function save(mode: CodexApprovalMode) {
    if (!row || saving || !row.supportedModes.includes(mode)) return;
    setSaving(true); setMessage('');
    try {
      if (host?.setAgentApprovalMode) await host.setAgentApprovalMode(row.tool, mode);
      else if (row.tool === 'codex' && host?.setCodexApprovalMode) await host.setCodexApprovalMode(mode);
      else throw Error('unavailable');
      setSettings(rows => rows.map(item => item.tool === row.tool ? { ...item, mode } : item));
      setMessage('已保存，从下一轮生效。正在等待的请求仍需单独处理。');
    } catch { setMessage('未能保存授权方式，请重试。'); }
    finally { setSaving(false); }
  }

  if (!host?.getAgentApprovalSettings && !host?.getCodexApprovalMode) return null;
  return <section aria-label="默认授权方式">
    <h3>默认授权方式</h3>
    <div className="qd-setting-row"><span>Agent</span>
      <AgentSelect agents={rows.map(item => approvalIdentity(item.tool))} label="选择授权 Agent" value={selected}
        disabled={!settings.length || saving} onChange={tool => { setSelected(tool); setMessage(''); }}
      />
    </div>
    {row && <fieldset className="qd-codex-approval" disabled={saving}>
      <legend><span className="qd-setting-agent"><AgentLogo agent={approvalIdentity(row.tool)} size={18} />{approvalIdentity(row.tool).name} 工具授权</span></legend>
      <p>{row.tool==='codex'?'适用于本机的笔记提问、项目对话和派给 Codex 的任务。':'此设置适用于本机各项目中的同一款 Agent。'}</p>
      {row.supportedModes.map(mode => <label key={mode}>
        <input type="radio" checked={row.mode === mode} name={id} value={mode} onChange={() => void save(mode)} />
        <span><strong>{modes[mode][0]}</strong><small>{modes[mode][1]}</small></span>
      </label>)}
      {row.tool === 'dsh' && <p>旧版 DSH 连接的授权请在 DSH 中处理。</p>}
      {row.supportedModes.length === 0 && <p>请在此 Agent 中设置默认授权方式。</p>}
    </fieldset>}
    {message && <p className="qd-setting-feedback" role="status">{message} {!settings.length && <button type="button" className="qd-link" onClick={() => setReload(n => n+1)}>重试</button>}</p>}
  </section>;
}
