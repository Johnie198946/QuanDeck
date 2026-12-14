import { useEffect, useState } from 'react';
import { desktopHost } from '../../integration/desktop';

export function ExternalSelectionAccess() {
  const access = desktopHost()?.externalSelectionAccessibility;
  const [allowed, setAllowed] = useState<boolean>();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!access) return;
    let active = true;
    const refresh = () => void access().then(value => {
      if (active) { setAllowed(value); setError(false); }
    }, () => {
      if (active) setError(true);
    });
    refresh();
    window.addEventListener('focus',refresh);
    return () => { active = false; window.removeEventListener('focus',refresh); };
  },[access]);

  if (!access) return null;
  return <div className="qd-setting-row">
    <div>
      <strong>端外选段收藏</strong>
      <p>在「系统设置 → 隐私与安全性 → 辅助功能」开启 QuanDeck，选中文字后即可显示收藏按钮。</p>
      <p role="status">{error ? '暂时无法读取权限状态' : allowed === undefined ? '正在检查辅助功能权限…' :
        allowed ? '辅助功能权限已开启' : '辅助功能权限未开启'}</p>
    </div>
    {allowed !== true && <button type="button" className="qd-btn ghost" onClick={() => {
      void access(true).then(value => { setAllowed(value); setError(false); }, () => setError(true));
    }}>启用辅助功能</button>}
  </div>;
}
