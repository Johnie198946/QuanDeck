import { useEffect, useRef, useState } from 'react';
import {registerProjectTodo} from '../../src/data/projectTodo';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import { createScheduleTodo, editScheduleTodo } from '../../src/data/knowledgeStore';
import { dateInZone, instant, timeInZone } from '../../src/data/timeline';
import { Icon } from '../../src/components/ui/Icon';
import { ReviewDatePicker } from './ReviewDatePicker';
import { ReviewTimePicker } from './ReviewTimePicker';
import './schedule-review.css';

export function ScheduleTodoComposer({ date, initial, seed, allowProject, defaultTime = '', allowAllDay = true, close, onSave }: {
  date: string;
  initial?: {title: string; time: string}; seed?:string;
  defaultTime?: string;
  allowAllDay?: boolean;
  allowProject?: boolean;
  close: () => void;
  onSave: (title: string, date: string, time: string, projectId?:string) => Promise<void>;
}) {
  const {projectSnapshots}=useWorkdeck();
  const projects=projectSnapshots.filter(row=>!row.project.deletedAt);
  const [projectId,choose]=useState('');
  const heading = initial ? '编辑日程' : '新建待办';
  const dialog = useRef<HTMLDialogElement>(null);
  const dateButton = useRef<HTMLButtonElement>(null), timeButton = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [title,setTitle] = useState(initial?.title ?? seed ?? ''), [day,setDay] = useState(date), [time,setTime] = useState(initial?.time ?? defaultTime);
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
    try { await onSave(title.trim(), day, time,projectId||undefined); }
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
      {allowProject&&!!projects.length&&<label className="qr-todo-project">所属项目
        <select aria-label="待办所属项目" value={projectId} disabled={saving} onChange={event=>choose(event.target.value)}>
          <option value="">个人待办</option>
          {projects.map(({project:p})=><option value={p.id} key={p.id}>{p.name}</option>)}
        </select>{projectId&&<small>同步到项目台账和帮你记，由我负责。</small>}
      </label>}
      {picker === 'date' && dateButton.current && <ReviewDatePicker title={heading} value={day} anchor={dateButton.current} onApply={setDay} onClose={() => setPicker(undefined)}/>}
      {picker === 'time' && timeButton.current && <ReviewTimePicker allowClear={allowAllDay} value={time} anchor={timeButton.current} onApply={setTime} onClose={() => setPicker(undefined)}/>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" disabled={saving} onClick={close}>取消</button><button type="submit" disabled={saving || !title.trim() || !day || (!allowAllDay && !time)}>{saving ? '保存中…' : initial ? '保存' : '创建待办'}</button></footer>
    </form>
  </dialog>;
}

/** Keep the date, title and transition from personal to project work identical
 * when editing a note line or the same appointment on the home page. */
export function EditScheduleTodo({entry,close,onMove}:{
  entry:AgendaEntry;close:()=>void;onMove?:(day:string)=>void;
}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const date=scheduleDate(entry,zone);
  const initialTime=entry.dayEnd&&date!==dateInZone(entry.at,zone)?'':timeInZone(entry.at,zone);
  return <ScheduleTodoComposer date={date} initial={{title:entry.title,time:initialTime}}
    allowProject={'noteId' in entry&&!entry.done&&!entry.followup&&!entry.linkedTask&&!entry.splitStatus}
    allowAllDay={entry.end===undefined} close={close}
    onSave={async(title,day,time,projectId)=>{
      const timeChanged=day!==date||time!==initialTime;
      const at=timeChanged?Date.parse(instant(time||'24:00',day,zone)):entry.at;
      const edit={title,at,dayEnd:!time,timeChanged,expectedAt:entry.at,expectedTitle:entry.title};
      if(entry.linkedTask?.plan)await api.editAgendaPlan(entry.linkedTask.plan,edit,entry.linkedTask.project);
      else if('noteId' in entry){
        await editScheduleTodo(entry.noteId,entry.todoId,edit);
        if(projectId){
          try{await registerProjectTodo(api,projectId,{noteId:entry.noteId,todoId:entry.todoId});}
          catch(cause){close();toast('日程已更新。'+(cause instanceof Error?cause.message:'未能关联项目。'),'error');return;}
        }
      }else await api.editAgendaPlan(entry.planId,edit,entry.projectId);
      if(entry.linkedTask?.plan||projectId||'planId' in entry)
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      close();
      if(timeChanged)onMove?.(day);
      toast('日程已保存');
    }}/>;
}

export function NewScheduleTodo({ date, zone, onSaved, seed }: {
  date?: string; zone: string; seed?:string; onSaved: (day: string) => void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [draft,setDraft] = useState<{date:string;time:string;id:string}>();
  const trigger = useRef<HTMLButtonElement>(null);
  function open() {
    const now = Date.now();
    setDraft({id:crypto.randomUUID(),date:date ?? dateInZone(now,zone),time:timeInZone(now,zone)});
  }
  function close() {
    setDraft(undefined);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  return <>
    <button ref={trigger} type="button" className={seed!==undefined?'qds-action':'qr-schedule-add qr-primary-action'} aria-label={seed!==undefined?'新建待办':'添加日程'} title="添加日程" aria-haspopup="dialog" aria-expanded={!!draft} onClick={open}>
      {seed!==undefined?<><Icon name="calendar-plus" size={16}/>待办</>:<><Icon name="plus" size={17}/><span>添加日程</span></>}
    </button>
    {draft && <ScheduleTodoComposer date={draft.date} seed={seed} allowProject defaultTime={draft.time} close={close} onSave={async (title,day,time,projectId)=>{
      const ref=await createScheduleTodo(title,day,time,zone,draft.id);
      if(projectId){
        try{await registerProjectTodo(api,projectId,ref);}
        catch(error){throw Error('待办已保存在日程里，可重试关联。'+(error instanceof Error?error.message:''));}
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      }
      close(); onSaved(day);
    }}/>}
  </>;
}
