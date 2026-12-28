import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ModalDialog } from '../../src/components/ui/ModalDialog';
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

type DayRange = {start:string;end:string};
type RangeSelection = {
  selected?:DayRange;
  description:string;
  fields?:ReactNode;
  onPick:(date:string)=>void;
  onRange:(range:DayRange)=>void;
};
export function ReviewDatePicker({ anchor, value, min, title, range, time, timeRequired, initiallyUnset, projectSpace=false, applyLabel = '确定', today: projectToday, onClear, onClose, onApply }: {
  anchor: HTMLButtonElement; value: string; min?: string; title: string; applyLabel?: string;
  range?:RangeSelection; time?:string; timeRequired?:boolean; initiallyUnset?:boolean; projectSpace?:boolean;
  today?: string; onClear?: () => void | Promise<void>;
  onClose: () => void; onApply: (date: string, time?:string) => void | Promise<void>;
}) {
  const [draft,setDraft] = useState(value);
  const [preview,setPreview]=useState<DayRange>();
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
    const media = window.matchMedia('(max-width: 600px)');
    const resize = () => setCompact(media.matches);
    media.addEventListener('change',resize);
    return () => media.removeEventListener('change',resize);
  }, []);
  async function save(clear = false) {
    if (saving.current) return;
    if (!range && !clear && draft === value && clock===time && !initiallyUnset) {onClose();return;}
    saving.current = true;setBusy(true);setError('');
    try {
      if (clear) await onClear?.();
      else await onApply(range?.selected?.start??draft,clock);
      onClose();
    }
    catch (error) {setError(error instanceof Error ? error.message : '日期未保存，请重试');}
    finally {saving.current=false;setBusy(false);}
  }
  return createPortal(<ModalDialog className="qr-board-calendar" data-project-space={projectSpace || undefined}
    aria-labelledby={titleId} initialFocus="[data-cursor=true]" returnFocus={{current:anchor}}
    busy={busy} dismissOnBackdrop onDismiss={()=>{if(!saving.current)onClose();}}>
    <header className="qr-date-heading">
      <button data-qd-dismiss type="button" aria-label="关闭日期选择" disabled={busy} onClick={onClose}><Icon name="close" size={15}/></button>
      <h2 id={titleId}>{range?title:<>选择日期<span className="qr-calendar-sr">，{title}</span></>}</h2>
      <p aria-live="polite">{preview?preview.start+' 至 '+preview.end+' · '+(dateDay(preview.end)!-dateDay(preview.start)!+1)+' 天':range?.description??selectedLabel}</p>
    </header>
    <ReviewCalendarGrid value={range?value:draft} min={min} today={today} compact={compact} busy={busy}
      range={range?.selected} onPreview={range?setPreview:undefined}
      onRange={range?dates=>{setError('');range.onRange(dates)}:undefined}
      onPick={date=>{setError('');if(range)range.onPick(date);else setDraft(date)}}/>
    {range?.fields}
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
  </ModalDialog>,document.body);
}

