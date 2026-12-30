import { ModalDialog } from '../../src/components/ui/ModalDialog';
import './project-space-planning.css';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {usePlanningReview} from './PlanningReview';
import {useMemo,useRef,useState} from 'react';
import {ReviewDatePicker} from './ReviewDatePicker';
import {dateInZone} from '../../src/data/timeline';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {taskKey} from '../../src/data/collaboration';
import {planningParents} from '../../src/data/planningImpact';
import {planningTask,priorityLevels,dateDay,dayText,type PlannedTask} from '../../src/data/projectPlanning';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';
import {schedulePredecessors} from '../../src/data/projections/schedulePredecessors';

type Endpoint='start'|'end';
const earliest=dateDay('0000-01-01')!,latest=dateDay('9999-12-31')!;
const weekdays=['一','二','三','四','五','六','日'];
function monday(date:string) {
  const day=dateDay(date)!;
  // Project days are UTC ordinals. 1970-01-01 was a Thursday.
  return day-((day+3)%7+7)%7;
}

function WeekStrip({week,today,plan,active,busy,onWeek,onPick}:{
  week:number;today:string;plan:PlannedTask;active:Endpoint;busy:boolean;
  onWeek:(day:number)=>void;onPick:(date:string)=>void;
}) {
  const surface=useSurfaceChange<HTMLDivElement>(week,'week');
  const first=dayText(Math.max(earliest,week)),last=dayText(Math.min(latest,week+6));
  const awaitingEnd=active==='end'&&!!plan.start&&!plan.end;
  const month=(date:string)=>Number(date.slice(5,7))+'月';
  const heading=first.slice(0,4)+'年'+month(first)+(month(first)===month(last)?'':
    ' – '+(first.slice(0,4)===last.slice(0,4)?'':last.slice(0,4)+'年')+month(last));
  return <div className="qsb-week" role="group" aria-label="按周选择日期">
    <div className="qsb-week-nav">
      <strong aria-live="polite">{heading}</strong>
      <button type="button" aria-label="上一周" disabled={busy||week<=earliest} onClick={()=>onWeek(week-7)}><Icon name="chevron-left" size={16}/></button>
      <button type="button" disabled={busy} onClick={()=>onWeek(monday(today))}>本周</button>
      <button type="button" aria-label="下一周" disabled={busy||week+7>latest} onClick={()=>onWeek(week+7)}><Icon name="chevron-right" size={16}/></button>
    </div>
    <div className="qsb-week-days" ref={surface} data-await-end={awaitingEnd||undefined}>{weekdays.map((label,i)=>{
      if(week+i<earliest||week+i>latest)return <span key={i}/>;
      const date=dayText(week+i);
      const start=date===plan.start,end=date===plan.end;
      const inRange=!!(plan.start&&plan.end&&date>=plan.start&&date<=plan.end);
      const disabled=busy||(active==='end'&&!!plan.start&&date<plan.start);
      return <button key={i} type="button" data-date={date} data-range={inRange||undefined} data-start={start||undefined} data-end={end||undefined}
        aria-current={date===today?'date':undefined} aria-pressed={inRange||start||end}
        aria-label={date+' 周'+label+'，设为'+(active==='start'?'开始':'结束')+'日期'}
        disabled={disabled} onClick={()=>onPick(date)}>
        <span>周{label}</span><b><i>{Number(date.slice(-2))}</i></b>
      </button>;
    })}</div>
  </div>;
}

