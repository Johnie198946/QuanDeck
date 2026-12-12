import { useEffect, useId, useState } from 'react';
import { desktopHost } from '../../integration/desktop';
import {invalidateNoteMaps} from '../../../ui/workbench/map/noteMapSession';
import { Icon } from '../ui/Icon';

import {AtlasArtSettings} from './AtlasArtSettings';

type Operation = 'save' | 'clear' | 'pilot' | 'authorize';

export function GoogleMapsSettings() {
  const host = desktopHost();
  const supported = Boolean(host?.googleMapsStatus && host.saveGoogleMapsKey && host.clearGoogleMapsKey && host.openGoogleMapsPilot);
  const id = useId();
  const [automatic,setAutomatic] = useState<boolean>();
  const [configured, setConfigured] = useState<boolean>();
  const [readFailed, setReadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<Operation>();
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!supported) return;
    let active = true;
    setReadFailed(false);
    host!.googleMapsStatus!().then(status => {
      if (active) { setConfigured(status.configured); setAutomatic(status.automatic); }
    }).catch(() => {
      if (active) setReadFailed(true);
    });
    return () => { active = false; };
  }, [host, supported, retry]);

  async function run(operation: Operation) {
    if (!host || busy || configured === undefined) return;
    setBusy(operation);
    setMessage('');
    try {
      if (operation === 'pilot') {
        await host.openGoogleMapsPilot!();
        setMessage('试跑页已在浏览器打开，可查看两段铁路走向和查班次入口。');
      } else {
        const status = operation === 'authorize' ? await host.authorizeGoogleMaps!()
          : operation === 'save' ? await host.saveGoogleMapsKey!(draft.trim()) : await host.clearGoogleMapsKey!();
        invalidateNoteMaps();
        setConfigured(status.configured);
        setAutomatic(status.automatic);
        setDraft('');
        setMessage(operation === 'authorize' ? '已启用自动加载地图。' : status.configured ? '地图密钥已保存。' : '本机保存的 API Key 已清除。');
      }
    } catch {
      setRetry(value=>value+1);
      setMessage(operation === 'authorize' ? '未能启用。请检查登录钥匙串是否已解锁，然后重试。' : operation === 'pilot' ? '试跑页未能打开，请确认默认浏览器可用，且本机端口 43827 可用后重试。'
        : operation === 'save' ? '保存失败，请核对 API Key 并检查系统凭据存储是否可用。'
        : '清除失败，请重试。');
    } finally {
      setBusy(undefined);
    }
  }

  const disabled = !!busy || configured === undefined;
  return <><details className="qd-map-service" open>
    <summary>
      <strong>Google 地图服务</strong>
      <small>{supported ? configured === undefined ? (readFailed ? '读取失败' : '正在读取…') : configured ? '已配置' : '未配置' : '桌面端设置'}</small>
      <Icon name="chevron-right" size={15}/>
    </summary>
    {supported ? <>
      {readFailed && <p role="alert">未能读取密钥状态。 <button type="button" className="qd-link" onClick={() => setRetry(value => value + 1)}>重新读取</button></p>}
      <form className="qd-profile-form" onSubmit={event => { event.preventDefault(); if (draft.trim()) void run('save'); }}>
        <label htmlFor={id}>API Key</label>
        <input id={id} type="password" value={draft} autoComplete="off" spellCheck={false} disabled={disabled}
          placeholder={configured ? '••••••••（输入新密钥可替换）' : '粘贴 Maps Demo Key 或浏览器 API Key'}
          onChange={event => { setDraft(event.target.value); setMessage(''); }}/>
        <div className="qd-settings-form-actions">
          <button type="submit" className="qd-btn primary" disabled={disabled || !draft.trim()}>{busy === 'save' ? '保存中…' : '保存密钥'}</button>
          {configured && <button type="button" className="qd-link" disabled={disabled} onClick={() => void run('clear')}>清除密钥</button>}
        </div>
      </form>
      {configured && automatic !== undefined && host?.authorizeGoogleMaps && <div className="qd-setting-row">
        <div><strong>自动加载地点与路线</strong><p>{automatic ? '打开笔记或收到地点回执时，自动使用已配置的地图服务。' : '在这里授权后，今后打开笔记会自动使用地图密钥。'}</p></div>
        {!automatic && <button type="button" className="qd-btn ghost" disabled={disabled} onClick={()=>void run('authorize')}>{busy==='authorize'?'正在授权…':'授权自动加载'}</button>}
      </div>}
      <div className="qd-setting-row">
        <div><strong>D4 公共交通试跑</strong><p>京都 → 敦贺 → 金泽。在 Google 底图查看两段铁路走向，并逐段核对班次。</p></div>
        <button type="button" className="qd-btn ghost" disabled={disabled || !configured || !!draft.trim()} onClick={() => void run('pilot')}>
          {busy === 'pilot' ? '打开中…' : '打开试跑页'} <Icon name="external" size={14}/>
        </button>
      </div>
      <p role="status" className="qd-setting-feedback">{message}</p>
    </> : <p>请在 QuanDeck 桌面版中保存密钥和打开试跑页。</p>}
    <details className="qd-saved-dsh-help">
      <summary>密钥与 Google API 配置说明</summary>
      <p>已有 Maps Demo Key 可直接试跑地图和路线，无需启用计费。演示密钥有每日配额，适用于测试和原型。Google Routes API 不提供日本公共交通班次，D4 使用日本国土交通省的铁路数据。<a href="https://developers.google.com/maps/documentation/javascript/demo-key?hl=zh-cn" target="_blank" rel="noreferrer">演示密钥说明</a></p>
      <p>使用标准浏览器密钥时，在 Google Cloud 启用计费和 Maps JavaScript API。查询 Google 支持地区的公共交通还需启用 Routes API。将密钥的网站限制设为 <code>http://127.0.0.1:43827/*</code>，API 限制选实际启用的 API。<a href="https://developers.google.com/maps/documentation/javascript/get-api-key?hl=zh-cn" target="_blank" rel="noreferrer">浏览器密钥设置</a></p>
      <p>从 Google 搜索地点、查 Place ID 或取照片时，可另行启用 Places API (New)。演示密钥不支持用户上传的照片；本次三站照片已有 Wikimedia Commons 来源。</p>
    </details>
  </details><AtlasArtSettings/></>;
}
