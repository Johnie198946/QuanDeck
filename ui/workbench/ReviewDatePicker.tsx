import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useSurfaceChange } from '../../src/components/ui/surfaceMotion';
import { Icon } from '../../src/components/ui/Icon';
import { dateDay, dayText } from '../../src/data/projectPlanning';
import { dateInZone } from '../../src/data/timeline';
import { ReviewTimePicker } from './ReviewTimePicker';
import './board-calendar.css';

const weekdays = ['日','一','二','三','四','五','六'];

function monthDays(date: string, step: number) {
  const month = new Date(date.slice(0,7)+'-01T12:00:00Z');
  month.setUTCMonth(month.getUTCMonth() + step);
  return month.toISOString().slice(0,10);
}

export function ReviewDatePicker({ anchor, value, min, title, time, timeRequired, initiallyUnset, projectSpace=false, applyLabel = '确定', today: projectToday, onClear, onClose, onApply }: {
  anchor: HTMLButtonElement; value: string; min?: string; title: string; applyLabel?: string;
  time?:string; timeRequired?:boolean; initiallyUnset?:boolean; projectSpace?:boolean;
  today?: string; onClear?: () => void | Promise<void>;
  onClose: () => void; onApply: (date: string, time?:string) => void | Promise<void>;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [draft,setDraft] = useState(value);
  const [clock,setClock]=useState(time);
  const [editClock,setEditClock]=useState(false);
  const timeButton=useRef<HTMLButtonElement>(null);
  const [compact,setCompact] = useState(() => window.matchMedia('(max-width: 600px)').matches);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const today = projectToday ?? dateInZone(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const titleId = useId();
  const selectedLabel = new Date(draft+'T12:00:00Z').toLocaleDateString('zh-CN',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'});
  useLayoutEffect(() => {
    const node = dlg.current!;
    const media = window.matchMedia('(max-width: 600px)');
    const resize = () => setCompact(media.matches);
    node.showModal();
    media.addEventListener('change',resize);
    node.querySelector<HTMLButtonElement>('[data-cursor=true]')?.focus({preventScroll:true});
    return () => {
      media.removeEventListener('change',resize); node.close(); anchor.focus({preventScroll:true});
    };
  }, [anchor]);
  async function save(clear = false) {
    if (saving.current) return;
    if (!clear && draft === value && clock===time && !initiallyUnset) {onClose();return;}
    saving.current = true;setBusy(true);setError('');
    try {
      if (clear) await onClear?.();
      else await onApply(draft,clock);
      onClose();
    }
    catch (error) {setError(error instanceof Error ? error.message : '日期未保存，请重试');}
    finally {saving.current=false;setBusy(false);}
  }
  return createPortal(<dialog ref={dlg} className="qr-board-calendar" data-project-space={projectSpace || undefined} aria-labelledby={titleId}
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!saving.current)onClose();}}
    onClick={e=>{
      if(e.target!==dlg.current || saving.current)return;
      const rect=dlg.current.getBoundingClientRect();
      if(e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom)onClose();
    }}>
    <header className="qr-date-heading">
      <button data-qd-dismiss type="button" aria-label="关闭日期选择" disabled={busy} onClick={onClose}><Icon name="close" size={15}/></button>
      <h2 id={titleId}>选择日期<span className="qr-calendar-sr">，{title}</span></h2>
      <p aria-live="polite">{selectedLabel}</p>
    </header>
    <ReviewCalendarGrid value={draft} min={min} today={today} compact={compact} busy={busy} onPick={date=>{setDraft(date);setError('');}}/>
    {clock!==undefined && <div className="qr-calendar-time"><span>{timeRequired ? '开始时间':'时间'}</span>
      <button ref={timeButton} type="button" aria-haspopup="dialog" aria-expanded={editClock} disabled={busy} onClick={()=>setEditClock(true)}>
        <Icon name="clock" size={14}/>{clock || '全天'}<Icon name="chevron-down" size={12}/>
      </button>
      {editClock && timeButton.current && <ReviewTimePicker anchor={timeButton.current} value={clock} allowClear={!timeRequired}
        onApply={setClock} onClose={()=>setEditClock(false)}/>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <footer>{onClear && <button type="button" disabled={busy} onClick={()=>void save(true)}>清除日期</button>}<button type="button" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="qr-apply-date" disabled={busy} onClick={()=>void save()}>{busy ? '保存中…' : applyLabel}</button>
    </footer>
  </dialog>,document.body);
}

export function ReviewCalendarGrid({value,min,max,today,compact=true,busy=false,onPick,marked,range}:{
  value:string;min?:string;max?:string;today?:string;compact?:boolean;busy?:boolean;
  onPick:(date:string)=>void;marked?:ReadonlySet<string>;range?:{start:string;end:string};
}){
  const grid=useRef<HTMLDivElement>(null);
  const [cursor,setCursor] = useState(value);
  const [month,setMonth] = useState(() => monthDays(value,0));
  const calendar = useSurfaceChange<HTMLDivElement>(month, 'week');
  const months = compact ? [month] : [month, monthDays(month,1)];
  function focusDay(date: string) {
    const to = min && date<min ? min : max && date>max ? max : date;
    if (!months.includes(monthDays(to,0))) setMonth(monthDays(to,0));
    setCursor(to);
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>('[data-cursor=true]')?.focus({preventScroll:true}));
  }
  function pageMonth(step: number) {
    const to = monthDays(month,step);
    const target = min && to<min ? min : to;
    setMonth(to);setCursor(target);
  }
  function keyDay(event: KeyboardEvent<HTMLButtonElement>) {
    const day=dateDay(cursor)!;
    const weekday=new Date(cursor+'T12:00:00Z').getUTCDay();
    const deltas: Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday};
    let date = event.key in deltas ? dayText(day+deltas[event.key]) : undefined;
    if(event.key==='PageUp' || event.key==='PageDown') {
      const start=monthDays(cursor,event.key==='PageUp' ? -1 : 1);
      const last=dayText(dateDay(monthDays(start,1))!-1);
      date=start.slice(0,8)+(cursor.slice(8)>last.slice(8) ? last.slice(8) : cursor.slice(8));
    }
    if(date) {event.preventDefault();focusDay(date);}
  }
  return (
    <div className="qr-date-body" ref={grid}>
      <div ref={calendar} className="qr-months">
        {months.map(shownMonth => {
          const first=dateDay(shownMonth)!;
          const start=new Date(shownMonth+'T12:00:00Z').getUTCDay();
          const count=dateDay(monthDays(shownMonth,1))!-first;
          const label=shownMonth.slice(0,4)+'年'+Number(shownMonth.slice(5,7))+'月';
          return <section className="qr-month" key={shownMonth} aria-label={label}>
            <h3>{label}</h3>
            <div className="qr-calendar-week" aria-hidden="true">{weekdays.map(day=><span key={day}>{day}</span>)}</div>
            <div className="qr-calendar-days" role="group" aria-label={label+'日期'}>
              {Array.from({length:start},(_,i)=><span key={'empty'+i} aria-hidden="true"/>)}
              {Array.from({length:count},(_,i)=>{
                const date=dayText(first+i);
                return <button type="button" key={date} data-day={date}
                  data-in-range={range&&date>range.start&&date<range.end||undefined} data-marked={marked?.has(date)||undefined} data-cursor={date===cursor}
                  disabled={busy || !!min && date<min || !!max && date>max} aria-label={date} aria-pressed={date===value}
                  aria-current={date===today ? 'date' : undefined} tabIndex={date===cursor ? 0 : -1}
                  onKeyDown={keyDay} onClick={()=>{setCursor(date);onPick(date);}}>{i+1}</button>;
              })}
            </div>
          </section>;
        })}
      </div>
      <button className="qr-prev-month" type="button" aria-label="上个月" disabled={busy || !!min && month<=monthDays(min,0)} onClick={()=>pageMonth(-1)}><Icon name="chevron-left" size={16}/></button>
      <button className="qr-next-month" type="button" aria-label="下个月" disabled={busy || !!max && month>=monthDays(max,0)} onClick={()=>pageMonth(1)}><Icon name="chevron-right" size={16}/></button>
    </div>
  );
}
