import {prepareTaskMaterials,type ProjectTaskSource} from '../../data/projectTaskMaterials';
import {newParallelPlan,parallelPlanIssue,ParallelPlanEditor} from '../projects/ParallelPlanEditor';
import {parallelScope,type ParallelPlan} from '../../data/parallelTask';
import {suggestedPlan} from '../../data/taskRouting';
import {useTaskAgents} from '../projects/OutlineReview';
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
  materials?:ProjectTaskSource[];initialPlan?:string;initialTitle?:string;fromAgent?:boolean;onCreated?:(taskId:string,project:string,executed?:boolean)=>void;onClose:()=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const projectFocus=useRef<HTMLSelectElement>(null);
  const titleFocus=useRef<HTMLTextAreaElement>(null);
  const [chosenAgent,chooseAgent]=useState('');
  const [draft,setDraft]=useState<ParallelPlan>();
  const [more,showMore]=useState(!!(materials?.length||fromAgent||initialPlan));
  const [sending,setSending]=useState(false);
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
  const {available,defaultId,runtime}=useTaskAgents(chosen);
  const mayExecute=!!defaultId && !materials?.length && !fromAgent;
  const canAdjust=mayExecute && available.size>1 && !!runtime.runParallelTask;
  const plan=draft && mayExecute ? draft : undefined;
  const planIssue=plan && parallelPlanIssue(plan,available);
  function changeRoute(value:string) {
    if(value==='@adjust'){
      setDraft(suggestedPlan(available,chosenAgent||defaultId,[title,fields.plan,fields.deliverable].join('\n'))??newParallelPlan(available,chosenAgent||defaultId));
      requestAnimationFrame(()=>document.querySelector<HTMLElement>('.qh-task-dialog .qf-agent')?.focus({preventScroll:true}));
    }else{setDraft(undefined);chooseAgent(value);}
    setError('');
  }
  async function submit(execute=false){
    if(pending.current || !canContinue || !title.trim())return;
    if(execute && (planIssue || chosenAgent && !plan && !available.has(chosenAgent))){
      setError(planIssue||'指定的 Agent 连接已变化。请选择可用连接。');return;
    }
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
      if(execute && mayExecute && runtime.dispatchProjectTask){
        // A delivery problem must never send the user back through creation.
        try {
          setSending(true);
          const startPlan=async(selected:ParallelPlan)=>{
            const current=(await api.listProjects()).find(p=>p.project.id===id);
            if(!current?.tasks[result.taskId!] || !runtime.runParallelTask)throw Error('未找到刚创建的任务。');
            return runtime.runParallelTask(id,result.taskId!,{kind:'start',plan:selected,expectedScope:parallelScope(current,current.tasks[result.taskId!])});
          };
          const receipt=plan ? await startPlan(plan) : chosenAgent ?
            await runtime.dispatchProjectTask(id,result.taskId,chosenAgent,undefined,false,undefined,'single')
            : await runtime.dispatchProjectTask(id,result.taskId,defaultId);
          if(receipt.ok)toast(receipt.message||'任务已发送');
          else toast('任务已创建。'+(receipt.message||'执行回执待核对。'),'error');
        }catch{toast('任务已创建，执行回执待核对。','error');}
      }else toast('任务已创建');
      try{await refreshProjects();onCreated?.(result.taskId,id,execute && mayExecute);}
      catch{toast('任务已创建，列表刷新失败。','error');}
      onClose();
    }catch(cause){setError(cause instanceof Error ? cause.message : '创建失败，请重试。');}
    finally{pending.current=false;setBusy(false);setSending(false);}
  }
  return <ModalDialog className="qh-task-dialog" aria-labelledby="qh-new-task-title" onDismiss={onClose} busy={busy}>
    <form data-fixed-project={projectLocked || undefined} data-adjust={plan ? true : undefined} onSubmit={event=>{event.preventDefault();if(step===1){if(canContinue)setStep(2);}else void submit(mayExecute);}}>
      <header><div><h2 id="qh-new-task-title">新建任务</h2><p>{step===1?'选择任务所属项目':chosen?.project.name || projectName}</p></div>
        <DialogCloseButton className="qh-task-close" label="关闭" disabled={busy} onClick={onClose}/></header>
      {!projectLocked && <ol className="qh-task-steps" aria-label="创建步骤"><li aria-current={step===1?'step':undefined}>关联项目</li><li aria-current={step===2?'step':undefined}>填写任务</li></ol>}
      {step===1 ? <div className="qh-task-fields">
        <label>项目<select ref={projectFocus} value={project} disabled={!!created} onChange={event=>{setProject(event.currentTarget.value);changeRoute('');}} required>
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
        <section className="qh-task-goal">
          <textarea ref={titleFocus} aria-label="任务名称" placeholder="写下你想完成的事…" value={title} rows={3} required
            disabled={busy} maxLength={6000} onChange={event=>setTitle(event.currentTarget.value)}
            onKeyDown={event=>{if(event.key==='Enter' && (event.metaKey||event.ctrlKey) && !event.nativeEvent.isComposing){
              event.preventDefault();event.currentTarget.form?.requestSubmit();
            }}}/>
          <div className="qh-task-tools">
            {mayExecute && (canAdjust || draft ? <label className="qh-task-route">
              <Icon name="merge" size={15}/><span>{plan?'手动分工':chosenAgent ? available.get(chosenAgent)||'连接已变化' : '自动安排'}</span>
              <Icon name="chevron-down" size={13}/>
              <select aria-label="执行方式" value={plan?'@adjust':chosenAgent} disabled={busy} onChange={e=>changeRoute(e.target.value)}>
                <option value="">自动安排</option><option value="@adjust">调整分工…</option>
                {Array.from(available,([id,name])=><option key={id} value={id}>{name}</option>)}
              </select>
            </label> : <span className="qh-task-direct">{available.get(defaultId)}</span>)}
            <button type="button" onClick={()=>showMore(!more)} aria-expanded={more} disabled={busy}>
              <Icon name={more?'chevron-down':'plus'} size={14}/>{more?'收起要求':'补充要求'}</button>
          </div>
        </section>
        {plan && <ParallelPlanEditor agents={available} plan={plan} change={setDraft} busy={busy}/>}
        {more && <>
        {compact&&<p role="status">已将 {materials?.length} 份资料的节选放入任务背景。创建前可以编辑，原文仍在项目里。</p>}
        {files.length>0&&<section className="qh-task-originals">
          <label><input type="checkbox" checked={includeFiles} disabled={busy} onChange={event=>attach(event.target.checked)}/>随任务附上原件</label>
          {files.map((file,index)=><div key={index}><Icon name="attachment" size={15}/><span>{file.name}</span><small>{fileSize(file.size)}</small></div>)}
          <small>{includeFiles?'创建后可核对任务，启动时才交给执行者。':'只带入任务背景，原件留在项目里。'}</small>
        </section>}
        {([['background','任务背景'],['plan','方案'],['deliverable','输出物'],['criteria','交付标准']] as const).map(([key,label])=>
          <label key={key}>{label}<textarea disabled={busy} aria-label={label} rows={2} maxLength={6000} value={fields[key]} placeholder={key==='criteria' ? '每行一条标准' : undefined}
            onChange={event=>{const value=event.currentTarget.value;setFields(old=>({...old,[key]:value}));}}/></label>)}
        </>}
      </div>}
      {(error||planIssue) && <p className="qh-task-error" role="alert">{error||planIssue}</p>}
      <footer><button type="button" disabled={busy} onClick={projectLocked || step===1 ? onClose : ()=>{setError('');setStep(1);}}>{projectLocked || step===1?'取消':'上一步'}</button>
        {step===2 && mayExecute && <button type="button" disabled={busy||!canContinue||!title.trim()} onClick={()=>void submit()}>仅创建</button>}
        <button type="submit" disabled={busy || !canContinue || step===2 && (!title.trim() || !!planIssue)}
          title={step===2 && mayExecute ? (available.size>1?'自动决定分工，完成后交付一份结果':'交给 '+available.get(defaultId)):undefined}>
          {busy?(sending?'正在安排…':'正在创建…'):step===1?'下一步':mayExecute?'创建并执行':'创建任务'}</button></footer>
    </form>
  </ModalDialog>;
}
