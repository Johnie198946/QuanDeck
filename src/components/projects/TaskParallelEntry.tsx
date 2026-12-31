import {useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Snapshot,Task} from '../../data/types';
import type {ParallelPlan} from '../../data/parallelTask';
import {canPrepareTask} from '../../data/projections/taskExecutionActions';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {useTaskMaterialReview} from '../../../ui/workbench/worknote/TaskMaterialPicker';
import {ModalDialog} from '../ui/ModalDialog';
import {ParallelEntry} from './TaskComposer';
import {newParallelPlan} from './ParallelPlanEditor';
import {ParallelTaskSetup} from './ParallelTaskPanel';
import {useTaskAgents} from './useTaskAgents';

/** Start the existing task, keeping its inputs, deadline and note identity. */
type EntryProps={
  snapshot:Snapshot;task:Task;disabled?:boolean;preferred?:string;onStarted?:()=>void;label?:string;
};
export function useTaskParallelEntry({snapshot,task,preferred,onStarted}:EntryProps){
  const {toast}=useWorkdeck();
  const titleId=useId();
  const {available,runtime,defaultId}=useTaskAgents(snapshot);
  const review=useTaskMaterialReview();
  const [plan,setPlan]=useState<ParallelPlan>();
  const [busy,wait]=useState(false);
  const lock=useRef(false);
  const canStart=!!runtime.runParallelTask&&canPrepareTask(snapshot,task);
  async function open(){
    if(!canStart||lock.current||busy)return;
    lock.current=true;wait(true);
    try{
      if(await review.review(snapshot,[task],true))
        setPlan(newParallelPlan(available,preferred||task.plannedAgentId||defaultId));
    }catch(error){toast(error instanceof Error?error.message:'请核对任务素材。','error');}
    finally{wait(false);lock.current=false;}
  }
  const close=()=>setPlan(undefined);
  const dialog=<>
    {review.dialog}
    {plan&&createPortal(<ModalDialog className="qps-task-drawer" data-parallel="edit" aria-labelledby={titleId}
      initialFocus=".qf-agent" onDismiss={close} busy={busy}>
      <ParallelTaskSetup snapshot={snapshot} task={task} name={task.title} titleId={titleId}
        agents={available} plan={plan} change={setPlan} busy={busy} setBusy={wait} close={close}
        started={()=>{close();onStarted?.();}}/>
    </ModalDialog>,document.body)}
  </>;
  return {available,defaultId,canStart,busy,open,dialog};
}

export function TaskParallelEntry(props:EntryProps){
  const {available,canStart,busy,open,dialog}=useTaskParallelEntry(props);
  return <>
    {canStart&&<ParallelEntry agents={available} busy={props.disabled||busy} open={()=>void open()} label={props.label}/>}
    {dialog}
  </>;
}
