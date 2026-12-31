import {useState} from 'react';
import type {SubprojectPlan} from '../../data/subprojects';
import {AUTO_AGENT,PlannedOwnerPicker,type TaskRoster} from './TaskAgentPicker';
import {Icon} from '../ui/Icon';

type Groups=SubprojectPlan['groups'];
export function OutlineTree({groups,change,available,defaultId,busy}:{groups:Groups;change:(next:Groups)=>void;available:TaskRoster;defaultId:string;busy:boolean}){
  const [undo,remember]=useState<Groups>();
  const blank=()=>({title:'',goal:'',owner:'me' as const});
  const edit=(update:(next:Groups)=>void,removing=false)=>{
    const next=structuredClone(groups);
    remember(removing?groups:undefined);
    update(next);change(next);
  };
  const count=groups.reduce((n,g)=>n+g.tasks.length,0);
  return <fieldset className="qo-tree" disabled={busy} aria-label="编辑子项目和任务">
    <div className="qo-tree-lead">
      <strong>分工与成果</strong>
      {undo?<button type="button" onClick={()=>{change(undo);remember(undefined);}}>撤销移除</button>:
        <span><Icon name="pencil" size={13}/>点击文字即可修改</span>}
    </div>
    {groups.map((group,i)=><section key={i}>
      <header><span>{i+1}</span>
        <input aria-label={'子项目名称 '+(i+1)} placeholder="子项目名称" maxLength={80}
          value={group.name} onChange={e=>edit(next=>{next[i].name=e.target.value;})}/>
        <button className="qo-icon" aria-label={'移除子项目 '+(group.name||i+1)} type="button"
          onClick={()=>edit(next=>{next.splice(i,1);},true)}><Icon name="trash" size={15}/></button>
      </header>
      <ol>{group.tasks.map((task,j)=>{
        const number=(i+1)+'.'+(j+1);
        return <li key={j}>
          <input aria-label={'任务名称 '+number} placeholder="任务名称" maxLength={160} value={task.title} onChange={e=>edit(next=>{next[i].tasks[j].title=e.target.value;})}/>
          <PlannedOwnerPicker available={available} defaultId={defaultId} label={'负责人 '+number} busy={busy}
            value={task.owner==='me'?'':task.agentId??AUTO_AGENT} change={value=>edit(next=>{
              const row=next[i].tasks[j];
              row.owner=value?'agent':'me';
              if(value&&value!==AUTO_AGENT)row.agentId=value;
              else delete row.agentId;
            })}/>
          <button type="button" className="qo-icon" aria-label={'移除任务 '+number} onClick={()=>edit(next=>{next[i].tasks.splice(j,1);},true)}><Icon name="close" size={15}/></button>
          <div className="qo-fields">
            <label>任务目标<textarea aria-label={'完成条件 '+number} rows={1} placeholder="要解决什么问题？" maxLength={1800}
              value={task.goal} onChange={e=>edit(next=>{next[i].tasks[j].goal=e.target.value;})}/></label>
            <label>预期成果<textarea aria-label={'预期成果 '+number} rows={1} placeholder="希望拿到什么？" maxLength={600}
              value={task.deliverable??''} onChange={e=>edit(next=>{next[i].tasks[j].deliverable=e.target.value;})}/></label>
            <label>验收标准<textarea aria-label={'验收标准 '+number} rows={1} placeholder="每行写一项检查条件" maxLength={1805}
              value={task.criteria?.join('\n')??''} onChange={e=>edit(next=>{next[i].tasks[j].criteria=e.target.value.split('\n');})}/></label>
          </div>
        </li>;
      })}</ol>
      <button type="button" className="qo-add" disabled={count>=64} onClick={()=>edit(next=>{next[i].tasks.push(blank());})}><Icon name="plus" size={14}/>添加任务</button>
    </section>)}
    <button className="qo-add" type="button" disabled={groups.length>=16||count>=64} onClick={()=>edit(next=>{next.push({name:'',tasks:[blank()]});})}><Icon name="plus" size={14}/>添加子项目</button>
  </fieldset>;
}
