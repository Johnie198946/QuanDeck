import { briefHandoff, responsePreview } from '../../data/projections/projectBriefs';
import { HomeCardButton } from './HomeCardButton';
import { boardDeletion } from '../../data/homeDeletion';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import { motion } from 'motion/react';
import { useHomeCompletion } from './HomeCompletion';
import { HomeTaskCheck, useCompletionOrder } from './HomeTaskCheck';
import { HomeTaskRecord } from './HomeTaskRecord';
import {HomeCardQuestions} from './HomeCardQuestions';
import { selectTaskResultReview } from '../../../ui/workbench/ResultReviewEntry';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { findTaskOrigin } from '../../../ui/workbench/homeTaskMotion';
import { BoardDateChip } from '../../../ui/workbench/BoardDateChip';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { NoteSourceRef } from '../../data/noteTaskSource';
import type { Snapshot } from '../../data/types';
import { NoteTaskDialog, type NoteTaskSource } from '../knowledge/NoteTaskDialog';
import { Icon } from '../ui/Icon';
import { HomeBoardDetail, type BoardNavigation } from './HomeBoardDetail';
import { boardSearchIndex, boardLanes, boardCardStatus, cardTakeaway, cardSource, type BoardCard } from '../../data/projections/homeBoardData';
import { HomeWorkList } from './HomeWorkList';
import './home-board.css';

export interface HomeTaskFocus { projectId:string; taskId:string; itemId?:string; resultId?:string; nonce:number }
export interface BoardProps extends BoardNavigation {
  digest?:'done'|'open'|'respond';
  scopeProjectId?: string;
  taskFocus?: HomeTaskFocus;
  focusAgenda?: { key:string; nonce:number }; onAgendaFocused?: () => void;
  projects: Snapshot[]; notes: KnowledgeNote[]; legacyNoteSources: ReadonlyMap<string,NoteSourceRef>;
  onCreateProject?: () => void;
  onCreateTask: (projectId?: string) => void; expanded?: boolean; today?: string;
}
function dueDate(due: string) {
  if (due.length === 10) return due.slice(5).replace('-','/');
  return new Date(due).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'});
}
function BoardTile({card, open, projects, showProject}: {projects:Snapshot[];card: BoardCard; open: () => void; showProject: boolean}) {
  const update = cardTakeaway(card);
  const source = cardSource(card);
  const desktop = document.documentElement.dataset.workbench === 'desktop';
  const label = '查看任务 '+card.title;
  return <article data-home-card={desktop ? card.key : undefined} className="qhb-tile">
    <HomeCardButton type="button" deletion={boardDeletion(card)} className="qr-tile-open" aria-label={label} aria-description={[boardCardStatus(card),card.ownerName,card.priority].filter(Boolean).join('，')} aria-haspopup={desktop ? "dialog" : undefined} onClick={open}/>

    <span className="qhb-context"><span className="qht-source" data-kind={source.kind}>{source.label}</span>{showProject && card.projectId && <span className="qhb-project-name" title={card.project}>{card.project}</span>}<TaskPriorityPill priority={card.priority}/></span>
    <strong>{card.title}</strong>
    <HomeCardQuestions card={card} projects={projects}/>
    {update && <span className="qhb-update" title={update.text}><span>{update.label}</span>{update.text}</span>}
    <span className="qhb-tile-meta"><span>{card.agentIds?.length?card.agentIds.slice(0,3).map(id=><TaskOwnerMark key={id} id={id} size={15} snapshot={projects.find(p=>p.project.id===card.projectId)}/>):<TaskOwnerMark size={14} agent={card.owners.includes('agent')}/>}{card.ownerName}</span>
      {card.reason && <small className="qhb-reason" title={card.attention?.detail}>{card.parallelLabel ?? card.queryLabel ?? (card.state === 'review' ? card.reason==='回复待确认'?card.reason:'待你验收' : card.attention?.kind === 'blocked' && card.attentionOwner === 'agent' ? '执行端 · ' + card.reason : card.reason)}</small>}
      {card.due && (desktop ? <BoardDateChip card={card}/> : <small><Icon name="calendar" size={11}/>{dueDate(card.due)}</small>)}</span>
  </article>;
}

