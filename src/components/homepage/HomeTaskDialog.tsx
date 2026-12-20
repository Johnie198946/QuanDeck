import {prepareTaskMaterials,type ProjectTaskSource} from '../../data/projectTaskMaterials';
import {fileSize} from '../../data/outputFiles';
import {Icon} from '../ui/Icon';
import {ProjectPurpose} from '../projects/ProjectPurpose';
import {suggestOutcomeTemplate,type OutcomeNoteTemplate} from '../../data/outcomeNoteTemplate';
import {useEffect,useRef,useState} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {Snapshot} from '../../data/types';
import {compactTaskExcerpt,readTaskBriefFields} from '../../data/taskBriefFields';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import './home-task-dialog.css';

export function HomeTaskDialog({projects,initialProject,projectLocked=false,materials,initialPlan='',initialTitle='',fromAgent,onCreated,onClose}:{
  projects:Snapshot[];initialProject?:string;projectLocked?:boolean;
  materials?:ProjectTaskSource[];initialPlan?:string;initialTitle?:string;fromAgent?:boolean;onCreated?:(taskId:string,project:string)=>void;onClose:()=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const projectFocus=useRef<HTMLSelectElement>(null);
  const titleFocus=useRef<HTMLInputElement>(null);
  const requestId=useRef(crypto.randomUUID());
  const pending=useRef(false);
  const [project,setProject]=useState(initialProject ?? (projects.length ? '' : 'new'));
  const [goal,describe]=useState('');
  const [template,chooseTemplate]=useState<OutcomeNoteTemplate>();
  const [projectName,setProjectName]=useState('');
  const [created,setCreated]=useState<string>();
  const [step,setStep]=useState(projectLocked && initialProject ? 2 : 1);
  const [title,setTitle]=useState(initialTitle);
  const [includeFiles,attach]=useState(true);
  const files=materials?.flatMap(source=>source.files)??[];
  const originals=materials?.map(material=>material.background)??[];
  const compact=originals.join('\n\n').length>6000;
  const excerpts=compact?originals.map(compactTaskExcerpt):originals;
  const [fields,setFields]=useState({background:excerpts.join('\n\n'),plan:initialPlan,deliverable:'',criteria:''});
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{(step===1 ? projectFocus.current : titleFocus.current)?.focus();},[step]);
  const chosen=projects.find(row=>row.project.id===project && !row.project.deletedAt);
  const canContinue=!!(chosen || created || project==='new' && projectName.trim());
  async function submit(){
    if(pending.current || !canContinue || !title.trim())return;
    pending.current=true;setBusy(true);setError('');
    try{
      if(fromAgent&&fields.plan.length>6000)throw Error('计划超过 6000 字，请缩短后保存。');
      const refs=materials?.filter((_,i)=>fields.background.includes(excerpts[i])).map(item=>item.fingerprint);
      const brief=readTaskBriefFields({...fields,
        ...(refs?.length && {materialRefs:refs}),
        ...(materials?.length && {materialRequestId:requestId.current}),
        criteria:fields.criteria.split(/\r?\n/u)});
      let id=created ?? chosen?.project.id;
      if(!id){
        const result=await api.createProject({name:projectName.trim(),description:goal.trim(),outcomeNoteTemplate:template??suggestOutcomeTemplate(projectName,goal),requestId:requestId.current});
        if(!result.ok || !result.projectId)throw Error(result.message || '项目创建失败。');
        id=result.projectId;setCreated(id);
      }
      const attachments=materials?.length?await prepareTaskMaterials(api,id,materials,includeFiles):[];
      const result=await api.createTaskWithAttachments(title.trim(),attachments,id,undefined,'manual',brief);
      if(!result.ok || !result.taskId)throw Error(result.message || '任务创建失败。');
      toast('任务已创建');
      try{await refreshProjects();onCreated?.(result.taskId,id);}
      catch{toast('任务已创建，列表刷新失败。','error');}
      onClose();
    }catch(cause){setError(cause instanceof Error ? cause.message : '创建失败，请重试。');}
    finally{pending.current=false;setBusy(false);}
  }
  return <ModalDialog className="qh-task-dialog" aria-labelledby="qh-new-task-title" onDismiss={onClose} busy={busy}>
    <form data-fixed-project={projectLocked || undefined} onSubmit={event=>{event.preventDefault();if(step===1){if(canContinue)setStep(2);}else void submit();}}>
      <header><div><h2 id="qh-new-task-title">新建任务</h2><p>{step===1?'选择任务所属项目':chosen?.project.name || projectName}</p></div>
        <DialogCloseButton className="qh-task-close" label="关闭" disabled={busy} onClick={onClose}/></header>
      {!projectLocked && <ol className="qh-task-steps" aria-label="创建步骤"><li aria-current={step===1?'step':undefined}>关联项目</li><li aria-current={step===2?'step':undefined}>填写任务</li></ol>}
      {step===1 ? <div className="qh-task-fields">
        <label>项目<select ref={projectFocus} value={project} disabled={!!created} onChange={event=>setProject(event.currentTarget.value)} required>
          <option value="">请选择项目</option>
          {projects.filter(row=>!row.project.deletedAt).map(row=><option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}
          <option value="new">＋ 新建项目</option>
        </select></label>
        {project==='new' && <label>项目名称<input value={projectName} disabled={!!created} required maxLength={100} onChange={event=>setProjectName(event.currentTarget.value)}/></label>}
        {project==='new'&&<>
          <label>想用这个项目做什么？<textarea placeholder="例如，跟踪进度并持续整理交付资料" maxLength={500} rows={2} disabled={!!created} value={goal} onChange={e=>describe(e.target.value)}/></label>
          <ProjectPurpose name={projectName} goal={goal} value={template} onChange={chooseTemplate} disabled={!!created}/>
        </>}
      </div> : <div className="qh-task-fields">
        <label>任务名称<input ref={titleFocus} value={title} required maxLength={120} onChange={event=>setTitle(event.currentTarget.value)}/></label>
        {compact&&<p role="status">已将 {materials?.length} 份资料的节选放入任务背景。创建前可以编辑，原文仍在项目里。</p>}
        {files.length>0&&<section className="qh-task-originals">
          <label><input type="checkbox" checked={includeFiles} disabled={busy} onChange={event=>attach(event.target.checked)}/>随任务附上原件</label>
          {files.map((file,index)=><div key={index}><Icon name="attachment" size={15}/><span>{file.name}</span><small>{fileSize(file.size)}</small></div>)}
          <small>{includeFiles?'创建后可核对任务，启动时才交给执行者。':'只带入任务背景，原件留在项目里。'}</small>
        </section>}
        {([['background','任务背景'],['plan','方案'],['deliverable','输出物'],['criteria','交付标准']] as const).map(([key,label])=>
          <label key={key}>{label}<textarea aria-label={label} rows={2} maxLength={6000} value={fields[key]} placeholder={key==='criteria' ? '每行一条标准' : undefined}
            onChange={event=>{const value=event.currentTarget.value;setFields(old=>({...old,[key]:value}));}}/></label>)}
      </div>}
      {error && <p className="qh-task-error" role="alert">{error}</p>}
      <footer><button type="button" disabled={busy} onClick={projectLocked || step===1 ? onClose : ()=>{setError('');setStep(1);}}>{projectLocked || step===1?'取消':'上一步'}</button>
        <button type="submit" disabled={busy || !canContinue || step===2 && !title.trim()}>{busy?'正在创建…':step===1?'下一步':'创建任务'}</button></footer>
    </form>
  </ModalDialog>;
}
