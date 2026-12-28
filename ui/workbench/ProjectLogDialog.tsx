import {useRef,useState} from 'react';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {ModalDialog,DialogCloseButton} from '../../src/components/ui/ModalDialog';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot} from '../../src/data/types';
import type {ManagementAgenda} from '../../src/data/projections/projectManagement';
import {logKinds,type LogKind,type ProjectLogEntry,type ProjectLogFields,type ProjectLogEdit} from '../../src/data/projectLog';
import {ReviewDatePicker} from './ReviewDatePicker';

export const logIcons:Record<LogKind,IconName>={risk:'alert',issue:'x-circle',decision:'help-circle',change:'merge'};
const suggestions={
  risk:['可能发生什么？','怎样预防或应对？','风险如何消除或接受？'],
  issue:['遇到了什么问题？','下一步怎样解决？','怎样解决的？'],
  decision:['需要确定什么？','候选方案与取舍','最终决定与依据'],
  change:['希望调整什么？','原方案和建议调整','采纳或拒绝的内容及原因'],
};

export function ProjectLogDialog({snapshot,agenda,entry,initialKind='risk',onClose}:{
  snapshot:Snapshot;agenda:ManagementAgenda;initialKind?:LogKind;entry?:ProjectLogEntry;onClose:()=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [base]=useState(()=>({revision:snapshot.projectPlanning?.revision??0,id:entry?.id??crypto.randomUUID(),entry}));
  const [fields,update]=useState<ProjectLogFields>(entry??{kind:initialKind,subject:'',owner:'',impact:'',action:''});
  const [resolving,resolve]=useState(false);
  const [resolution,conclude]=useState('');
  const [busy,save]=useState(false),[error,fail]=useState('');
  const [calendar,chooseDate]=useState(false);
  const date=useRef<HTMLButtonElement>(null),lock=useRef(false);
  const closed=!!base.entry?.resolution;
  const history=snapshot.projectPlanning?.log?.filter(item=>item.id===base.id).slice(0,-1).reverse()??[];
  const labels=suggestions[fields.kind];
  const title=closed?'处理结果':resolving?'记录处理结果':base.entry?'编辑跟进事项':'添加跟进事项';
  async function submit() {
    if(lock.current||!api.updateProjectPlanning)return;
    lock.current=true;save(true);fail('');
    try{
      const shared={kind:'log' as const,expectedRevision:base.revision,id:base.id};
      const edit:ProjectLogEdit=base.entry&&(closed||resolving)?
        {...shared,previousEventId:base.entry.eventId,...(closed?{operation:'reopen'}:{operation:'resolve',resolution,...(fields!==base.entry&&{fields})})}:
        {...shared,operation:'save',fields,previousEventId:base.entry?.eventId};
      const result=await api.updateProjectPlanning(snapshot.project.id,edit);
      if(!result.ok)throw Error(result.message||'保存失败。');
      try{await refreshProjects();}catch{toast('记录已保存，列表刷新失败。','error');}
      onClose();
    }catch(cause){fail(cause instanceof Error?cause.message:'暂时没有保存。');}
    finally{lock.current=false;save(false);}
  }
  return <ModalDialog className="qpm-dialog" aria-label={title} onDismiss={onClose} busy={busy} initialFocus={closed?'[data-qd-dismiss]':'input'}>
    <form onSubmit={e=>{e.preventDefault();void submit();}}>
      <header><div><small>{snapshot.project.name}</small><h2>{title}</h2></div><DialogCloseButton label="关闭跟进事项" disabled={busy} onClick={onClose}/></header>
      <div className="qpm-form-body">
        {closed||resolving?<div className="qpm-log-summary">
          <strong>{fields.subject}</strong>
          <p>{[fields.owner,fields.due].filter(Boolean).join(' · ')}</p>
          {fields.impact&&<p>影响范围 · {fields.impact}</p>}
          {fields.action&&<p>原定措施 · {fields.action}</p>}
          {closed?<p>处理结果 · {base.entry?.resolution}</p>:
            <label>{labels[2]}<textarea required autoFocus maxLength={1000} rows={4} value={resolution} onChange={e=>conclude(e.target.value)}/></label>}
        </div>:<>
          <div className="qpm-log-kinds" role="group" aria-label="事项类型">
            {(Object.keys(logKinds) as LogKind[]).map(kind=><button key={kind} type="button" data-kind={kind}
              aria-pressed={fields.kind===kind} onClick={()=>update({...fields,kind})}>
              <Icon name={logIcons[kind]} size={19}/>{logKinds[kind]}</button>)}
          </div>
          <label>事项<input placeholder={labels[0]} required maxLength={160} value={fields.subject} onChange={e=>update({...fields,subject:e.target.value})}/></label>
          <label>影响范围<textarea placeholder="哪些交付、时间或资源会受影响？" rows={2} maxLength={600} value={fields.impact} onChange={e=>update({...fields,impact:e.target.value})}/></label>
          <label>{labels[1]}<textarea rows={2} maxLength={600} value={fields.action} onChange={e=>update({...fields,action:e.target.value})}/></label>
          <div className="qpm-log-people">
            <label>跟进人<input placeholder="待指定" maxLength={80} value={fields.owner} onChange={e=>update({...fields,owner:e.target.value})}/></label>
            <label>跟进日期<button type="button" ref={date} onClick={()=>chooseDate(true)} aria-haspopup="dialog"><Icon name="calendar" size={16}/>{fields.due||'选择日期'}</button></label>
          </div>
          {calendar&&date.current&&<ReviewDatePicker projectSpace anchor={date.current} title="跟进日期" value={fields.due??agenda.today} today={agenda.today}
            initiallyUnset={!fields.due} onClear={()=>{update({...fields,due:undefined});chooseDate(false);}}
            onApply={due=>{update({...fields,due});chooseDate(false);}} onClose={()=>chooseDate(false)}/>}
          {!!agenda.rows.length&&<label>关联任务<select value={fields.taskId??''} onChange={e=>update({...fields,taskId:e.target.value||undefined})}>
            <option value="">整个项目</option>{agenda.rows.map(row=>row.taskId&&<option key={row.key} value={row.taskId}>{row.group&&row.group+' / '}{row.title}</option>)}
          </select></label>}
        </>}
        {!!history.length&&<details className="qpm-log-history"><summary>历史记录 · {history.length}</summary>
          {history.map(item=><div key={item.eventId}><p>{new Date(item.at).toLocaleString('zh-CN')} · {logKinds[item.kind]}</p>
            <strong>{item.subject}</strong><p>{[item.owner,item.due,item.taskId&&snapshot.tasks[item.taskId]?.title,item.impact,item.action,item.resolution].filter(Boolean).join(' · ')}</p></div>)}
        </details>}
        <p>跟进事项保存在项目计划中。处理记录不会替你改期或验收任务。</p>
        {error&&<p role="alert">{error}</p>}
      </div>
      <footer>
        {base.entry&&!closed&&<button type="button" disabled={busy||!fields.subject.trim()} onClick={()=>resolve(!resolving)}>{resolving?'返回编辑':'处理事项'}</button>}
        <button type="button" disabled={busy} onClick={onClose}>取消</button>
        <button type="submit" className="qr-primary-action" disabled={busy||!api.updateProjectPlanning||
          (resolving?!resolution.trim():!fields.subject.trim())}>
          {busy?'保存中…':closed?'重新跟进':resolving?'确认处理':'保存事项'}</button>
      </footer>
    </form>
  </ModalDialog>;
}
