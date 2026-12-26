import { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { type DesktopHost } from '../../integration/desktop';

type Footprint = Awaited<ReturnType<DesktopHost['storageFootprint']>>;

function formatBytes(bytes: number | null) {
  if (bytes === null) return '暂无数据';
  const mib = bytes / 1024 ** 2;
  return mib >= 1024 ? `${(mib / 1024).toFixed(1)} GiB` : `${mib.toFixed(1)} MiB`;
}

export function StorageFootprint({ host }: { host: DesktopHost }) {
  const [report, setReport] = useState<Footprint>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error,setError] = useState('');
  const generation = useRef(0);

  const update = useCallback(async (clear = false) => {
    const token = ++generation.current;
    setBusy(true);
    setMessage('');
    setError('');
    let cleared = false;
    try {
      if (clear) { await host.clearHttpCache(); cleared = true; }
      const next = await host.storageFootprint();
      if (token !== generation.current) return;
      setReport(next);
      setMessage(clear ? '网页缓存已清理。' : '已更新本机占用。');
    } catch {
      if (token !== generation.current) return;
      if (cleared) setReport(undefined);
      setError(cleared ? '网页缓存已清理，占用读取失败，请刷新。' : clear ? '暂时无法清理网页缓存。' : '暂时无法读取本机占用，请刷新。');
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }, [host]);

  useEffect(() => { void update(); return () => { generation.current++; }; }, [update]);

  return <div className="qd-setting-row">
    <div>
      <strong>本机存储与内存</strong>
      {report && <>
        <p>磁盘可用 {formatBytes(report.availableBytes)} · 应用 {formatBytes(report.applicationBytes)}</p>
        <p>本地数据 {formatBytes(report.localBytes)} · 工具 {formatBytes(report.toolBytes)} · 缓存 {formatBytes(report.cacheBytes)}</p>
        <p>进程驻留内存合计约 {formatBytes(report.residentBytes)}，含共享内存。</p>
      </>}
      <p>清理网页缓存会保留笔记、附件和登录状态。</p>
      {error && <p role="alert">{error}</p>}
      {busy ? <p><LoadingState size="inline">正在读取本机占用</LoadingState></p> : <p role="status">{message}</p>}
    </div>
    <div className="qd-storage-controls">
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void update()}>刷新</button>
      {typeof host.clearHttpCache === 'function' && <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void update(true)}>清理网页缓存</button>}
    </div>
  </div>;
}
