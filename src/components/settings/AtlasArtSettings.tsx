import { useEffect, useId, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import type { AtlasArtStatus } from '../../integration/mapBridge';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import { LoadingState } from '../ui/LoadingState';

export function AtlasArtSettings() {
  const host = desktopHost();
  const id = useId();
  const [status, setStatus] = useState<AtlasArtStatus>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [clear, setClear] = useState(false);
  const [retry, setRetry] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    host?.atlasArtStatus?.().then(value => { if (live) setStatus(value); })
      .catch(() => { if (live) setError('无法读取插画配置。'); });
    return () => { live = false; };
  }, [host, retry]);
  if (!host?.configureAtlasArt || !host.atlasArtStatus) return null;

  async function save(value: string) {
    if (busy || !status || !host?.configureAtlasArt) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const next = await host.configureAtlasArt(value);
      setStatus(next);
      setDraft('');
      setFeedback(value ? '本机插画密钥已保存。' : next.enabled ? '本机密钥已清除，仍使用环境提供的密钥。' : '已切换为地形绘图。');
    } catch { setError(value ? '保存失败，请检查密钥和系统凭据存储。' : '清除失败，请重试。'); }
    finally { setBusy(false); setClear(false); }
  }

  const invalid = draft.trim().length > 256;
  return <details className="qd-map-service">
    <summary><strong>路线插画</strong>
      <small>{!status ? error ? '读取失败' : <LoadingState size="inline">正在读取</LoadingState> : status.enabled ? 'AI 插画已启用' : '地形绘图'}</small>
      <Icon name="chevron-right" size={15}/></summary>
    {status && <form className="qd-profile-form" onSubmit={event => {
      event.preventDefault();
      if (draft.trim() && !invalid) void save(draft.trim());
    }}>
      {status.external && <p>当前优先使用环境提供的密钥。清除本机密钥不会关闭这项服务。</p>}
      <label htmlFor={id}>OpenAI 图片 API Key</label>
      <input id={id} autoComplete="off" spellCheck={false} type="password" value={draft} disabled={busy} aria-invalid={invalid}
        placeholder={status.stored ? '输入新密钥可替换' : '粘贴图片服务密钥'}
        onChange={event => {setDraft(event.target.value); setFeedback(''); setError('');}}/>
      {invalid && <p role="alert">密钥不能超过 256 个字符。</p>}
      <p>确认行程时，公开地形参考图、地点名称和地标描述会发给 OpenAI 绘制插画。已保存的地标可跨笔记复用。</p>
      <div className="qd-settings-form-actions">
        <button className="qd-btn primary" type="submit" disabled={busy || invalid || !draft.trim()}>{busy && !clear ? '保存中…' : '保存密钥'}</button>
        {(status.stored ?? status.enabled) && <button className="qd-link" type="button" disabled={busy} onClick={() => setClear(true)}>清除密钥</button>}
      </div>
      <p role="status">{feedback}</p>
    </form>}
    {error && <p role="alert">{error} {!status && <button className="qd-link" type="button" onClick={() => setRetry(n => n+1)}>重新读取</button>}</p>}
    {clear && <ConfirmDialog destructive title="清除插画密钥？" text="移除本机保存的 OpenAI 图片密钥，已保存的插画不会删除。"
      busy={busy} confirmLabel="确认清除" onConfirm={() => void save('')} onClose={() => setClear(false)}/>}
  </details>;
}
