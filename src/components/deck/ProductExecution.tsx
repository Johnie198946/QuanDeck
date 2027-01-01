import {fixedTaskAgent} from '../../data/taskRouting';
import {LoadingState} from '../ui/LoadingState';
import {SavedTaskMaterialRow,SavedTaskMaterialPicker,useTaskMaterialReview,type MaterialView} from '../../../ui/workbench/worknote/TaskMaterialPicker';
import {canPrepareMaterials} from '../../data/taskPreparation';
import type {Snapshot} from '../../data/types';
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { taskKey } from '../../data/collaboration';
import { planningTask } from '../../data/projectPlanning';
import { cardSpec, readableCriteria, taskRequirementsReader } from '../../data/projections/taskRequirements';
import { taskRequestTitle } from '../../data/taskBriefFields';
import { retainedNotes } from '../../data/deleteKnowledgeNote';
import { useKnowledgeLibrary } from '../knowledge/useKnowledgeLibrary';
import { deriveProjectActivity } from '../../data/projectActivity';
import { productReminderSnapshot, watchProductReminders, productReminderHidden, readProductReminderActions, selectProductAttention } from '../../data/productAttention';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import {useTaskAgents} from '../projects/useTaskAgents';
import {AUTO_AGENT,TaskAgentPicker,taskAgent} from '../projects/TaskAgentPicker';
import {TaskParallelEntry} from '../projects/TaskParallelEntry';
import { desktopHost } from '../../integration/desktop';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { useScheduleClock } from '../schedule/useScheduleClock';
import { AgentLogo } from '../ui/AgentLogo';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/Icon';
import { TaskAgentComparison } from './TaskAgentComparison';
import { AgentRelay } from './AgentRelay';
import './product-execution.css';

export interface ProductTaskTarget { taskId: string; itemId?: string | null; agentId?: string; projectId?: string }
export const PRODUCT_TASK_DRAG = 'application/x-quandeck-task';
const dispatchEvent = 'quandeck:request-task-dispatch';
const dragEvent = 'quandeck:drag-task';
export function requestProductDispatch(target: ProductTaskTarget) {
  window.dispatchEvent(new CustomEvent(dispatchEvent, {detail:target}));
}
export function startProductTaskDrag(event: DragEvent, target: ProductTaskTarget) {
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(PRODUCT_TASK_DRAG, JSON.stringify(target));
  window.dispatchEvent(new CustomEvent(dragEvent, {detail:target}));
}

export function useProductAttention(projects: Parameters<typeof selectProductAttention>[0]) {
  const raw = useSyncExternalStore(watchProductReminders, productReminderSnapshot, productReminderSnapshot);
  const state = useMemo(() => readProductReminderActions(raw), [raw]);
  const deadlines = useMemo(() => Object.values(state).flatMap(mark =>
    mark?.action === 'later' && mark.until ? [mark.until] : []), [state]);
  const now = useScheduleClock(projects, deadlines);
  return useMemo(() => {
    const all = selectProductAttention(projects, now);
    const visible: typeof all = [], hidden: typeof all = [];
    for (const row of all) (productReminderHidden(row, state, now) ? hidden : visible).push(row);
    return {visible, hidden, state, now};
  },[projects, now, state]);
}

const self = 'qd:self';

