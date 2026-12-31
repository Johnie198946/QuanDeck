import { useId, useMemo, useRef, useState } from 'react';
import { ModalDialog } from '../../src/components/ui/ModalDialog';
import { createPortal } from 'react-dom';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {adjustSlot, clockLabel, quarter} from '../../src/data/weekSchedule';
import {registerProjectTodo,scheduleAssociation,type ScheduleChoice} from '../../src/data/projectTodo';
import {sameAssociation} from '../../src/data/noteTodos';
import {scheduleTitleFields} from '../../src/data/noteTodoDue';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {taskKey} from '../../src/data/workNote';
import {taskAppointments,whenLabel,type Occurrence} from '../../src/data/projections/progressTargets';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {Snapshot} from '../../src/data/types';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {pathLabel,taskScope} from '../../src/data/projections/projectProgress';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import { createScheduleTodo, editScheduleTodo } from '../../src/data/knowledgeStore';
import { dateInZone, instant, nextDate, timeInZone } from '../../src/data/timeline';
import { Icon } from '../../src/components/ui/Icon';
import { ReviewDatePicker } from './ReviewDatePicker';
import { ReviewTimePicker } from './ReviewTimePicker';
import {WorkLinkPicker,projectOptions} from './WorkLinkPicker';
import './progress-destination.css';
import './schedule-review.css';

type ScheduleDefaults={initialProject?:string;initialTask?:string;initialSub?:string;sourceNoteId?:string;projectEvent?:boolean};
function defaultMode(project?:Snapshot){
  if(!project)return 'new';
  const {groups,loose}=subprojectOverview(project);
  return loose.length||groups.some(g=>g.tasks.length)?'existing':'new';
}
function PreviousAppointments({project,task,disabled,done}:{
  project:Snapshot;task:string;disabled:boolean;done:()=>void;
}){
  const {library,ready,error}=useKnowledgeLibrary();
  const [editing,select]=useState<AgendaEntry>();
  const rows=useMemo(()=>taskAppointments([project],library.notes).get(taskKey(project.project.id,task))??[],[project,library]);
  if(!ready||error)return <small>{error||<LoadingState size="inline">正在读取已有安排</LoadingState>}</small>;
  if(!rows.length)return null;
  return <section className="qr-existing-slots" aria-label="已有安排"><b>已有安排 · {rows.length}</b>
    {rows.map(({entry,label})=><div key={entry.key}><span title={label}>{label}</span>
      <button type="button" disabled={disabled} onClick={()=>select(entry)} aria-label={'调整原日程 · '+label}>调整原日程</button></div>)}
    {editing&&<EditScheduleTodo entry={editing} close={()=>select(undefined)} onSaved={done}/>}
  </section>;
}

