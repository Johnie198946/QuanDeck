import {useEffect,useRef,useState} from 'react';
import {MAX_PARTICIPANTS,validateParallelPlan,type ParallelPlan} from '../../data/parallelTask';
import {ParallelFlow,type FlowNode} from './ParallelFlow';
import {Icon} from '../ui/Icon';
import './parallel-task.css';

type Choices=ReadonlyMap<string,string>;
const suggestions=[
  '按用户要求完成主要交付，说明依据和验证结果。',
  '核查事实和可行性，指出风险与替代方案。',
  '从成本和资源角度评估，列出需要确认的假设。',
  '从使用者角度检查遗漏，给出验收步骤。',
];

// Remember edits only for the lifetime of this task and the current project.
// The editor validates a restored team against the live connections.
export function useResumeParallelPlan(plan?:ParallelPlan,project?:string){
  const previous=useRef<{project?:string;plan:ParallelPlan}>(undefined);
  useEffect(()=>{
    if(plan)previous.current={project,plan};
    else if(previous.current?.project!==project)previous.current=undefined;
  },[plan,project]);
  return (agents:Choices,preferred?:string)=>{
    const saved=previous.current;
    return saved&&saved.project===project?saved.plan:newParallelPlan(agents,preferred);
  };
}

export function newParallelPlan(agents:Choices,preferred?:string):ParallelPlan {
  const ids=Array.from(agents.keys());
  const coordinatorId=preferred && agents.has(preferred)?preferred:ids[0] || '';
  return {coordinatorId,assignments:[coordinatorId,ids.find(id=>id!==coordinatorId) || '']
    .map((agentId,i)=>({agentId,instruction:suggestions[i]}))};
}

export function parallelPlanIssue(plan:ParallelPlan,agents:Choices) {
  if (agents.size<2) return '还需要一个可执行任务的 Agent。请到「设置 → Agent 管理」连接。';
  if (!agents.has(plan.coordinatorId)) return '请选择已连接的主 Agent。';
  if (plan.assignments.some(row=>!agents.has(row.agentId))) return '有连接已变化，请重新选择 Agent。';
  try { validateParallelPlan(plan); }
  catch(error){return error instanceof Error?error.message:'请核对分工。';}
}

const roles=['主要交付','独立复核','成本评估','验收检查'];
export function assignmentLabel(instruction:string) {
  const role=roles[suggestions.indexOf(instruction)];
  return role || instruction.trim().split(/[，。\n、]/u)[0] || '编辑分工';
}

