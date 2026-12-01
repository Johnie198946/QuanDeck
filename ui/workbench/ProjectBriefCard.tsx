import {useRef,useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot} from '../../src/data/types';
import type {BriefConversation} from '../../src/data/projectBriefConversation';

export function ProjectBriefCard({proposal,snapshot,scope,applied,onApplied}:{proposal:Extract<BriefConversation,{kind:'proposal'}>;
  snapshot:Snapshot;scope?:string;applied?:string;onApplied:(taskId:string)=>Promise<void>}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const tasks=Object.values(snapshot.tasks).filter(task=>!snapshot.collaboration?.tasks[task.id]?.archived);
  const [selected,select]=useState(scope && tasks.some(task=>task.id===scope) ? scope : tasks.length===1 ? tasks[0].id : tasks.length ? '' : 'new');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const pending=useRef(false), committed=useRef<string|undefined>(undefined);
  async function apply(){
    if(pending.current || !selected)return;
    pending.current=true;setBusy(true);setError('');
    try {
      const project=snapshot.project.id, task=snapshot.tasks[selected];
      let taskId=committed.current;
      if(!taskId && selected==='new'){
        const result=await api.createTaskWithAttachments(proposal.title,[],project,undefined,'manual',proposal.fields);
        if(!result.ok || !result.taskId)throw Error(result.message || '任务未能创建。');
        taskId=result.taskId;
      }else if(!taskId && task){
        await api.saveTaskBrief(project,task.id,proposal.fields,task.brief);
        taskId=task.id;
      }
      if(!taskId)throw Error('原任务已移除，请选择其他任务。');
      committed.current=taskId;
      await onApplied(taskId);
      toast('任务字段已保存');
      void refreshProjects().catch(()=>{});
    }catch(cause){setError(cause instanceof Error ? cause.message : '保存失败，请重试。');}
    finally{pending.current=false;setBusy(false);}
  }
  return <section className="qpc-brief-card" aria-label="任务字段建议">
    <h3>{proposal.title}</h3>
    <dl>
      {([['背景',proposal.fields.background],['方案',proposal.fields.plan],['输出物',proposal.fields.deliverable]]).map(([label,text])=><div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}
      <div><dt>验收标准</dt><dd><ul>{proposal.fields.criteria.map((text,index)=><li key={index}>{text}</li>)}</ul></dd></div>
    </dl>
    {applied ? <p role="status">已保存到任务</p> : <footer>
      <label>应用到<select value={selected} disabled={busy || !!committed.current} onChange={event=>select(event.currentTarget.value)}>
        <option value="">选择项目任务</option>
        {tasks.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}
        <option value="new">新建任务</option>
      </select></label>
      <button type="button" className="qd-btn primary" disabled={busy || !selected} onClick={()=>void apply()}>{busy?'正在保存…':'应用任务字段'}</button>
    </footer>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