export function ReviewCalendarGrid({value,min,max,today,compact=true,busy=false,onPick,marked,range,onRange,onPreview}:{
  value:string;min?:string;max?:string;today?:string;compact?:boolean;busy?:boolean;
  onPick:(date:string)=>void;marked?:ReadonlySet<string>;range?:DayRange;
  onRange?:(dates:DayRange)=>void;onPreview?:(dates?:DayRange)=>void;
}){
  const grid=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:number;start:string;last:string;timer?:number}>(undefined);
  const [preview,showPreview]=useState<DayRange>();
  const displayed=preview??range;
  const suppressClick=useRef(false);
  const ordered=(a:string,b:string)=>a<b?{start:a,end:b}:{start:b,end:a};
  useLayoutEffect(()=>()=>{window.clearTimeout(drag.current?.timer)},[]);
  function hit(e:PointerEvent){
    const el=document.elementFromPoint(e.clientX,e.clientY);
    if(!el||!grid.current?.contains(el))return;
    return el.closest<HTMLButtonElement>('button:enabled');
  }
  function begin(e:PointerEvent<HTMLButtonElement>,date:string){
    if(!onRange||busy||!e.isPrimary||e.button!==0||drag.current)return;
    suppressClick.current=false;
    drag.current={id:e.pointerId,start:date,last:date};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;
    if(!d||e.pointerId!==d.id)return;
    const button=hit(e);
    const date=button?.dataset.day;
    if(date&&d.last!==date){
      d.last=date;
      const next=ordered(d.start,date);
      showPreview(next);onPreview?.(next);
    }
    // On a one-month screen the arrows double as drag targets. The grid
    // owns capture before changing pages because the original day unmounts.
    const step=button?.matches('.qr-next-month')?1:button?.matches('.qr-prev-month')?-1:0;
    if(!step){window.clearTimeout(d.timer);d.timer=undefined}
    else if(!d.timer)d.timer=window.setTimeout(()=>{
      d.timer=undefined;
      if(drag.current!==d||!grid.current)return;
      grid.current.setPointerCapture(d.id);
      pageMonth(step);
    },450);
  }
  function end(e?:PointerEvent<HTMLDivElement>,apply=false){
    const d=drag.current;
    if(!d||e&&d.id!==e.pointerId)return;
    drag.current=undefined;
    window.clearTimeout(d.timer);
    const date=apply&&e?hit(e)?.dataset.day:undefined;
    showPreview(undefined);onPreview?.(undefined);
    // The browser sends a click to the capture target after pointerup.
    // Only a stationary press should reach the ordinary click handler.
    suppressClick.current=!date||date!==d.start||d.last!==d.start;
    if(suppressClick.current&&date&&!busy){
      focusDay(date);
      onRange?.(ordered(d.start,date));
    }
  }
  const [cursor,setCursor] = useState(value);
  const [month,setMonth] = useState(() => monthDays(value,0));
  const calendar = useSurfaceChange<HTMLDivElement>(month, 'week');
  const months = compact ? [month] : [month, monthDays(month,1)];
  const movingFocus=useRef(false);
  useLayoutEffect(()=>{
    if(!movingFocus.current)return;
    movingFocus.current=false;
    grid.current?.querySelector<HTMLButtonElement>('[data-cursor=true]')?.focus({preventScroll:true});
  },[cursor,month]);
  function focusDay(date: string) {
    const to = min && date<min ? min : max && date>max ? max : date;
    if (!months.includes(monthDays(to,0))) setMonth(monthDays(to,0));
    movingFocus.current=to!==cursor;
    setCursor(to);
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
    <div className="qr-date-body" ref={grid} data-range-picker={onRange?true:undefined}
      onPointerMove={onRange?move:undefined} onPointerUp={onRange?e=>end(e,true):undefined}
      onPointerCancel={onRange?e=>end(e):undefined}
      onLostPointerCapture={onRange?e=>{if(!grid.current?.hasPointerCapture(e.pointerId))end(e)}:undefined}
      onKeyDown={e=>{if(e.key==='Escape'&&drag.current){e.preventDefault();end()}}}
      onClickCapture={e=>{if(onRange&&e.detail&&suppressClick.current&&e.target instanceof Element&&e.target.closest('[data-day]')){
        suppressClick.current=false;e.preventDefault();e.stopPropagation();
      }}}>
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
                  data-in-range={displayed&&date>displayed.start&&date<displayed.end||undefined}
                  data-endpoint={displayed&&displayed.start!==displayed.end?(date===displayed.start?'start':date===displayed.end?'end':undefined):undefined}
                  data-marked={marked?.has(date)||undefined} data-cursor={date===cursor}
                  disabled={busy || !!min && date<min || !!max && date>max} aria-label={date}
                  aria-pressed={onRange?date===displayed?.start||date===displayed?.end:date===value}
                  onPointerDown={onRange?e=>begin(e,date):undefined}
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
