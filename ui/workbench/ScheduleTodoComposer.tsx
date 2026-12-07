import { useEffect, useRef, useState } from 'react';
import { createScheduleTodo } from '../../src/data/knowledgeStore';
import { dateInZone, timeInZone } from '../../src/data/timeline';
import { Icon } from '../../src/components/ui/Icon';
import { ReviewDatePicker } from './ReviewDatePicker';
import { ReviewTimePicker } from './ReviewTimePicker';
import './schedule-review.css';

export function ScheduleTodoComposer({ date, initial, defaultTime = '', allowAllDay = true, close, onSave }: {
  date: string;
  initial?: {title: string; time: string};
  defaultTime?: string;
  allowAllDay?: boolean;
  close: () => void;
  onSave: (title: string, date: string, time: string) => Promise<void>;
}) {
  const heading = initial ? '编辑日程' : '新建待办';
  const dialog = useRef<HTMLDialogElement>(null);
  const dateButton = useRef<HTMLButtonElement>(null), timeButton = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [title,setTitle] = useState(initial?.title ?? ''), [day,setDay] = useState(date), [time,setTime] = useState(initial?.time ?? defaultTime);
  const [error,setError] = useState(''), [saving,setSaving] = useState(false);
  const locked = useRef(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => { el.close(); };
  }, []);
  async function save() {
    if (locked.current || !title.trim() || !day || (!allowAllDay && !time)) return;
    locked.current = true; setSaving(true); setError('');
    try { await onSave(title.trim(), day, time); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '待办未能保存，请重试。'); }
    finally { locked.current = false; setSaving(false); }
  }
  return <dialog ref={dialog} className="qr-schedule-composer" aria-label={heading}
    onCancel={e=>{if(e.target!==e.currentTarget)return; e.preventDefault(); if (!locked.current) close();}}
    onClick={e=>{
      if(e.target!==e.currentTarget || locked.current)return;
      const r=e.currentTarget.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)close();
    }}>
    <form onSubmit={e=>{e.preventDefault(); void save();}}>
      <header><h2>{heading}</h2><button data-qd-dismiss aria-label={'关闭'+heading} type="button" disabled={saving} onClick={close}><Icon name="close" size={17}/></button></header>
      <label>{initial ? '日程标题' : '待办内容'}<input autoFocus required value={title} placeholder="需要做什么？" onChange={e=>setTitle(e.target.value)}/></label>
      <div>
        <div className="qr-todo-picker"><span>日期</span>
          <button type="button" ref={dateButton} disabled={saving} aria-label={'选择待办日期，'+day} aria-haspopup="dialog" aria-expanded={picker === 'date'} onClick={() => setPicker('date')}>
            <Icon name="calendar" size={14}/><span>{day.replace(/-/g,'/')}</span><Icon name="chevron-down" size={12}/>
          </button>
        </div>
        <div className="qr-todo-picker"><span>{allowAllDay ? '时间（可选）' : '开始时间'}</span>
          <button type="button" ref={timeButton} disabled={saving} aria-label={'选择待办时间，'+(time || '全天')} aria-haspopup="dialog" aria-expanded={picker === 'time'} onClick={() => setPicker('time')}>
            <Icon name="clock" size={14}/><span>{time || '全天'}</span><Icon name="chevron-down" size={12}/>
          </button>
        </div>
      </div>
      {picker === 'date' && dateButton.current && <ReviewDatePicker title={heading} value={day} anchor={dateButton.current} onApply={setDay} onClose={() => setPicker(undefined)}/>}
      {picker === 'time' && timeButton.current && <ReviewTimePicker allowClear={allowAllDay} value={time} anchor={timeButton.current} onApply={setTime} onClose={() => setPicker(undefined)}/>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" disabled={saving} onClick={close}>取消</button><button type="submit" disabled={saving || !title.trim() || !day || (!allowAllDay && !time)}>{saving ? '保存中…' : initial ? '保存' : '创建待办'}</button></footer>
    </form>
  </dialog>;
}

export function NewScheduleTodo({ date, zone, onSaved }: {
  date?: string; zone: string; onSaved: (day: string) => void;
}) {
  const [draft,setDraft] = useState<{date:string;time:string}>();
  const trigger = useRef<HTMLButtonElement>(null);
  function open() {
    const now = Date.now();
    setDraft({date:date ?? dateInZone(now,zone),time:timeInZone(now,zone)});
  }
  function close() {
    setDraft(undefined);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  return <>
    <button ref={trigger} type="button" className="qr-schedule-add qr-primary-action" aria-label="添加日程" title="添加日程" aria-haspopup="dialog" aria-expanded={!!draft} onClick={open}>
      <Icon name="plus" size={16}/><span>添加日程</span>
    </button>
    {draft && <ScheduleTodoComposer date={draft.date} defaultTime={draft.time} close={close} onSave={async (title,day,time)=>{
      await createScheduleTodo(title,day,time,zone); close(); onSaved(day);
    }}/>}
  </>;
}
