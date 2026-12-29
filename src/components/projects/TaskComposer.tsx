import type {ReactNode} from 'react';
import {AgentLogo} from '../ui/AgentLogo';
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

export function ExecutionPicker({available,agentId,canAdjust,adjusting,busy,change,allowPlan=true,choices}:{
  available:ReadonlyMap<string,string>;agentId:string;canAdjust:boolean;adjusting?:boolean;
  busy:boolean;change:(value:string)=>void;allowPlan?:boolean;
  choices?:{label:string;personal?:string;save?:boolean;automatic?:boolean;parallelLabel?:string;menuOnly?:boolean};
}){
  if(!choices&&!canAdjust&&!adjusting&&available.size===1&&!agentId)return <span className="qh-task-direct">{[...available.values()][0]}</span>;
  const value=adjusting?'@adjust':agentId;
  const auto=choices?'@auto':'';
  const who=available.get(value);
  const staleAuto=value==='@auto'&&!choices?.automatic;
  const missingTeam=value==='@adjust'&&!adjusting;
  const label=missingTeam?'选择执行方式':staleAuto?'连接已变化':adjusting?'并行分工':value===auto?'自动安排':value==='@me'?choices?.personal:
    value?who||'连接已变化':available.size?'仅保存任务':'暂无可用 Agent';
  return <><label className={'qh-task-route'+(choices?' qd-note-recipient':'')}>
    {who&&choices?<AgentLogo size={18} agent={{id:value,name:who,color:'var(--qr-muted)'}}/>:
      <Icon name={value==='@me'?'user':value===''&&choices?'bookmark':'merge'} size={15}/>}
    <span>{label}</span>
    <Icon name="chevron-down" size={13}/>
    <select data-parallel-entry aria-label={choices?.label??'执行方式'} value={value} disabled={busy} onChange={e=>change(e.target.value)}>
      {choices?.personal&&<option value="@me">{choices.personal}</option>}
      {missingTeam&&<option disabled value="@adjust">选择执行方式</option>}
      {staleAuto&&<option value="@auto" disabled>连接已变化</option>}
      {(!choices||choices.automatic)&&<option value={auto}>自动安排</option>}
      {!missingTeam&&(canAdjust||adjusting)&&<option disabled={!allowPlan} value="@adjust">并行分工 · 汇总为一份结果</option>}
      {choices?.save&&<option value="">{available.size?'仅保存任务，稍后派发':'暂无可用 Agent'}</option>}
      {value&&value!=='@me'&&value!=='@adjust'&&value!=='@auto'&&!who&&<option value={value} disabled>连接已变化</option>}
      {Array.from(available,([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>
  </label>
  {canAdjust&&!adjusting&&!choices?.menuOnly&&<ParallelEntry agents={available} label={choices?.parallelLabel} busy={busy||!allowPlan} open={()=>change('@adjust')}/>}</>;
}
