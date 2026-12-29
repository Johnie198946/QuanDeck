import {TaskParallelEntry} from '../../src/components/projects/TaskParallelEntry';
import { desktopHost } from '../../src/integration/desktop';
import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { taskResultEntries } from '../../src/data/resultPresentation';
import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { LoadingState } from '../../src/components/ui/LoadingState';
import type { Snapshot } from '../../src/data/types';
import { ProjectCompletionMeter } from './ProjectCompletionMeter';
import { AnalysisTaskPanels } from './AnalysisTaskPanels';
import { branchLabel, type ProjectBranch } from '../../src/data/projections/projectBranches';
import { BranchRelated } from './BranchRelated';
import { ResultReviewEntry } from './ResultReviewEntry';
import { analysisAdmission, type AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';
import './project-analysis-tasks.css';

type Props = {
  snapshot:Snapshot; branches:ProjectBranch[]; runs?:Readonly<Record<string,AnalysisTaskRun>>;
  selectedKey?:string;onSelect:(key:string|undefined)=>void;
  onOpenWorkflow?: (boardId:string)=>void;
  onRetry?:(taskId:string,itemId?:string)=>void|Promise<void>;
};
function statusIcon(branch:ProjectBranch):IconName {
  return branch.tone==='done'?'check-circle':branch.tone==='warning'||branch.tone==='interrupted'?'alert':branch.started?'play':'check-square';
}
function Meter({percent,label='执行进度',note}:{percent?:number;label?:string;note?:string}) {
  return <div className="qat-meter"><div><span>{label}</span><strong>{percent===undefined?'尚未回报':percent+'%'}</strong></div>
    <progress aria-label={label} max={100} value={percent} aria-valuetext={percent===undefined?'尚未回报':percent+'%'}/>{note && <small>{note}</small>}
  </div>;
}
function ProjectMeter({branches}:{branches:ProjectBranch[]}) {
  const mainTasks=branches.filter(branch=>!branch.itemId);
  const completed=mainTasks.filter(branch=>branch.tone==='done').length;
  return <ProjectCompletionMeter completed={completed} total={mainTasks.length}/>;
}
const safeUrl=(url:string)=>/^https?:\/\//i.test(url)?url:'';
function ResponseText({text}:{text:string}) {
  return <div className="qat-answer"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={safeUrl}
    components={{a:({children,href})=>href?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>,
      img:({alt})=><span>{alt}</span>}}>{text}</ReactMarkdown></div>;
}
function TaskMenu({label,busy,onRun}:{label:string;busy:boolean;onRun:()=>void}) {
  const [open,setOpen]=useState(false),id=useId();
  const host=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),item=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    if(!open)return;
    item.current?.focus({preventScroll:true});
    const outside=(event:Event)=>{if(event.target instanceof Node && !host.current?.contains(event.target))setOpen(false);};
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    return ()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);};
  },[open]);
  function close() {setOpen(false);trigger.current?.focus({preventScroll:true});}
  return <div className="qat-actions" ref={host} onKeyDown={event=>{
    if(open && event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
  }}>
    <button type="button" ref={trigger} className="qat-actions-trigger" aria-label="任务操作" title="任务操作" disabled={busy}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(v=>!v)} onKeyDown={event=>{
        if(event.key==='ArrowDown' || event.key==='ArrowUp'){event.preventDefault();setOpen(true);}
      }}>
      <svg aria-hidden="true" width="17" height="16" viewBox="0 0 17 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8.5" cy="8" r="1.3"/><circle cx="13.5" cy="8" r="1.3"/></svg>
    </button>
    {open && <div role="menu" aria-label="任务操作" id={id} className="qat-action-menu">
      <button type="button" role="menuitem" ref={item} onClick={()=>{close();onRun();}}
        onKeyDown={event=>{if(['ArrowUp','ArrowDown','Home','End'].includes(event.key))event.preventDefault();}}>
        <Icon name="refresh" size={14}/>{label}</button>
    </div>}
  </div>;
}
function TaskDetail({snapshot,branch,branches,runs,retry,dismiss,titleId,heading,onSelect,onOpenWorkflow}:{
  snapshot:Snapshot;branch:ProjectBranch;branches:ProjectBranch[];runs?:Props['runs'];retry?:Props['onRetry'];dismiss:()=>void;titleId:string;
  onOpenWorkflow?: Props["onOpenWorkflow"];
  heading:RefObject<HTMLHeadingElement|null>;onSelect:(key:string)=>void;
}) {
  const {task,item,row,status,percent}=branch,icon=statusIcon(branch);
  const run=item?undefined:runs?.[task.id];
  const results=taskResultEntries(snapshot,task.id,item?.id??null).filter(result=>result.record.itemId===item?.id);
  const submitted=results[0];
  const answer=submitted?.record.text || run?.result;
  const {mayStart,retrySession}=analysisAdmission(snapshot,task,row,item?.id);
  const {library}=useKnowledgeLibrary();
  const intake=!item && task.noteIntakeRequested ? noteTaskIntake(library,snapshot.project.id,task.id) : undefined;
  const preparing=!item && !!task.noteIntakeRequested && intake?.status!=='ready';
  const neverStarted=!run && mayStart && !preparing;
  const canRetry=!!retrySession || (run?.phase==='blocked' && mayStart);
  const checkingReceipt=!!run?.awaitingReceipt && !retrySession;
  const [retrying,setRetrying]=useState(false),[error,setError]=useState('');
  const busy=useRef(false);
  async function retryOne() {
    if(!retry || busy.current)return;
    busy.current=true;setRetrying(true);setError('');
    const currentHeading=heading.current;
    try{await retry(task.id,item?.id);}
    catch(cause){setError(cause instanceof Error ? cause.message : '未能重新执行任务。');}
    finally{
      busy.current=false;setRetrying(false);
      requestAnimationFrame(()=>{if(document.activeElement===document.body && currentHeading?.isConnected)currentHeading.focus({preventScroll:true});});
    }
  }
  if(preparing)return <article className="qat-detail qat-preparing" data-branch-key={branch.key} aria-label="任务分析">
    <nav className="qat-detail-nav" aria-label="任务详情导航"><button type="button" className="qat-back" data-qd-press="off" aria-label="返回项目任务" onClick={dismiss}><Icon name="chevron-left" size={17}/></button></nav>
    <div className="qat-preparing-body">
      <h2 ref={heading} tabIndex={-1}>{intake?.status==='failed'?'分析暂未完成':<LoadingState>正在分析笔记任务</LoadingState>}</h2>
      {intake?.status==='failed'&&<>
        <p role="alert">{intake.error}</p>
        <button type="button" className="qd-btn primary" disabled={!desktopHost()?.retryNoteTaskAnalysis || retrying}
          onClick={async()=>{setRetrying(true);setError('');try{await desktopHost()?.retryNoteTaskAnalysis?.(snapshot.project.id,task.id);}catch(cause){setError(String(cause));}finally{setRetrying(false);}}}>重试分析</button>
        {error&&<p role="alert">{error}</p>}
      </>}
    </div>
  </article>;
  const result=(answer || submitted) && <section className="qat-detail-block"><h3>{!submitted && run?.activity==='已生成文本草稿'?'文本草稿':'成果'}</h3>
    {submitted?.record.title && submitted.record.title!==branch.title && submitted.record.title!==answer && <h4>{submitted.record.title}</h4>}
    {answer && <ResponseText text={answer}/>}
    {results.length>0 && <div className="qat-delivery-links">{results.map((entry,index)=>
      <ResultReviewEntry key={entry.record.id} snapshot={snapshot} taskId={task.id} itemId={item?.id} result={entry}>
        <Icon name="expand" size={14}/>{index===0?'查看完整成果':'查看成果：'+(entry.record.title||String(index+1))}
      </ResultReviewEntry>)}</div>}
  </section>;
  return <article className="qat-detail" data-branch-key={branch.key} aria-labelledby={titleId}>
    <nav className="qat-detail-nav" aria-label="任务详情导航">
      <button type="button" className="qat-back" data-qd-press="off" aria-label="返回项目任务" title="返回项目任务" onClick={dismiss}><Icon name="chevron-left" size={17}/></button>
      {retry&&neverStarted&&!item&&<TaskParallelEntry snapshot={snapshot} task={task} disabled={retrying}/>}
      {retry && (neverStarted ? <button type="button" className="qat-retry" data-activity-control="action.run" disabled={retrying} onClick={()=>void retryOne()}>
        <Icon name="play" size={14}/>{retrying?'正在启动':'开始执行'}</button> : canRetry &&
        <TaskMenu label={checkingReceipt?'核对回执':'重新执行'} busy={retrying} onRun={()=>void retryOne()}/>)}
    </nav>
    <div className="qat-detail-heading">
      <h2 ref={heading} id={titleId} tabIndex={-1}>{branch.title}</h2>
      <div className="qat-facts" aria-label="任务信息">
        <span role="status"><Icon name={icon} size={14}/>{status}</span>
        {(row?.session || run) && <span>{row?.session || run?.mode==='agent'?'Agent 执行':'本地执行'}</span>}
        {!item && task.due && <span><Icon name="calendar" size={14}/>{task.due.rawText || [task.due.date,task.due.time].filter(Boolean).join(' ')}</span>}
      </div>
    </div>
      {error && <p className="qat-action-error" role="alert">{error}</p>}
      <AnalysisTaskPanels onOpenWorkflow={onOpenWorkflow} snapshot={snapshot} task={task} row={row} run={run} runs={runs}
        onSelectTask={(taskId,itemId)=>{
          const next=branches.find(candidate=>candidate.taskId===taskId && candidate.itemId===itemId);
          if(next)onSelect(next.key);
        }} meter={<Meter percent={percent}/>} result={result} item={item}
        related={<BranchRelated branch={branch} branches={branches} onSelect={onSelect}/>}/>
  </article>;
}
const motionId=(b:ProjectBranch)=>b.itemId?b.key:b.taskId;
const branchGroupLabels = { running: '执行中', attention: '需要关注', pending: '待开始', done: '已完成' } as const;
function BranchList({group,items,onSelect}:{group:keyof typeof branchGroupLabels;items:ProjectBranch[];onSelect:(key:string)=>void}) {
  return <ul aria-label={branchGroupLabels[group]}>{items.map(branch=>
    <li key={branch.key} className="qbr-task-card" data-card-tone={group==='attention'?branch.tone:group}
      data-branch-key={branch.key} data-analysis-task={motionId(branch)}>
      <button type="button" aria-label={branch.title} title={branch.title} onClick={()=>onSelect(branch.key)}>
        <span className="qbr-list-status"><span className="qbr-dot" data-tone={branch.tone} aria-hidden="true"/>{branchLabel(branch.tone,branch.taskStatus??branch.status)}</span>
        <strong>{branch.title}</strong>{branch.parentTitle && <small>{branch.parentTitle}</small>}
        <Icon name="chevron-right" size={14}/>
      </button>
    </li>)}</ul>;
}
function ProjectTaskOverview({branches,onSelect}:{branches:ProjectBranch[];onSelect:(key:string)=>void}) {
  const current:ProjectBranch[]=[],attention:ProjectBranch[]=[],pending:ProjectBranch[]=[],done:ProjectBranch[]=[];
  for(const branch of branches) {
    if(branch.tone==='done')done.push(branch);
    else if(branch.tone==='warning'||branch.tone==='interrupted')attention.push(branch);
    else if(branch.started||branch.node.bucket==='running')current.push(branch);
    else pending.push(branch);
  }
  return <div className="qbr-all">
    <header><h2><Icon name="list-bullets" size={17}/>项目任务</h2><span aria-label={`共 ${branches.length} 项任务`}>{branches.length}</span></header>
    {branches.length===0?<p className="qbr-empty">这个项目还没有任务。</p>:<>
      <ProjectMeter branches={branches}/>
      <section aria-label="当前任务"><h3>当前任务</h3>
        {current.length>0 && <BranchList group="running" items={current} onSelect={onSelect}/>}
        {attention.length>0 && <><h4><Icon name="alert" size={15}/>需要关注</h4><BranchList group="attention" items={attention} onSelect={onSelect}/></>}
        {!current.length && !attention.length && <p className="qbr-empty">当前没有正在执行的任务。</p>}
      </section>
      {pending.length>0 && <section><h3>待开始</h3><BranchList group="pending" items={pending} onSelect={onSelect}/></section>}
      {done.length>0 && <section><h3>已完成</h3><BranchList group="done" items={done} onSelect={onSelect}/></section>}
    </>}
  </div>;
}
export function ProjectAnalysisTasks({snapshot,branches,runs,onRetry,selectedKey,onSelect,onOpenWorkflow}:Props) {
  const prefix=useId();
  const scroll=useRef<HTMLDivElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const listPosition=useRef<{key:string;top:number} | undefined>(undefined);
  const returnTo=useRef<{id:string;top?:number} | undefined>(undefined);
  const mounted=useRef(false);
  const branch=branches.find(b=>b.key===selectedKey);
  const active=branch?.key;
  function show(key:string) {
    if (!active && scroll.current) listPosition.current={key,top:scroll.current.scrollTop};
    returnTo.current=undefined;
    onSelect(key);
  }
  function dismiss() {
    if(!branch)return;
    returnTo.current={id:motionId(branch),top:listPosition.current?.key===branch.key ? listPosition.current.top : undefined};
    onSelect(undefined);
  }
  useLayoutEffect(()=>{
    const screen=scroll.current;
    if(!screen)return;
    if(active) {
      screen.scrollTop=0;
      if(mounted.current)heading.current?.focus({preventScroll:true});
    } else if(returnTo.current) {
      const {id,top}=returnTo.current;
      screen.scrollTop=top??0;
      const target=screen.querySelector<HTMLButtonElement>('[data-analysis-task="'+CSS.escape(id)+'"] button');
      if(top===undefined)target?.scrollIntoView({block:'nearest'});
      target?.focus({preventScroll:true});
      returnTo.current=undefined;
      listPosition.current=undefined;
    }
    mounted.current=true;
  },[active,snapshot.project.id]);
  return <div className="qpa-task-list qat-surface" onKeyDown={event=>{
    if(active && event.key==='Escape' && !event.defaultPrevented && !(event.target as Element).closest('dialog,[role=dialog]')) {
      event.stopPropagation();event.preventDefault();dismiss();
    }
  }}>
    <div ref={scroll} className="qat-scroll">
      {branch?<TaskDetail key={branch.key} onOpenWorkflow={onOpenWorkflow} snapshot={snapshot} branch={branch} branches={branches} runs={runs}
        onSelect={show} retry={onRetry} titleId={prefix+'-detail'} heading={heading} dismiss={dismiss}/>:
        <ProjectTaskOverview branches={branches} onSelect={show}/>}
    </div>
  </div>;
}
