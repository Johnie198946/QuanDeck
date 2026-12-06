import {useEffect,useRef,useState} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {Snapshot} from '../../data/types';
import {readTaskBriefFields} from '../../data/taskBriefFields';
import {Icon} from '../ui/Icon';
import './home-task-dialog.css';

export function HomeTaskDialog({projects,initialProject,projectLocked=false,onClose}:{projects:Snapshot[];initialProject?:string;projectLocked?:boolean;onClose:()=>void}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const dialog=useRef<HTMLDialogElement>(null);
  const projectFocus=useRef<HTMLSelectElement>(null);
  const titleFocus=useRef<HTMLInputElement>(null);
  const requestId=useRef(crypto.randomUUID());
  const pending=useRef(false);
  const [project,setProject]=useState(initialProject ?? (projects.length ? '' : 'new'));
  const [projectName,setProjectName]=useState('');
  const [created,setCreated]=useState<string>();
  const [step,setStep]=useState(projectLocked && initialProject ? 2 : 1);
  const [title,setTitle]=useState('');
  const [fields,setFields]=useState({background:'',plan:'',deliverable:'',criteria:''});
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const trigger=document.activeElement,element=dialog.current;
    element?.showModal();
    return ()=>{element?.close();if(trigger instanceof HTMLElement && trigger.isConnected)trigger.focus();};
  },[]);
  useEffect(()=>{(step===1 ? projectFocus.current : titleFocus.current)?.focus();},[step]);
  const chosen=projects.find(row=>row.project.id===project && !row.project.deletedAt);
  const canContinue=!!(chosen || created || project==='new' && projectName.trim());
  async function submit(){
    if(pending.current || !canContinue || !title.trim())return;
    pending.current=true;setBusy(true);setError('');
    try{
      const brief=readTaskBriefFields({...fields,criteria:fields.criteria.split(/\r?\n/u)});
      let id=created ?? chosen?.project.id;
      if(!id){
        const result=await api.createProject({name:projectName.trim(),requestId:requestId.current});
        if(!result.ok || !result.projectId)throw Error(result.message || '项目创建失败。');
        id=result.projectId;setCreated(id);
      }
      const result=await api.createTaskWithAttachments(title.trim(),[],id,undefined,'manual',brief);
      if(!result.ok || !result.taskId)throw Error(result.message || '任务创建失败。');
      onClose();toast('任务已创建');
      void refreshProjects().catch(()=>toast('任务已创建，列表刷新失败。','error'));
    }catch(cause){setError(cause instanceof Error ? cause.message : '创建失败，请重试。');}
    finally{pending.current=false;setBusy(false);}
  }
  return <dialog className="qh-task-dialog" ref={dialog} aria-labelledby="qh-new-task-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <form data-fixed-project={projectLocked || undefined} onSubmit={event=>{event.preventDefault();if(step===1){if(canContinue)setStep(2);}else void submit();}}>
      <header><div><h2 id="qh-new-task-title">新建任务</h2><p>{step===1?'选择任务所属项目':chosen?.project.name || projectName}</p></div>
        <button data-qd-dismiss type="button" className="qh-task-close" aria-label="关闭" disabled={busy} onClick={onClose}><Icon name="close" size={18}/></button></header>
      {!projectLocked && <ol className="qh-task-steps" aria-label="创建步骤"><li aria-current={step===1?'step':undefined}>关联项目</li><li aria-current={step===2?'step':undefined}>填写任务</li></ol>}
      {step===1 ? <div className="qh-task-fields">
        <label>项目<select ref={projectFocus} value={project} disabled={!!created} onChange={event=>setProject(event.currentTarget.value)} required>
          <option value="">请选择项目</option>
          {projects.filter(row=>!row.project.deletedAt).map(row=><option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}
          <option value="new">＋ 新建项目</option>
        </select></label>
        {project==='new' && <label>项目名称<input value={projectName} disabled={!!created} required maxLength={100} onChange={event=>setProjectName(event.currentTarget.value)}/></label>}
      </div> : <div className="qh-task-fields">
        <label>任务名称<input ref={titleFocus} value={title} required maxLength={120} onChange={event=>setTitle(event.currentTarget.value)}/></label>
        {([['background','任务背景'],['plan','方案'],['deliverable','输出物'],['criteria','交付标准']] as const).map(([key,label])=>
          <label key={key}>{label}<textarea rows={2} maxLength={6000} value={fields[key]} placeholder={key==='criteria' ? '每行一条标准' : undefined}
            onChange={event=>{const value=event.currentTarget.value;setFields(old=>({...old,[key]:value}));}}/></label>)}
      </div>}
      {error && <p className="qh-task-error" role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={projectLocked || step===1 ? onClose : ()=>{setError('');setStep(1);}}>{projectLocked || step===1?'取消':'上一步'}</button>
        <button type="submit" disabled={busy || !canContinue || step===2 && !title.trim()}>{busy?'正在创建…':step===1?'下一步':'创建任务'}</button></footer>
    </form>
  </dialog>;
}
