import { useState, type FormEvent } from 'react';
import type { CanvasMethod } from '../../data/canvasMethod';

type HotelCheck = NonNullable<CanvasMethod['hotelCheck']>;
type Stay = HotelCheck['stay'];
const platforms = { booking: 'Booking', agoda: 'Agoda', trip: 'Trip.com' } as const;
const domains = { booking: 'booking.com', agoda: 'agoda.com', trip: 'trip.com' } as const;
type Platform = keyof typeof platforms;
const platformKeys = Object.keys(platforms) as Platform[];

export function HotelCheckEditor({value, save, saveGroupStay}: {
  value: HotelCheck;
  save: (value: HotelCheck) => Promise<boolean>;
  saveGroupStay?: (stay: Stay) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? '').trim();
    const urls: NonNullable<HotelCheck['urls']> = {};
    let stay: Stay;
    setError('');
    try {
      for (const key of platformKeys) {
        const raw = field(key);
        if (!raw) continue;
        let url: URL;
        try { url = new URL(raw); } catch { throw Error('请填写 ' + platforms[key] + ' 的酒店网址。'); }
        if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !(url.hostname === domains[key] || url.hostname.endsWith('.' + domains[key]))) {
          throw Error('请填写 ' + platforms[key] + ' 的酒店详情页。');
        }
        urls[key] = url.href;
      }
      if (['checkIn','checkOut','adults','rooms'].some(key => field(key))) {
        stay = {checkIn: field('checkIn'), checkOut: field('checkOut'), adults: Number(field('adults')), rooms: Number(field('rooms'))};
        if (!stay.checkIn || stay.checkOut <= stay.checkIn || !Number.isInteger(stay.adults) || !Number.isInteger(stay.rooms) ||
          stay.adults < 1 || stay.rooms < 1 || stay.rooms > stay.adults) throw Error('请填写入住和离店日期、成人数及房间数。');
      }
      setBusy(true);
      const next = {...value, urls: Object.keys(urls).length ? urls : undefined, stay};
      if (!await save(next)) throw Error('核实设置保存失败。');
      if (form.has('group') && saveGroupStay && !await saveGroupStay(stay)) throw Error('当前酒店已保存，其他酒店的入住条件未能同步。');
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '核实设置保存失败。');
    } finally { setBusy(false); }
  }
  return <section className="qd-hotel-check" aria-label="酒店平台核实" data-canvas-unsaved={editing || undefined}>
    <strong>{value.name}</strong>
    <div className="qd-hotel-platforms">{Object.values(platforms).map(label => <span key={label}>{label}</span>)}</div>
    {!editing && <>
      <p>{value.maxNightlyCny ? '每晚 ≤ ¥' + value.maxNightlyCny.toLocaleString('zh-CN') + ' · ' : ''}{value.stay ? value.stay.checkIn + ' → ' + value.stay.checkOut + ' · ' + value.stay.adults + ' 位成人 · ' + value.stay.rooms + ' 间房' : '入住条件未设置，房价与含早套餐待核实。'}</p>
      <button type="button" onClick={() => {setEditing(true); setError('');}}>编辑核实条件</button>
    </>}
    {editing && <form onSubmit={submit}>
      <div className="qd-method-stations"><label>入住<input type="date" name="checkIn" defaultValue={value.stay?.checkIn}/></label>
        <label>离店<input type="date" name="checkOut" defaultValue={value.stay?.checkOut}/></label>
        <label>成人数<input type="number" name="adults" min="1" max="30" defaultValue={value.stay?.adults}/></label>
        <label>房间数<input type="number" name="rooms" min="1" max="30" defaultValue={value.stay?.rooms}/></label></div>
      {saveGroupStay && <label className="qd-hotel-shared"><input type="checkbox" name="group" defaultChecked/>同组酒店共用入住条件</label>}
      <details><summary>指定酒店详情页</summary>{platformKeys.map(key => <label key={key}>{platforms[key]}
        <input name={key} type="url" aria-label={platforms[key] + ' 酒店详情页'} defaultValue={value.urls?.[key]} placeholder="留空时自动搜索"/></label>)}</details>
      {error && <p role="alert">{error}</p>}
      <div className="qd-method-actions"><button type="submit" disabled={busy}>保存条件</button><button type="button" disabled={busy} onClick={()=>setEditing(false)}>取消</button></div>
    </form>}
  </section>;
}
