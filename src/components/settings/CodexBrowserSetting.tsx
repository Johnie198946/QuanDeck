import { useEffect, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import { configuredAgentIdentity } from '../../integration/configuredAgents';
import { AgentLogo } from '../ui/AgentLogo';
import { LoadingState } from '../ui/LoadingState';

type BrowserMode = 'auto' | 'ego-lite';

export function CodexBrowserSetting() {
  const host = desktopHost();
  const [mode, setMode] = useState<BrowserMode>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    host?.getCodexBrowserMode?.().then(value => {
      if (value !== 'auto' && value !== 'ego-lite') throw Error('读取失败');
      if (active) setMode(value);
    }).catch(() => { if (active) setError('未能读取浏览器设置。'); });
    return () => { active = false; };
  }, [host, retry]);

  async function save(value: BrowserMode) {
    if (!host?.setCodexBrowserMode || saving) return;
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      await host.setCodexBrowserMode(value);
      setMode(value);
      setFeedback('已更新 AGENTS.md，新会话生效');
    } catch (cause) {
      setError(cause instanceof Error && cause.message.includes('ego-browser') ? '未找到 ego-browser，请先安装 ego-lite。' : '请检查 AGENTS.md 和配置目录写入权限后重试。');
    } finally { setSaving(false); }
  }

  if (!host?.getCodexBrowserMode || !host.setCodexBrowserMode) return null;
  return <div className="qd-setting-row">
    <div className="qd-setting-agent">
      <AgentLogo agent={configuredAgentIdentity('codex')} />
      <div><strong>Codex 任务浏览器</strong>
        {error ? <p role="alert">{error}{!mode && <button type="button" className="qd-link" onClick={() => setRetry(n => n+1)}>重试</button>}</p>
          : !mode && !saving && !feedback ? <LoadingState size="inline">正在读取浏览器设置</LoadingState>
          : <p role="status">{saving ? '正在保存…' : feedback || '选择 Ego Lite 会写入 AGENTS.md，切回自动只移除 QuanDeck 写入的规则。'}</p>}
      </div>
    </div>
    {mode && <select aria-label="Codex 任务浏览器" value={mode} disabled={saving} onChange={event => void save(event.target.value as BrowserMode)}>
      <option value="auto">自动选择</option><option value="ego-lite">ego-lite</option>
    </select>}
  </div>;
}
