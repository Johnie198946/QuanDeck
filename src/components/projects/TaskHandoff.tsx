import {useState} from 'react';
import type {Agent,Session} from '../../data/types';
import {TaskAgentPicker} from './TaskAgentPicker';

/** Choosing a provider and actually sending material are separate actions.
 * No switcher is rendered when the current agent is the only one available. */
export function TaskHandoff({agents,identities,session,busy,transfer,value,onChange}:{
  agents:ReadonlyMap<string,string>;identities:Agent[];session:Session;busy:boolean;transfer:(id:string)=>void;
  value?:string;onChange?:(id:string)=>void;
}) {
  const [local,select]=useState('');
  const choice=value ?? local;
  const targets=Array.from(agents).filter(([id])=>id!==session.agentId);
  // Once the user has picked someone, losing that connection must not turn
  // the very same button into permission to send the task to another account.
  const target=choice ? targets.find(([id])=>id===choice) : targets[0];
  if (!targets.length || session.linkedAsHistory || session.runtime?.request || Object.keys(session.runtime?.requests??{}).length || session.runtime?.controlPending ||
      !['rejected','acknowledged'].includes(session.dispatchPhase??'')) return null;
  const [id,name]=target ?? ['',''];
  const label=target?'让 '+name+' 接手':'重新选择接手人';
  return <div className="qf-handoff">
    <TaskAgentPicker available={Object.assign(new Map(targets),{identities})} value={id} change={onChange??select}
      label="选择接手 Agent" busy={busy} placeholder="重新选择接手人"/>
    <button type="button" disabled={busy||!target} onClick={()=>transfer(id)} aria-label={label}
      title="核对原执行停止后，将任务资料、已完成的工作和项目记忆交给这位 Agent">
      {busy?'正在处理…':'接手'}
    </button>
  </div>;
}
