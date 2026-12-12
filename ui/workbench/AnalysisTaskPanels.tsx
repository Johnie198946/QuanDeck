import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { desktopHost } from '../../src/integration/desktop';
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { formatInboxTime, type InboxRow } from '../../src/data/projections/agentInboxData';
import type { Snapshot, Task, WorkItem } from '../../src/data/types';
import { progressEvidence } from '../../src/data/projections/analysisTaskEvidence';
import type { AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';

import { deliveryPresentation, deliverySlotEntry } from '../../src/data/deliveryPresentation';
import { selectResultReview, SelectedResultDialog } from './ResultReviewEntry';
import { TaskBriefCards } from './TaskBriefCards';
import { TaskMethodCards } from './TaskMethodCards';
import { TaskProgressGantt } from './TaskProgressGantt';

const tabs=['任务简述','任务方法','任务进展'] as const;
const icons={starting:'clock',running:'play',completed:'check-circle',blocked:'alert',reply:'message'} satisfies Record<string,IconName>;
const long=(text:string)=>text.length>360 || text.split('\n').length>7;

export function AnalysisTaskPanels({snapshot,task,row,run,runs,meter,result,item,related,onSelectTask,onOpenWorkflow}:{
  snapshot:Snapshot;task:Task;row?:InboxRow;run?:AnalysisTaskRun;
  onOpenWorkflow?: (boardId:string)=>void;
  meter:ReactNode;result:ReactNode;item?:WorkItem;related?:ReactNode;
  runs?:Readonly<Record<string,AnalysisTaskRun>>;onSelectTask:(taskId:string,itemId?:string)=>void;
}) {
  const [tab,setTab]=useState(0);
  const id=useId();
  const {library}=useKnowledgeLibrary();
  const intake=!item && task.noteIntakeRequested ? noteTaskIntake(library,snapshot.project.id,task.id) : undefined;
  const preparing=!item && !!task.noteIntakeRequested && intake?.status!=='ready';
  const [intakeError,setIntakeError]=useState('');
  const unread=intake?.files?.filter(f=>f.status!=='read')??[];
  const intakeStatus=<section className="qat-intake" aria-label="任务分析" role="status">
    <strong>{intake?.status==='ready'?'已完成前期分析':intake?.status==='failed'?'前期分析未完成':'正在分析笔记任务…'}</strong>
    {intake?.status==='ready'&&<><time dateTime={intake.at}>{formatInboxTime(intake.at)}</time><p>{intake.report?.conclusion}</p></>}
    {unread.length>0&&<details><summary>附件读取范围</summary>{unread.map((f,i)=><p key={i}>{f.name} · {f.status==='partial'?'已读取摘录':f.status==='visual'?'已提供图片预览':'未取得可读正文'}</p>)}</details>}
    {intake?.status==='failed'&&<><p>{intake.error}</p><button type="button" onClick={()=>void desktopHost()?.retryNoteTaskAnalysis?.(snapshot.project.id,task.id).catch(reason=>setIntakeError(String(reason)))}>重试分析</button></>}
    {intakeError&&<p role="alert">{intakeError}</p>}
  </section>;
  const [review,setReview]=useState<ReturnType<typeof selectResultReview>>();
  const [reviewError,setReviewError]=useState('');
  const reviewTrigger=useRef<HTMLElement|null>(null);
  function closeGanttResult(){
    const trigger=reviewTrigger.current;
    setReview(undefined);
    requestAnimationFrame(()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});});
  }
  function openGanttResult(taskId:string,itemId:string|undefined,resultId:string) {
    const view=deliveryPresentation(snapshot,{},true);
    const slot=view.contributions.find(entry=>entry.taskId===taskId && entry.workItemId===itemId && entry.id===resultId);
    const result=slot ? deliverySlotEntry(snapshot,slot) : view.history.find(entry=>entry.taskId===taskId &&
      entry.entry.record.itemId===itemId && entry.entry.record.id===resultId)?.entry;
    const selection=result && selectResultReview({snapshot,taskId,itemId,result,artifactId:slot?.artifact?.id});
    setReviewError(selection?'':'这版成果已不在当前任务中。');
    if(selection && document.activeElement instanceof HTMLElement)reviewTrigger.current=document.activeElement;
    setReview(selection ?? undefined);
  }
  const progress=useMemo(()=>progressEvidence(snapshot,task,row,run,item),[snapshot,task,row,run,item]);
  function selectTab(next:number,button:HTMLButtonElement) {
    if (tab===next) return;
    const track=button.parentElement;
    const scroll=track?.closest<HTMLElement>('.qat-scroll');
    const panel=track?.parentElement?.querySelector<HTMLElement>('[role=tabpanel]:not([hidden])');
    if (scroll && track && panel) {
      const covered=track.getBoundingClientRect().bottom-panel.getBoundingClientRect().top;
      if (covered>0) scroll.scrollTop-=covered;
    }
    setTab(next);
  }
  function navigate(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='ArrowRight'?(index+1)%tabs.length:undefined;
    if(next===undefined || event.altKey || event.metaKey || event.ctrlKey)return;
    event.preventDefault();selectTab(next,event.currentTarget);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus({preventScroll:true});
  }
  return <>
    <div className="qat-tabs" data-segment-motion="off" role="tablist" aria-label="任务详情栏目">{tabs.map((label,index)=>
      <button type="button" role="tab" key={label} id={id+'-tab-'+index} aria-selected={tab===index} tabIndex={tab===index?0:-1}
        aria-controls={id+'-panel-'+index} onClick={event=>selectTab(index,event.currentTarget)} onKeyDown={event=>navigate(event,index)}>{label}</button>)}</div>
    {tabs.map((label,index)=><div key={label} role="tabpanel" id={id+'-panel-'+index} aria-labelledby={id+'-tab-'+index}
      tabIndex={0} hidden={tab!==index} className="qat-tab-panel">{tab===index && (preparing ? intake?.status==='failed' ? intakeStatus : <section className="qat-intake qat-intake-loading" role="status" aria-busy="true">
      <span className="qpc-working-dot" aria-hidden="true"/>正在分析笔记任务<span aria-hidden="true" className="qat-intake-skeleton"/>
    </section> : index===0 ? <>
      {!item&&task.noteIntakeRequested&&intake?.status!=='ready'&&intakeStatus}
      <TaskBriefCards snapshot={snapshot} task={task} item={item} row={row} run={run} runs={runs}/>
      {related}
    </> : index===1 ? <TaskMethodCards onOpenWorkflow={onOpenWorkflow} snapshot={snapshot} task={task} item={item} row={row} run={run}/> :
    <>{result}{!item&&task.noteIntakeRequested&&intakeStatus}<TaskProgressGantt snapshot={snapshot} task={task} item={item} onSelectTask={onSelectTask} onOpenResult={openGanttResult}>
      {(run || row?.session || progress.length>0) ? <>
      {(run || row?.session) && meter}
      {progress.length>0 ? <ol className="qat-history" aria-label="执行进展记录">{progress.map(card=>
        <li key={card.id} data-progress-event={card.id}>
          <span className="qat-event-icon" data-phase={card.phase} aria-hidden="true"><Icon name={icons[card.phase]} size={16}/></span>
          <div className="qat-event-copy"><strong>{card.activity}</strong>
            {card.at && <time dateTime={card.at}>{formatInboxTime(card.at)}</time>}
            {card.detail && (long(card.detail) ? <details><summary>查看记录</summary><p>{card.detail}</p></details> : <p>{card.detail}</p>)}
          </div>{typeof card.percent==='number' && Number.isFinite(card.percent) && card.percent>=0 && card.percent<=100 &&
            <span className="qat-event-percent">{Math.round(card.percent)}%</span>}
        </li>)}</ol> : null}
      </> : undefined}
    </TaskProgressGantt></>)}</div>)}
    {tab===2 && reviewError && <p role="alert" className="qat-action-error">{reviewError}</p>}
    {review && <SelectedResultDialog snapshot={snapshot} selection={review} close={closeGanttResult}/>}
  </>;
}
