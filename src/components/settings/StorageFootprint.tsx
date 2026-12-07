import { useCallback, useEffect, useState } from 'react';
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

  const update = useCallback(async (clear = false) => {
    setBusy(true);
    setMessage('');
    try {
      if (clear) await host.clearHttpCache();
      setReport(await host.storageFootprint());
      if (clear) setMessage('网页缓存已清理。');
    } catch {
      setMessage(clear ? '暂时无法清理缓存或刷新占用。' : '暂时无法读取本机占用。');
    } finally {
      setBusy(false);
    }
  }, [host]);

  useEffect(() => { void update(); }, [update]);

  return <div className="qd-setting-row">
    <div>
      <strong>本机存储与内存</strong>
      {report && <>
        <p>磁盘可用 {formatBytes(report.availableBytes)} · 应用 {formatBytes(report.applicationBytes)}</p>
        <p>本地数据 {formatBytes(report.localBytes)} · 工具 {formatBytes(report.toolBytes)} · 缓存 {formatBytes(report.cacheBytes)}</p>
        <p>进程驻留内存合计约 {formatBytes(report.residentBytes)}，含共享内存。</p>
      </>}
      <p>清理网页缓存会保留笔记、附件和登录状态。</p>
      <p role="status">{message || (busy ? '读取中…' : '')}</p>
    </div>
    <div>
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void update()}>刷新</button>
      <button type="button" className="qd-btn ghost" disabled={busy} onClick={() => void update(true)}>清理网页缓存</button>
    </div>
  </div>;
}
