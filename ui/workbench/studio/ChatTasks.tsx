import {useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {Popover} from '../../../src/components/ui/Popover';
import {TaskOwnerMark} from '../../../src/components/projects/TaskOwnerMark';
import {chatPreview,type ChatTask} from '../../../src/data/projections/chatTasks';
import type {TaskPreview as Preview} from '../../../src/data/projections/taskPreview';
import {figureLabel,TaskFigure} from './TaskFigure';
import {useTaskScrub} from './useTaskScrub';
import {workTaskKey} from '../../../src/data/projections/noteWorkThreads';
import {taskKey} from '../../../src/data/workNote';
import {ProjectScheduleButton} from '../ScheduleTodoComposer';
import {ProgressButton} from '../ProjectProgress';
import {useSidebar} from './StudioInspector';
import './chat-tasks.css';

function state(row:ChatTask){
  return row.attention?'attention':row.done?'done':row.live?'active':'saved';
}

// A preview is read-only. Only opening a result hands its identity to the
// existing reader, which owns versions, files, drafts and read receipts.
function TaskPreview({row,figure,close,open,single}:{row:ChatTask;figure?:Preview;close:()=>void;open:(read?:boolean)=>void;single:boolean}){
  const {note,activity,openReceipt,prepare}=useSidebar()!;
  const {snapshot,task,scope,title,latest,request,personal,attention,live,done,preview}=row;
  const target={projectId:scope.project,taskId:task.id,originNoteId:note.id};
  const agent=!!(live||task.noteWork?.agentId||task.plannedAgentId||task.scheduleDispatch||task.owner==='agent');
  const progress=personal&&!done&&!attention&&!live&&!latest;
  const review=!live&&!request&&row.review;
  const label=figure&&figureLabel(figure.view);
  const next=request||live?.pending?'处理请求':live?'查看进度':review?'去验收':
    row.result?label?.action??'查看'+latest!.kind:attention?'去处理':'查看任务';
  const detail=()=>{close();openReceipt(target)};
  return <article className="qd-chat-task" aria-label={'任务 · '+title} data-state={state(row)} data-visual={figure?.view.kind}>
    <button type="button" className="qd-chat-task-title" onClick={detail} aria-haspopup="dialog"
      aria-label={'打开任务继续反馈 · '+title}>
      {label&&<b>{label.name}</b>}
      <span title={title}>{title}</span>
      {single&&<TaskIndicators row={row} figure={figure}/>}
    </button>
    {figure?<div className="qd-chat-task-figure">
      <TaskFigure preview={figure}/>
      {row.result&&<button type="button" className="qd-chat-task-preview" aria-haspopup="dialog"
        aria-label={'放大阅读 · '+title} onClick={()=>open(true)}/>}
    </div>:preview&&(row.result?
      <button type="button" className="qd-chat-task-preview" aria-haspopup="dialog"
        aria-label={'放大阅读 · '+title} onClick={()=>open(true)}>{preview}</button>:
      <p className="qd-chat-task-preview">{preview}</p>)}
    {row.taskNext&&<p className="qd-chat-task-preview">下一步 · {row.taskNext}</p>}
    {row.dispatchNote&&<span className="qd-chat-linked">{row.dispatchNote}</span>}
    <div className="qd-chat-task-actions">
    <div className="qd-chat-task-meta">
      {(personal||agent)&&<span className="qd-task-owner"><TaskOwnerMark snapshot={snapshot} task={task} id={live?.session.agentId} withName agent={agent} size={16}/></span>}
      <button type="button" className="qd-chat-path" aria-label={(scope.subproject?'查看子项目 · ':'查看项目 · ')+row.path}
        onClick={()=>{close();openReceipt({...target,openGroup:true})}}>
        <Icon name="folder" size={14}/><span>{row.path}</span>
      </button>
      <span className="qd-chat-task-state">{row.status}</span>
    </div>
      {!done&&<ProjectScheduleButton project={snapshot} taskId={task.id} sourceNoteId={note.id}
        appointments={activity?.appointments?.get(row.key)}/>}
      {!done&&row.deadline&&<span>{row.deadline} 截止</span>}
      {progress?<ProgressButton projects={[snapshot]} initial={target} origin={{kind:'note',noteId:note.id}} prepare={prepare}/>:
        <button type="button" className="qd-chat-next qr-primary-action" onClick={()=>{
          if(!review)return open();
          close();openReceipt({...target,...latest,reviewArtifact:review});
        }}>{next}<Icon name="arrow-right" size={14}/></button>}
    </div>
  </article>;
}

function TaskIndicators({row,figure}:{row:ChatTask;figure?:Preview}){
  return <>
    {figure&&<span className="qd-task-total">{figureLabel(figure.view).tag}</span>}
    {!!row.files&&figure?.view.kind!=='gallery'&&<small><Icon name="attachment" size={13}/>{row.files}</small>}
    {row.unread&&<i aria-label="有新回复"/>}
  </>;
}

function TaskList({rows,close}:{rows:ChatTask[];close:()=>void}){
  const side=useSidebar()!;
  // Keep the order under the pointer stable during incoming progress. Refresh
  // all values by key, omit removed tasks and append newly linked ones.
  const figures=useMemo(()=>new Map(rows.map(r=>[r.key,chatPreview(r)])),[rows]);
  const [order,setOrder]=useState(()=>new Map(rows.map((row,i)=>[row.key,i])));
  useLayoutEffect(()=>{
    if(rows.every(row=>order.has(row.key)))return;
    const next=new Map(order);
    for(const row of rows)if(!next.has(row.key))next.set(row.key,next.size);
    setOrder(next);
  },[rows,order]);
  const items=rows.slice().sort((a,b)=>(order.get(a.key)??order.size)-(order.get(b.key)??order.size));
  const counts=new Map<string,number>();
  for(const row of items)counts.set(row.title,(counts.get(row.title)??0)+1);
  const [key,select]=useState(items[0]?.key);
  const selected=items.find(r=>r.key===key)??items[0];
  const timer=useRef<number>(undefined);
  const lastPoint=useRef<{x:number;y:number}>(undefined);
  const touch=useRef(false);
  const cancel=()=>window.clearTimeout(timer.current);
  useLayoutEffect(()=>cancel,[]);
  function focus(row:ChatTask){
    cancel();select(row.key);
  }
  function open(row:ChatTask,read=false){
    close();
    const {scope,task,latest,request,live,review}=row;
    if(latest&&row.result&&(read||!review)){
      side.readResult('receipt:'+latest.id);
      return;
    }
    const target={projectId:scope.project,taskId:task.id,originNoteId:side.note.id};
    if(live?.pending){side.work({id:workTaskKey(scope.project,task.id)});return}
    if(request){side.openReceipt({...target,...request});return}
    side.openReceipt({...target,reviewArtifact:live?undefined:review});
  }
  function navigate(e:KeyboardEvent<HTMLElement>){
    if(e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
    const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.qd-task-chip'));
    const at=buttons.indexOf(e.target as HTMLButtonElement);
    if(at<0)return;
    const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:
      e.key==='ArrowDown'?(at+1)%buttons.length:e.key==='ArrowUp'?(at+buttons.length-1)%buttons.length:-1;
    if(next!==-1){e.preventDefault();buttons[next].focus()}
  }
  if(!selected)return null;
  const single=items.length===1;
  return <section className="qd-chat-tasks" aria-label="本篇任务" data-single={single||undefined} onKeyDown={navigate}>
    {!single&&<div className="qd-task-choices">
      {items.map((row,index)=>{
        const figure=figures.get(row.key);
        return <button type="button" key={row.key} className="qd-task-chip"
        style={{'--task-index':Math.min(index,5)} as CSSProperties}
        data-state={state(row)} data-current={row===selected||undefined}
        aria-label={[row.title,counts.get(row.title)!>1&&row.path,row.status,row.unread&&'有新回复',row.files&&row.files+' 个附件'].filter(Boolean).join(' · ')}
        onPointerEnter={e=>{
          if(e.pointerType!=='mouse'||row===selected)return;
          // A diagonal move towards the preview may briefly cross another row.
          const p=lastPoint.current,article=e.currentTarget.closest('.qd-chat-tasks')?.querySelector('article');
          const box=article?.getBoundingClientRect();
          const dx=p?e.clientX-p.x:0;
          const y=p&&box&&dx>5?p.y+(e.clientY-p.y)*(box.left-p.x)/dx:-Infinity;
          const crossing=box&&box.left>e.clientX&&y>=box.top-20&&y<=box.bottom+20;
          cancel();timer.current=window.setTimeout(()=>select(row.key),crossing?300:85);
        }} onPointerMove={e=>{
          if(row===selected)lastPoint.current={x:e.clientX,y:e.clientY};
        }} onPointerLeave={cancel} onFocus={()=>focus(row)}
        onPointerDown={e=>{touch.current=e.pointerType==='touch'&&row!==selected}}
        onClick={e=>{
          if(e.detail&&touch.current){touch.current=false;focus(row);return}
          open(row,true);
        }} aria-current={row===selected||undefined}>
        <Icon name={row.attention?'alert':figure?figureLabel(figure.view).icon:row.done?'check-circle':row.live?'clock':'check-square'} size={16}/>
        <span>{row.title}</span>
        {counts.get(row.title)!>1&&<small className="qd-task-scope">{row.path}</small>}
        <TaskIndicators row={row} figure={figure}/>
      </button>})}
    </div>}
    <TaskPreview key={selected.key} row={selected} figure={figures.get(selected.key)} close={close} open={read=>open(selected,read)} single={single}/>
  </section>;
}

// Anchor to the note header, outside both scrollable conversations.
export function ChatTasks(){
  const side=useSidebar()!;
  const {sent,announce}=side;
  const rows=side.activity?.rows??[];
  const [open,toggle]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const missing=sent&&!rows.some(row=>row.key===taskKey(sent.projectId,sent.taskId));
  const count=rows.length+(missing?1:0);
  const attention=rows.some(r=>r.attention);
  const unread=rows.some(r=>r.unread);
  function close(){toggle(false);trigger.current?.focus({preventScroll:true})}
  useLayoutEffect(()=>{
    if(!count||sent)toggle(false);
  },[sent,count]);
  useLayoutEffect(()=>{
    const anchor=root.current;
    const panel=anchor?.querySelector<HTMLElement>('.qd-task-menu,.qd-task-ack');
    const workspace=anchor?.closest('.qds-work');
    if(!anchor||!panel||!workspace)return;
    const fit=()=>{
      const bounds=workspace.getBoundingClientRect();
      const rect=anchor.getBoundingClientRect();
      const left=Math.max(bounds.left+8,Math.min(rect.left,bounds.right-panel.offsetWidth-8));
      panel.style.left=Math.round(left-rect.left)+'px';
      panel.style.maxHeight=Math.max(80,bounds.bottom-rect.bottom-18)+'px';
    };
    fit();
    const resize=new ResizeObserver(fit);
    resize.observe(workspace);resize.observe(anchor);resize.observe(panel);
    return ()=>resize.disconnect();
  },[open,sent]);
  const scrub=useTaskScrub(open,()=>{announce(undefined);toggle(true)},close);
  if(!count)return null;
  return <div className="qd-task-menu-anchor" ref={root} onKeyDownCapture={scrub.cancel} onBlur={e=>{
    const next=e.relatedTarget;
    if(next instanceof Element&&!e.currentTarget.contains(next)&&!next.closest('dialog'))toggle(false);
  }}>
    <button type="button" className="qds-text qd-task-trigger" ref={trigger} {...(rows.length?scrub.handlers:{})} id={side.id+'-tasks'}
      aria-label={'本篇任务 · '+count} aria-description={attention?'有待处理任务':unread?'有新回复':undefined}
      aria-haspopup="dialog" aria-expanded={open} data-update={attention?'attention':unread?'unread':undefined}
      onKeyDown={e=>{if(e.key==='ArrowDown'&&rows.length){e.preventDefault();announce(undefined);toggle(true)}}}
      onClick={e=>{
        if(e.detail&&scrub.skipClick())return;
        if(!rows.length&&sent){side.openReceipt({...sent,originNoteId:side.note.id});return}
        announce(undefined);toggle(!open);
      }}>
      <Icon name="check-square" size={15}/><span>任务</span><span>{count}</span>
      {(attention||unread)&&<i/>}<Icon name="chevron-down" size={13}/>
    </button>
    <Popover label="任务与结果" align="left" className="qd-task-menu" open={open} onClose={()=>toggle(false)}>
      {open&&<TaskList rows={rows} close={close}/>}
    </Popover>
    {sent&&!open&&<div className="qd-note-send-receipt qd-task-ack">
      <span role="status">{sent.message}</span>
      <button type="button" onClick={()=>{announce(undefined);side.openReceipt({...sent,originNoteId:side.note.id})}}>
        {sent.openGroup?'查看子项目':'打开任务继续反馈'}</button>
      <button type="button" aria-label="关闭发送回执" onClick={()=>{announce(undefined);close()}}><Icon name="close" size={14}/></button>
    </div>}
  </div>;
}