export function ProjectSpacePlanning({branch,onClose,proposed,onSaved}:{
  branch:ProjectBranch;onClose:()=>void;onSaved?:()=>void;proposed?:Pick<PlannedTask,'start'|'end'|'priority'|'milestone'>;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const dependent=usePlanningReview();
  const saving=useRef(false);
  const initial=useRef({revision:branch.row.snapshot.projectPlanning?.revision??0,plan:planningTask(branch.row.snapshot,branch.taskId,branch.itemId)});
  const [plan,setPlan]=useState<PlannedTask>(()=>({...initial.current.plan,...proposed}));
  const snapshot=branch.row.snapshot,key=taskKey(branch.taskId,branch.itemId);
  const [initialAfter]=useState(snapshot.projectPlanning?.scheduleAfter?.[key]??null);
  const [after,follow]=useState<string|null>(initialAfter);
  const tasks=snapshot.collaboration?.tasks??{};
  const parents=tasks[key]?planningParents(snapshot,tasks[key],null):[];
  const candidates=useMemo(()=>schedulePredecessors(snapshot,key),[snapshot,key]);
  const parent=candidates.find(t=>t.key===after);
  const until=dateDay(parent?.end);
  const length=Math.max(0,(dateDay(plan.end)??0)-(dateDay(plan.start)??dateDay(plan.end)??0));
  const suggested=until!=null&&until+1+length<=latest
    ?{start:dayText(until+1),end:dayText(until+1+length)}:undefined;
  const [picker,setPicker]=useState<{field:Endpoint;anchor:HTMLButtonElement}>();
  const [movedStart,setMovedStart]=useState('');
  const today=dateInZone(Date.now(),branch.row.snapshot.project.timeZone || 'Asia/Shanghai');
  const openingDay=picker && (plan[picker.field] || (picker.field==='end' && plan.start && plan.start>today ? plan.start : today));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [active,setActive]=useState<Endpoint>(plan.start&&!plan.end?'end':'start');
  const [week,setWeek]=useState(()=>monday(plan.start||plan.end||today));
  function setDates(start?:string,end?:string,focus=start||end||today,next:Endpoint='start'){
    setPlan({...plan,start,end});
    setActive(next);setWeek(monday(focus));setError('');
  }
  function pickDate(field:Endpoint,date:string){
    if(field==='start'&&plan.end&&date>plan.end){setMovedStart(date);return;}
    if(field==='start')setDates(date,plan.end,date,'end');
    else setDates(plan.start,date,date);
  }
  async function save(){
    if(saving.current || !api.updateProjectPlanning)return;
    saving.current=true;setBusy(true);setError('');
    try{
      const scheduleAfter=after===initialAfter?undefined:after;
      if(scheduleAfter&&!parent)throw Error('前置任务已不可用，请重新选择。');
      const cascadeStamp=await dependent.review(snapshot,branch.title,branch.taskId,branch.itemId,plan,scheduleAfter);
      if(cascadeStamp===false)return;
      const result=await api.updateProjectPlanning(branch.projectId,{kind:'task',taskId:branch.taskId,itemId:branch.itemId,
        fields:plan,cascadeStamp,scheduleAfter,expectedRevision:initial.current.revision});
      if(!result.ok)throw Error(result.message || '计划保存失败');
      if(onSaved)onSaved();else onClose();
      toast('「'+branch.title+'」的排期已保存');
      void refreshProjects().catch(()=>toast('计划已保存，项目刷新失败。','error'));
    }catch(cause){setError(cause instanceof Error?cause.message:'保存失败，请重试');}
    finally{saving.current=false;setBusy(false);}
  }
  return <ModalDialog className="qh-task-dialog qsb-plan" aria-label="任务排期"
           onDismiss={onClose} busy={busy}>
    <form data-fixed-project onSubmit={e=>{e.preventDefault();void save();}}>
      <header>
        <div className="qsb-heading"><h2>任务排期</h2><p title={branch.title}>{branch.title}</p></div>
        <button data-qd-dismiss type="button" aria-label="关闭排期" className="qh-task-close" onClick={onClose} disabled={busy}><Icon name="close" size={16}/></button>
      </header>
      <div className="qh-task-fields">
        <div className="qsb-calendar">
          <div className="qsb-plan-dates">
            {(['start','end'] as const).map(field=>{
              const label=field==='start'?'开始日期':'结束日期';
              const date=plan[field];
              return <div key={field} className="qsb-plan-date" data-active={active===field}>
                <button className="qsb-target" type="button" disabled={busy} aria-pressed={active===field}
                  aria-label={'周历选择'+label} onClick={()=>{
                    setActive(field);setWeek(monday(date||plan.start||plan.end||today));
                  }}>{label}</button>
                <button className="qsb-month" type="button" aria-label={label} aria-haspopup="dialog" disabled={busy}
                  onClick={e=>setPicker({field,anchor:e.currentTarget})}>
                  <Icon name="calendar" size={16}/>{date||'选择日期'}
                </button>
                {date&&<button className="qsb-clear" type="button" aria-label={'清除'+label} disabled={busy}
                  onClick={()=>field==='start'?setDates(undefined,plan.end):setDates(plan.start,undefined,plan.start||today,plan.start?'end':'start')}>
                  <Icon name="close" size={13}/>
                </button>}
              </div>;
            })}
            <span className="qsb-duration" aria-live="polite">
              {plan.start&&plan.end?(length+1)+' 天':<Icon name="arrow-right" size={18}/>}
            </span>
          </div>
          <WeekStrip {...{week,today,plan,active,busy}} onWeek={setWeek} onPick={date=>pickDate(active,date)}/>
        </div>
        <div className="qsb-plan-field">
          <span>优先级</span>
          <div className="qsb-priorities" role="radiogroup" aria-label="优先级">
            {([undefined,...priorityLevels]).map(priority=><label key={priority||'none'}>
              <input type="radio" name="priority" disabled={busy} checked={plan.priority===priority}
                onChange={()=>setPlan({...plan,priority})}/>
              <span>{priority||'未设置'}</span>
            </label>)}
          </div>
        </div>
        <div className="qsb-plan-field qsb-before">
          <span>排期前置任务</span>
          {parents.filter(k=>tasks[k]&&!tasks[k].archived).map(k=><small key={k}>已关联 · {tasks[k].title}</small>)}
          <select aria-label="排期前置任务" value={after??''} disabled={busy||!candidates.length&&!after} onChange={e=>{follow(e.target.value||null);setError('')}}>
            <option value="">{candidates.length?'不额外关联 · 可选 '+candidates.length+' 项':'暂无可选的项目任务'}</option>
            {after&&!parent&&<option value={after} disabled>原任务已不可用</option>}
            {candidates.map(t=><option value={t.key} key={t.key}>{t.status} · {t.title}{t.detail&&' · '+t.detail}</option>)}
          </select>
          {suggested&&plan.start!==suggested.start&&<button type="button" disabled={busy} onClick={()=>setDates(suggested.start,suggested.end)}>
            <Icon name="calendar" size={14}/>排到下一天 · {suggested.start}
          </button>}
          {!candidates.length&&!after&&<small>仅可关联本项目的其他任务，独立日程和对话不在列表中。</small>}
          {parent&&until==null&&<small>前置任务尚无计划结束日期。</small>}
        </div>
      </div>
      {error && <p className="qh-task-error" role="alert">{error}</p>}
      <footer>
        <label className="qsb-milestone">
          <input type="checkbox" disabled={busy} checked={!!plan.milestone} onChange={e=>setPlan({...plan,milestone:e.target.checked})}/>
          <span aria-hidden="true"><Icon name="check" size={13}/></span>设为项目里程碑
        </label>
        <button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" disabled={busy || !api.updateProjectPlanning}>{busy?'保存中…':'保存排期'}</button></footer>
    </form>
    {dependent.dialog}
    {picker && openingDay && <ReviewDatePicker projectSpace today={today} anchor={picker.anchor} value={openingDay}
      min={picker.field==='end'?plan.start:undefined} initiallyUnset={!plan[picker.field]} title={picker.field==='start'?'开始日期':'结束日期'}
      onClose={()=>setPicker(undefined)} onApply={date=>pickDate(picker.field,date)}/>}
    {movedStart && <ConfirmDialog className="qsp-confirm" title="同步调整结束日期？" text={'新的开始日期 '+movedStart+' 晚于原结束日期 '+plan.end+'。可以将两者设为同一天。'}
      confirmLabel="同步调整" onClose={()=>setMovedStart('')} onConfirm={()=>{setDates(movedStart,movedStart);setMovedStart('');}}/>}
  </ModalDialog>;
}
