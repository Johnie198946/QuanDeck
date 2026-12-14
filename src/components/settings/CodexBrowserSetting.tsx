import { useEffect, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import { configuredAgentIdentity } from '../../integration/configuredAgents';
import { AgentLogo } from '../ui/AgentLogo';

type BrowserMode = 'auto' | 'ego-lite';

export function CodexBrowserSetting() {
  const host = desktopHost();
  const [mode, setMode] = useState<BrowserMode>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    host?.getCodexBrowserMode?.().then(value => { if (active) setMode(value); })
      .catch(() => { if (active) setFeedback('未能读取浏览器设置'); });
    return () => { active = false; };
  }, [host]);

  async function save(value: BrowserMode) {
    if (!host?.setCodexBrowserMode || saving) return;
    setSaving(true);
    try {
      await host.setCodexBrowserMode(value);
      setMode(value);
      setFeedback('已保存，下轮任务生效');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message.replace(/^Error invoking remote method .*?Error: /, '') : '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  if (!host?.setCodexBrowserMode) return null;
  return <div className="qd-setting-row">
    <div className="qd-setting-agent"><AgentLogo agent={configuredAgentIdentity("codex")} /><div><strong>Codex 任务浏览器</strong><p role="status">{feedback || '用于任务中的网页搜索和操作。'}</p></div></div>
    <select aria-label="Codex 任务浏览器" value={mode ?? 'auto'} disabled={!mode || saving}
      onChange={event => void save(event.target.value as BrowserMode)}>
      <option value="auto">自动选择</option><option value="ego-lite">ego-lite</option>
    </select>
  </div>;
}
