import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {adjustSlot, clockLabel, quarter} from '../../src/data/weekSchedule';
import {registerProjectTodo} from '../../src/data/projectTodo';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {pathLabel,taskScope} from '../../src/data/projections/projectProgress';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import { createScheduleTodo, editScheduleTodo } from '../../src/data/knowledgeStore';
import { dateInZone, instant, timeInZone } from '../../src/data/timeline';
import { Icon } from '../../src/components/ui/Icon';
import { ReviewDatePicker } from './ReviewDatePicker';
import { ReviewTimePicker } from './ReviewTimePicker';
import './schedule-review.css';

export function ScheduleTodoComposer({ date, initial, seed, initialProject, allowProject, linked, defaultMinutes=0, durationLocked=false, defaultTime = '', allowAllDay = true, close, onSave }: {
  date: string; initialProject?:string;
  initial?: {title: string; time: string}; seed?:string;
  defaultTime?: string; defaultMinutes?:number; durationLocked?:boolean;
  allowAllDay?: boolean;
  allowProject?: boolean;
  linked?: {project:string;task?:string};
  close: () => void;
  onSave: (title: string, date: string, time: string, projectId?:string,minutes?:number) => Promise<void>;
}) {
  const {projectSnapshots}=useWorkdeck();
  const projects=projectSnapshots.filter(row=>!row.project.deletedAt);
  const [projectId,choose]=useState(projects.find(s=>s.project.id===initialProject)?.project.id||'');
  const projectHint=useId();
  const owner=projects.find(s=>s.project.id===linked?.project);
  const task=linked?.task&&owner?.tasks[linked.task];
  const heading = initial ? '编辑日程' : '新建待办';
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const dateButton = useRef<HTMLButtonElement>(null), timeButton = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [title,setTitle] = useState(initial?.title ?? seed ?? ''), [day,setDay] = useState(date), [time,setTime] = useState(initial?.time ?? defaultTime);
  const [minutes,setMinutes] = useState(defaultMinutes);
  const [h,m]=time.split(':').map(Number), start=h*60+m;
  function step(direction:-1|1, resize=false){
    const next=adjustSlot(start,minutes,direction,resize,'overnight');
    setTime(clockLabel(next.start)); setMinutes(next.minutes);
  }
  const [error,setError] = useState(''), [saving,setSaving] = useState(false);
  const locked = useRef(false);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    titleInput.current?.focus({preventScroll:true});
    return () => { el.close(); };
  }, []);
  async function save() {
    if (locked.current || !title.trim() || !day || (!allowAllDay && !time)) return;
    locked.current = true; setSaving(true); setError('');
    try { await onSave(title.trim(), day, time,projectId||undefined,time?minutes:0); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '待办未能保存，请重试。'); }
    finally { locked.current = false; setSaving(false); }
  }
  // Keep the form outside the toolbar, note or chat that launched it, like its pickers.
  return createPortal(<dialog ref={dialog} className="qr-schedule-composer" aria-label={heading}
    onCancel={e=>{if(e.target!==e.currentTarget)return; e.preventDefault(); if (!locked.current) close();}}
    onClick={e=>{
      if(e.target!==e.currentTarget || locked.current)return;
      const r=e.currentTarget.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)close();
    }}>
    <form onSubmit={e=>{e.preventDefault(); void save();}}>
      <header><h2>{heading}</h2><button data-qd-dismiss aria-label={'关闭'+heading} type="button" disabled={saving} onClick={close}><Icon name="close" size={17}/></button></header>
      <div className="qr-todo-fields">
        <label>{initial ? '日程标题' : '待办内容'}<input ref={titleInput} required readOnly={saving} value={title} placeholder="需要做什么？" onChange={e=>setTitle(e.target.value)}/></label>
        <div className="qr-todo-when">
          <div className="qr-todo-picker"><span>日期</span>
            <button type="button" ref={dateButton} disabled={saving} aria-label={'选择待办日期，'+day} aria-haspopup="dialog" aria-expanded={picker === 'date'} onClick={() => setPicker('date')}>
              <Icon name="calendar" size={16}/><span>{day.replace(/-/g,'/')}</span><Icon name="chevron-down" size={14}/>
            </button>
          </div>
          <div className="qr-todo-picker">
            <span>{allowAllDay ? '时间' : '开始时间'}
              {allowAllDay && time && <button className="qr-todo-all-day" type="button" disabled={saving} onClick={()=>{
                setTime('');
                timeButton.current?.focus({preventScroll:true});
              }}>设为全天</button>}
            </span>
            <button type="button" ref={timeButton} disabled={saving} aria-label={'选择待办时间，'+(time || '全天')} aria-haspopup="dialog" aria-expanded={picker === 'time'} onClick={() => setPicker('time')}>
              <Icon name="clock" size={16}/><span>{time || '全天'}</span><Icon name="chevron-down" size={14}/>
            </button>
          </div>
          {time&&<section className="qr-time-span" aria-label="调整时段" onKeyDown={event=>{
            if(!['ArrowLeft','ArrowRight'].includes(event.key)||event.target instanceof HTMLSelectElement||event.shiftKey&&durationLocked)return;
            event.preventDefault();step(event.key==='ArrowRight'?1:-1,event.shiftKey);
          }}>
            <div>
              <button aria-label="提前 15 分钟" title="提前 15 分钟" type="button" disabled={saving||start<quarter} onClick={()=>step(-1)}><Icon name="chevron-left" size={15}/></button>
              <strong aria-live="polite">{time}{minutes>0?' – '+(start+minutes>1440?'次日 ':'')+clockLabel(start+minutes>1440?(start+minutes)%1440:start+minutes):' 提醒'}</strong>
              <button aria-label="推后 15 分钟" title="推后 15 分钟" type="button" disabled={saving||start+quarter>=1440} onClick={()=>step(1)}><Icon name="chevron-right" size={15}/></button>
            </div>
            {durationLocked?<span>{minutes} 分钟</span>:<select aria-label="日历预留时长" disabled={saving} value={minutes} onChange={event=>setMinutes(Number(event.target.value))}>
              {Array.from(new Set([0,15,30,45,60,90,120,180,240,360,480,minutes])).sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n?n+' 分钟':'仅提醒'}</option>)}
            </select>}
          </section>}
        </div>
        {allowProject&&!!projects.length&&<label className="qr-todo-project">所属项目
          <select aria-label="待办所属项目" aria-describedby={projectId?projectHint:undefined} value={projectId} disabled={saving} onChange={event=>choose(event.target.value)}>
            <option value="">个人待办</option>
            {projects.map(({project:p})=><option value={p.id} key={p.id}>{p.name}</option>)}
          </select>{projectId&&<small id={projectHint} aria-live="polite">将在项目中新建一项由我负责的任务。已有任务请用任务旁的日历。</small>}
        </label>}
        {owner&&<div className="qr-todo-linked" role="group" aria-label="所属项目">
          <Icon name="folder" size={15}/><span>{task?pathLabel(taskScope(owner,task)):owner.project.name}</span>
        </div>}
      </div>
      {picker === 'date' && dateButton.current && <ReviewDatePicker title={heading} value={day} anchor={dateButton.current} onApply={setDay} onClose={() => setPicker(undefined)}/>}
      {picker === 'time' && timeButton.current && <ReviewTimePicker allowClear={allowAllDay} value={time} anchor={timeButton.current} onApply={setTime} onClose={() => setPicker(undefined)}/>}
      {error && <p role="alert">{error}</p>}
      <footer><button type="button" disabled={saving} onClick={close}>取消</button><button type="submit" disabled={saving || !title.trim() || !day || (!allowAllDay && !time)}>{saving ? '保存中…' : initial ? '保存' : '创建待办'}</button></footer>
    </form>
  </dialog>, document.body);
}