export function ScheduleTodoComposer({ date, initial, another, seed, initialProject, initialTask, initialSub, projectEvent, independent, allowProject, linked, history, personalProgress, defaultMinutes=0, durationLocked=false, defaultTime = '', allowAllDay = true, close, onSave }: {
  date: string; initialProject?:string;initialTask?:string;initialSub?:string;
  projectEvent?:boolean; independent?:boolean;
  initial?: {title: string; time: string}; seed?:string; another?:()=>void;
  defaultTime?: string; defaultMinutes?:number; durationLocked?:boolean;
  allowAllDay?: boolean;
  allowProject?: boolean;
  linked?: {project:string;subproject?:string;task?:string};history?:boolean;personalProgress?:number;
  close: () => void;
  onSave: (title: string, date: string, time: string, choice?:ScheduleChoice,minutes?:number) => Promise<void>;
}) {
  const {projectSnapshots}=useWorkdeck();
  const projects=projectSnapshots.filter(row=>!row.project.deletedAt);
  const [projectId,choose]=useState(initialProject??'');
  const project=projects.find(s=>s.project.id===projectId);
  const [mode,chooseMode]=useState<ScheduleChoice['mode']>(()=>initialTask?'existing':independent||projectEvent?'project':defaultMode(project));
  const [taskId,chooseTask]=useState(initialTask??'');
  const [sub,chooseSub]=useState(()=>initialTask&&project?.tasks[initialTask]?
    project.tasks[initialTask].subprojectId??'':initialSub??'');
  const {groups,loose}=useMemo(()=>project?subprojectOverview(project):{groups:[],loose:[]},[project]);
  const all=[{id:'',name:'直属任务',tasks:loose},...groups];
  const grouped=all.filter(g=>g.tasks.length).length>1;
  const rows=all.flatMap(g=>g.tasks);
  const chosen=rows.find(t=>t.task.id===taskId);
  const invalid=!!allowProject&&!!projectId&&(!project||(mode==='existing'?!chosen||chosen.task.subprojectId!==(sub||undefined):
    !!sub&&!groups.some(g=>g.id===sub)));
  const choice=allowProject&&projectId?{projectId,mode,subprojectId:sub||undefined,taskId:mode==='existing'?taskId:undefined}:undefined;
  const projectHint=useId();
  const owner=projects.find(s=>s.project.id===linked?.project);
  const task=linked?.task&&owner?.tasks[linked.task];
  const group=linked?.subproject&&owner?.projectPlanning?.subprojects?.find(s=>s.id===linked.subproject);
  const [changing,changeLink]=useState(false);
  const preset=!!initialTask&&!!initialProject&&!initial;
  const brief=(preset||!!another)&&!changing&&allowProject&&!invalid&&project&&chosen&&mode==='existing';
  const heading = initial ? '编辑日程' : preset ? '安排日程' : projectEvent?'新建日程':'新建待办';
  const titleInput = useRef<HTMLInputElement>(null);
  const dateButton = useRef<HTMLButtonElement>(null), timeButton = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<'date' | 'time'>();
  const [title,setTitle] = useState(initial?.title ?? seed ?? '');
  const composing = useRef(false);
  const [suggested,suggest] = useState<ReturnType<typeof scheduleTitleFields>>({});
  // A picker choice (including an empty string for all-day) wins independently
  // for the rest of this draft. Removing a phrase restores the original default.
  const [pickedDay,setDay] = useState<string>(), [pickedTime,setTime] = useState<string>();
  const day = pickedDay ?? suggested.day ?? date;
  const time = pickedTime ?? suggested.time ?? initial?.time ?? defaultTime;
  function inputTitle(value: string) {
    setTitle(value);
    if (!initial && !composing.current) suggest(scheduleTitleFields(value));
  }
  const [minutes,setMinutes] = useState(defaultMinutes);
  const [h,m]=time.split(':').map(Number), start=h*60+m;
  const end=start+minutes;
  const endLabel=!time?'':(end>1440?'次日 ':'')+clockLabel(end>1440?end%1440:end);
  function step(direction:-1|1, resize=false){
    const next=adjustSlot(start,minutes,direction,resize,'overnight');
    setTime(clockLabel(next.start)); setMinutes(next.minutes);
  }
  const [error,setError] = useState(''), [saving,setSaving] = useState(false);
  const locked = useRef(false);
  async function save() {
    if (locked.current || composing.current || invalid || !title.trim() || !day || (!allowAllDay && !time)) return;
    locked.current = true; setSaving(true); setError('');
    try { await onSave(title.trim(), day, time,choice,time?minutes:0); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '待办未能保存，请重试。'); }
    finally { locked.current = false; setSaving(false); }
  }
  // Keep the form outside the toolbar, note or chat that launched it, like its pickers.
  return createPortal(<ModalDialog className="qr-schedule-composer" aria-label={heading}
    initialFocus={preset ? dateButton : titleInput} busy={saving} dismissOnBackdrop
    onDismiss={()=>{if(!locked.current) close();}}>
    <form onSubmit={e=>{e.preventDefault(); void save();}}>
      <header><h2>{heading}</h2><button data-qd-dismiss aria-label={'关闭'+heading} type="button" disabled={saving} onClick={close}><Icon name="close" size={17}/></button></header>
      <div className="qr-todo-fields">
        <label>{initial||preset||projectEvent ? '日程标题' : '待办内容'}<input ref={titleInput} required readOnly={saving} value={title} placeholder="需要做什么？"
          onCompositionStart={()=>{composing.current=true}}
          onCompositionEnd={e=>{composing.current=false;inputTitle(e.currentTarget.value)}}
          onChange={e=>inputTitle(e.currentTarget.value)}/></label>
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
          {time&&<details className="qr-time-settings" open={defaultMinutes>0}>
            <summary aria-label="调整时段">
              <span>{minutes?'预留 '+minutes+' 分钟，至 '+endLabel:'仅提醒'}</span>
              调整时段<Icon name="chevron-down" size={13}/>
            </summary>
            <div className="qr-time-span" onKeyDown={event=>{
              if(!['ArrowLeft','ArrowRight'].includes(event.key)||event.target instanceof HTMLSelectElement||event.shiftKey&&durationLocked)return;
              event.preventDefault();step(event.key==='ArrowRight'?1:-1,event.shiftKey);
            }}>
              <div>
                <button aria-label="提前 15 分钟" title="提前 15 分钟" type="button" disabled={saving||start<quarter} onClick={()=>step(-1)}><Icon name="chevron-left" size={15}/></button>
                <strong aria-live="polite">{time}{minutes>0?' – '+endLabel:''}</strong>
                <button aria-label="推后 15 分钟" title="推后 15 分钟" type="button" disabled={saving||start+quarter>=1440} onClick={()=>step(1)}><Icon name="chevron-right" size={15}/></button>
              </div>
              {durationLocked?<span>{minutes} 分钟</span>:<select aria-label="日历预留时长" disabled={saving} value={minutes} onChange={event=>setMinutes(Number(event.target.value))}>
                {Array.from(new Set([0,15,30,45,60,90,120,180,240,360,480,minutes])).sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n?n+' 分钟':'仅提醒'}</option>)}
              </select>}
            </div>
          </details>}
        </div>
        {brief&&project&&chosen?<section className="qr-link-fields">
          <div className="qr-todo-linked" role="group" aria-label="关联任务">
            <Icon name="folder" size={15}/>
            <span>{pathLabel(taskScope(project,chosen.task))}{title!==chosen.task.title&&' / '+chosen.task.title}</span>
            <button type="button" className="qr-change-link" disabled={saving} onClick={()=>changeLink(true)} aria-label="更改关联任务">更改</button>
          </div>
          {!initial&&<PreviousAppointments project={project} task={chosen.task.id} disabled={saving} done={close}/>}
        </section>:allowProject&&(!!projects.length||projectId)&&<>
          <div className="qd-slot-select"><span>所属项目</span>
            <WorkLinkPicker label="待办所属项目" description={project?projectHint:undefined} icon="folder"
              placeholder="项目已变化，请重新选择" search="搜索项目" value={projectId} disabled={saving}
              items={[{id:'',title:'个人待办',icon:'pencil'},...projectOptions(projects)]}
              onChange={id=>{
                if(id===projectId)return;
                choose(id);chooseTask('');chooseSub('');
                const next=defaultMode(projects.find(s=>s.project.id===id));
                chooseMode(personalProgress||independent&&next==='new'?'project':next);
              }}/>
          </div>
          {project&&<section className="qr-link-fields">
            <div role="group" className="qr-link-modes" aria-label="关联方式">
              {([['existing','关联已有任务'],['new','新建项目任务'],['project','仅记项目日程']] as const).map(([value,label])=>
                !(independent&&value==='new')&&<button type="button" key={value} disabled={saving||value==='existing'&&!rows.length}
                  aria-pressed={mode===value} onClick={()=>{chooseMode(value);if(value==='existing'&&chosen)chooseSub(chosen.task.subprojectId??'')}}>{label}</button>)}
            </div>
            {mode==='existing'?<div className="qd-slot-select"><span>关联任务</span>
              <WorkLinkPicker label="选择关联任务" icon="check-square" value={invalid?'':taskId} disabled={saving}
                placeholder={taskId&&invalid?'任务有变化，请重新选择':'请选择项目内的任务'} search="搜索任务或子项目"
                items={all.flatMap(g=>[...g.tasks].sort((a,b)=>Number(a.done)-Number(b.done)).map(({task:t,done})=>({
                  id:t.id,group:grouped?g.name:undefined,title:t.title,
                  detail:g.id?g.name:undefined,meta:done?'已完成':undefined
                })))}
                onChange={id=>{
                  const selected=rows.find(t=>t.task.id===id)?.task;
                  chooseTask(selected?.id??'');chooseSub(selected?.subprojectId??'');
                  if(selected&&(!title.trim()||title===chosen?.task.title))setTitle(selected.title);
                }}/>
            </div>:!!(groups.length||sub)&&<div className="qd-slot-select"><span>子项目</span>
              <WorkLinkPicker label="日程子项目" icon="folder" value={sub} disabled={saving} onChange={chooseSub}
                search="搜索子项目" placeholder="子项目已变化，请重新选择"
                items={[{id:'',title:'直属项目'},...groups.map(g=>({id:g.id,title:g.name}))]}/>
            </div>}
            <small id={projectHint} aria-live="polite">{mode==='new'?'将在项目中新建一项由我负责的任务。日程与任务同步完成。':
              mode==='project'?'只加入项目日程，不增加任务数量。':
              initial?'仅关联这次日程，完成日程不改变任务状态。':'新增一次安排，保留原排期。完成这次日程不改变任务状态。'}
              {!!personalProgress&&<>保存后，本日程已有的 {personalProgress} 条进展会随日程归入此项目，其他待办仍留在原处。</>}</small>
            {!initial&&mode==='existing'&&chosen&&<PreviousAppointments project={project} task={chosen.task.id} disabled={saving} done={close}/>}
          </section>}
        </>}
        {(linked||history)&&<div className="qr-todo-linked" role="group" aria-label="所属项目">
          <Icon name="folder" size={15}/><span>{!linked?'个人日程':!owner||linked.task&&!task?'原关联已不可用':
            task?[pathLabel(taskScope(owner,task)),task.title!==title&&task.title].filter(Boolean).join(' / '):[owner.project.name,group&&group.name,'仅项目日程'].filter(Boolean).join(' / ')}
            {history&&<small>已记录进展，保留原关联。</small>}</span>
        </div>}
      </div>
      {picker === 'date' && dateButton.current && <ReviewDatePicker title={heading} value={day} anchor={dateButton.current} onApply={setDay} onClose={() => setPicker(undefined)}/>}
      {picker === 'time' && timeButton.current && <ReviewTimePicker allowClear={allowAllDay} value={time} anchor={timeButton.current} onApply={setTime} onClose={() => setPicker(undefined)}/>}
      {error && <p role="alert">{error}</p>}
      <footer>{another?<button type="button" className="qr-add-slot" disabled={saving} onClick={another}>另加一次</button>:project&&!brief&&<span className="qr-short-target">{[project.project.name,groups.find(g=>g.id===sub)?.name,
        mode==='existing'?chosen?.task.title||'请选择任务':mode==='new'?'新建任务':'仅项目日程'].filter(Boolean).join(' / ')}</span>}
        <button type="button" disabled={saving} onClick={close}>取消</button><button type="submit" disabled={saving || invalid || !title.trim() || !day || (!allowAllDay && !time)}>{saving ? '保存中…' : personalProgress&&project ? '保存并关联' : initial ? '保存' : preset||projectEvent ? '加入日程' : '创建待办'}</button></footer>
    </form>
  </ModalDialog>, document.body);
}

