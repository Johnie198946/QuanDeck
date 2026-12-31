import type {ReactNode} from 'react';
import {AUTO_AGENT, TaskAgentPicker} from './TaskAgentPicker';
import {Icon} from '../ui/Icon';
import './task-composer.css';

export function TaskComposer({children,tools}:{children:ReactNode;tools:ReactNode}){
  return <section className="qh-task-goal">{children}<div className="qh-task-tools">{tools}</div></section>;
}

export function ParallelEntry({agents,busy,open,label}:{agents:ReadonlyMap<string,string>;busy?:boolean;open:()=>void;label?:string}){
  if(agents.size<2)return null;
  return <button type="button" className="qh-follow-team" disabled={busy} aria-label={label}
    title={'可选 '+Array.from(agents.values()).join('、')+'，共同交付一份结果'} onClick={open}>
    <Icon name="merge" size={15}/>并行分工</button>;
}

export function ExecutionPicker({available,defaultId,agentId,canAdjust,adjusting,busy,change,choices}:{
  available:ReadonlyMap<string,string>;defaultId:string;agentId:string;canAdjust:boolean;adjusting?:boolean;
  busy:boolean;change:(value:string)=>void;
  choices?:{label:string;personal?:string;save?:boolean;parallelLabel?:string};
}){
  const value=adjusting?'@adjust':agentId;
  const personal=value==='@me';
  const caption=adjusting?'并行分工':personal?choices?.personal:
    !value&&choices?.save?'仅保存任务':undefined;
  return <>
    <span className={'qh-task-route'+(choices?' qd-note-recipient':'')}>
      <TaskAgentPicker available={available} defaultId={defaultId}
        label={choices?.label??'执行方式'} value={value} change={change} busy={busy} placeholder={caption}/>
    </span>
    {choices?.personal&&<button type="button" className="qh-task-action" title={choices.personal} aria-label={choices.personal}
      aria-pressed={personal} disabled={busy} onClick={()=>change(personal?AUTO_AGENT:'@me')}><Icon name="user" size={16}/></button>}
    {choices?.save&&!!available.size&&<button type="button" className="qh-task-action" title="仅保存任务，稍后派发" aria-label="仅保存任务，稍后派发"
      aria-pressed={value===''} disabled={busy} onClick={()=>change(value===''?AUTO_AGENT:'')}><Icon name="bookmark" size={16}/></button>}
    {canAdjust&&!adjusting&&<ParallelEntry agents={available} label={choices?.parallelLabel} busy={busy} open={()=>change('@adjust')}/>}
  </>;
}