/** The day grid, week grid and full form use identical commands, expected
 * values, and stable ids even if registering a project needs a retry. */
export function useScheduleCommands(zone:string){
  const {api,refreshProjects,toast}=useWorkdeck();
  return {
    async revise(entry:AgendaEntry,title:string,day:string,time:string,projectId?:string,minutes=0){
      const date=scheduleDate(entry,zone);
      const initialTime=entry.dayEnd&&date!==dateInZone(entry.at,zone)?'':timeInZone(entry.at,zone);
      const timeChanged=day!==date||time!==initialTime;
      const at=timeChanged?Date.parse(instant(time||'24:00',day,zone)):entry.at;
      const edit={title,at,dayEnd:!time,timeChanged,expectedAt:entry.at,expectedTitle:entry.title,
        ...(entry.end===undefined&&{reservation:{minutes,expected:entry.planReservation??entry.reservedMinutes??0}})};
      if(entry.linkedTask?.plan)await api.editAgendaPlan(entry.linkedTask.plan,edit,entry.linkedTask.project);
      else if('noteId' in entry){
        await editScheduleTodo(entry.noteId,entry.todoId,edit);
        if(projectId){
          try{await registerProjectTodo(api,projectId,{noteId:entry.noteId,todoId:entry.todoId});}
          catch(cause){toast('日程已更新。'+(cause instanceof Error?cause.message:'未能关联项目。'),'error');return;}
        }
      }else await api.editAgendaPlan(entry.planId,edit,entry.projectId);
      if(entry.linkedTask?.plan||projectId||'planId' in entry)
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      toast('日程已保存');
      return timeChanged;
    },
    async create(id:string,title:string,day:string,time:string,projectId?:string,minutes=0){
      const ref=await createScheduleTodo(title,day,time,zone,id,minutes);
      if(projectId){
        try{await registerProjectTodo(api,projectId,ref);}
        catch(error){throw Error('待办已保存在日程里，可重试关联。'+(error instanceof Error?error.message:''));}
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      }
      return ref;
    }
  };
}