function ProjectBriefs({cards, digest, openCard}: {
  cards: BoardCard[]; digest: 'open' | 'done' | 'respond'; openCard: (card: BoardCard) => void;
}) {
  const completion = useHomeCompletion();
  const rows = cards.map(card => ({card, key:card.key, handoff:briefHandoff(card), done:card.state === 'done',
    action:digest==='respond'?undefined:completion.project(card)}));
  if(digest==='open')rows.sort((a,b)=>Number(b.handoff.needsMe)-Number(a.handoff.needsMe));
  const {visible, rowMotion} = useCompletionOrder(rows, digest, row => digest==='respond'?row.handoff.needsMe:row.done === (digest === 'done'));
  return <motion.div layoutScroll className="qh-briefs">
    {visible.map(row => {
      const {card, action, done, handoff} = row;
      const update = cardTakeaway(card);
      const detail = handoff.needsMe ? responsePreview(card) : update?.text;
      const next = handoff.needsMe ? card.attention?.kind==='permission'?'查看请求':card.attention?.kind==='question'?'查看问题':
        handoff.label==='回复待确认'?'查看回复':card.state==='review'?'查看成果':'查看详情' : update?'看结果':'看进展';
      return <motion.div key={card.key} className="qh-brief" {...rowMotion(row)}>
        {action && <HomeTaskCheck action={action} done={done} title={card.title} kind="任务"/>}
        <HomeCardButton deletion={boardDeletion(card)} className="qh-brief-open" type="button" data-home-card={card.key} aria-label={'查看任务 '+card.title} aria-description={[handoff.label,card.ownerName,detail].filter(Boolean).join('，')} aria-haspopup="dialog" onClick={()=>openCard(card)}>
          <span><small>{card.project||'个人待办'}</small><em data-response={handoff.needsMe||undefined}>{handoff.needsMe && (digest==='respond'||card.attention?.kind!=='review')?handoff.label:boardCardStatus(card)}</em></span>
          <strong><span className={action ? 'qh-check-title' : undefined}>{card.title}</span></strong>
          {detail&&<p>{detail}</p>}
          <span>{card.agentIds?.length?<TaskOwnerMark id={card.agentIds[0]} size={17}/>:<Icon name="user" size={15}/>}
            <small>{card.ownerName||'待分派'}</small><b>{next}</b></span>
        </HomeCardButton>
      </motion.div>;
    })}
    {!visible.length && !!cards.length && <p className="qhb-lane-empty">{digest==='respond'?'目前没有需要你回应的任务':digest==='done'?'还没有已完成的任务':'没有待处理的任务'}</p>}
  </motion.div>;
}

