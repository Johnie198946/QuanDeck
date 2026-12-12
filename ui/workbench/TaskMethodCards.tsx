import {setWorkflow} from '../../src/data/taskWorkspaceEditing';
import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { Icon } from '../../src/components/ui/Icon';
import type { InboxRow } from '../../src/data/projections/agentInboxData';
import { methodFor } from '../../src/data/results';
import type { Snapshot, Task, WorkItem } from '../../src/data/types';
import type { AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';
import { methodEvidence } from '../../src/data/projections/analysisTaskEvidence';
import { TaskDetailCard } from './TaskDetailCard';
import { TaskWorkflowThumbnail, workflowBoard } from './TaskWorkflowThumbnail';
import { linkedWorkflows, workflowKey, workflows, workflowTaskKey, type Workflow } from '../../src/data/projections/taskMethodLinks';
import './task-method-progress.css';

type Props={snapshot:Snapshot;task:Task;item?:WorkItem;row?:InboxRow;run?:AnalysisTaskRun;onOpenWorkflow?:(boardId:string)=>void};
export function TaskMethodCards({snapshot,task,item,row,run,onOpenWorkflow}:Props) {
  const {library,ready,error:loadError}=useKnowledgeLibrary();
  const list=useMemo(()=>workflows(library),[library]);
  const method=useMemo(()=>methodEvidence(snapshot,task,run,row?.session,item),[snapshot,task,run,row?.session,item]);
  const original=useMemo(()=>methodFor(snapshot,task.id,item??null),[snapshot,task.id,item]);
  const sections=original.doc?.sections.filter(section=>section.lines.some(line=>line.text.trim()))??[];
  const key=workflowTaskKey(snapshot.project.id,task,item);
  const report=!item ? noteTaskIntake(library,snapshot.project.id,task.id)?.report : undefined;
  const linked=linkedWorkflows(library,list,key,item??task);
  const [error,setError]=useState(''),[pending,setPending]=useState(false);
  const trigger=useRef<HTMLSelectElement>(null),busy=useRef(false),restoreFocus=useRef(false);
  useEffect(()=>{setError('');},[key]);
  useEffect(()=>{
    if(!pending&&restoreFocus.current){
      restoreFocus.current=false;
      if(document.activeElement===document.body || document.activeElement===trigger.current)trigger.current?.focus({preventScroll:true});
    }
  },[pending]);
  async function choose(entry?:Workflow) {
    if(busy.current)return;
    busy.current=true;setPending(true);setError('');
    try{await setWorkflow(key,entry);}
    catch(reason){setError(reason instanceof Error?reason.message:'工作流未保存');}
    finally{busy.current=false;restoreFocus.current=true;setPending(false);}
  }
  const picker=<select className="qtm-select" aria-label={linked.picked?'更换工作流':'选择工作流'} ref={trigger}
    value={linked.picked?workflowKey(linked.picked):''} disabled={!ready||pending||!!loadError}
    onKeyDown={event=>{
      if(event.key==='Escape' && CSS.supports('selector(select:open)') && event.currentTarget.matches(':open'))event.stopPropagation();
    }}
    onChange={event=>{
      const value=event.currentTarget.value;
      if(value==='clear'){void choose();return;}
      const flow=list.find(entry=>workflowKey(entry)===value);
      if(flow)void choose(flow);
    }}>
    <option value="" hidden disabled>选择工作流</option>
    {list.map(flow=><option key={workflowKey(flow)} value={workflowKey(flow)}>{flow.title}</option>)}
    {linked.explicit&&<option value="clear">解除手动关联</option>}
  </select>;
  // Prefer an existing canvas with actual connections over the empty default board.
  const candidate=list.find(flow=>flow.kind!=='builtin' && !!flow.entry?.board.links.length)
    ?? list.find(flow=>flow.kind!=='builtin' && !!flow.entry?.board.nodes.length)
    ?? list.find(flow=>flow.kind==='builtin');
  function preview(flow:Workflow,isCandidate=false) {
    const board=workflowBoard(flow);
    return <article className={isCandidate?'qtm-workflow qtm-candidate':'qtm-workflow qtm-linked'} key={workflowKey(flow)}>
      <TaskWorkflowThumbnail flow={flow} library={library}/>
      <div className="qtm-workflow-caption"><div>
        {isCandidate&&<small>{flow.kind==='board'?'可选画布':'可选模板'}</small>}
        <strong>{flow.title}</strong>
        <span>{board.nodes.length} 个节点 · {board.links.length} 条连线</span>
      </div>{isCandidate&&<button type="button" disabled={pending} aria-label={'关联此工作流：'+flow.title}
        className="qtm-attach" onClick={()=>void choose(flow)}><Icon name="plus" size={13}/>关联</button>}
      {!isCandidate && flow.kind==='board' && onOpenWorkflow && <button type="button" className="qtm-attach"
        onClick={()=>onOpenWorkflow(flow.id)}><Icon name="external" size={13}/>在帮你想打开</button>}</div>
    </article>;
  }
  return <div className="qat-info-cards qtm-cards">
    <TaskDetailCard label="方法描述" icon="flask" className="qtm-description"><div className="qdc-body">
      {report ? <ol className="qtm-method-steps">{report.steps.map((s,i)=><li key={i}><strong>{s.title}</strong>
        <p>{s.action}</p><small>产出 · {s.output}</small></li>)}</ol> : <>
      {sections.map(section=><div className="qtm-step" key={section.id}><strong>{section.title}</strong>
        {section.lines.filter(line=>line.text.trim()).map(line=><p key={line.id}>{line.text}</p>)}</div>)}
      {original.conclusions.map(conclusion=><div key={conclusion.id} className="qtm-step">
        <strong>{conclusion.summary}</strong>
        {conclusion.confirmed.map((text,i)=><p key={i}>{text}</p>)}
        {conclusion.open.map((text,i)=><p key={i}><small>待确认</small> {text}</p>)}
      </div>)}
      {original.unavailableVersion!==null&&<p className="qtm-muted">第 {original.unavailableVersion} 版方法原文不可用</p>}
      {method.logic&&<p>{method.logic}</p>}
      {method.source&&<p>{method.source}</p>}
      {method.steps.map(step=><div className="qtm-step" key={step.id}><strong>{step.fromTitle} → {step.toTitle}</strong>{step.label&&<small>{step.label}</small>}{step.detail&&<p>{step.detail}</p>}</div>)}
      {method.tool&&<p><span>工具</span> {method.tool}</p>}
      {original.unavailableVersion===null&&!sections.length&&!original.conclusions.length&&!method.logic&&!method.source&&!method.steps.length&&!method.tool&&<p className="qtm-muted">暂无方法描述</p>}
      </>}
    </div></TaskDetailCard>
    <TaskDetailCard label="关联工作流" icon="merge" action={picker} className="qtm-workflow-card"><div className="qdc-body">
      {linked.items.map(flow=>preview(flow))}
      {ready&&!loadError&&!linked.items.length&&<><p className="qtm-muted">{linked.explicit?'原工作流已移除':'尚未关联工作流'}</p>
        {candidate&&preview(candidate,true)}</>}
      {(error||loadError)&&<p role="alert">{error||loadError}</p>}
    </div></TaskDetailCard>
  </div>;
}
