import {useLayoutEffect,useRef,useState} from 'react';
import {TaskExecutionButton} from '../../../ui/workbench/TaskExecutionButton';
import {fixedTaskAgent} from '../../data/taskRouting';
import {parallelScope} from '../../data/parallelTask';
import type {ProjectBranch} from '../../data/projections/projectBranches';
import type {Snapshot} from '../../data/types';
import {AUTO_AGENT} from '../projects/TaskAgentPicker';
import {ExecutionPicker} from '../projects/TaskComposer';
import {useTaskParallelEntry} from '../projects/TaskParallelEntry';
import {Icon} from '../ui/Icon';

export function AgendaTaskAction({snapshot,branch,openTask,entryTitle}:{
  snapshot:Snapshot;branch:ProjectBranch;openTask:()=>void;entryTitle:string;
}){
  const {task}=branch;
  const [draft,setDraft]=useState<{agent:string;recipient:string;scope:string;connection?:string}>();
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const form=useRef<HTMLDivElement>(null);
  const expanded=!!draft;
  useLayoutEffect(()=>{
    if(expanded)form.current?.querySelector<HTMLElement>('select, .qa-cancel')?.focus({preventScroll:true});
  },[expanded]);
  const {available,defaultId,canStart,busy:planning,open,dialog}=useTaskParallelEntry({
    snapshot,task,preferred:draft?.agent,onStarted:openTask,
  });
  const fixed=fixedTaskAgent(task);
  const pending=busy||planning;
  function cancel(){
    setDraft(undefined);fail('');
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  function choose(agent:string){
    fail('');
    const recipient=agent||defaultId;
    setDraft({agent,recipient,scope:parallelScope(snapshot,task),connection:snapshot.runtimeConnections?.[recipient]?.connectionId});
  }
  if(!draft){
    if(!available.size)return null;
    return <button className="qa-primary" ref={trigger} type="button" disabled={pending} aria-expanded={false}
      onClick={()=>choose(fixed||'')}><Icon name="plane" size={15}/>派任务</button>;
  }
  const changed=draft.scope!==parallelScope(snapshot,task);
  const missing=!available.has(draft.recipient)||(!draft.agent&&draft.recipient!==defaultId)||
    draft.connection!==snapshot.runtimeConnections?.[draft.recipient]?.connectionId;
  return <div className="qa-dispatch" ref={form} role="group" aria-label="派任务" onKeyDown={event=>{
    if(event.key!=='Escape'||event.nativeEvent.isComposing||event.defaultPrevented||!event.currentTarget.contains(event.target as Node))return;
    event.stopPropagation();event.preventDefault();
    if(!pending)cancel();
  }}>
    {task.title!==entryTitle&&<span className="qa-target">派发任务《{task.title}》</span>}
    <div className="qa-recipient">
      <span>执行人</span>
      <ExecutionPicker available={available} defaultId={defaultId} agentId={draft.agent||AUTO_AGENT} busy={pending||changed}
        choices={{label:'选择执行 Agent'}} canAdjust={canStart&&available.size>1}
        change={value=>value==='@adjust'?void open():choose(value===AUTO_AGENT?'':value)}/>
    </div>
    <button type="button" className="qa-cancel" disabled={pending} onClick={cancel}>取消</button>
    <TaskExecutionButton snapshot={snapshot} branch={branch} agentChoice={draft.agent} agents={available}
      confirmStart editing={pending||changed||missing} onSetup={fail} onExecuting={wait} clearAgentChoice={cancel}/>
    {(error||changed||missing)&&<span role="alert">{changed?'任务或素材已变化，请取消后重新核对。':
      missing?'连接已变化，请重新选择执行人。':error}
      {error&&<button type="button" className="qd-link" onClick={openTask}>打开任务</button>}
    </span>}
    {dialog}
  </div>;
}
