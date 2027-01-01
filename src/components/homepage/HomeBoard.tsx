import { briefHandoff, responsePreview } from '../../data/projections/projectBriefs';
import { HomeCardButton } from './HomeCardButton';
import { boardDeletion } from '../../data/homeDeletion';
import { firstBy } from '../../data/recordLookup';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import { motion } from 'motion/react';
import { useHomeCompletion } from './HomeCompletion';
import { HomeTaskCheck, useCompletionOrder } from './HomeTaskCheck';
import { BoardSearchActive, boardRecords, stepHits } from './HomeTaskRecord';
import { findTaskOrigin } from '../../../ui/workbench/homeTaskMotion';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import type { NoteSourceRef } from '../../data/noteTaskSource';
import type { Snapshot } from '../../data/types';
import type { NoteTaskSource } from '../knowledge/NoteTaskDialog';
import { deferredDialog } from '../layout/PageRenderBoundary';
import { Icon } from '../ui/Icon';
import type { BoardNavigation } from './HomeBoardDetail';
import { statusTone } from './statusTone';
import { boardSearchIndex, boardLanes, boardCardStatus, cardTakeaway, reviewAction, type BoardCard } from '../../data/projections/homeBoardData';
import { HomeWorkList } from './HomeWorkList';
import './home-board.css';

export interface HomeTaskFocus { projectId:string; taskId:string; itemId?:string; resultId?:string; nonce:number }
const HomeBoardDetail = deferredDialog('任务详情', () => import('./HomeBoardDetail').then(m => m.HomeBoardDetail),
  props => props.card.taskId && props.recordModal ? 'fixed' : undefined);
const NoteTaskDialog = deferredDialog('笔记任务', () => import('../knowledge/NoteTaskDialog').then(m => m.NoteTaskDialog));