/** The day grid, week grid and full form use identical commands, expected
 * values, and stable ids even if registering a project needs a retry. */
export function useScheduleCommands(zone:string){
  const {api,refreshProjects,toast}=useWorkdeck();
  return {
    async revise(entry:AgendaEntry,title:string,day:string,time:string,choice?:ScheduleChoice,minutes=0,changeLink=false){
      const projectId=choice?.projectId;
      const date=scheduleDate(entry,zone);
      const initialTime=entry.dayEnd&&date!==dateInZone(entry.at,zone)?'':timeInZone(entry.at,zone);
      const timeChanged=day!==date||time!==initialTime;
      const at=timeChanged?Date.parse(instant(time||'24:00',day,zone)):entry.at;
      const edit={title,at,dayEnd:!time,timeChanged,expectedAt:entry.at,expectedTitle:entry.title,
        ...(entry.end===undefined&&{reservation:{minutes,expected:entry.planReservation??entry.reservedMinutes??0}})};
      if(entry.linkedTask?.plan)await api.editAgendaPlan(entry.linkedTask.plan,edit,entry.linkedTask.project);
      else if('noteId' in entry){
        const ref={noteId:entry.noteId,todoId:entry.todoId};
        const association=choice?await scheduleAssociation(api,choice,ref):undefined;
        const link=changeLink&&!sameAssociation(association,entry.association)?{expected:entry.association,association,
          ...(entry.canFileProgress&&{expectedProgress:entry.progress})}:undefined;
        await editScheduleTodo(entry.noteId,entry.todoId,edit,link);
        if(choice?.mode==='new'){
          try{await registerProjectTodo(api,choice.projectId,ref,choice.subprojectId);}
          catch(cause){throw Error('日程已更新。'+(cause instanceof Error?cause.message:'未能关联项目。'));}
        }
      }else await api.editAgendaPlan(entry.planId,edit,entry.projectId);
      if(entry.linkedTask?.plan||projectId||'planId' in entry)
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      toast('日程已保存');
      return timeChanged;
    },
    async create(id:string,title:string,day:string,time:string,choice?:ScheduleChoice,minutes=0,sourceNoteId?:string){
      const association=choice?await scheduleAssociation(api,choice):undefined;
      const ref=await createScheduleTodo(title,day,time,zone,id,minutes,{association,sourceNoteId});
      if(choice?.mode==='new'){
        try{await registerProjectTodo(api,choice.projectId,ref,choice.subprojectId);}
        catch(error){throw Error('待办已保存在日程里，可重试关联。'+(error instanceof Error?error.message:''));}
        await refreshProjects().catch(()=>toast('已保存，项目列表暂未刷新。','error'));
      }
      return ref;
    }
  };
}

