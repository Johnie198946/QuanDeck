import { ModalDialog } from '../ui/ModalDialog';
import { businessTasks } from '../../data/businessTasks';
import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent } from 'react';
import { pathOf } from '../../data/orchestration';
import type { PlanItem } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import './schedule-editor.css';
import { ScheduleDateField, ScheduleTimeField } from './SchedulePickers';

export function TaskScheduleButton({ taskId, itemId, compact = false, projectId, date, progress, openEditor }: {
  openEditor?:(date:string)=>void;
  progress?:boolean;
  taskId?: string; itemId?: string; compact?: boolean; projectId?: string; date?: string;
}) {
  const { snap, projectSnapshots } = useWorkdeck();
  const [open, setOpen] = useState(false);
  const source = !projectId || projectId === snap.project.id ? snap : projectSnapshots.find(s => s.project.id === projectId) ?? snap;
  const bound = taskId && !itemId && source.plans.find(plan=>plan.id===source.tasks[taskId]?.schedulePlanId && plan.taskId===taskId && !plan.cancelled);
  const linked = bound || taskId && source.plans.find(p => !p.cancelled && p.taskId === taskId && p.workItemId === itemId && (p.date ?? source.date) === (date ?? snap.date));
  const editorDate = bound && bound.timing!=='immediate' ? bound.date??source.date : date??source.date;
  const title = itemId && taskId ? source.orchestrations?.[taskId]?.items[itemId]?.title : taskId ? source.tasks[taskId]?.title : '已有任务';
  return <>
    <button type="button" className={compact ? 'qd-icon-btn qd-schedule-trigger' : 'qd-text-btn qd-schedule-trigger'}
      aria-label={`${linked ? '调整日程' : '安排日程'}：${title}`} title={linked ? (linked.timing==='immediate' ? '调整任务日程' : `${linked.start}${linked.minutes?' · '+linked.minutes+' 分钟':''}，点击调整`) : '安排到日程'}
      onClick={e => { e.stopPropagation(); if(openEditor)openEditor(editorDate);else setOpen(true); }}><Icon name="calendar" size={15}/>{!compact && <span>{progress && linked && linked.timing==='immediate' ? '安排时间' : linked ? linked.start : '安排任务'}</span>}</button>
    {open && createPortal(<TaskScheduleDialog initialTaskId={taskId} initialItemId={itemId} initialProjectId={projectId ?? snap.project.id} initialDate={editorDate} onClose={() => setOpen(false)}/>,document.body)}
  </>;
}