/** Keep the date, title and transition from personal to project work identical
 * when editing a note line or the same appointment on the home page. */
export function EditScheduleTodo({entry,close,onMove,onSaved,proposed}:{
  proposed?:{date?:string;time?:string};onSaved?:()=>void;
  entry:AgendaEntry;close:()=>void;onMove?:(day:string)=>void;
}){
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const {revise}=useScheduleCommands(zone);
  const date=scheduleDate(entry,zone);
  const initialTime=entry.dayEnd&&date!==dateInZone(entry.at,zone)?'':timeInZone(entry.at,zone);
  return <ScheduleTodoComposer date={proposed?.date||date} initial={{title:entry.title,time:proposed?.time??initialTime}}
    allowProject={'noteId' in entry&&!entry.done&&!entry.followup&&!entry.linkedTask&&!entry.splitStatus}
    linked={entry.linkedTask??('projectId' in entry?{project:entry.projectId,task:entry.taskId}:undefined)}
    allowAllDay={entry.end===undefined} close={close}
    durationLocked={entry.end!==undefined} defaultMinutes={entry.end!==undefined?Math.round((entry.end-entry.at)/60000):entry.reservedMinutes??0}
    onSave={async(title,day,time,projectId,minutes=0)=>{
      const moved=await revise(entry,title,day,time,projectId,minutes);
      close();onSaved?.();if(moved)onMove?.(day);
    }}/>;
}

export function CreateScheduleDialog({draft,zone,seed,initialProject,close,onSaved}:{
  draft:{date:string;time:string;minutes?:number;id:string};zone:string;seed?:string;initialProject?:string;close:()=>void;
  onSaved:(day:string,ref:{noteId:string;todoId:string})=>void;
}){
  const {create}=useScheduleCommands(zone);
  return <ScheduleTodoComposer initialProject={initialProject} date={draft.date} seed={seed} allowProject defaultMinutes={draft.minutes} defaultTime={draft.time} close={close} onSave={async (title,day,time,projectId,minutes)=>{
      const ref=await create(draft.id,title,day,time,projectId,minutes);
      onSaved(day,ref);close();
    }}/>;
}

export function NewScheduleTodo({ date, zone, onSaved, seed, launcher,initialProject }: {
  initialProject?:string;
  launcher?: (open:(slot?:{date:string;time:string;minutes:number})=>void)=>React.ReactNode;
  date?: string; zone: string; seed?:string; onSaved: (day: string) => void;
}) {
  const [draft,setDraft] = useState<{date:string;time:string;minutes?:number;id:string}>();
  const trigger = useRef<HTMLButtonElement>(null);
  function open(slot?:{date:string;time:string;minutes:number}) {
    const now = Date.now();
    setDraft({id:crypto.randomUUID(),date:date ?? dateInZone(now,zone),time:timeInZone(now,zone),...slot});
  }
  function close() {
    setDraft(undefined);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  return <>
    {launcher?launcher(open):<button ref={trigger} type="button" className={seed!==undefined?'qds-action':'qr-schedule-add qr-primary-action'} aria-label={seed!==undefined?'新建待办':'添加日程'} title="添加日程" aria-haspopup="dialog" aria-expanded={!!draft} onClick={()=>open()}>
      {seed!==undefined?<><Icon name="calendar-plus" size={16}/>待办</>:<><Icon name="plus" size={17}/><span>添加日程</span></>}
    </button>}
    {draft && <CreateScheduleDialog initialProject={initialProject} zone={zone} seed={seed} draft={draft} close={close} onSaved={onSaved}/>}
  </>;
}
