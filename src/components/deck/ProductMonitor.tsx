import type { BackAction } from '../ui/BackButton';
import { DirectoryHeader } from '../../../ui/workbench/DirectoryTitle';
import { flushSync } from 'react-dom';
import { canOpenMonitorTask } from '../../../ui/workbench/monitorSourceTask';
import { MonitorReviewDialog, MonitorReasonDialog } from '../../../ui/workbench/MonitorReviewDialog';
import { markKey, targetFor, type ReviewTarget } from '../../../ui/workbench/monitorAnnotations';
import type { Agent, Snapshot } from '../../data/types';
import { BlockedTaskMaterials } from './BlockedTaskMaterials';
import { useEffect, useMemo, useRef, useState } from 'react';
import { monitorActivity } from '../../data/monitorActivity';
import { executionProgress } from '../../data/executionProgress';
import { updateProductReminder, type ProductAttention } from '../../data/productAttention';
import { useConfiguredAgents } from '../../integration/configuredAgents';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { ProgressIndicator } from '../journal/RunProgress';
import { TaskOutputButton } from '../outputs/OutputDialog';
import { AgentLogo } from '../ui/AgentLogo';
import { Icon, type IconName } from '../ui/Icon';
import { ActivityReply } from './ActivityReply';
import { useProductAttention } from './ProductExecution';

const attentionIcons: Record<string,IconName> = {partial:'play',permission:'lock',question:'message',review:'check-circle',decision:'bulb',blocked:'alert',overdue:'calendar',stalled:'clock'};

export function ProductMonitor({ selectedAttentionId, onOpenTask, onOpenSourceTask, back }: { back?:BackAction; onOpenSourceTask?:(projectId:string,taskId:string,itemId?:string)=>void; selectedAttentionId?: string; onOpenTask?:(projectId:string,taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void }) {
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