/** Keep the date, title and transition from personal to project work identical
 * when editing a note line or the same appointment on the home page. */
export function EditScheduleTodo({entry,close,onMove,onSaved,proposed,another,zone=Intl.DateTimeFormat().resolvedOptions().timeZone}:{
  zone?:string;another?:()=>void;
  proposed?:{date?:string;time?:string};onSaved?:()=>void;
  entry:AgendaEntry;close:()=>void;onMove?:(day:string)=>void;
}){
  const {revise}=useScheduleCommands(zone);
  const date=scheduleDate(entry,zone);
  const initialTime=entry.dayEnd&&date!==dateInZone(entry.at,zone)?'':timeInZone(entry.at,zone);
  const changeable='noteId' in entry&&!entry.done&&!entry.followup&&!entry.linkedTask&&!entry.splitStatus;
  const history=changeable&&!!entry.progress?.some(p=>!p.source);
  const personal=changeable&&entry.canFileProgress?entry.progress?.length:undefined;
  const canLink=changeable&&(!history||!!personal);
  const association=entry.association;
  return <ScheduleTodoComposer another={another} date={proposed?.date||date} initial={{title:entry.title,time:proposed?.time??initialTime}}
    allowProject={canLink} history={history&&!personal} personalProgress={personal} independent={!!association||!!personal} initialProject={canLink?association?.projectId:undefined}
    initialTask={association?.taskId} initialSub={association?.subprojectId}
    linked={entry.linkedTask??(!canLink&&association?{project:association.projectId,task:association.taskId,subproject:association.subprojectId}:'projectId' in entry?{project:entry.projectId,task:entry.taskId}:undefined)}
    allowAllDay={entry.end===undefined} close={close}
    durationLocked={entry.end!==undefined} defaultMinutes={entry.end!==undefined?Math.round((entry.end-entry.at)/60000):entry.reservedMinutes??0}
    onSave={async(title,day,time,choice,minutes=0)=>{
      const moved=await revise(entry,title,day,time,choice,minutes,canLink);
      close();onSaved?.();if(moved)onMove?.(day);
    }}/>;
}