export function HomeBoard({projects,notes,cards,digest,mode,project,setProject,scopeProjectId,expanded,onCreateProject,onCreateTask,focusAgenda,taskFocus,onAgendaFocused,...actions}: BoardProps & {cards:BoardCard[]; mode:'board'|'list'; project:string; setProject:(id:string)=>void}) {
  const index=useMemo(()=>cards.map(card=>({card,search:boardSearchIndex(card)})),[cards]);
  const [owner,setOwner]=useState(''), [query,setQuery]=useState('');
  const [respond,onlyResponses]=useState(false);
  const [more,setMore]=useState<string[]>([]);
  const [selection,setSelection]=useState(''), [send,setSend]=useState<NoteTaskSource>();
  const [focusKey,setFocusKey] = useState('');
  const applied = useRef<typeof focusAgenda>(undefined);
  useEffect(() => {
    if (!focusAgenda || applied.current === focusAgenda) return;
    const card = cards.find(candidate => candidate.schedule?.some(entry => entry.key === focusAgenda.key));
    if (!card) return;
    applied.current = focusAgenda;
    setProject(''); setOwner(''); setQuery(''); onlyResponses(false);
    setMore(previous => previous.includes(card.state) ? previous : [...previous,card.state]);
    setFocusKey(focusAgenda.key); setSelection(card.key);
    onAgendaFocused?.();
  }, [cards,focusAgenda,onAgendaFocused]);
  const [focusedScope,setFocusedScope]=useState<HomeTaskFocus>();
  const lastFocusedTask=useRef<HomeTaskFocus>(undefined);
  useEffect(()=>{
    if (!taskFocus || lastFocusedTask.current === taskFocus) return;
    const match=cards.find(card=>card.projectId===taskFocus.projectId && card.taskId===taskFocus.taskId);
    if (!match) return;
    lastFocusedTask.current=taskFocus;
    setFocusKey('');
    setSelection(match.key);
    setFocusedScope(taskFocus);
  },[taskFocus,cards]);
  const projectFilter=project==='personal' || projects.some(s=>s.project.id===project) ? project : '';
  const words=(digest?'':query).toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matching=digest?cards:index.filter(({card,search})=>
    (scopeProjectId || !projectFilter || (card.projectId??'personal')===projectFilter)
    && words.every(word=>search.includes(word))).map(row=>row.card);
  const agents=new Map<string,{label:string;count:number}>();
  if(!digest)for(const card of matching)for(const id of card.agentIds??[]){
    const label=projects.find(p=>p.project.id===card.projectId)?.agents.find(a=>a.id===id)?.name||id;
    const key='agent:'+id;
    agents.set(key,{label,count:(agents.get(key)?.count||0)+1});
  }
  const owned=owner&&!digest?matching.filter(card=>card.owners.some(value=>value===owner)
    || card.agentIds?.some(id=>'agent:'+id===owner)):matching;
  const requests=digest?[]:owned.filter(card=>briefHandoff(card).needsMe);
  const visible=respond&&!digest?requests:owned;
  const desktop = document.documentElement.dataset.workbench === 'desktop';
  const [status, setStatus] = useState<BoardCard['state'] | 'all'>('all');
  const projectBoard = desktop && !!scopeProjectId && mode === 'board';
  const lanes = boardLanes(visible).map(([state,label])=>({state,label,rows:visible.filter(card=>card.state===state)}));
  const displayedLanes = projectBoard ? lanes.filter(lane=>lane.rows.length) : lanes;
  const records = status === 'all' ? visible : visible.filter(card => card.state === status);
  const emptyBoard = desktop && mode === 'board' && cards.length === 0;
  const hasFilters=!!(owner||respond||!scopeProjectId&&(projectFilter||words.length));
  const noMatches = !emptyBoard && !visible.length && hasFilters;
  const selected = cards.find(card=>card.key===selection);
  const origin=useRef<HTMLElement>(undefined);
  const openCard=(card:BoardCard)=>{
    const project=projects.find(snapshot=>snapshot.project.id===card.projectId && !snapshot.project.deletedAt);
    if(!desktop && project && card.taskId && (card.state==='review' || card.state==='done') && selectTaskResultReview(project,card.taskId)) {
      actions.onOpenBoardTask(project.project.id,card.taskId);
      return;
    }
    origin.current=desktop ? findTaskOrigin(card.key) : undefined;
    setFocusKey('');
    const itemId=briefHandoff(card).needsMe?card.attention?.itemId:undefined;
    setFocusedScope(itemId&&card.projectId&&card.taskId?{projectId:card.projectId,taskId:card.taskId,itemId,nonce:Date.now()}:undefined);
    setSelection(card.key);
  };
  const reset=()=>{setProject('');setOwner('');setQuery('');setMore([]);setStatus('all');onlyResponses(false);};
  const mixedRequests=requests.length>0 && owned.some(card=>card.state!=='done'&&!briefHandoff(card).needsMe);
  const showFilters=scopeProjectId ? agents.size>1||mixedRequests||hasFilters : !desktop||expanded||hasFilters;
  return <div className="qhb-board" data-empty-board={emptyBoard || undefined}>
    {!digest&&showFilters&&<div className="qhb-filters">
      {!scopeProjectId&&<><label className="qhb-search"><Icon name="search" size={15}/><input type="search" aria-label={mode==='list'?'搜索任务列表':'搜索看板'} placeholder="搜索任务、原想法、成果…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="看板项目" value={projectFilter} onChange={e=>setProject(e.target.value)}>
        <option value="">全部项目</option><option value="personal">个人待办</option>{projects.filter(s=>!s.project.deletedAt).map(s=><option key={s.project.id} value={s.project.id}>{s.project.name}</option>)}</select></>}
      <select aria-label="看板负责人" value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">全部负责人</option><option value="me">我负责</option><option value="agent">AI 负责</option><option value="unassigned">待分派</option>
        {!!agents.size&&<optgroup label="按 Agent 筛选">{Array.from(agents,([key,{label,count}])=>
          <option key={key} value={key}>{label} · {count} 项</option>)}</optgroup>}
        {owner.startsWith('agent:')&&!agents.has(owner)&&<option value={owner}>所选 Agent · 0 项</option>}
      </select>
      {(respond||requests.length>0)&&<button className="qhb-respond" type="button" aria-pressed={respond}
        onClick={()=>onlyResponses(!respond)}>等我回应 <small>{requests.length}</small></button>}
      {!desktop && <button type="button" className="qhb-new" onClick={()=>onCreateTask(projectFilter && projectFilter!=='personal' ? projectFilter : undefined)}><Icon name="plus" size={14}/>新建任务</button>}
    </div>}
    {digest?<ProjectBriefs cards={cards} digest={digest} openCard={openCard}/>:noMatches ? <div className="qhb-empty"><span>没有找到符合条件的任务</span><button type="button" onClick={reset}>清除筛选</button></div> :
    mode==='list' ? <HomeWorkList scoped={!!scopeProjectId} cards={visible} projects={projects} showEmpty={!hasFilters} openCard={openCard} openProject={actions.onOpenProject} openStep={actions.onOpenBoardTask} createProject={onCreateProject}/> :
    desktop && !expanded && !projectBoard ? <>
      <nav className="qh-task-status-filters" aria-label="筛选任务状态">
        <button type="button" aria-pressed={status==='all'} onClick={()=>setStatus('all')}>全部 <small>{visible.length}</small></button>
        {lanes.map(({state,label,rows})=><button type="button" key={state} aria-pressed={status===state}
          onClick={()=>setStatus(state)}><i className={'qhb-dot '+state}/>{label} <small>{rows.length}</small></button>)}
      </nav>
      {records.map(card=><HomeTaskRecord key={card.key} card={card} open={openCard}/>)}
      {!records.length && !emptyBoard && <p className="qhb-lane-empty">暂无任务</p>}
    </> : <>{!projectBoard && <p className="qhb-scroll-hint">横向滚动查看完整看板</p>}
    <div className="qhb-lanes" tabIndex={projectBoard ? undefined : 0} role="region" aria-label="任务看板列">{displayedLanes.map(({state,label,rows})=>{
      const initialCount = projectBoard ? 6 : 3;
      const showAll = !!expanded || more.includes(state);
      const limit = showAll ? rows.length : initialCount;
      return <section className={'qhb-lane '+state} key={state} aria-label={label}>
        <h3><span className={'qhb-dot '+state}/>{label}<small aria-label={rows.length+' 项'}>{rows.length}</small></h3>
        {rows.slice(0,limit).map(card=>desktop && !projectBoard
          ? <HomeTaskRecord key={card.key} card={card} inLane showContext={!!words.length} open={openCard}/>
          : <BoardTile key={card.key} card={card} projects={projects} showProject={!scopeProjectId} open={()=>openCard(card)}/>)}
        {!rows.length && !emptyBoard && <p className="qhb-lane-empty">暂无任务</p>}
        {!expanded && rows.length > initialCount && <button type="button" className="qhb-more" aria-expanded={showAll}
          aria-label={showAll ? '收起' + label + '任务' : '另有 ' + (rows.length - initialCount) + ' 项' + label + '任务'}
          onClick={() => setMore(previous => showAll ? previous.filter(s => s !== state) : [...previous, state])}>
          {showAll ? '收起' : '另有 ' + (rows.length - initialCount) + ' 项'}<Icon name="chevron-down" size={13}/>
        </button>}
      </section>;
    })}</div></>}
    {emptyBoard && <div className="qhb-first-task">
      <Icon name="check-square" size={26}/>
      <h3>还没有任务</h3>
      {!desktop && <button type="button" className="qr-primary-action" onClick={() => onCreateTask()}><Icon name="plus" size={16}/>新建任务</button>}
    </div>}
    {taskFocus && !cards.some(card=>card.projectId===taskFocus.projectId && card.taskId===taskFocus.taskId) && <p role="status">这项任务已移出首页任务管理。</p>}
    {selected && <HomeBoardDetail recordModal={desktop} origin={origin.current?.dataset.homeCard===selected.key ? origin.current : undefined} focusScope={focusedScope?.taskId===selected.taskId && focusedScope?.projectId===selected.projectId ? focusedScope : undefined} key={JSON.stringify([selected.key,focusedScope?.nonce])} focusKey={focusKey} card={selected} notes={notes} projects={projects} {...actions} onClose={()=>setSelection('')} onSend={s=>{setSelection('');setSend(s);}}/>}
    {send && <NoteTaskDialog source={send} onOpenTask={({projectId,taskId})=>actions.onOpenBoardTask(projectId,taskId)} onClose={()=>setSend(undefined)}/>}
  </div>;
}
