import { useEffect, useRef, useState } from 'react';
import { desktopHost } from '../../integration/desktop';

export function ExternalSelectionAccess() {
  const host = desktopHost();
  const access = host?.externalSelectionAccessibility;
  const windows = host?.platform === 'win32' && !!host.onExternalCollect;
  const [allowed, setAllowed] = useState<boolean>();
  const [error, setError] = useState(false);
  const [prompted, setPrompted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const request = useRef(0);

  async function check(prompt = false) {
    if (!access) return;
    const token = ++request.current;
    if (prompt) setPrompted(true);
    setWaiting(true);
    try {
      const value = await access(prompt);
      if (token === request.current) { setAllowed(value); setError(false); }
    } catch {
      if (token === request.current) { setAllowed(undefined); setError(true); }
    } finally {
      if (token === request.current) setWaiting(false);
    }
  }

  useEffect(() => {
    if (!access) return;
    const refresh = () => void check();
    refresh();
    window.addEventListener('focus', refresh);
    return () => { request.current++; window.removeEventListener('focus', refresh); };
  }, [access]);

  if (!access && !windows) return null;
  return <div className="qd-setting-row">
    <div>
      <strong>端外选段收藏</strong>
      <p>选中内容后点「收藏到笔记」或按 {windows ? 'Ctrl+Shift+Alt+C' : '⌘⇧⌥C'}。
        也可以先复制，再从{windows ? '系统托盘' : '菜单栏'}选「收藏剪贴板」。</p>
      {access && <p role={error ? 'alert' : 'status'}>{error ? '暂时无法读取权限状态' : allowed === undefined ? '正在检查辅助功能权限…' :
        allowed ? '辅助功能权限已开启' : '辅助功能权限未开启'}</p>}
      {allowed === false && <p>{prompted ? '如果没有弹窗，请手动在' : '在'}「系统设置 → 隐私与安全性 → 辅助功能」中开启 QuanDeck。</p>}
    </div>
    {access && allowed !== true && <button type="button" className="qd-btn ghost" disabled={waiting} onClick={() => void check(!error)}>
      {error ? '重新检查' : '启用辅助功能'}</button>}
  </div>;
}