export function CreateScheduleDialog({draft,zone,seed,initialProject,initialTask,initialSub,projectEvent,sourceNoteId,close,onSaved}:ScheduleDefaults&{
  draft:{date:string;time:string;minutes?:number;id:string};zone:string;seed?:string;close:()=>void;
  onSaved:(day:string,ref:{noteId:string;todoId:string})=>void;
}){
  const {create}=useScheduleCommands(zone);
  return <ScheduleTodoComposer projectEvent={projectEvent} initialProject={initialProject} initialTask={initialTask} initialSub={initialSub} date={draft.date} seed={seed} allowProject defaultMinutes={draft.minutes} defaultTime={draft.time} close={close} onSave={async (title,day,time,choice,minutes)=>{
      const ref=await create(draft.id,title,day,time,choice,minutes,sourceNoteId);
      onSaved(day,ref);close();
    }}/>;
}

function shortAppointment(row:Occurrence){
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [day,hour]=whenLabel(row.slot,zone).split(' ');
  const today=dateInZone(Date.now(),zone);
  return (day===today?'今天':day===nextDate(today)?'明天':
    day.slice(0,4)===today.slice(0,4)?day.slice(5).replace('-','/'):day)+' '+hour;
}

export function ProjectScheduleButton({project,taskId,subprojectId,sourceNoteId,appointments}:{
  project:Snapshot;taskId?:string;subprojectId?:string;sourceNoteId?:string;appointments?:Occurrence[];
}){
  const {toast}=useWorkdeck();
  const task=taskId?project.tasks[taskId]:undefined;
  const [editing,edit]=useState<AgendaEntry>();
  const rows=appointments?.filter(row=>row.slot.projectId===project.project.id&&row.slot.taskId===taskId)??[];
  const current=rows[0];
  const label=current?shortAppointment(current)+(rows.length>1?' +'+(rows.length-1):''):'写日程';
  const single=rows.length===1?current:undefined;
  return <>
    <NewScheduleTodo zone={Intl.DateTimeFormat().resolvedOptions().timeZone} initialProject={project.project.id} projectEvent={!taskId&&!sourceNoteId}
      initialSub={task?.subprojectId??subprojectId} initialTask={taskId} seed={task?.title} sourceNoteId={sourceNoteId}
      launcher={open=><><button type="button" className={sourceNoteId?'qn-work-schedule':'q-work-progress-trigger'} data-from={sourceNoteId?'note':'project'} aria-haspopup="dialog"
        title={current?(single?'调整原日程 · ':'查看已有安排 · ')+current.label:undefined}
        aria-label={task?(single?'调整日程':current?'管理日程':'写日程')+' · '+task.title+(current?' · '+current.label:''):'写日程'}
        onClick={()=>single?edit(single.entry):open()}><Icon name={current?'calendar':'calendar-plus'} size={15}/><span>{label}</span></button>
        {editing&&<EditScheduleTodo entry={editing} close={()=>edit(undefined)} another={()=>{edit(undefined);open()}}/>}
      </>}
      onSaved={day=>toast('已加入 '+day+' 的日程')}/>
  </>;
}

export function NewScheduleTodo({ date, zone, onSaved, seed, launcher, ...defaults }: ScheduleDefaults&{
  launcher?: (open:()=>void)=>React.ReactNode;
  date?: string; zone: string; seed?:string; onSaved: (day: string) => void;
}) {
  const [draft,setDraft] = useState<{date:string;time:string;minutes?:number;id:string}>();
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
    {launcher?launcher(open):<button ref={trigger} type="button" className={seed!==undefined?'qds-action':'qr-schedule-add qr-primary-action'} aria-label={seed!==undefined?'新建待办':'添加日程'} title="添加日程" aria-haspopup="dialog" aria-expanded={!!draft} onClick={()=>open()}>
      {seed!==undefined?<><Icon name="calendar-plus" size={16}/>待办</>:<><Icon name="plus" size={17}/><span>添加日程</span></>}
    </button>}
    {draft && <CreateScheduleDialog {...defaults} zone={zone} seed={seed} draft={draft} close={close} onSaved={onSaved}/>}
  </>;
}
