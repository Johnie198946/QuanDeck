import type {SubprojectPlan} from '../../data/subprojects';
import {Icon} from '../ui/Icon';

type Groups=SubprojectPlan['groups'];
export function OutlineTree({groups,change,agent,busy}:{groups:Groups;change:(next:Groups)=>void;agent:string;busy:boolean}){
  const blank=()=>({title:'',goal:'',owner:'me' as const});
  const edit=(update:(next:Groups)=>void)=>{
    const next=structuredClone(groups);update(next);change(next);
  };
  const count=groups.reduce((n,g)=>n+g.tasks.length,0);
  return <fieldset className="qo-tree" disabled={busy} aria-label="编辑子项目和任务">
    {groups.map((group,i)=><section key={i}>
      <header><span>{i+1}</span>
        <input aria-label={'子项目名称 '+(i+1)} placeholder="子项目名称" maxLength={80}
          value={group.name} onChange={e=>edit(next=>{next[i].name=e.target.value;})}/>
        <button className="qo-icon" aria-label={'移除子项目 '+(group.name||i+1)} type="button"
          onClick={()=>edit(next=>{next.splice(i,1);})}><Icon name="trash" size={15}/></button>
      </header>
      <ol>{group.tasks.map((task,j)=>{
        const number=(i+1)+'.'+(j+1);
        return <li key={j}>
          <input aria-label={'任务名称 '+number} placeholder="任务名称" maxLength={160} value={task.title} onChange={e=>edit(next=>{next[i].tasks[j].title=e.target.value;})}/>
          <select aria-label={'负责人 '+number} value={task.owner} data-owner={task.owner} onChange={e=>edit(next=>{next[i].tasks[j].owner=e.target.value==='me'?'me':'agent';})}>
            <option value="me">我</option><option value="agent">{agent}</option>
          </select>
          <button type="button" className="qo-icon" aria-label={'移除任务 '+number} onClick={()=>edit(next=>{next[i].tasks.splice(j,1);})}><Icon name="close" size={15}/></button>
          <textarea aria-label={'完成条件 '+number} rows={1} placeholder="用什么结果确认完成？" maxLength={1800}
            value={task.goal} onChange={e=>edit(next=>{next[i].tasks[j].goal=e.target.value;})}/>
        </li>;
      })}</ol>
      <button type="button" className="qo-add" disabled={count>=64} onClick={()=>edit(next=>{next[i].tasks.push(blank());})}><Icon name="plus" size={14}/>添加任务</button>
    </section>)}
    <button className="qo-add" type="button" disabled={groups.length>=16||count>=64} onClick={()=>edit(next=>{next.push({name:'',tasks:[blank()]});})}><Icon name="plus" size={14}/>添加子项目</button>
  </fieldset>;
}
