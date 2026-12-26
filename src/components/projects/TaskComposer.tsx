import type {ReactNode} from 'react';
import {Icon} from '../ui/Icon';
import './task-composer.css';

export function TaskComposer({children,tools}:{children:ReactNode;tools:ReactNode}){
  return <section className="qh-task-goal">{children}<div className="qh-task-tools">{tools}</div></section>;
}

export function ExecutionPicker({available,agentId,canAdjust,adjusting,busy,change,allowPlan=true}:{
  available:ReadonlyMap<string,string>;agentId:string;canAdjust:boolean;adjusting?:boolean;
  busy:boolean;change:(value:string)=>void;allowPlan?:boolean;
}){
  if(!canAdjust&&!adjusting&&available.size===1&&!agentId)return <span className="qh-task-direct">{[...available.values()][0]}</span>;
  return <label className="qh-task-route">
    <Icon name="merge" size={15}/>
    <span>{adjusting?'并行分工':agentId?available.get(agentId)||'连接已变化':'自动安排'}</span>
    <Icon name="chevron-down" size={13}/>
    <select aria-label="执行方式" value={adjusting?'@adjust':agentId} disabled={busy} onChange={e=>change(e.target.value)}>
      <option value="">自动安排</option>
      {(canAdjust||adjusting)&&<option disabled={!allowPlan} value="@adjust">并行分工 · 汇总为一份结果</option>}
      {Array.from(available,([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>
  </label>;
}
