import {fixedTaskAgent} from '../../data/taskRouting';
import {LoadingState} from '../ui/LoadingState';
import {SavedTaskMaterialRow,SavedTaskMaterialPicker,useTaskMaterialReview,type MaterialView} from '../../../ui/workbench/worknote/TaskMaterialPicker';
import {canPrepareMaterials} from '../../data/taskPreparation';
import type { BackAction } from '../ui/BackButton';
import { DirectoryHeader } from '../../../ui/workbench/DirectoryTitle';
import {flushSync} from 'react-dom';
import {canOpenMonitorTask} from '../../../ui/workbench/monitorSourceTask';
import {MonitorReviewDialog,MonitorReasonDialog} from '../../../ui/workbench/MonitorReviewDialog';
import {markKey,targetFor,type ReviewTarget} from '../../../ui/workbench/monitorAnnotations';
import type {ProductAttention} from '../../data/productAttention';
import type {Snapshot} from '../../data/types';
import { BlockedTaskMaterials } from './BlockedTaskMaterials';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import type { Agent } from '../../data/types';
import { monitorActivity } from '../../data/monitorActivity';
import { taskKey } from '../../data/collaboration';
import { executionProgress } from '../../data/executionProgress';
import { planningTask } from '../../data/projectPlanning';
import { cardSpec, readableCriteria, taskRequirementsReader } from '../../data/projections/taskRequirements';
import { taskRequestTitle } from '../../data/taskBriefFields';
import { retainedNotes } from '../../data/deleteKnowledgeNote';
import { useKnowledgeLibrary } from '../knowledge/useKnowledgeLibrary';
import { deriveProjectActivity } from '../../data/projectActivity';
import { productReminderSnapshot, watchProductReminders, productReminderHidden, readProductReminderActions, selectProductAttention, updateProductReminder } from '../../data/productAttention';
import type { RuntimeCommands } from '../../data/runtimeContracts';
import {useTaskAgents} from '../projects/useTaskAgents';
import {AUTO_AGENT,TaskAgentPicker,taskAgent} from '../projects/TaskAgentPicker';
import {TaskParallelEntry} from '../projects/TaskParallelEntry';
import { useConfiguredAgents } from '../../integration/configuredAgents';
import { desktopHost } from '../../integration/desktop';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ProgressIndicator } from '../journal/RunProgress';
import { useScheduleClock } from '../schedule/useScheduleClock';
import { TaskOutputButton } from '../outputs/OutputDialog';
import { AgentLogo } from '../ui/AgentLogo';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon, type IconName } from '../ui/Icon';
import { ActivityReply } from './ActivityReply';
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
    return { visible: all.filter(row => !productReminderHidden(row, state, now)), hidden: all.filter(row => productReminderHidden(row, state, now)), state, now };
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
  const {configured}=useConfiguredAgents(snap.agents);
  const {available:roster,defaultId}=useTaskAgents(snap);
  const agents=Array.from(roster.keys(),id=>taskAgent(roster,id)!);
  const automatic=taskAgent(roster,defaultId);
  const agentId=recipient===AUTO_AGENT?defaultId:recipient;
  const rows = useMemo(() => deriveProjectActivity(snap).entries, [snap]);
  const canSend=(id:string)=>roster.has(id);
  const prepare = (next: ProductTaskTarget) => {
    if (sending.current) return;
    setComparison(undefined);
    const saved=(!next.projectId || next.projectId===snap.project.id) && !next.itemId && snap.tasks[next.taskId];
    choose(next.agentId || (saved && fixedTaskAgent(saved)) || AUTO_AGENT);
    setSelected(undefined);
    pick(undefined);setTarget(next); setDragTarget(undefined); setDrag(null); setOver(undefined); setError('');
  };
  useEffect(() => {
    const started = (event: Event) => { setDragTarget((event as CustomEvent<ProductTaskTarget>).detail); setOver(undefined); };
    const request = (event: Event) => prepare((event as CustomEvent<ProductTaskTarget>).detail);
    const end = () => { setDragTarget(undefined); setOver(undefined); };
    window.addEventListener(dispatchEvent, request);
    window.addEventListener(dragEvent, started);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => { window.removeEventListener(dispatchEvent, request); window.removeEventListener(dragEvent, started); window.removeEventListener('dragend', end); window.removeEventListener('drop', end); };
  }, [setDrag,roster]);
  const dragged = dragTarget ?? (drag?.type === 'task' && {taskId:drag.taskId});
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

const attentionIcons: Record<string,IconName> = {partial:'play',permission:'lock',question:'message',review:'check-circle',decision:'bulb',blocked:'alert',overdue:'calendar',stalled:'clock'};

