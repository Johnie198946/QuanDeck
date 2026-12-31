import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {TaskDispositionDialog} from '../../src/components/projects/TaskDispositionButton';
import {AUTO_AGENT,PlannedOwnerPicker,plannedRecipient} from '../../src/components/projects/TaskAgentPicker';
import {useTaskAgents} from '../../src/components/projects/useTaskAgents';
import {canPlanOwner,type SubprojectEdit} from '../../src/data/subprojects';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import {moveTo,type WorkItem,type Lane} from '../../src/data/projections/projectWork';
import type {PlannedTask} from '../../src/data/projectPlanning';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';

type Destination={item:WorkItem};
type Target=Destination&(
  {type:'complete'|'reopen'|'block'|'phase'|'owner'}|
  {type:'details';reason:string}|
  {type:'plan';proposed?:PlannedTask}
);
type Props={target:Target;close:()=>void;open:(item:WorkItem)=>void;focus:(item:WorkItem)=>void};
type Setting='owner'|'phase'|'block';
const labels={
  owner:['调整任务负责人','保存分工','这里只保存分工。需要 Agent 开始执行时，请在任务中确认。'],
  phase:['移动到子项目','确认移动','任务的进展、排期和成果会保留。'],
  block:['标记受阻','标记受阻','写下需要解决的问题，方便下次继续。'],
};

function WorkSetting({item,type,close,focus}:{item:WorkItem;type:Setting;close:()=>void;focus:Props['focus']}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const {snapshot,project,task,state}=item;
  const {available,defaultId}=useTaskAgents(type==='owner'?snapshot:undefined);
  const [title,action,description]=labels[type];
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const original=type==='phase'?item.phase??'':type==='owner'?(task?.plannedAutomatic?AUTO_AGENT:task?.plannedAgentId??''):'';
  const [value,set]=useState(original);
  const invalid=type==='owner'&&!!value&&!available.has(value===AUTO_AGENT?defaultId:value);
  const pending=useRef(false);
  const key=useRef({value:'',id:''});
  async function save(){
    if(!state||!task||invalid||pending.current||value.trim()===original)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const base={taskId:task.id,expectedVersion:state.version};
      const planning={kind:'subproject' as const,expectedRevision:snapshot.projectPlanning?.revision??0};
      const change:SubprojectEdit=type==='phase'?{...planning,action:'move',id:value||undefined,taskId:task.id}:
        {...planning,...base,action:'assign',...plannedRecipient(value,defaultId)};
      if(value!==key.current.value)key.current={value,id:crypto.randomUUID()};
      const result=type==='block'?await api.collaborate({...base,projectId:project.id,type:'set_task_state',
        idempotencyKey:key.current.id,payload:{status:'blocked',reason:value.trim()}}):await api.updateProjectPlanning?.(project.id,change);
      if(!result?.ok)throw Error(result?.message||'未能保存，请重新核对任务。');
      close();
      toast(type==='block'?'已标记受阻':type==='owner'?'任务负责人已更新':'任务位置已更新');
      await refreshProjects().catch(()=>toast('请重新打开项目查看最新进度。','error'));
      focus(item);
    }catch(err){setError(err instanceof Error?err.message:'未能保存这次调整。');}
    finally{pending.current=false;setBusy(false);}
  }
  return <ConfirmDialog className="qpw-setting" title={title} text={description} subject={item.card.title} busy={busy}
    error={error} onClose={close} confirmLabel={busy?'正在保存…':action} confirmDisabled={invalid||value.trim()===original}
    onConfirm={()=>void save()}>
    {type==='block'?<textarea maxLength={2000} rows={3} disabled={busy} aria-label="受阻原因" placeholder="受阻原因"
      value={value} onChange={e=>set(e.target.value)}/>:
      type==='owner'?<PlannedOwnerPicker available={available} defaultId={defaultId} value={value} change={set} busy={busy}/>:
      <select value={value} disabled={busy} aria-label="所属子项目" onChange={e=>set(e.target.value)}>
        <option value="">项目直属任务</option>
        {snapshot.projectPlanning?.subprojects?.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}
      </select>}
    {type==='owner'&&!available.size&&<p>当前没有已连接的 Agent。</p>}
  </ConfirmDialog>;
}

function WorkDialog({target,open,close,focus}:Props){
  const {item,type}=target;
  const {snapshot,task}=item;
  const details=(reason:string)=><ConfirmDialog title="需要在任务中处理" text={reason} subject={item.card.title}
    confirmLabel="打开详情" onConfirm={()=>{close();open(item)}} onClose={close}/>;
  if(type==='details')return details(target.reason);
  if(!task)return details('请打开原始日程或笔记更新。');
  if(type==='complete'||type==='reopen')return <TaskDispositionDialog action={type} snapshot={snapshot} taskId={task.id}
    onClose={close} onSaved={()=>focus(item)}/>;
  if(type==='plan'){
    const branch=buildProjectBranches(snapshot).find(branch=>branch.taskId===task.id&&!branch.itemId);
    return branch?<ProjectSpacePlanning branch={branch} proposed={target.proposed} onClose={close}/>:details('原任务已变化，请重新核对。');
  }
  return <WorkSetting item={item} type={type} close={close} focus={focus}/>;
}

export function useWorkActions(items:WorkItem[],open:Props['open']){
  const {api,toast,refreshProjects}=useWorkdeck();
  const [target,show]=useState<Target>();
  const [busy,saving]=useState('');
  const pending=useRef(false);
  const root=useRef<HTMLDivElement>(null);
  function focus(item:WorkItem){
    requestAnimationFrame(()=>{
      const element=root.current?.querySelector<HTMLElement>('[data-work-key="'+CSS.escape(item.key)+'"] [data-open-work]');
      if(element)element.focus({preventScroll:true});
    });
  }
  async function move(item:WorkItem,lane:Lane){
    if(pending.current||target)return;
    const current=items.find(row=>row.key===item.key);
    if(!current||current.card.state!==item.card.state||current.state?.version!==item.state?.version){
      toast('任务已变化，请重新选择。','error');return;
    }
    const change=moveTo(current,lane);
    if(change.type==='unchanged')return;
    if(change.type!=='set'){show({item:current,...change} as Target);return;}
    if(!current.task||!current.state)return;
    pending.current=true;saving(item.key);
    try{
      const result=await api.collaborate({type:'set_task_state',projectId:current.project.id,taskId:current.task.id,
        expectedVersion:current.state.version,idempotencyKey:crypto.randomUUID(),payload:{status:change.status}});
      if(!result.ok)throw Error(result.message||'未能更新任务。');
      toast(change.status==='running'?'任务已开始':'任务已移回待开始');
      await refreshProjects().catch(()=>toast('请重新打开项目查看最新进度。','error'));
      focus(current);
    }catch(err){
      toast(err instanceof Error?err.message:'未能更新，请重试。','error');
      await refreshProjects().catch(()=>{});
    }finally{pending.current=false;saving('');}
  }
  function plan(item:WorkItem,proposed?:PlannedTask){
    if(!item.task)return open(item);
    show({type:'plan',item,proposed});
  }
  function owner(item:WorkItem){
    if(item.task&&canPlanOwner(item.snapshot,item.task.id))show({type:'owner',item});
    else open(item);
  }
  function phase(item:WorkItem){show({type:'phase',item});}
  const dialog=target&&createPortal(<WorkDialog target={target} close={()=>show(undefined)} open={open} focus={focus}/>,document.body);
  return {root,move,busy,plan,open,phase,owner,dialog};
}
export type WorkActions=ReturnType<typeof useWorkActions>;
