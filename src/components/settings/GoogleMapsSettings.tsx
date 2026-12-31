import { useEffect, useId, useState } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { desktopHost } from '../../integration/desktop';
import {invalidateNoteMaps} from '../../../ui/workbench/map/noteMapSession';
import { Icon } from '../ui/Icon';

import { ConfirmDialog } from '../ui/ConfirmDialog';
import {AtlasArtSettings} from './AtlasArtSettings';

type Operation = 'save' | 'clear' | 'pilot' | 'authorize' | 'places' | 'ratings';

export function GoogleMapsSettings() {
  const host = desktopHost();
  const supported = Boolean(host?.googleMapsStatus && host.saveGoogleMapsKey && host.clearGoogleMapsKey);
  const id = useId();
  const [places,setPlaces] = useState<boolean|'ratings'>();
  const [automatic,setAutomatic] = useState<boolean>();
  const [configured, setConfigured] = useState<boolean>();
  const [readFailed, setReadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<Operation>();
  const [message, setMessage] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [failed, setFailed] = useState(false);
  const invalid = draft.trim().length > 256;

  useEffect(() => {
    if (!supported) return;
    let active = true;
    setReadFailed(false);
    // Read the two independent permissions together. A late preference
    // response must never turn a disabled switch into an apparent opt-in.
    Promise.all([host!.googleMapsStatus!(),host!.googlePlaceFusion?.().catch(()=>undefined)]).then(([status,enabled])=>{
      if (active) {
        setConfigured(status.configured);
        setAutomatic(status.automatic);
        setPlaces(enabled);
      }
    }).catch(() => {
      if (active) setReadFailed(true);
    });
    return () => { active = false; };
  }, [host, supported, retry]);

  async function run(operation: Operation) {
    if (!host || busy || readFailed || configured === undefined || (operation === 'save' && invalid)) return;
    setBusy(operation);
    setFailed(false);
    setMessage('');
    try {
      if (operation === 'places'||operation==='ratings') {
        if(places===undefined)return;
        const next=await host.googlePlaceFusion!(operation==='places'?!places:places==='ratings'?true:'ratings');
        setPlaces(next);
        setMessage(next==='ratings'?'已启用 Google 评分与营业时间查询。':
          operation==='ratings'?'已恢复基础地点检索。':next?'Google Places 会参与旅行地点检索。':'已停止自动查询 Google Places。');
      } else if (operation === 'pilot') {
        await host.openGoogleMapsPilot!();
        setMessage('试跑页已在浏览器打开，可查看两段铁路走向和查班次入口。');
      } else {
        const status = operation === 'authorize' ? await host.authorizeGoogleMaps!()
          : operation === 'save' ? await host.saveGoogleMapsKey!(draft.trim()) : await host.clearGoogleMapsKey!();
        invalidateNoteMaps();
        if(operation!=='authorize')setPlaces(false);
        setConfigured(status.configured);
        setAutomatic(status.automatic);
        setDraft('');
        if (operation === 'authorize') {
          setMessage(status.automatic ? '已启用自动加载地图。' : '本次可以使用，自动加载尚未开启。');
        } else if (operation === 'clear') {
          setMessage(status.configured ? '仍有可用密钥，请检查配置。' : '本机保存的 API Key 已清除。');
        } else {
          setMessage(status.automatic === false ? '密钥已保存。自动加载尚未开启，请单独授权。' : '地图密钥已保存。');
        }
      }
    } catch {
      setFailed(true);
      if (operation !== 'pilot') {
        setConfigured(undefined);
        setAutomatic(undefined);
        setRetry(value=>value+1);
      }
      setMessage(operation === 'authorize' ? '未能启用。请检查登录钥匙串是否已解锁，然后重试。' : operation === 'pilot' ? '试跑页未能打开，请确认默认浏览器可用，且本机端口 43827 可用后重试。'
        : operation === 'places'||operation==='ratings' ? '地点检索偏好未能更新，请核对当前状态后重试。'
        : operation === 'save' ? '保存失败，请核对 API Key 并检查系统凭据存储是否可用。'
        : '清除失败，请重试。');
    } finally {
      setBusy(undefined);
      setConfirmClear(false);
    }
  }

  const disabled = !!busy || configured === undefined || readFailed;
  return <><details className="qd-map-service" open>
    <summary>
      <strong>Google 地图服务</strong>
      <small>{supported ? configured === undefined ? (readFailed ? '读取失败' : <LoadingState size="inline">正在读取</LoadingState>) : configured ? '已配置' : '未配置' : '桌面端设置'}</small>
      <Icon name="chevron-right" size={15}/>
    </summary>
    {supported ? <>
      {readFailed && <p role="alert">未能读取密钥状态。 <button type="button" className="qd-link" onClick={() => setRetry(value => value + 1)}>重新读取</button></p>}
      <form className="qd-profile-form" onSubmit={event => { event.preventDefault(); if (draft.trim()) void run('save'); }}>
        <label htmlFor={id}>API Key</label>
        <input id={id} type="password" aria-invalid={invalid} value={draft} autoComplete="off" spellCheck={false} disabled={disabled}
          placeholder={configured ? '••••••••（输入新密钥可替换）' : '粘贴 Maps Demo Key 或浏览器 API Key'}
          onChange={event => { setDraft(event.target.value); setMessage(''); }}/>
        {invalid && <p role="alert">密钥不能超过 256 个字符。</p>}
        <div className="qd-settings-form-actions">
          <button type="submit" className="qd-btn primary" disabled={disabled || invalid || !draft.trim()}>{busy === 'save' ? '保存中…' : '保存密钥'}</button>
          {configured && <button type="button" className="qd-link" disabled={disabled} onClick={() => setConfirmClear(true)}>清除密钥</button>}
        </div>
      </form>
      {configured && automatic !== undefined && host?.authorizeGoogleMaps && <div className="qd-setting-row">
        <div><strong>自动加载地点与路线</strong><p>{automatic ? '打开笔记或收到地点回执时，自动使用已配置的地图服务。' : '在这里授权后，今后打开笔记会自动使用地图密钥。'}</p></div>
        {!automatic && <button type="button" className="qd-btn ghost" disabled={disabled || !!draft.trim()} onClick={()=>void run('authorize')}>{busy==='authorize'?'正在授权…':'授权自动加载'}</button>}
      </div>}
      {host?.googlePlaceFusion && <div className="qd-setting-row">
        <div><strong>旅行检索使用 Google Places</strong>
          <p>{!configured?'请先配置允许访问 Places API (New) 的密钥。':!automatic?'请先授权自动加载。':''}只发送公开地区和分类，每轮最多 4 次查询，可能计费。结果仅在本次窗口展示。</p></div>
        {configured!==undefined&&places===undefined?
          <button type="button" className="qd-btn ghost" disabled={disabled} onClick={()=>{
            setConfigured(undefined);
            setRetry(value=>value+1);
          }}>重新读取地点检索偏好</button>:
          <button type="button" className="qd-btn ghost" aria-pressed={!!places}
            disabled={disabled||!!draft.trim()||!places&&(!configured||!automatic)} onClick={()=>void run('places')}>
            {busy==='places'?'保存中…':places?'停用地点检索':'启用地点检索'}
          </button>}
      </div>}
      {host?.googlePlaceFusion&&!!places&&<div className="qd-setting-row">
        <div><strong>Google 评分与营业时间</strong>
          <p>同时获取评价数量与价格档位。会使用计费更高的 Text Search Enterprise，默认关闭。</p></div>
        <button type="button" className="qd-btn ghost" aria-pressed={places==='ratings'}
          disabled={disabled||!!draft.trim()||!automatic} onClick={()=>void run('ratings')}>
          {busy==='ratings'?'保存中…':places==='ratings'?'仅查基础信息':'启用评分与营业时间'}
        </button>
      </div>}
      {host?.openGoogleMapsPilot && <div className="qd-setting-row">
        <div><strong>公共交通试跑</strong><p>{draft.trim() ? '请先保存或清空输入框中的新密钥。'
          : !configured ? '保存地图密钥后即可试跑。' : '用京都、敦贺、金泽三站检查底图与铁路走向。'}</p></div>
        <button type="button" className="qd-btn ghost" disabled={disabled || !configured || !!draft.trim()} onClick={() => void run('pilot')}>
          {busy === 'pilot' ? '打开中…' : '打开试跑页'} <Icon name="external" size={14}/>
        </button>
      </div>}
      <p role={failed ? 'alert' : 'status'} className="qd-setting-feedback">{message}</p>
      {confirmClear && <ConfirmDialog destructive title="清除地图密钥？" text="移除本机保存的 Google 地图密钥和自动加载授权。已保存的地点与行程不会删除。"
        busy={!!busy} confirmLabel="确认清除" onClose={() => setConfirmClear(false)} onConfirm={() => void run('clear')}/>}
    </> : <p>请在 QuanDeck 桌面版中保存密钥和打开试跑页。</p>}
    <details className="qd-saved-dsh-help">
      <summary>密钥与 Google API 配置说明</summary>
      <p>试跑页使用日本国土交通省的铁路数据。关于演示密钥的配额和适用范围，请查看<a href="https://developers.google.com/maps/documentation/javascript/demo-key?hl=zh-cn" target="_blank" rel="noreferrer">演示密钥说明</a>。</p>
      <p>使用标准浏览器密钥时，在 Google Cloud 启用计费和 Maps JavaScript API。查询 Google 支持地区的公共交通还需启用 Routes API。将密钥的网站限制设为 <code>http://127.0.0.1:43827/*</code>，API 限制选实际启用的 API。<a href="https://developers.google.com/maps/documentation/javascript/get-api-key?hl=zh-cn" target="_blank" rel="noreferrer">浏览器密钥设置</a></p>
      <p>从 Google 搜索地点、查 Place ID 或取照片时，可另行启用 Places API (New)。三站试跑使用 Wikimedia Commons 的照片。</p>
    </details>
  </details><AtlasArtSettings/></>;
}
