import { useId, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import { Icon } from '../ui/Icon';
import { saveReviewedPreferences, usePreferences, type Preferences } from '../../state/preferences';
import rareUiLicense from '../ui/ai/RARE-UI-LICENSE.txt?raw';

async function profilePhoto(file: File): Promise<string> {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片');
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw Error('无法读取图片，请换一张头像。'); });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const canvasContext = canvas.getContext('2d');
    if (!canvasContext) throw new Error('无法预览头像');
    const size = Math.min(bitmap.width, bitmap.height);
    canvasContext.fillStyle = '#fff';
    canvasContext.fillRect(0, 0, canvas.width, canvas.height);
    canvasContext.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally { bitmap.close(); }
}

function usePersonalForm() {
  const { preferences } = usePreferences();
  const [pending, setPending] = useState<Partial<Preferences>>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  function clear() { setMessage(''); setError(''); }

  async function save(patch: Partial<Preferences>, success: string, photo?: File) {
    if (pending) return false;
    clear();
    setPending(patch);
    try {
      const expected = Object.fromEntries(Object.keys(patch).map(key => [key, preferences[key as keyof Preferences]]));
      const next = photo ? { avatar: await profilePhoto(photo) } : patch;
      await saveReviewedPreferences(next, expected);
      setMessage(success);
      return true;
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : '';
      setError(/^(设置已在别处|设置可能已保存|请选择|无法读取图片|无法预览头像)/.test(detail)
        ? detail : '设置未保存，请检查本机存储空间后重试。');
      return false;
    } finally { setPending(undefined); }
  }
  const feedback = error ? <p role="alert" className="qd-setting-feedback">{error}</p>
    : <p className="qd-setting-feedback" role="status">{pending ? '正在保存…' : message}</p>;
  return { preferences, pending, clear, save, feedback };
}

export function ProfileSettings() {
  const id = useId();
  const { preferences, pending, clear, save, feedback } = usePersonalForm();
  const [draft, setDraft] = useState<{ name: string; original: string }>();
  const name = draft?.name ?? preferences.name;
  const stale = draft && draft.original !== preferences.name;
  const busy = !!pending;
  return <>
    <div className="qd-profile-preview">
      <label htmlFor={id + '-photo'} className="qd-profile-initial" aria-hidden="true">
        {preferences.avatar ? <img alt="" src={preferences.avatar} /> : Array.from(preferences.name)[0]}
      <span><Icon name="pencil" size={13}/></span>
      </label>
      <div>
        <div className="qd-profile-photo-actions">
          <label>更换头像<input id={id + '-photo'} type="file" accept="image/png,image/jpeg,image/webp" aria-label="选择头像" disabled={busy}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void save({ avatar: preferences.avatar }, '头像已保存', file);
            }}/></label>
          {preferences.avatar && <button type="button" className="qd-link" disabled={busy}
            onClick={() => void save({ avatar: undefined }, '已恢复默认头像')}>恢复默认头像</button>}
        </div>
        <p>PNG、JPEG 或 WebP，最大 8 MB</p>
      </div>
    </div>
    <form className="qd-profile-form qd-name-form" onSubmit={async event => {
      event.preventDefault();
      if (!name.trim() || stale || name.trim() === preferences.name) return;
      if (await save({name:name.trim()}, '名称已保存')) setDraft(undefined);
    }}>
      <label htmlFor={id + '-name'}>显示名称</label>
      <input id={id + '-name'} maxLength={40} value={name} required readOnly={busy}
        aria-invalid={!name.trim() || !!stale} onChange={event => {
          setDraft({ name: event.target.value, original: draft?.original ?? preferences.name });
          clear();
        }}/>
      <div className="qd-settings-form-actions">
        <button className="qd-btn primary" type="submit" disabled={busy || !name.trim() || stale || name.trim() === preferences.name}>保存</button>
      </div>
      {stale ? <p role="alert">名称已在别处修改。<button type="button" className="qd-link" onClick={() => {setDraft(undefined); clear();}}>使用最新名称</button></p>
        : !name.trim() && <p role="alert">名称不能为空。</p>}
    </form>
    <label className="qd-setting-row qd-motion-setting" data-clickable={!busy}>
      <span><strong>减弱动态效果</strong><small id={id + '-motion-help'}>关闭时跟随系统设置。</small></span>
      <input type="checkbox" role="switch" aria-label="减弱动态效果" aria-describedby={id + '-motion-help'} disabled={busy}
        checked={pending?.reduceMotion ?? preferences.reduceMotion}
        onChange={event => void save({reduceMotion: event.target.checked}, '动态效果已更新')}/>
    </label>
    {feedback}
    <div className="qd-motion-credits">
      <details><summary>动效与许可</summary>
        <p>部分 AI 交互动效来自 <a href="https://rareui.com" target="_blank" rel="noreferrer">Rare UI</a></p>
        <pre>{rareUiLicense}</pre>
      </details>
    </div>
  </>;
}

const alerts = [
  ['alertImportant', '需要回复或授权'],
  ['alertExceptions', '执行异常与切换'],
  ['alertStalled', '执行久未更新'],
] as const;

export function NotificationSettings() {
  const { preferences, pending, save, feedback } = usePersonalForm();
  const enabled = pending?.notifications ?? preferences.notifications;
  if (!desktopHost()) return <p className="qd-settings-hint">请在 QuanDeck 桌面版中设置日程和任务提醒。</p>;
  return <>
    <label className="qd-setting-row" data-clickable={!pending}>
      <span><strong>桌面提醒</strong><small>{enabled ? '请同时允许系统发送 QuanDeck 通知。' : '重新开启后，保留以下提醒选择。'}</small></span>
      <input type="checkbox" role="switch" aria-label="桌面提醒" checked={enabled} disabled={!!pending}
        onChange={event => void save({notifications:event.target.checked}, '桌面提醒已更新')}/>
    </label>
    <fieldset className="qd-alert-types" disabled={!enabled || !!pending}>
      <legend>任务动态</legend>
      {alerts.map(([key, title]) => <label key={key} className="qd-setting-row"><strong>{title}</strong>
        <input type="checkbox" role="switch" aria-label={title} checked={(pending?.[key] ?? preferences[key]) !== false}
          onChange={event => void save({[key]:event.target.checked}, '任务提醒已更新')}/>
      </label>)}
    </fieldset>
    {feedback}
    <div className="qd-reminder-note">
      <h3>日程提醒时间</h3>
      <p>提前 1 小时和到点时提醒。逾期未完成，每天 08:00 和 18:00 提醒。</p>
      <p>关窗后仍会提醒。完全退出后，下次打开时补提醒。</p>
    </div>
  </>;
}
