import {useState} from 'react';
import type {Session} from '../../data/types';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';

/** Choosing a provider and actually sending material are separate actions.
 * No switcher is rendered when the current agent is the only one available. */
export function TaskHandoff({agents,session,busy,transfer}:{
  agents:ReadonlyMap<string,string>;session:Session;busy:boolean;transfer:(id:string)=>void;
}) {
  const [choice,select]=useState('');
  const targets=Array.from(agents).filter(([id])=>id!==session.agentId);
  const preferred=session.runtime?.connection.tool==='codex' ? targets.find(([id])=>id==='antigravity') : undefined;
  const target=targets.find(([id])=>id===choice)??preferred??targets[0];
  if (!target || session.linkedAsHistory || session.runtime?.request || session.runtime?.controlPending ||
      !['rejected','acknowledged'].includes(session.dispatchPhase??'')) return null;
  const [id,name]=target;
  return <div className="qf-handoff">
    <button type="button" disabled={busy} onClick={()=>transfer(id)} aria-label={'让 '+name+' 接手'}
      title="核对原执行停止后，将任务资料、已完成的工作和项目记忆交给这位 Agent">
      <AgentLogo agent={{id,name,color:'var(--qr-muted)'}} size={18}/>
      {busy?'正在处理…':'让 '+name+' 接手'}
    </button>
    {targets.length>1 && <label className="qf-switch"><Icon name="chevron-down" size={15}/>
      <select disabled={busy} aria-label="选择接手 Agent" value={id} onChange={e=>select(e.target.value)}>
        {targets.map(([id,name])=><option value={id} key={id}>{name}</option>)}
      </select>
    </label>}
  </div>;
}