export function TaskScheduleDialog({ initialTaskId, initialItemId, initialProjectId, initialDate, onClose, embedded=false, onBusy }: {
  embedded?:boolean; onBusy?:(busy:boolean)=>void;
  initialTaskId?: string; initialItemId?: string; initialProjectId: string; initialDate: string; onClose: () => void;
}) {
  const { snap, projectSnapshots, api, refreshProjects, toast } = useWorkdeck();
  const projects = [...projectSnapshots.filter(s => s.project.id !== snap.project.id), snap];
  const [projectId,setProjectId] = useState(initialProjectId);
  const source = projects.find(s => s.project.id === projectId) ?? snap;
  const titleId = useId();
  const [taskId,setTaskId] = useState(initialTaskId ?? businessTasks(source)[0]?.id ?? '');
  const [itemId,setItemId] = useState(initialItemId ?? '');
  const [date,setDate] = useState(initialDate);
  const bound = !itemId && source.plans.find(plan=>!plan.cancelled && plan.taskId===taskId && plan.id===source.tasks[taskId]?.schedulePlanId);
  const existing = bound || source.plans.find(p => !p.cancelled && p.taskId === taskId && (p.workItemId ?? '') === itemId && (p.date ?? source.date) === date);
  const [start,setStart] = useState(existing?.start ?? source.now);
  const [minutes,setMinutes] = useState(existing?.minutes || source.tasks[taskId]?.estimate || 30);
  const [kind,setKind] = useState<PlanItem['kind']>(existing?.kind ?? 'flexible');
  const [busy,setLocalBusy] = useState(false);
  const setBusy=(value:boolean)=>{setLocalBusy(value);onBusy?.(value);}; const [error,setError] = useState('');
  const task = source.tasks[taskId]; const orchestration = source.orchestrations?.[taskId];
  const item = itemId ? orchestration?.items[itemId] : undefined;
  const changeScope = (nextProject: string,nextTask: string,nextItem: string,nextDate=date) => {
    setProjectId(nextProject);setTaskId(nextTask);setItemId(nextItem);setDate(nextDate);setError('');
    if (bound && nextProject===projectId && nextTask===taskId && nextItem===itemId) return;
    const next=projects.find(s=>s.project.id===nextProject) ?? snap;
    const plan=(!nextItem && next.plans.find(p=>!p.cancelled && p.taskId===nextTask && p.id===next.tasks[nextTask]?.schedulePlanId)) || next.plans.find(p=>!p.cancelled && p.taskId===nextTask && (p.workItemId??'')===nextItem && (p.date??next.date)===nextDate);
    if (!plan && nextProject===projectId && nextTask===taskId && nextItem===itemId)return;
    if (plan && plan.timing!=='immediate' && next.tasks[nextTask]?.schedulePlanId===plan.id)setDate(plan.date??next.date);
    setStart(plan?.start??next.now);setMinutes(plan?.minutes || next.tasks[nextTask]?.estimate || 30);setKind(plan?.kind??'flexible');
  };
  const submit = async(event:FormEvent) => {
    event.preventDefault();event.stopPropagation();if(!task||busy)return;
    if(source.project.id!==projectId || (itemId && !item)){setError('任务归属已变化，请重新选择。');return;}
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) { setError('请选择完整日期、开始时间和 1–1440 分钟的预计时长。'); return; }
    setBusy(true);setError('');
    try { await api.addPlan({taskId,...(itemId?{workItemId:itemId}:{}),title:item?.title??task.title,date,start,minutes,kind},projectId);await refreshProjects();toast(`已安排：${source.project.name} · ${date} ${start}`);onClose(); }
    catch(e){setError(e instanceof Error?e.message:'保存失败，请重试');}finally{setBusy(false);}
  };
  const cancelPlan = async() => {
    if(!existing||busy || source.project.id!==projectId)return;setBusy(true);setError('');
    try{await api.removePlan(existing.id,projectId);await refreshProjects();toast('已取消安排，任务和实际记录保留');onClose();}
    catch(e){setError(e instanceof Error?e.message:'取消失败');}finally{setBusy(false);}
  };
  const group=source.projectPlanning?.subprojects?.find(row=>row.id===task?.subprojectId);
  const label=existing?'调整日程':'安排到日程';
  const end=/^\d\d:\d\d$/.test(start) && minutes>0 ? Number(start.slice(0,2))*60+Number(start.slice(3))+minutes : undefined;
  const until=end===undefined || !Number.isInteger(end) || minutes>1440?'':(end>=1440?'次日 ':'')+String(Math.floor(end/60)%24).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
  const content=<form className="qd-when" onSubmit={submit}>
    <header><button type="button" aria-label={embedded?'返回项目进展':'关闭日程安排'} autoFocus={embedded} disabled={busy} onClick={onClose}>
      <Icon name={embedded?'chevron-left':'close'} size={19}/></button>
      <h2 id={titleId}>{label}</h2>
      <span>{until?start+' – '+until:''}</span>
    </header>
    <div className="qd-when-body">
      <div className="qd-when-path">
        <label><Icon name="folder" size={15}/><strong>{source.project.name}</strong><Icon name="chevron-down" size={13}/>
          <select aria-label="日程项目" value={projectId} disabled={busy} onChange={e=>{
            const p=projects.find(s=>s.project.id===e.target.value)!;changeScope(p.project.id,businessTasks(p)[0]?.id??'','');
          }}>{projects.map(s=><option key={s.project.id} value={s.project.id}>{s.project.name}</option>)}</select>
        </label>
        <Icon name="chevron-right" size={13}/>
        <label><strong>{task?.title||'选择任务'}</strong><Icon name="chevron-down" size={13}/>
          <select aria-label="关联任务" value={taskId} onChange={e=>changeScope(projectId,e.target.value,'')} disabled={busy} required>
            <option value="" disabled>选择任务</option>{businessTasks(source).map(candidate=><option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
          </select>
        </label>
        {orchestration && orchestration.itemOrder.length>0 && <label><strong>{item?.title??'整个任务'}</strong><Icon name="chevron-down" size={13}/>
          <select aria-label="安排范围" value={itemId} onChange={e=>changeScope(projectId,taskId,e.target.value)} disabled={busy}>
            <option value="">整个任务</option>{orchestration.itemOrder.map(id=>orchestration.items[id]).filter(Boolean).map(w=>
              <option key={w.id} value={w.id}>{pathOf(orchestration,w.id).map(p=>p.title).join(' / ')}</option>)}
          </select>
        </label>}
      </div>
      {group && <small className="qd-when-group">{group.name}</small>}
      <ScheduleDateField inline label="日程日期" value={date} today={source.date} disabled={busy}
        onChange={value=>changeScope(projectId,taskId,itemId,value)}/>
      <div className="qd-when-timing">
        <div><span>开始时间</span><ScheduleTimeField label="开始时间" value={start} onChange={setStart} disabled={busy}/></div>
        <label><span>持续时长</span><span className="qd-when-number">
          <input aria-label="预计分钟" type="number" min={1} max={1440} required value={minutes || ''}
            onChange={e=>setMinutes(Number(e.target.value))} disabled={busy}/>分钟</span></label>
        <label><span>安排方式</span><span className="qd-when-kind"><select aria-label="安排方式" value={kind}
          onChange={e=>setKind(e.target.value as PlanItem['kind'])} disabled={busy}>
          <option value="flexible">弹性</option><option value="fixed">固定</option>
        </select><Icon name="chevron-down" size={15}/></span></label>
      </div>
      <div className="qd-when-shortcuts" role="group" aria-label="常用时长">
        {[15,30,45,60,90].map(n=><button type="button" disabled={busy} aria-pressed={minutes===n}
          onClick={()=>setMinutes(n)} key={n}>{n} 分钟</button>)}
      </div>
      <p className="qd-when-help">{kind==='flexible'?'整理日程时可预览调整，确认后才会移动。':'整理日程时会保留这个时段。'}</p>
      {existing && !bound && <p className="qd-when-help">修改当天安排。选择其他日期可以另加一天。</p>}
      {error && <p role="alert">{error}</p>}
      {!task && <p role="status">请先在项目中添加任务。</p>}
    </div>
    <footer>{existing && <button type="button" className="qd-when-remove" disabled={busy} onClick={()=>void cancelPlan()}>取消此安排</button>}
      <button type="button" disabled={busy} onClick={onClose}>返回</button>
      <button type="submit" disabled={busy || !task || source.project.id!==projectId}>{busy?'保存中…':'保存安排'}</button>
    </footer>
  </form>;
  return embedded?<section aria-labelledby={titleId} className="qd-when-page">{content}</section>:
    <ModalDialog className="qd-schedule-dialog" aria-labelledby={titleId} onDismiss={onClose} busy={busy}>{content}</ModalDialog>;
}
