import './project-space-planning.css';
import {usePlanningReview} from './PlanningReview';
import {useEffect,useRef,useState} from 'react';
import {ReviewDatePicker} from './ReviewDatePicker';
import {dateInZone} from '../../src/data/timeline';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {taskKey} from '../../src/data/collaboration';
import {planningParents,checkScheduleLink} from '../../src/data/planningImpact';
import {planningTask,priorityLevels,dateDay,dayText,type PlannedTask} from '../../src/data/projectPlanning';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';

export function ProjectSpacePlanning({branch,onClose,proposed,onSaved}:{
  branch:ProjectBranch;onClose:()=>void;onSaved?:()=>void;proposed?:Pick<PlannedTask,'start'|'end'|'priority'|'milestone'>;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const dependent=usePlanningReview();
  const dialog=useRef<HTMLDialogElement>(null);
  const saving=useRef(false);
  const initial=useRef({revision:branch.row.snapshot.projectPlanning?.revision??0,plan:planningTask(branch.row.snapshot,branch.taskId,branch.itemId)});
  const [plan,setPlan]=useState<PlannedTask>(()=>({...initial.current.plan,...proposed}));
  const snapshot=branch.row.snapshot,key=taskKey(branch.taskId,branch.itemId);
  const [initialAfter]=useState(snapshot.projectPlanning?.scheduleAfter?.[key]??null);
  const [after,follow]=useState<string|null>(initialAfter);
  const tasks=snapshot.collaboration?.tasks??{};
  const parents=tasks[key]?planningParents(snapshot,tasks[key],null):[];
  const candidates=Object.values(tasks).filter(t=>t.key!==key&&!t.archived&&!snapshot.tasks[t.taskId]?.manualClosure&&t.status!=='cancelled'&&(!parents.includes(t.key)||t.key===after));
  const parent=after?tasks[after]:undefined;
  const until=parent?dateDay(planningTask(snapshot,parent.taskId,parent.workItemId).end):undefined;
  const first=until==null?undefined:dayText(until+1);
  const length=Math.max(0,(dateDay(plan.end)??0)-(dateDay(plan.start)??dateDay(plan.end)??0));
  const [picker,setPicker]=useState<{field:'start'|'end';anchor:HTMLButtonElement}>();
  const [priorityOpen,setPriorityOpen]=useState(false);
  const [movedStart,setMovedStart]=useState('');
  const today=dateInZone(Date.now(),branch.row.snapshot.project.timeZone || 'Asia/Shanghai');
  const openingDay=picker && (plan[picker.field] || (picker.field==='end' && plan.start && plan.start>today ? plan.start : today));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    const opener=document.activeElement, element=dialog.current;
    element?.showModal();
    return ()=>{element?.close();if(opener instanceof HTMLElement && opener.isConnected)opener.focus({preventScroll:true});};
  },[]);
  async function save(){
    if(saving.current || !api.updateProjectPlanning)return;
    saving.current=true;setBusy(true);setError('');
    try{
      const scheduleAfter=after===initialAfter?undefined:after;
      if(scheduleAfter!==undefined)checkScheduleLink(snapshot,key,scheduleAfter);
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
  return <dialog ref={dialog} className="qh-task-dialog qsb-plan" aria-label="任务排期" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <form data-fixed-project onSubmit={e=>{e.preventDefault();void save();}}>
      <header><div><h2>任务排期</h2><p>{branch.title}</p></div><button data-qd-dismiss type="button" aria-label="关闭排期" className="qh-task-close" onClick={onClose} disabled={busy}><Icon name="close" size={16}/></button></header>
      <div className="qh-task-fields"><div className="qsb-plan-dates">
        {(['start','end'] as const).map(field=>{
          const label=field==='start'?'开始日期':'结束日期';
          return <div key={field} className="qsb-plan-field"><span>{label}</span><div className="qsb-plan-date">
            <button type="button" aria-label={label} aria-haspopup="dialog" disabled={busy} onClick={e=>setPicker({field,anchor:e.currentTarget})}>
              <Icon name="calendar" size={15}/>{plan[field] || '选择日期'}
            </button>
            {plan[field] && <button type="button" aria-label={'清除'+label} disabled={busy} onClick={()=>setPlan({...plan,[field]:undefined})}><Icon name="close" size={13}/></button>}
          </div></div>;
        })}
      </div><div className="qsb-plan-field"><span>优先级</span><button className="qsb-priority-trigger" type="button" aria-label="优先级" aria-haspopup="dialog"
        disabled={busy} onClick={()=>setPriorityOpen(true)}>{plan.priority || '未设置'}<Icon name="chevron-down" size={14}/></button></div>
        {(candidates.length>0||after||parents.length>0)&&<div className="qsb-plan-field qsb-before">
          <span>排期前置任务</span>
          {parents.filter(k=>tasks[k]&&!tasks[k].archived).map(k=><small key={k}>已关联 · {tasks[k].title}</small>)}
          <select aria-label="排期前置任务" value={after??''} disabled={busy} onChange={e=>{follow(e.target.value||null);setError('')}}>
            <option value="">不额外关联</option>
            {after&&!candidates.some(t=>t.key===after)&&<option value={after} disabled>原任务已不可用</option>}
            {candidates.map(t=>{
              const date=planningTask(snapshot,t.taskId,t.workItemId).end;
              return <option value={t.key} key={t.key}>{t.title}{date?' · '+date+' 结束':''}</option>;
            })}
          </select>
          {first&&until!=null&&plan.start!==first&&<button type="button" disabled={busy} onClick={()=>setPlan({...plan,start:first,end:dayText(until+1+length)})}>
            <Icon name="calendar" size={14}/>排到下一天 · {first}
          </button>}
          <small>{after&&!first?'前置任务尚无结束日期。':''}调整前置任务时会提示顺延，派工方式保持不变。</small>
        </div>}
        <label className="qsb-milestone"><input type="checkbox" checked={!!plan.milestone} onChange={e=>setPlan({...plan,milestone:e.target.checked})}/>设为项目里程碑</label>
      </div>
      {error && <p className="qh-task-error" role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={onClose}>取消</button><button type="submit" disabled={busy || !api.updateProjectPlanning}>{busy?'保存中…':'保存排期'}</button></footer>
    </form>
    {dependent.dialog}
    {picker && openingDay && <ReviewDatePicker projectSpace anchor={picker.anchor} value={openingDay}
      min={picker.field==='end'?plan.start:undefined} initiallyUnset={!plan[picker.field]} title={picker.field==='start'?'开始日期':'结束日期'}
      onClose={()=>setPicker(undefined)} onApply={date=>{
        if(picker.field==='start' && plan.end && date>plan.end) setMovedStart(date);
        else setPlan({...plan,[picker.field]:date});
      }}/>}
    {movedStart && <ConfirmDialog className="qsp-confirm" title="同步调整结束日期？" text={'新的开始日期 '+movedStart+' 晚于原结束日期 '+plan.end+'。可以将两者设为同一天。'}
      confirmLabel="同步调整" onClose={()=>setMovedStart('')} onConfirm={()=>{setPlan({...plan,start:movedStart,end:movedStart});setMovedStart('');}}/>}
    {priorityOpen && <PlanPriority value={plan.priority} onClose={()=>setPriorityOpen(false)} onApply={priority=>{setPlan({...plan,priority});setPriorityOpen(false);}}/>}
  </dialog>;
}

function PlanPriority({value,onApply,onClose}:{
  value?:PlannedTask['priority']; onApply:(priority:PlannedTask['priority'])=>void; onClose:()=>void;
}) {
  const [selected,setSelected]=useState(value);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const opener=document.activeElement,el=dialog.current;
    el?.showModal();
    el?.querySelector<HTMLInputElement>('input:checked')?.focus();
    return ()=>{el?.close();if(opener instanceof HTMLElement && opener.isConnected)opener.focus({preventScroll:true});};
  },[]);
  return <dialog className="qsp-priority" ref={dialog} aria-label="任务优先级" onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}}>
    <header><button data-qd-dismiss type="button" aria-label="关闭优先级选择" onClick={onClose}><Icon name="close" size={16}/></button><h2>任务优先级</h2></header>
    <fieldset><legend className="qr-calendar-sr">选择优先级</legend>
      {([undefined,...priorityLevels]).map(priority=><label key={priority || 'none'}>
        <input type="radio" name="qsp-priority" checked={selected===priority} onChange={()=>setSelected(priority)}/>{priority || '未设置'}
      </label>)}
    </fieldset>
    <footer><button type="button" onClick={()=>onApply(selected)}>确定</button></footer>
  </dialog>;
}