export function ProductMonitor({ selectedAttentionId, onOpenTask, onOpenSourceTask, back }: { back?:BackAction; onOpenSourceTask?:(projectId:string,taskId:string,itemId?:string)=>void; selectedAttentionId?: string; onOpenTask?:(projectId:string,taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void } = {}) {
  const { snap, projectSnapshots, switchProject, agentOf, openWorkspace, openSourceSession, api, toast } = useWorkdeck();
  const [expanded, setExpanded] = useState<string>();
  const [reviewTarget,setReviewTarget]=useState<ReviewTarget>();
  const [sourceError,setSourceError]=useState('');
  const reviewTrigger=useRef<HTMLElement|null>(null);
  const pendingMonitor=useRef(0);
  const selectedCard = useRef<HTMLElement>(null);
  useEffect(() => {
    selectedCard.current?.focus({preventScroll:true});
    selectedCard.current?.scrollIntoView({block:'nearest'});
  }, [selectedAttentionId]);
  const [queueFilter, setQueueFilter] = useState<string>();
  const [sourceDetails, setSourceDetails] = useState<string>();
  const projects = useMemo(() => [snap, ...projectSnapshots.filter(project => project.project.id !== snap.project.id)].filter(project => project.project.id && !project.project.deletedAt), [snap,projectSnapshots]);
  const {visible,hidden,state} = useProductAttention(projects);
  const { agents: configuredAgents } = useConfiguredAgents(snap.agents);
  const activity=useMemo(()=>monitorActivity(projects),[projects]);
  const roster = useMemo(() => {
    const byId = new Map<string, Agent>(configuredAgents.map(agent => [agent.id, agent]));
    for (const { project, entry } of activity) {
      if (!entry.agentId || byId.has(entry.agentId)) continue;
      const agent = project.agents.find(candidate => candidate.id === entry.agentId);
      if (agent) byId.set(agent.id, agent);
    }
    return [...byId.values()];
  }, [configuredAgents, activity]);
  const queue = activity.filter(({entry})=>entry.state === 'running' || entry.state === 'queued');
  const hasQueue = queue.length > 0;
  const showTask = onOpenSourceTask ?? onOpenTask;
  const executors = new Set(queue.map(({entry})=>entry.agentId));
  const filters = executors.size>1 ? roster.filter(agent=>executors.has(agent.id)) : [];
  const activeFilter = filters.some(agent=>agent.id===queueFilter) ? queueFilter : undefined;
  const scope = activeFilter ? queue.filter(row=>row.entry.agentId===activeFilter) : queue;
  const running = scope.filter(row => row.entry.state === 'running');
  const queued = scope.filter(row => row.entry.state === 'queued');
  const inProject = async (projectId: string, command: () => void | Promise<void>) => {
    if (projectId === snap.project.id || await switchProject(projectId)) await command();
  };
  const targetProject=reviewTarget && projects.find(project=>project.project.id===reviewTarget.row.projectId);
  function showReview(row:ProductAttention,project:Snapshot,trigger:HTMLElement) {
    const request=++pendingMonitor.current,target=targetFor(project,row);
    reviewTrigger.current=trigger;
    setSourceError('');
    void inProject(row.projectId,()=>{if(request===pendingMonitor.current)setReviewTarget(target);});
  }
  const exitReview=()=>{pendingMonitor.current++;setReviewTarget(undefined);};
  function openOriginalTask(taskId?:string,itemId?:string) {
    const projectId=reviewTarget?.row.projectId;
    if(!projectId || !taskId || !canOpenMonitorTask(snap,{projectId,taskId,itemId})) {
      setSourceError('原任务已不可用，请关闭弹窗后查看最新记录。');
      return;
    }
    flushSync(exitReview);
    if(reviewTrigger.current?.isConnected)reviewTrigger.current.focus({preventScroll:true});
    if(onOpenSourceTask)onOpenSourceTask(projectId,taskId,itemId);
    else openWorkspace(taskId,{projectId,view:'tasks',itemId:itemId??null,selected:itemId??null});
  }
  return <main className='qd-product-monitor qmr-monitor' aria-label='帮你盯'>
    <DirectoryHeader title="帮你盯" icon="clock" back={back}>
      {visible.length > 0 && <span className="qmr-pending-count">{visible.length} 项待处理</span>}
    </DirectoryHeader>
    <div className="qd-product-monitor-board" data-queue-only={hasQueue && !visible.length || undefined}>
    <section className={`qd-product-monitor-attention ${visible.length ? 'has-attention' : ''}`} aria-label="需要你处理" >
      {visible.length ? <div className="qd-product-monitor-cards">{visible.map((row, index) => {
        const project = projects.find(candidate => candidate.project.id === row.projectId)!;
        const sessionId = row.partialSessionId ?? row.blockedSessionId ?? row.entry?.sessionId;
        const session = sessionId ? project.sessions[sessionId] : undefined;
        const requiresResponse = row.kind === 'question' || row.kind === 'permission';
        const handleHere = row.id === selectedAttentionId || row.kind === 'permission' || row.kind === 'decision' || row.kind === 'review' || !!row.planId;
        const inline = Boolean((handleHere || !onOpenTask) && session?.runtime?.runId && (requiresResponse || row.blockedSessionId));
        const open = () => {
          if ((!handleHere || row.kind === 'partial') && row.taskId && onOpenTask) {
            onOpenTask(row.projectId,row.taskId,row.itemId,undefined,row.id);
            return;
          }
          void inProject(row.projectId, () => {
            if (row.planId) openWorkspace(row.taskId || '', {view:'plan',planId:row.planId,projectId:row.projectId,itemId:row.itemId ?? null});
            else if ((requiresResponse || row.kind === 'stalled' || row.kind === 'blocked' || row.kind === 'partial') && session) openSourceSession(session.id);
            else if (row.taskId) openWorkspace(row.taskId,{projectId:row.projectId,view:row.kind === 'review' ? 'results' : 'tasks',selected:row.itemId ?? null,itemId:row.itemId ?? null});
            else if (session) openSourceSession(session.id);
          });
        };
        return <article key={row.id} ref={row.id === selectedAttentionId ? selectedCard : undefined} tabIndex={-1} className={`qd-product-monitor-card ${row.id === selectedAttentionId ? 'is-selected' : ''}`} data-kind={row.kind} data-priority={index === 0 ? 'first' : undefined}>
          <div className="qd-product-monitor-card-head"><span className="qd-product-monitor-mark"><Icon name={attentionIcons[row.kind]} size={20}/></span><div><small className="qmr-card-state">{row.label}</small><strong>{row.title}</strong><p>{project.project.name}{row.urgent ? ' · 领导交办' : ''}</p></div><button className={index === 0 ? "qd-btn primary" : "qd-btn ghost"} type="button" aria-haspopup={(row.kind==='blocked'||row.kind==='review')?'dialog':undefined}
      aria-expanded={(row.kind==='blocked'||row.kind==='review')?reviewTarget?.row.id===row.id:inline ? expanded === row.id : undefined} onClick={event => (row.kind==='blocked'||row.kind==='review')?showReview(row,project,event.currentTarget):inline ? void inProject(row.projectId, () => setExpanded(value => value === row.id ? undefined : row.id)) : open()}>{inline && expanded === row.id ? '收起' : row.action}</button></div>
          <p>{row.detail}</p>
          {expanded === row.id && session && (row.blockedSessionId
            ? <BlockedTaskMaterials key={session.id} snapshot={project} session={session}/>
            : <ActivityReply session={session} snapshot={project} onOpen={open}/>)}
          {!requiresResponse && <details className="qd-monitor-reminder-options"><summary>提醒选项</summary><div>{([['later','明天提醒'],['handled','标记提醒已处理'],['declined','不再提醒此事项']] as const).map(([value,label])=><button type="button" className="qd-link" key={value} onClick={() => updateProductReminder(row.id,value)}>{label}</button>)}</div></details>}
        </article>;
      })}</div> : <div className="qd-monitor-clear"><Icon name="check-circle" size={hasQueue ? 17 : 38}/><p className="qd-product-monitor-empty">现在没有需要你处理的事。</p></div>}
      {hidden.length > 0 && <details className="qd-monitor-reminder-options"><summary>已处理的提醒（{hidden.length} 项）</summary><ul>{hidden.map(row => <li key={row.id}><span>{row.title} · {state[row.id]?.action === 'later' ? '明天提醒' : state[row.id]?.action === 'declined' ? '不再提醒' : '已处理'}</span><button type="button" className="qd-link" onClick={() => updateProductReminder(row.id,'restore')}>恢复</button></li>)}</ul></details>}
    </section>
    {hasQueue && <aside className="qd-product-monitor-grid" aria-label="执行动态">
      {!!filters.length && <section className="qd-monitor-roster" aria-labelledby="qd-roster-heading">
        <h2 id="qd-roster-heading">执行者</h2>
        <ul>{filters.map(agent => {
          const entries = activity.filter(row => row.entry.agentId === agent.id);
          const active = entries.filter(row => row.entry.state === 'running').length;
          const waiting = entries.filter(row => row.entry.state === 'waiting_permission' || row.entry.state === 'waiting_reply' || row.entry.state === 'failed').length;
          const ahead = entries.filter(row => row.entry.state === 'queued').length;
          const descriptions = [active && `${active} 项执行中`, waiting && `${waiting} 项需处理`, ahead && `${ahead} 项排队`].filter(Boolean);
          return <li key={agent.id}><button type="button" aria-pressed={activeFilter === agent.id}
            aria-label={`筛选 ${agent.name} 的执行与排队任务`} onClick={() => setQueueFilter(value => value === agent.id ? undefined : agent.id)}>
            <AgentLogo agent={agent} size={24}/><span><strong>{agent.name}</strong><small>{descriptions.join(' · ')}</small></span>
          </button></li>;
        })}</ul>
        {activeFilter && <button type="button" className="qd-link" onClick={() => setQueueFilter(undefined)}>查看全部执行者</button>}
      </section>}
      {!!running.length && <section aria-labelledby="qd-running-heading">
      <h2 id="qd-running-heading"><Icon name="play" size={22}/>正在执行 <small>{running.length}</small></h2>
      <ul className="qd-product-monitor-list">{running.map(({project,entry,id}) => {
        const agent = entry.agentId ? project.agents.find(item => item.id === entry.agentId) ?? agentOf(entry.agentId) : undefined;
        const progress = executionProgress('running',entry.step,entry.percent);
        const identity = agent ? <><AgentLogo agent={agent} size={19}/>{agent.name}</> :
          <><Icon name="user" size={18}/>{entry.id.startsWith('me:') ? '我' : '执行者未注明'}</>;
        return <li key={id}><div className="qd-product-run-line"><div><strong>{entry.title}</strong><small>{project.project.name}</small></div>
          {agent && filters.some(row=>row.id===agent.id)
            ? <button className="qd-product-agent-tag" type="button" aria-pressed={activeFilter===agent.id}
                onClick={()=>setQueueFilter(value=>value===agent.id?undefined:agent.id)}>{identity}</button>
            : <span className="qd-product-agent-tag">{identity}</span>}
          <button type="button" className="qd-product-run-progress" aria-expanded={sourceDetails === id} aria-label={`查看进度依据：${entry.title}`} onClick={() => setSourceDetails(value => value === id ? undefined : id)}><ProgressIndicator progress={progress} agentName={agent?.name ?? (entry.id.startsWith('me:') ? '我' : '执行者')} color={agent?.color ?? 'var(--qd-blue)'} compact/></button>
        </div>{sourceDetails === id && <div className="qd-product-run-evidence"><span>{progress?.mode === 'percent' ? '执行者报告的进度' : progress?.mode === 'steps' ? '执行者报告的步骤' : '已开始，暂无可核对的完成量'}{progress?.amount ? ` · ${progress.amount}` : ''}</span>{entry.taskId && <button type="button" className="qd-link" onClick={() => showTask ? showTask(project.project.id,entry.taskId!,entry.itemId) : void inProject(project.project.id,() => openWorkspace(entry.taskId!,{view:'tasks',itemId:entry.itemId ?? null,selected:entry.itemId ?? null}))}>查看任务</button>}{entry.sessionId && <button type="button" className="qd-link" onClick={() => void inProject(project.project.id,()=>openSourceSession(entry.sessionId!))}>打开执行记录</button>}{!entry.agentId && entry.taskId && snap.project.id === project.project.id && <TaskOutputButton taskId={entry.taskId} itemId={entry.itemId}/>}</div>}</li>;
      })}</ul>
    </section>}
    {!!queued.length && <section aria-labelledby="qd-queue-heading">
      <h2 id="qd-queue-heading"><Icon name="clock" size={22}/>等待执行 <small>{queued.length}</small></h2>
      <ul className="qd-product-monitor-list">{queued.map(({project,entry,id},index) => <li key={id} className="qd-product-run-line"><div><strong>{entry.title}</strong><small>{project.agents.find(agent => agent.id === entry.agentId)?.name || project.project.name}</small></div>{index > 0 && queued[index-1].project.project.id === project.project.id && <button type="button" className="qd-link" aria-label={`将「${entry.title}」在列表上移`} onClick={() => void inProject(project.project.id,async () => { try { await api.manageNow({type:'move',id:entry.id,beforeId:queued[index-1].entry.id,view:'all'}); } catch { toast('暂时无法调整显示顺序','error'); } })}>上移</button>}</li>)}</ul>
    </section>}
    </aside>}</div>
    {reviewTarget&&targetProject&&targetProject.project.id===snap.project.id&&(reviewTarget.row.kind==='review'?
      <MonitorReviewDialog key={markKey(reviewTarget)} target={reviewTarget} s={snap} close={exitReview}
        sourceError={sourceError} openSource={()=>openOriginalTask(reviewTarget.row.taskId,reviewTarget.row.itemId)}
        openRelated={(projectId,taskId)=>{if(projectId===reviewTarget.row.projectId)openOriginalTask(taskId);}}/>:
      <MonitorReasonDialog key={reviewTarget.row.id} row={reviewTarget.row} s={snap} close={exitReview}
        sourceError={sourceError} openSession={id=>{exitReview();openSourceSession(id);}} openTask={openOriginalTask}/>)}
  </main>;
}