export function ParallelPlanEditor({agents,plan,change,busy}:{
  agents:Choices; plan:ParallelPlan; change:(next:ParallelPlan)=>void; busy:boolean;
}) {
  const {assignments,coordinatorId}=plan;
  const [editing,edit]=useState<number>();
  const [announcement,say]=useState('');
  const root=useRef<HTMLFieldSetElement>(null);
  useEffect(()=>{
    if(editing!==undefined)root.current?.querySelector('.qf-editor')?.scrollIntoView({block:'nearest'});
  },[editing]);
  // A removed member is never drawn, even for an already-open draft. Keep
  // the requested roles until the user explicitly reviews a new roster.
  const free=Array.from(agents.keys()).filter(id=>!assignments.some(row=>row.agentId===id));
  const choices=[...assignments.map(m=>m.agentId),...free].slice(0,MAX_PARTICIPANTS);
  const nodes:FlowNode[]=choices.map((agentId,i)=>{
    const row=assignments[i],lead=coordinatorId===agentId;
    return {key:agentId,name:agents.get(agentId)||'更换 Agent',agentId,lead,
      caption:row?assignmentLabel(row.instruction):'点击加入',state:row?'selected':'available'};
  });
  const row=editing!==undefined?assignments[editing]:undefined;
  const focus=(i:number)=>requestAnimationFrame(()=>root.current?.querySelectorAll<HTMLButtonElement>('.qf-agent')[i]?.focus({preventScroll:true}));
  const select=(i:number)=>{
    say('');
    if (!assignments[i]) {
      const agentId=choices[i];
      const instruction=suggestions.find(s=>!assignments.some(m=>m.instruction===s))||'';
      change({...plan,assignments:[...assignments,{agentId,instruction}]});
      edit(assignments.length);
    } else edit(editing===i?undefined:i);
  };
  const lead=(agentId:string)=>{
    change({...plan,coordinatorId:agentId});
    say('已由 '+agents.get(agentId)+' 担任主 Agent');
  };
  const swap=(i:number,agentId:string)=>{
    const prior=assignments[i].agentId;
    const next=assignments.map((m,j)=>j===i?{...m,agentId}:m.agentId===agentId?{...m,agentId:prior}:m);
    const coordinator=!agents.has(coordinatorId)&&coordinatorId===prior?agentId:coordinatorId;
    change({coordinatorId:coordinator,assignments:next});
    say(agents.get(agentId)+' 已接下「'+assignmentLabel(assignments[i].instruction)+'」');
  };
  const drop=(from:number,to:number)=>{
    if (from<0 || to<0) {
      const i=Math.max(from,to),agentId=choices[i];
      if(!assignments[i]) {
        const instruction=suggestions.find(s=>!assignments.some(m=>m.instruction===s))||'';
        if(to<0)lead(agentId);
        else {change({...plan,assignments:[...assignments,{agentId,instruction}]});say(agents.get(agentId)+' 已加入，负责'+assignmentLabel(instruction));}
      } else lead(agentId);
    } else if (assignments[to]) swap(to,choices[from]);
    else swap(from,choices[to]);
    edit(undefined);
  };
  const remove=(i:number)=>{
    const next=assignments.filter((_,j)=>i!==j);
    change({assignments:next,coordinatorId});
    say('已移除 '+nodes[i].name);
    edit(undefined);
    focus(Math.min(i,next.length-1));
  };
  if(assignments.some(row=>!agents.has(row.agentId)))return <fieldset className="qd-parallel" disabled={busy}>
    <p role="status">{agents.size<2?'连接不足，请返回选择单人执行或重新连接 Agent。':'连接已变化，请为以下分工重新选择执行者。'}</p>
    {assignments.map((member,i)=>!agents.has(member.agentId)&&<div key={i} className="qf-editor-bar">
      <span>{assignmentLabel(member.instruction)}{coordinatorId===member.agentId&&' · 兼任主 Agent'}</span>
      <select aria-label={'替换分工 '+(i+1)+' 的执行者'} value="" disabled={!free.length} onChange={e=>swap(i,e.target.value)}>
        <option disabled value="">待选择</option>
        {free.map(id=><option key={id} value={id}>{agents.get(id)}</option>)}
      </select>
      {assignments.length>1&&<button type="button" className="qd-parallel-action" onClick={()=>remove(i)}>移除这份分工</button>}
    </div>)}
  </fieldset>;
  return <><fieldset className="qd-parallel qd-parallel-edit" disabled={busy} ref={root} aria-label="分工安排">
    <ParallelFlow nodes={nodes} busy={busy} selected={editing} onSelect={select} onDrop={drop}
      onMaster={()=>root.current?.querySelector<HTMLSelectElement>('.qd-master-choice select')?.focus()}
      title={'已选 '+assignments.length+' 位'} detail="每份最多 3 轮"/>
    <div className="qd-master-choice"><label className="qf-switch">
      <Icon name="star" size={14}/>主 Agent · {agents.get(coordinatorId)||'请选择'}<Icon name="chevron-down" size={13}/>
      <select aria-label="主 Agent" value={coordinatorId} onChange={e=>lead(e.target.value)}>
        {!agents.has(coordinatorId)&&<option value={coordinatorId} disabled>请选择</option>}
        {Array.from(agents,([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </label></div>
    <div className="qf-config">
      {row && editing!==undefined?<div className="qf-editor" key={editing}>
        <div className="qf-editor-bar">
          <label className="qf-switch">{agents.get(row.agentId)||'更换 Agent'}<Icon name="chevron-down" size={13}/>
            <select aria-label={'分工 '+(editing+1)+' 的 Agent'} value={row.agentId} onChange={e=>swap(editing,e.target.value)}>
              {!agents.has(row.agentId) && <option value={row.agentId} disabled>请选择</option>}
              {Array.from(agents,([id,name])=><option key={id} value={id} disabled={id!==row.agentId && assignments.some(m=>m.agentId===id)}>{name}</option>)}
            </select>
          </label>
          {row.agentId===coordinatorId?<span className="qf-owner"><Icon name="star" size={14}/>兼任主 Agent</span>:
            <button className="qd-parallel-action" type="button" onClick={()=>lead(row.agentId)}>设为主 Agent</button>}
          <span className="qf-spacer"/>
          {assignments.length>1 && <button type="button" className="qd-parallel-action" aria-label={'移除分工 '+(editing+1)}
            onClick={()=>remove(editing)}>移除</button>}
          <button className="qd-parallel-action" type="button" aria-label="收起分工" onClick={()=>{edit(undefined);focus(editing);}}>
            <Icon name="check" size={16}/>完成</button>
        </div>
        <textarea aria-label={'分工 '+(editing+1)+' 的要求'} maxLength={1200} rows={1} required value={row.instruction}
          placeholder="希望这位 Agent 负责什么？" onChange={e=>{
            const instruction=e.target.value;
            change({...plan,assignments:assignments.map((m,i)=>i===editing?{...m,instruction}:m)});
          }}/>
      </div>:<div className="qf-advice"><span role="status" className="qf-speak">{announcement}</span><span>点头像改分工 · 拖到中心设为主 Agent</span>
        {agents.size>MAX_PARTICIPANTS && assignments.length<MAX_PARTICIPANTS && <label className="qf-switch">更多 Agent<Icon name="plus" size={14}/>
          <select aria-label="添加其他 Agent" value="" onChange={e=>{
            change({...plan,assignments:[...assignments,{agentId:e.target.value,instruction:suggestions.find(s=>!assignments.some(m=>m.instruction===s))||''}]});
            edit(assignments.length);
          }}><option value="" disabled>选择 Agent</option>
          {free.map(id=><option key={id} value={id}>{agents.get(id)}</option>)}</select>
        </label>}
      </div>}
    </div>
  </fieldset>
    <details className="qd-parallel-context qf-routing-summary">
      <summary><Icon name="folder" size={14}/>项目记忆<Icon name="chevron-down" size={13}/></summary>
      <p>{agents.get(coordinatorId)} 负责理解原始要求、调度、评估和交付。各份分工只接收项目记忆和主 Agent 指令，每轮使用独立会话，最多执行三轮。</p>
    </details>
  </>;
}
