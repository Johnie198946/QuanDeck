import { useEffect, useState } from 'react';
import { desktopHost } from '../../integration/desktop';

export function DiscussionSourceDirectory({ projectId }: { projectId: string }) {
  const host = desktopHost();
  const [directory, setDirectory] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    host?.discussionDirectory?.(projectId, 'read').then(value => { if (current) setDirectory(value); },
      () => { if (current) setError('暂时读不到目录设置。'); });
    return () => { current = false; };
  }, [host, projectId]);
  if (!host?.discussionDirectory) return null;
  async function change(action: 'choose' | 'clear') {
    setBusy(true);
    setError('');
    try { setDirectory(await host!.discussionDirectory!(projectId, action)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '目录设置失败。'); }
    finally { setBusy(false); }
  }
  return <section className="qd-project-workspace" aria-label="Agent 研讨目录">
    <label htmlFor="qd-discussion-directory">Agent 研讨目录</label>
    <div className="qd-project-directory">
      <input id="qd-discussion-directory" readOnly value={directory ?? ''} placeholder="未选择目录" />
      <button type="button" className="qd-btn" disabled={busy} onClick={() => void change('choose')}>{directory ? '更换' : '选择目录'}</button>
      {directory && <button type="button" className="qd-btn" disabled={busy} onClick={() => void change('clear')}>移除</button>}
    </div>
    <p>项目台账会记录这个地址，供 Agent 按需查阅。</p>
    {error && <p role="alert">{error}</p>}
  </section>;
}
