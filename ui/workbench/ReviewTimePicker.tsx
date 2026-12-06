import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import './schedule-pickers.css';

const twoDigits = (value: number) => String(value).padStart(2, '0');

function TimePart({ label, max, value, onChange }: {
  label: string; max: number; value: string; onChange: (value: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const selected = value === '' ? undefined : Number(value);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const box = list.current, option = box?.querySelector<HTMLButtonElement>('[aria-pressed=true]');
      if (box && option) box.scrollTop = option.offsetTop - (box.clientHeight - option.clientHeight) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  function step(event: KeyboardEvent<HTMLInputElement>) {
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = Math.max(0, (selected ?? 1) - 1); break;
      case 'ArrowUp': next = Math.min(max, (selected ?? -1) + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = max; break;
      default: return;
    }
    event.preventDefault(); onChange(twoDigits(Math.max(0, Math.min(max,next))));
  }
  return <div className="qr-time-part">
    <label>{label}<input aria-label={label} type="text" role="spinbutton" inputMode="numeric" autoComplete="off" maxLength={2}
      value={value} aria-valuemin={0} aria-valuemax={max} aria-valuenow={selected !== undefined && selected <= max ? selected : undefined}
      aria-invalid={selected !== undefined && selected > max} onKeyDown={step} onFocus={event => event.currentTarget.select()}
      onChange={event => { if (/^\d{0,2}$/.test(event.target.value)) onChange(event.target.value); }}
      onBlur={() => { if (selected !== undefined && selected <= max) onChange(twoDigits(selected)); }}/></label>
    <div ref={list} className="qr-time-options" role="group" aria-label={label+'选项'}>
      {Array.from({ length: max + 1 }, (_, n) => <button type="button" key={n} tabIndex={-1}
        aria-label={twoDigits(n) + (max === 23 ? '时' : '分')} aria-pressed={n === selected}
        onClick={() => onChange(twoDigits(n))}>{twoDigits(n)}</button>)}
    </div>
  </div>;
}

export function ReviewTimePicker({ anchor, value, allowClear=true, onApply, onClose }: {
  anchor: HTMLButtonElement; value: string; allowClear?:boolean; onApply: (time: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [hour, setHour] = useState(value.slice(0,2) || '09');
  const [minute, setMinute] = useState(value.slice(3) || '00');
  const valid = hour !== '' && minute !== '' && Number(hour) <= 23 && Number(minute) <= 59;
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const target = window.matchMedia('(pointer:coarse)').matches
      ? node.querySelector<HTMLElement>('[aria-pressed=true]') : node.querySelector<HTMLInputElement>('input');
    target?.focus({preventScroll:true});
    return () => { node.close(); anchor.focus({preventScroll:true}); };
  }, [anchor]);
  function apply(time: string) { onApply(time); onClose(); }
  function confirm() { if (valid) apply(twoDigits(Number(hour)) + ':' + twoDigits(Number(minute))); }
  return createPortal(<dialog ref={dialog} className="qr-time-picker" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header><button data-qd-dismiss type="button" aria-label="关闭时间选择" onClick={onClose}><Icon name="close" size={16}/></button><h2 id={title}>选择时间</h2></header>
    <div className="qr-time-parts" onKeyDown={event => {
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
        event.preventDefault(); confirm();
      }
    }}>
      <TimePart label="小时" max={23} value={hour} onChange={setHour}/>
      <TimePart label="分钟" max={59} value={minute} onChange={setMinute}/>
    </div>
    <footer>{allowClear && <button type="button" className="qr-time-clear" onClick={() => apply('')}>清除时间</button>}
      <button type="button" onClick={onClose}>取消</button><button type="button" className="qr-time-apply" disabled={!valid} onClick={confirm}>确定</button></footer>
  </dialog>, document.body);
}
