import { useMemo, useRef, useState, type ReactNode } from 'react';
import { HomeProjectGantt } from '../../src/components/homepage/HomeProjectGantt';
import { homeBoardCards } from '../../src/data/projections/homeBoardData';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { taskKey } from '../../src/data/collaboration';
import { legacyNoteSources } from '../../src/data/noteTaskSource';
import { planningTask } from '../../src/data/projectPlanning';
import { dateInZone, timeInZone } from '../../src/data/timeline';
import type { Snapshot,Task,WorkItem } from '../../src/data/types';
import { buildProjectBranches } from '../../src/data/projections/projectBranches';
import { TaskProgressScope } from './taskProgressScope';
import './task-method-progress.css';

interface Props {
  snapshot:Snapshot; task:Task; item?:WorkItem; children?:ReactNode;
  onOpenResult?:(taskId:string,itemId:string|undefined,resultId:string)=>void;
  onSelectTask?:(taskId:string,itemId?:string)=>void;
}
export function TaskProgressGantt({snapshot,task,item,onSelectTask,onOpenResult,children}:Props) {
  const {library}=useKnowledgeLibrary();
  const projects=useMemo(()=>[snapshot],[snapshot]);
  const notes=library.notes;
  const sources=useMemo(()=>legacyNoteSources(projects,notes),[projects,notes]);
  const cards=useMemo(()=>homeBoardCards(projects,notes,sources,Date.now())
    .filter(card=>card.projectId===snapshot.project.id&&card.taskId===task.id),[projects,notes,sources,snapshot.project.id,task.id]);
  const scope=useMemo(()=>{
    const selected=new Set<string>(), keys=new Set<string>();
    for(const row of buildProjectBranches(snapshot)){
      if(row.taskId!==task.id)continue;
      if(row.itemId===item?.id || row.parentKey&&selected.has(row.parentKey)){
        selected.add(row.key);
        keys.add(taskKey(task.id,row.itemId));
      }
    }
    return keys;
  },[snapshot,task.id,item?.id]);
  const [appointment,setAppointment]=useState<{key:string;time:number;scope:string}>();
  const self=JSON.stringify([snapshot.project.id,task.id,item?.id]);
  const entry=appointment?.scope===self?cards.flatMap(card=>card.schedule??[]).find(e=>e.key===appointment.key):undefined;
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const receipts=useRef<HTMLDetailsElement>(null);
  function showReceipts(){
    if(!receipts.current)return;
    receipts.current.open=true;
    receipts.current.querySelector('summary')?.focus();
  }
  const [activeRow,setActiveRow]=useState('');
  const planned=planningTask(snapshot,task.id,item?.id);
  function openTask(projectId:string,taskId:string,itemId?:string,resultId?:string){
    if(projectId!==snapshot.project.id||!scope.has(taskKey(taskId,itemId)))return;
    if(resultId&&onOpenResult){onOpenResult(taskId,itemId,resultId);return;}
    if(itemId===item?.id){setActiveRow(self);setAppointment(undefined);}
    else onSelectTask?.(taskId,itemId);
  }
  return <section className="qtp-progress" aria-label="任务排期与进展">
    {cards.length&&scope.size?<div className="qtp-gantt qh-panel-projects">
      <TaskProgressScope.Provider value={scope}><HomeProjectGantt key={self} projects={projects} notes={notes} cards={cards}
        legacyNoteSources={sources} onOpenBoardTask={openTask} onOpenProject={showReceipts} onCreateTask={showReceipts}
        onOpenNote={showReceipts} onOpenMonitor={showReceipts} onOpenSchedule={(key,time)=>{setActiveRow('');setAppointment({key,time,scope:self});}}/>
      </TaskProgressScope.Provider>
    </div>:<p className="qtm-muted">这项任务还没有排期。</p>}
    {activeRow===self&&<div className="qtp-appointment" role="status"><div><strong>{item?.title??task.title}</strong>
      <span>{planned.start&&planned.end ? planned.start+' – '+planned.end : planned.start?'开始 '+planned.start:planned.end?'截止 '+planned.end:'尚未排期'}</span></div>
      <button type="button" onClick={()=>setActiveRow('')}>收起</button></div>}
    {entry&&appointment&&<div className="qtp-appointment" role="status"><div><strong>{entry.title}</strong>
      <time>{dateInZone(appointment.time,zone)} {timeInZone(appointment.time,zone)}
        {entry.end!==undefined?' – '+timeInZone(appointment.time+entry.end-entry.at,zone):''}</time></div>
      <button type="button" onClick={()=>setAppointment(undefined)}>收起</button></div>}
    {children&&<details ref={receipts} className="qtp-receipts"><summary>查看进展记录</summary>{children}</details>}
  </section>;
}