function DispatchMaterials({snap,target,showFiles}:{snap:Snapshot;target:ProductTaskTarget;showFiles:boolean}) {
  const {library,ready,error}=useKnowledgeLibrary();
  const {taskId,projectId}=target,itemId=target.itemId??undefined;
  const task=snap.tasks[taskId],item=itemId?snap.orchestrations?.[taskId]?.items[itemId]:undefined;
  if(!task || projectId&&projectId!==snap.project.id || itemId&&!item)return null;
  if(error)return <p role="alert">暂时无法读取最新任务资料。</p>;
  if(!ready)return <LoadingState size="inline">正在读取任务资料</LoadingState>;
  const current=taskRequirementsReader(snap,retainedNotes(library))(taskId,itemId);
  if(!current)return null;
  const spec=cardSpec(snap,taskId,itemId),planning=planningTask(snap,taskId,itemId);
  const files=[...new Map([...(snap.project.attachments??[]),...(task.attachments??[]),...(item?.attachments??[])].map(file=>[file.id,file])).values()];
  const materials=[
    ['任务目标',spec?.goal||item?.expected||taskRequestTitle(task)],['任务背景',current.background],
    ['研究信息',planning.information],['研究结论',planning.conclusion],
    ['验收标准',readableCriteria(current).join('\n\n')],['验收方案',current.plan],['交付要求',current.deliverable],
    ['附件',showFiles?files.map(f=>f.name).join('、'):''],
  ].filter((entry):entry is [string,string]=>!!entry[1]);
  return <details className="qd-product-dispatch-material">
    <summary>查看随任务发送的资料（{materials.length} 项）</summary>
    <dl>{materials.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </details>;
}

export function ProductDispatchDock({ onManage }: { onManage: () => void }) {
  const { snap, api, toast, drag, setDrag } = useWorkdeck();
  const materialReview=useTaskMaterialReview();
  const [picking,pick]=useState<MaterialView>();
  const [dragTarget, setDragTarget] = useState<ProductTaskTarget>();
  const [target, setTarget] = useState<ProductTaskTarget>();
  const [comparison, setComparison] = useState<{target:ProductTaskTarget; picked?:string[]}>();
  const [recipient,choose]=useState(AUTO_AGENT);
  const [selected, setSelected] = useState<string[]>();
  const [over, setOver] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const {available:roster,defaultId,configured}=useTaskAgents(snap);
  const dragged = dragTarget ?? (drag?.type === 'task' && {taskId:drag.taskId});
  const dockVisible = !!(target || dragged || comparison);
  const rows = useMemo(() => dockVisible ? deriveProjectActivity(snap).entries : [], [dockVisible, snap]);
  const prepare = (next: ProductTaskTarget) => {
    if (sending.current) return;
    setComparison(undefined);
    const saved=(!next.projectId || next.projectId===snap.project.id) && !next.itemId && snap.tasks[next.taskId];
    choose(next.agentId || (saved && fixedTaskAgent(saved)) || AUTO_AGENT);
    setSelected(undefined);
    pick(undefined);setTarget(next); setDragTarget(undefined); setDrag(null); setOver(undefined); setError('');
  };
  const request = useEffectEvent((event: Event) => prepare((event as CustomEvent<ProductTaskTarget>).detail));
  useEffect(() => {
    const started = (event: Event) => { setDragTarget((event as CustomEvent<ProductTaskTarget>).detail); setOver(undefined); };
    const end = () => { setDragTarget(undefined); setOver(undefined); };
    window.addEventListener(dispatchEvent, request);
    window.addEventListener(dragEvent, started);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => { window.removeEventListener(dispatchEvent, request); window.removeEventListener(dragEvent, started); window.removeEventListener('dragend', end); window.removeEventListener('drop', end); };
  }, []);
  if (!dockVisible) return null;
  const agents=Array.from(roster.keys(),id=>taskAgent(roster,id)!);
  const automatic=taskAgent(roster,defaultId);
  const agentId=recipient===AUTO_AGENT?defaultId:recipient;
  const canSend=(id:string)=>roster.has(id);
  const task = target && snap.tasks[target.taskId];
  const item = target?.itemId && snap.orchestrations?.[target.taskId]?.items[target.itemId] || undefined;
  const key = task && taskKey(task.id, item?.id);
  const ledger = key ? snap.collaboration?.tasks[key] : undefined;
  const spec = ledger && snap.collaboration?.specs.find(record => record.key === key && record.revision === ledger.specRevision);
  const available = Boolean(task && (!target?.itemId || item) && (!target?.projectId || target.projectId === snap.project.id) && !task.completion && !['done','cancelled','in_review'].includes(item?.status ?? ledger?.status ?? ''));
  const running = rows.some(row => row.taskId === task?.id && row.itemId === item?.id && row.state !== 'failed');
  const comparisonMode = Boolean(available && spec && desktopHost()?.compareTaskAgents);
  const toggle = (id: string) => {
    setError('');
    setSelected(current => {
      if (!current) return current;
      if (current.includes(id)) return current.filter(value => value !== id);
      if (comparisonMode && compareChoices.some(choice => choice.id === id)) {
        return [...current.filter(value => compareChoices.some(choice => choice.id === value)),id].slice(0,4);
      }
      return [id];
    });
  };
  const close = () => { if (!sending.current) {pick(undefined);setTarget(undefined);setError('');} };
  const submit = async () => {
    if (!available || running || sending.current || !task || !target) return;
    if (selected) {
      if (!comparisonMode || selected.length<2 || !selected.every(value=>compareChoices.some(choice=>choice.id===value))) return;
      setComparison({target,picked:selected}); close(); return;
    }
    const id = agentId;
    if (id !== self && !canSend(id)) { setError('请先连接可执行任务的 Agent。'); return; }
    sending.current = true; setPending(true); setError('');
    try {
      if (id === self) {
        if (item) await api.setWorkOwner(task.id, item.id, 'me');
        else await api.setTaskOwner(task.id, 'me');
        toast('已分派给你');
      } else {
        if(!item&&api.mode==='live'&&!await materialReview.review(snap,[task]))return;
        const runtime = api as typeof api & Partial<RuntimeCommands>;
        const result = api.mode === 'live' && 'dispatchProjectTask' in runtime && typeof runtime.dispatchProjectTask === 'function'
          ? await runtime.dispatchProjectTask(snap.project.id,task.id,id,item?.id,false,undefined,recipient===AUTO_AGENT?'auto':'single')
          : item ? await api.dispatchWork(task.id,item.id,id) : await api.dispatch(task.id,id);
        if (!result.ok) { setError(result.message || '未能发送，请检查连接后重试。'); return; }
        toast(result.message || '任务已发送');
      }
      setTarget(undefined);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '未能发送，请重试。'); }
    finally { sending.current = false; setPending(false); }
  };
  const choices = [...(automatic?[{id:AUTO_AGENT,title:'auto',logo:<AgentLogo agent={automatic} size={28}/>,available:true,detail:'自动派发'}]:[]),{id:self, title:'我', logo:<Icon name="user" size={25}/>, available:true, detail:'自己处理'}, ...agents.map(agent => {
    const current = rows.filter(row => row.agentId === agent.id);
    const active = current.some(row => row.state === 'running'), waiting = current.filter(row => row.state === 'queued').length;
    return {id:agent.id,title:agent.name,logo:<AgentLogo agent={agent} size={28}/>,available:canSend(agent.id),detail:active ? '正在执行' + (waiting ? ` · ${waiting} 项排队` : '') : waiting ? `${waiting} 项排队` : canSend(agent.id) ? '可以接收任务' : '待连接'};
  })];
  const compareChoices = choices.filter(choice => {
    if(choice.id===AUTO_AGENT||choice.id===self)return false;
    const binding = snap.runtimeConnections?.[choice.id];
    const profile = configured.find(config => (config.agentId || config.tool) === choice.id);
    const tool = binding?.tool ?? profile?.tool;
    return choice.available && !!tool && ['codex','claude','dsh'].includes(tool);
  });
  return <>
    {dragged && !target && (dragged.projectId == null || dragged.projectId === snap.project.id) && <aside className="qd-product-dock" aria-label="分派任务" data-product-dock>
      <header><strong><Icon name="plane" size={19}/>分派给 Agent</strong><p>把任务拖到执行者，松手确认。</p></header>
      <div>{choices.map(choice => <button type="button" key={choice.id} className={over === choice.id ? 'is-over' : ''} disabled={!choice.available} onClick={() => prepare({...dragged,agentId:choice.id})}
        onDragOver={event => { if (!choice.available) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setOver(choice.id); }}
        onDragLeave={() => setOver(undefined)} onDrop={event => { if (!choice.available) return; event.preventDefault(); prepare({...dragged,agentId:choice.id}); }}>
        {choice.logo}<span>{choice.title}</span><small>{over === choice.id ? '松手查看分派' : choice.detail}</small></button>)}
        <button type="button" onClick={onManage}><Icon name="plus" size={25}/><strong>添加 Agent</strong></button>
      </div>
    </aside>}
    {target && <ConfirmDialog className="qd-product-dispatch-dialog" title="分派任务" text={available ? selected ? '每位 Agent 独立出一份文字方案，由你比较和选用。' : '选择执行者，核对随任务发送的资料。' : '这项任务目前不能分派。'} confirmLabel={pending ? '正在发送…' : selected ? '分别生成方案' : recipient === self ? '确认由我处理' : '确认分派'} onClose={close} onConfirm={() => void submit()} busy={pending}
      confirmDisabled={!available || running || (selected ? !comparisonMode || selected.length<2 ||
        selected.some(id=>!compareChoices.some(choice=>choice.id===id)) : agentId!==self && !canSend(agentId))} error={error || (running ? '已有执行在进行。请先处理当前执行。' : undefined)}>
      {task && <div className="qd-product-dispatch-task"><Icon name="check-square" size={20}/><div><strong>{item?.title ?? task.title}</strong><small>{snap.project.name}{item ? ` · ${task.title}` : ''}</small></div></div>}
      {selected ? <>
        <AgentRelay selected={selected} multiple busy={pending} onToggle={toggle}
          choices={compareChoices.map(choice=>({...choice,disabled:selected.length>=4 && !selected.includes(choice.id)}))}/>
        <button type="button" className="qd-link" disabled={pending} onClick={()=>setSelected(undefined)}>返回分派任务</button>
      </> : <>
        <div className="qd-dispatch-recipients">
          <TaskAgentPicker available={roster} defaultId={defaultId} value={recipient} busy={pending||running}
            label="选择执行 Agent" placeholder={recipient===self?'我处理':undefined}
            change={id=>{choose(id);setError('');}}/>
          <button type="button" className="qd-btn ghost small" disabled={pending||running} aria-pressed={recipient===self}
            onClick={()=>{choose(recipient===self?AUTO_AGENT:self);setError('');}}><Icon name="user" size={16}/>我处理</button>
          {available&&task&&!item&&!running&&<TaskParallelEntry key={task.id} snapshot={snap} task={task}
            preferred={canSend(agentId)?agentId:undefined} disabled={pending} onStarted={close}/>}
        </div>
        <button type="button" className="qd-link" disabled={pending} onClick={() => { close(); onManage(); }}>管理 Agent</button>
        {comparisonMode && <button type="button" className="qd-btn ghost qd-compare-open"
          disabled={pending || running || compareChoices.length < 2} title={compareChoices.length < 2 ? '先连接两位支持只读分析的 Agent' : undefined}
          onClick={() => { setSelected([]); setError(''); }}>请多个 Agent 出方案</button>}
      </>}
      {task&&!item&&!selected&&recipient!==self&&canPrepareMaterials(snap,task)&&
        <SavedTaskMaterialRow project={snap} task={task} busy={pending} open={pick}/>}
      <DispatchMaterials snap={snap} target={target} showFiles={!selected}/>
    </ConfirmDialog>}
    {materialReview.dialog}
    {task&&picking&&<SavedTaskMaterialPicker key={task.id} project={snap} task={task} view={picking} close={()=>pick(undefined)}/>}
    {comparison && <TaskAgentComparison target={comparison.target} confirmedAgents={comparison.picked} choices={compareChoices} onClose={() => setComparison(undefined)} />}
  </>;
}