export interface BoardProps extends BoardNavigation {
  digest?:'done'|'open'|'respond';
  calendarEntries?:import('../../data/agendaSchedule').AgendaEntry[];
  taskFocus?: HomeTaskFocus;
  focusAgenda?: { key:string; nonce:number }; onAgendaFocused?: () => void;
  projects: Snapshot[]; notes: KnowledgeNote[]; legacyNoteSources: ReadonlyMap<string,NoteSourceRef>;
  onCreateProject?: () => void;
  onCreateTask: (projectId?: string) => void; expanded?: boolean; today?: string;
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
      const label=boardCardStatus(card);
      const update = cardTakeaway(card);
      const detail = handoff.needsMe ? responsePreview(card) : update?.text;
      const next = handoff.needsMe ? reviewAction(card) ?? '查看详情' :
        card.state==='blocked'?'查看原因':update?'看结果':'看进展';
      return <motion.div key={card.key} className="qh-brief" {...rowMotion(row)}>
        {action && <HomeTaskCheck action={action} done={done} title={card.title} kind="任务"/>}
        <HomeCardButton deletion={boardDeletion(card)} className="qh-brief-open" type="button" data-home-card={card.key} aria-label={'查看任务 '+card.title} aria-description={[label,card.ownerName,detail].filter(Boolean).join('，')} aria-haspopup="dialog" onClick={()=>openCard(card)}>
          <span><small>{card.project||'个人待办'}</small><em data-tone={statusTone(label)} data-response={handoff.needsMe||undefined}>{label}</em></span>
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

export function HomeBoard({projects,notes,cards,digest,mode,project,setProject,onCreateProject,focusAgenda,taskFocus,onAgendaFocused,...actions}: BoardProps & {cards:BoardCard[]; mode:'board'|'list'; project:string; setProject:(id:string)=>void}) {
  const [owner,setOwner]=useState(''), [query,setQuery]=useState('');
  const [respond,onlyResponses]=useState(false);
  const [selection,setSelection]=useState(''), [send,setSend]=useState<NoteTaskSource>();
  const [focusKey,setFocusKey] = useState('');
  const applied = useRef<typeof focusAgenda>(undefined);
  useEffect(() => {
    if (!focusAgenda || applied.current === focusAgenda) return;
    const card = cards.find(candidate => candidate.schedule?.some(entry => entry.key === focusAgenda.key));
    if (!card) return;
    applied.current = focusAgenda;
    setProject(''); setOwner(''); setQuery(''); onlyResponses(false);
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
  const searching = words.length > 0;
  const stepSearch=searching?{words,open:actions.onOpenBoardTask}:undefined;
  const filterProject = !digest && projectFilter;
  const scoped = useMemo(() => filterProject
    ? cards.filter(card => (card.projectId ?? 'personal') === filterProject) : cards, [cards, filterProject]);
  const index = useMemo(() => searching ? scoped.map(boardSearchIndex) : undefined, [scoped, searching]);
  const matching = index ? scoped.filter((_,i) => words.every(word => index[i].includes(word))) : scoped;
  const findProject = firstBy(projects, p => p.project.id, false);
  const agents=new Map<string,{label:string;count:number}>();
  if(!digest)for(const card of matching)for(const id of card.agentIds??[]){
    const label=card.projectId && findProject(card.projectId)?.agents.find(a=>a.id===id)?.name || id;
    const key='agent:'+id;
    agents.set(key,{label,count:(agents.get(key)?.count||0)+1});
  }
  const owned=owner&&!digest?matching.filter(card=>card.owners.some(value=>value===owner)
    || card.agentIds?.some(id=>'agent:'+id===owner)):matching;
  const requests=digest?[]:owned.filter(card=>briefHandoff(card).needsMe);
  const visible=respond&&!digest?requests:owned;
  const lanes = digest || mode === 'list' ? [] : boardLanes.map(([state,label]) => ({
    state, label, rows:visible.filter(card => card.state === state),
  }));
  const emptyBoard = (mode === 'board') && cards.length === 0;
  const hasFilters=!!(owner||respond||projectFilter||words.length);
  const noMatches = !emptyBoard && !visible.length && hasFilters;
  const selected = selection && cards.find(card=>card.key===selection);
  const origin=useRef<HTMLElement>(undefined);
  const openCard=useCallback((card:BoardCard)=>{
    origin.current=findTaskOrigin(card.key);
    setFocusKey('');
    const itemId=briefHandoff(card).needsMe?card.attention?.itemId:undefined;
    setFocusedScope(itemId&&card.projectId&&card.taskId?{projectId:card.projectId,taskId:card.taskId,itemId,nonce:Date.now()}:undefined);
    setSelection(card.key);
  },[]);
  const reset=()=>{setProject('');setOwner('');setQuery('');onlyResponses(false);};
  const records = useMemo(() => digest || mode === 'list' ? undefined : boardRecords(scoped, openCard),
    [scoped, digest, mode, openCard]);
  return <div className="qhb-board" data-empty-board={emptyBoard || undefined}>
    {!digest&&<div className="qhb-filters">
      <label className="qhb-search"><Icon name="search" size={15}/><input type="search" aria-label={mode==='list'?'搜索任务列表':'搜索看板'} placeholder="搜索任务、原想法、成果…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="看板项目" value={projectFilter} onChange={e=>setProject(e.target.value)}>
        <option value="">全部项目</option><option value="personal">个人待办</option>{projects.filter(s=>!s.project.deletedAt).map(s=><option key={s.project.id} value={s.project.id}>{s.project.name}</option>)}</select>
      <select aria-label="看板负责人" value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">全部负责人</option><option value="me">我负责</option><option value="agent">AI 负责</option><option value="unassigned">待分派</option>
        {!!agents.size&&<optgroup label="按 Agent 筛选">{Array.from(agents,([key,{label,count}])=>
          <option key={key} value={key}>{label} · {count} 项</option>)}</optgroup>}
        {owner.startsWith('agent:')&&!agents.has(owner)&&<option value={owner}>所选 Agent · 0 项</option>}
      </select>
      {(respond||requests.length>0)&&<button className="qhb-respond" type="button" aria-pressed={respond}
        onClick={()=>onlyResponses(!respond)}>等我回应 <small>{requests.length}</small></button>}
    </div>}
    {digest?<ProjectBriefs cards={cards} digest={digest} openCard={openCard}/>:noMatches ? <div className="qhb-empty"><span>没有找到符合条件的任务</span><button type="button" onClick={reset}>清除筛选</button></div> :
    mode==='list' ? <HomeWorkList cards={visible} projects={projects} openCard={openCard} openProject={actions.onOpenProject} createProject={onCreateProject} stepSearch={stepSearch}/> :
    <BoardSearchActive value={searching}>
      <p className="qhb-scroll-hint">横向滚动查看完整看板</p>
      <div className="qhb-lanes" tabIndex={0} role="region" aria-label="任务看板列">
        {lanes.map(({state,label,rows})=><section className={'qhb-lane '+state} key={state} aria-label={label}>
          <h3><span className={'qhb-dot '+state}/>{label}<small aria-label={rows.length+' 项'}>{rows.length}</small></h3>
          {rows.map(card=><Fragment key={card.key}>{records?.get(card)}{stepSearch&&stepHits(card,stepSearch)}</Fragment>)}
          {!rows.length && !emptyBoard && <p className="qhb-lane-empty">暂无任务</p>}
        </section>)}
      </div>
    </BoardSearchActive>}
    {emptyBoard && <div className="qhb-first-task">
      <Icon name="check-square" size={26}/>
      <h3>还没有任务</h3>
    </div>}
    {taskFocus && !cards.some(card=>card.projectId===taskFocus.projectId && card.taskId===taskFocus.taskId) && <p role="status">这项任务已移出首页任务管理。</p>}
    {selected && <HomeBoardDetail recordModal origin={origin.current?.dataset.homeCard===selected.key ? origin.current : undefined} focusScope={focusedScope?.taskId===selected.taskId && focusedScope?.projectId===selected.projectId ? focusedScope : undefined} key={JSON.stringify([selected.key,focusedScope?.nonce])} focusKey={focusKey} card={selected} notes={notes} projects={projects} {...actions} onClose={()=>setSelection('')} onSend={s=>{setSelection('');setSend(s);}}/>}
    {send && <NoteTaskDialog notes={notes} source={send} onOpenTask={({projectId,taskId})=>actions.onOpenBoardTask(projectId,taskId)} onClose={()=>setSend(undefined)}/>}
  </div>;
}
