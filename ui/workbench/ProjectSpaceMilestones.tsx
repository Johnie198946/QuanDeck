import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import { TaskPriorityPill } from '../../src/components/ui/TaskPriorityPill';
import { StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { taskDependencyReady, taskKey } from '../../src/data/collaboration';
import { planningTask, type PlannedTask } from '../../src/data/projectPlanning';
import type { Snapshot } from '../../src/data/types';
import type { ProjectBranch } from './projectBranches';
import { projectSpaceExecutionState, ProjectSpaceTaskOwner } from './ProjectSpaceTasks';

function MilestonePicture({snapshot,branch,cover}:{snapshot:Snapshot;branch:ProjectBranch;cover?:string}) {
  const output=Object.values(snapshot.outputs??{}).find(output=>output.status==='published' && output.taskId===branch.taskId &&
    (output.workItemId??undefined)===branch.itemId && output.attachments?.some(file=>file.type.startsWith('image/')));
  const image=output?.attachments?.find(file=>file.type.startsWith('image/'));
  return output && image
    ? <StoredPicture projectId={snapshot.project.id} outputId={output.id} file={image} alt="" thumbnailOnly/>
    : cover ? <img alt="" src={cover}/> : <Icon name="pin" size={25}/>;
}

function MilestoneDetails({snapshot,branch,plan,byTask,cover,onOpen,onClose}:{
  snapshot:Snapshot;branch:ProjectBranch;plan:PlannedTask;byTask:Map<string,ProjectBranch>;cover?:string;
  onOpen:(key:string)=>void;onClose:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const opener=document.activeElement, node=dialog.current;
    node?.showModal();
    return ()=>{node?.close();if(opener instanceof HTMLElement && opener.isConnected)opener.focus({preventScroll:true});};
  },[]);
  const key=taskKey(branch.taskId,branch.itemId);
  const parents=snapshot.collaboration?.tasks[key]?.dependencies || [];
  const state=projectSpaceExecutionState(branch).label;
  const description=branch.item?.expected || branch.task.brief?.background || plan.information || branch.detail;
  const deliverable=plan.deliverable || (!branch.item && branch.task.brief?.deliverable);
  return createPortal(<dialog ref={dialog} className="qsm-dialog" aria-label={branch.title} onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)onClose();}}}>
    <button data-qd-dismiss type="button" className="qsm-close qd-icon-btn" aria-label="关闭里程碑" onClick={onClose} autoFocus><Icon name="close" size={18}/></button>
    <div className="qsm-dialog-image"><MilestonePicture snapshot={snapshot} branch={branch} cover={cover}/></div>
    <div className="qsm-dialog-copy">
      <h2>{branch.title}</h2>
      <div className="qsm-facts">
        <span data-tone={branch.tone}><Icon name={branch.tone==='done'?'check-circle':'pin'} size={13}/>{state}</span>
        {plan.end && <span><Icon name="calendar" size={13}/><time dateTime={plan.end}>{plan.end} 截止</time></span>}
        <TaskPriorityPill priority={plan.priority}/>
      </div>
      {description&&<p>{description}</p>}
      {deliverable&&<section><h3><Icon name="box" size={15}/>预期交付</h3><p>{deliverable}</p></section>}
      {parents.length>0 && <section><h3><Icon name="link" size={15}/>前置交付</h3><ul>{parents.map(id=>{
        const parent=byTask.get(id), title=parent?.title || snapshot.collaboration?.tasks[id]?.title || '前置任务';
        return <li key={id}>{parent?<button type="button" onClick={()=>{onClose();onOpen(parent.key);}}>{title}</button>:title}
          <small>{taskDependencyReady(snapshot,key,id)?'可使用':'待交付或复核'}</small></li>;
      })}</ul></section>}
      <div className="qsm-dialog-actions"><ProjectSpaceTaskOwner branch={branch}/><button type="button" className="qd-btn primary"
        onClick={()=>{onClose();onOpen(branch.key);}}>查看任务<Icon name="arrow-right" size={14}/></button></div>
    </div>
  </dialog>,document.body);
}

export function ProjectSpaceMilestones({snapshot,branches,onOpen,cover}:{
  snapshot:Snapshot; branches:ProjectBranch[]; onOpen:(key:string)=>void;cover?:string;
}) {
  const [selected,setSelected]=useState<string>();
  const milestones=branches.map(branch=>({branch,plan:planningTask(snapshot,branch.taskId,branch.itemId)}))
    .filter(({plan})=>plan.milestone)
    .sort((a,b)=>(a.plan.end || a.plan.start || '9999').localeCompare(b.plan.end || b.plan.start || '9999'));
  if(!milestones.length)return null;
  const active=milestones.find(({branch})=>branch.key===selected);
  const byTask=new Map(branches.map(branch=>[taskKey(branch.taskId,branch.itemId),branch]));
  return <section className="qspace-milestones" aria-label="项目里程碑">
    <div className="qspace-section-heading"><h2>项目里程碑 <small className="qspace-count">{milestones.length}</small></h2></div>
    <ol className="qsm-route" aria-label="里程碑路线">{milestones.map(({branch,plan})=><li key={branch.key}>
      <button className="qsm-task" type="button" aria-haspopup="dialog" onClick={()=>setSelected(branch.key)}>
        <span className="qsm-thumb"><MilestonePicture snapshot={snapshot} branch={branch} cover={cover}/></span>
        <span className="qsm-marker" data-tone={branch.tone}><Icon name={branch.tone==='done'?'check':'pin'} size={14}/></span>
        <strong>{branch.title}</strong>
        <small>{plan.end?<time dateTime={plan.end}>{plan.end} 截止</time>:plan.start?<time dateTime={plan.start}>{plan.start} 开始</time>:'日期待定'}</small>
      </button>
    </li>)}</ol>
    {active && <MilestoneDetails {...active} snapshot={snapshot} cover={cover} byTask={byTask} onOpen={onOpen} onClose={()=>setSelected(undefined)}/>}
  </section>;
}
