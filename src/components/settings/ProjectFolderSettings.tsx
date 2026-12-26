import { useEffect, useState } from 'react';
import { desktopHost, type DesktopHost } from '../../integration/desktop';
import { Icon } from '../ui/Icon';

type Location = NonNullable<Awaited<ReturnType<NonNullable<DesktopHost['projectFolder']>>>>;
const locationIssue = (reason: unknown) => reason instanceof Error
  ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
  : '无法读取项目文件夹，请检查访问权限。';

export function useProjectFolder(projectId?: string) {
  const service = desktopHost()?.projectFolder;
  const [result, set] = useState<{id?: string; location?: Location; issue?: string}>();
  useEffect(() => {
    if (!service || !projectId) return;
    let current = true;
    void service('status',projectId).then(value => {
      if (current && value) set({id:projectId,location:value});
    }, reason => { if (current) set({id:projectId,issue:locationIssue(reason)}); });
    return () => { current = false; };
  }, [service,projectId]);
  return result?.id === projectId ? result : undefined;
}

export function ProjectFolderSettings() {
  const service = desktopHost()?.projectFolder;
  const [location,setLocation] = useState<Location>();
  const [busy,setBusy] = useState(false);
  const [issue,fail] = useState('');
  const [notice,notify] = useState('');
  const [loading,setLoading] = useState(true);
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (!service) return;
    let current = true;
    setLoading(true);
    fail('');
    void service('status').then(value => {
      if (current && value) setLocation(value);
      else if (current) fail('无法读取保存位置。');
    }, reason => { if (current) fail(locationIssue(reason)); })
      .finally(() => {if (current) setLoading(false);});
    return () => { current = false; };
  },[service,retry]);
  if (!service) return null;
  async function change(action:'choose'|'open') {
    if (busy || !service) return;
    setBusy(true);
    fail(''); notify('');
    try {
      const next = await service(action);
      if (!next) { notify('已取消选择。'); return; }
      setLocation(next);
      if (action === 'choose') notify('保存位置已更新，已有文件保留在原处。');
    } catch (reason) { fail(locationIssue(reason)); }
    finally { setBusy(false); }
  }
  return <div className="qd-setting-row qd-project-folders" aria-busy={busy}>
    <div>
      <strong>项目文件夹</strong>
      <p>保存 Agent 生成的文件和汇报。旧文件留在原处。</p>
      {location && <button type="button" className="qd-link qd-folder-path" disabled={busy}
        aria-label="打开项目文件夹位置" title={location.root} onClick={() => void change('open')}>
        <Icon name="folder" size={15}/><span>{location.root}</span><Icon name="external" size={13}/>
      </button>}
      {notice && <p role="status">{notice}</p>}
      {issue && <p role="alert">{issue} {!location && <button type="button" className="qd-link" disabled={busy} onClick={() => setRetry(value => value + 1)}>重新读取</button>}</p>}
    </div>
    <button type="button" className="qd-btn ghost" disabled={busy||loading} onClick={() => void change('choose')}>
      {loading ? '正在读取…' : location?.custom ? '更换保存位置' : '选择保存位置'}
    </button>
  </div>;
}
