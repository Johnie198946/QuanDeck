import {TaskMaterialPicker,TaskMaterialRow,type MaterialView} from '../../../ui/workbench/worknote/TaskMaterialPicker';
import {bindTaskMaterials,checkedDraft,hasDraftSource,hasSelection,taskMaterialDraft,type TaskMaterialDraft} from '../../data/taskMaterialDraft';
import {materialQuestion} from '../../data/taskPreparation';
import type {OutcomeActionDraft} from '../../data/outcomeActions';
import {visibleSubprojects} from '../../data/businessTasks';
import {TaskFollowUpSource,type FollowUpDraft} from '../projects/TaskFollowUpSource';
import {replyMaterial,taskFollowUp} from '../../data/projections/taskReplyHistory';
import {TaskComposer,ExecutionPicker,ParallelEntry} from '../projects/TaskComposer';
import {ExistingTasks,useExistingTasks} from '../projects/TaskEntry';
import {prepareTaskMaterials,type ProjectTaskSource} from '../../data/projectTaskMaterials';
import {newParallelPlan,parallelPlanIssue,ParallelPlanEditor,useResumeParallelPlan} from '../projects/ParallelPlanEditor';
import {parallelScope,type ParallelPlan} from '../../data/parallelTask';
import {useTaskAgents} from '../projects/useTaskAgents';
import {fileSize} from '../../data/outputFiles';
import {Icon} from '../ui/Icon';
import {ProjectPurpose} from '../projects/ProjectPurpose';
import {suggestOutcomeTemplate,type OutcomeNoteTemplate} from '../../data/outcomeNoteTemplate';
import {useEffect,useRef,useState} from 'react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import type {Snapshot} from '../../data/types';
import {compactTaskExcerpt,readTaskBriefFields} from '../../data/taskBriefFields';
import {DialogCloseButton, ModalDialog} from '../ui/ModalDialog';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import './home-task-dialog.css';

export function HomeTaskDialog({projects,initialProject,initialSub,projectLocked=false,materials,initialPlan='',initialTitle='',fromAgent,onCreated,onOpenTask,onClose,action,followUp}:{
  followUp?:FollowUpDraft;
  action?:OutcomeActionDraft;
  projects:Snapshot[];initialProject?:string;initialSub?:string;projectLocked?:boolean;onOpenTask?:(project:string,task:string)=>void;
  materials?:ProjectTaskSource[];initialPlan?:string;initialTitle?:string;fromAgent?:boolean;onCreated?:(taskId:string,project:string,executed?:boolean)=>void;onClose:()=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const projectFocus=useRef<HTMLSelectElement>(null);
  const titleFocus=useRef<HTMLTextAreaElement>(null);
  const [chosenAgent,chooseAgent]=useState('');
  const [more,showMore]=useState(!!(materials?.length||fromAgent||initialPlan||action));
  const [sending,setSending]=useState(false);
  const requestId=useRef(followUp?.draft?.id ?? crypto.randomUUID());
  const [quoteReply,setQuoteReply]=useState(!!followUp?.reply);
  const pending=useRef(false);
  const [project,setProject]=useState(initialProject ?? (projects.length ? '' : 'new'));
  const [sub,setSub]=useState(followUp?.subprojectId??initialSub??'');
  const [picking,pick]=useState<MaterialView>();
  const [initialSelection]=useState<Record<string,TaskMaterialDraft>>(()=>initialProject && followUp?.draft?.attachments?.length ?
    {[initialProject]:{...taskMaterialDraft(),files:followUp.draft.attachments}} : {});
  const [selections,keep]=useState(initialSelection);
  const selection=selections[project]??taskMaterialDraft();
  const [goal,describe]=useState('');
  const [template,chooseTemplate]=useState<OutcomeNoteTemplate>();
  const [projectName,setProjectName]=useState('');
  const [created,setCreated]=useState<string>();
  const [step,setStep]=useState(projectLocked && initialProject ? 2 : 1);
  const [title,setTitle]=useState(action?.title??initialTitle);
  const [includeFiles,attach]=useState(true);
  const files=materials?.flatMap(source=>source.files)??[];
  const originals=materials?.map(material=>material.background)??[];
  const compact=originals.join('\n\n').length>6000;
  const excerpts=compact?originals.map(compactTaskExcerpt):originals;
  const [fields,setFields]=useState({
    background:action?.background??excerpts.join('\n\n'),plan:action?.plan??initialPlan,
    deliverable:action?.deliverable??'',criteria:action?.criteria.join('\n')??'',
  });
  const [initialFields]=useState(fields);
  const [discard,setDiscard]=useState<{existing?:string}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{(step===1 ? projectFocus.current : titleFocus.current)?.focus();},[step]);
  const chosen=projects.find(row=>row.project.id===project && !row.project.deletedAt);
  const groups=chosen?.projectPlanning?.subprojects?.length?visibleSubprojects(chosen):[];
  const group=groups.find(row=>row.id===sub);
  const existing=useExistingTasks(step===2&&onOpenTask?chosen:undefined,title,sub||undefined);
  const canContinue=(step===1||!sub||!!group)&&!!(chosen || created || project==='new' && projectName.trim());
  const {available,defaultId,runtime,loading}=useTaskAgents(chosen);
  const canAdjust=!!defaultId && available.size>1 && !!runtime.runParallelTask;
  const [draft,setDraft]=useState<ParallelPlan|undefined>(()=>followUp?.parallel && canAdjust ? newParallelPlan(available,defaultId) : undefined);
  const restorePlan=useRef(!!followUp?.parallel&&loading);
  useEffect(()=>{
    if(loading||!restorePlan.current)return;
    restorePlan.current=false;
    if(canAdjust&&!draft&&!chosenAgent)setDraft(newParallelPlan(available,defaultId));
  },[loading,canAdjust,draft,chosenAgent,available,defaultId]);
  const plan=draft;
  const resume=useResumeParallelPlan(plan,project);
  const mayExecute=!!defaultId && (!!plan||!materials?.length && !fromAgent && !action);
  const planIssue=plan && parallelPlanIssue(plan,available);
  const adjusting=!!plan;
  useEffect(()=>{
    if(!adjusting || (followUp?.parallel && !initialTitle.trim() && !titleFocus.current?.value.trim()))return;
    const frame=requestAnimationFrame(()=>{
      const editor=titleFocus.current?.form?.querySelector<HTMLElement>('.qd-parallel-edit');
      editor?.querySelector<HTMLElement>('.qf-agent')?.focus({preventScroll:true});
      editor?.scrollIntoView({block:'nearest'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[adjusting,followUp?.parallel,initialTitle]);
  function changeRoute(value:string) {
    restorePlan.current=false;
    if(value==='@adjust'){
      setDraft(resume(available,chosenAgent||defaultId));
    }else{setDraft(undefined);chooseAgent(value);}
    setError('');
  }
  function leave(existing?:string){
    onClose();
    if(existing)onOpenTask?.(project,existing);
  }
  function dismiss(existing?:string){
    if(pending.current)return;
    const changed=Object.keys(fields).some(k=>fields[k as keyof typeof fields]!==initialFields[k as keyof typeof fields]);
    if((selections!==initialSelection && Object.values(selections).some(hasSelection))||changed||draft||projectName.trim()||goal.trim()||
      !existing&&title.trim()!==(action?.title??initialTitle).trim())setDiscard({existing});
    else leave(existing);
  }
  async function submit(execute=false,confirmed?:TaskMaterialDraft){
    if(pending.current || !canContinue || !title.trim())return;
    if(execute && plan && !mayExecute){setError('连接已变化，请重新安排分工。');return;}
    if(execute && (planIssue || chosenAgent && !plan && !available.has(chosenAgent))){
      setError(planIssue||'指定的 Agent 连接已变化。请选择可用连接。');return;
    }
    if(execute&&!confirmed&&!quoteReply&&!hasDraftSource(selection)&&materialQuestion(title,fields,selection.content)){
      pick('execute');return;
    }
    const selected=confirmed??selection;
    const reply=quoteReply ? followUp?.reply : undefined;
    const draft=reply ? {...selected,content:{...selected.content,excerpts:[replyMaterial(reply),...selected.content.excerpts]}} : selected;
    pending.current=true;setBusy(true);setError('');
    try{
      if(fromAgent&&fields.plan.length>6000)throw Error('计划超过 6000 字，请缩短后保存。');
      const refs=materials?.filter((_,i)=>fields.background.includes(excerpts[i])).map(item=>item.fingerprint);
      const preparation=await checkedDraft(draft,chosen?.project.id);
      const brief=readTaskBriefFields({...fields,preparation,
        ...(refs?.length && {materialRefs:refs}),
        ...((followUp||materials?.length||action||group||hasSelection(draft)) && {materialRequestId:requestId.current}),
        ...(action&&{outcomeAction:action.source}),
        criteria:fields.criteria.split(/\r?\n/u)});
      let id=created ?? chosen?.project.id;
      if(!id){
        const result=await api.createProject({name:projectName.trim(),description:goal.trim(),outcomeNoteTemplate:template??suggestOutcomeTemplate(projectName,goal),requestId:requestId.current});
        if(!result.ok || !result.projectId)throw Error(result.message || '项目创建失败。');
        id=result.projectId;setCreated(id);
      }
      const originals=materials?.length?await prepareTaskMaterials(api,id,materials,includeFiles):[];
      const bound=await bindTaskMaterials(api,id,draft,originals);
      if(bound.preparation)brief.preparation=bound.preparation;
      const scope=group&&{subprojectId:group.id,expectedRevision:chosen!.projectPlanning!.revision};
      const link=followUp && taskFollowUp(id,followUp.taskId,followUp.itemId,reply);
      const placement=scope ? {...scope,followUp:link} : link && {followUp:link};
      const result=await api.createTaskWithAttachments(title.trim(),bound.attachments,id,undefined,'manual',brief,placement);
      if(!result.ok || !result.taskId)throw Error(result.message || '任务创建失败。');
      if(result.dispatchMode==='existing')toast('这项任务已创建，已打开原记录。');
      else if(execute && mayExecute && runtime.dispatchProjectTask){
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
      try{await refreshProjects();}
      catch{toast('任务已创建，列表刷新失败。','error');}
      try{onCreated?.(result.taskId,id,execute && mayExecute && result.dispatchMode!=='existing');}
      catch{toast('任务已创建，请在任务列表中打开。','error');}
      onClose();
    }catch(cause){setError(cause instanceof Error ? cause.message : '创建失败，请重试。');}
    finally{pending.current=false;setBusy(false);setSending(false);}
  }
  const owner=chosen?.project.name||projectName;
  function field(key:keyof typeof fields,label:string){
    return <label key={key}>{label}<textarea disabled={busy} aria-label={label} rows={key==='criteria'&&action?3:2}
      maxLength={6000} value={fields[key]} placeholder={key==='criteria'?'每行一条标准':undefined}
      onChange={event=>{const value=event.currentTarget.value;setFields(old=>({...old,[key]:value}));}}/></label>;
  }
  const editor=plan && <ParallelPlanEditor agents={available} plan={plan} change={setDraft} busy={busy}/>;
  return <><ModalDialog className="qh-task-dialog" aria-labelledby="qh-new-task-title" onDismiss={()=>dismiss()} busy={busy}>
    <form data-adjust={plan ? true : undefined} onSubmit={event=>{event.preventDefault();if(step===1){if(canContinue)setStep(2);}else void submit(mayExecute);}}>
      <header>
        <h2 id="qh-new-task-title">{followUp?'派新任务':action?'转为任务':'新建任务'}</h2>
        {step===2&&(projectLocked||created?
          <span className="qh-task-target" title={owner}><Icon name="folder" size={15}/><span>{owner}</span></span>:
          <button type="button" className="qh-task-target" aria-label={'更换项目 · '+owner} title={'更换项目 · '+owner}
            disabled={busy} onClick={()=>{setError('');setStep(1)}}>
            <Icon name="folder" size={15}/><span>{owner}</span><Icon name="chevron-down" size={13}/>
          </button>)}
        <DialogCloseButton className="qh-task-close" label="关闭" disabled={busy} onClick={()=>dismiss()}/>
      </header>
      {step===1 ? <div className="qh-task-fields">
        <label>项目<select ref={projectFocus} value={project} disabled={!!created} onChange={event=>{setProject(event.currentTarget.value);setSub('');changeRoute('');}} required>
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
        {action&&<div className="qh-action-source">
          <span>来自《{action.source.report}》 · {action.source.section}</span>
          <strong>任务目标</strong>
        </div>}
        {followUp&&<TaskFollowUpSource source={followUp} include={quoteReply} change={setQuoteReply} busy={busy}/>}
        <TaskComposer tools={<>
          {(groups.length>0||sub)&&<label className="qh-task-route">
            <Icon name="folder" size={15}/><span>{group?.name||(sub?'重新选择子项目':'直接放入项目')}</span><Icon name="chevron-down" size={13}/>
            <select aria-label="所属子项目" value={sub} disabled={busy} onChange={e=>{setSub(e.target.value);setError('')}}>
              <option value="">直接放入项目</option>
              {sub&&!group&&<option value={sub} disabled>原子项目已移除</option>}
              {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>}
          {!mayExecute&&!plan&&canAdjust&&<ParallelEntry agents={available} busy={busy} open={()=>changeRoute('@adjust')}/>}
          {(mayExecute||plan)&&<ExecutionPicker available={available} agentId={chosenAgent} canAdjust={canAdjust} adjusting={!!plan} busy={busy} change={changeRoute}/>}
          {!action&&<button type="button" onClick={()=>showMore(!more)} aria-expanded={more} disabled={busy}>
            <Icon name={more?'chevron-down':'plus'} size={14}/>{more?'收起要求':'补充要求'}</button>}
        </>}>
          <textarea ref={titleFocus} aria-label="任务名称" placeholder="写下你想完成的事…" value={title} rows={action?2:3} required
            disabled={busy} maxLength={6000} onChange={event=>setTitle(event.currentTarget.value)}
            onKeyDown={event=>{if(event.key==='Enter' && (event.metaKey||event.ctrlKey) && !event.nativeEvent.isComposing){
              event.preventDefault();event.currentTarget.form?.requestSubmit();
            }}}/>
        </TaskComposer>
        {followUp && !plan && <p className="qh-follow-routing">{!mayExecute?'没有可用的 Agent，可以先创建，连接后再派发。':
          available.size===1?'只有 '+available.get(defaultId)+' 可用。连接第二个 Agent 后可以并行分工。':
          chosenAgent?'仅交给 '+(available.get(chosenAgent)||'所选 Agent')+'。':'由主 Agent 决定单人执行或并行分工，最后汇总一份结果。'}</p>}
        {followUp&&editor}
        <TaskMaterialRow fields={fields} value={selection} goal={title} project={chosen} busy={busy} open={pick} other={!!materials?.length||!!action||quoteReply}/>
        {picking&&<TaskMaterialPicker fields={fields} value={selection} project={chosen} goal={title} view={picking} close={()=>pick(undefined)}
          confirm={next=>{
            keep(prior=>({...prior,[project]:next}));pick(undefined);setError('');
            if(picking==='execute')void submit(true,next);
          }}/>}
        {onOpenTask&&<ExistingTasks rows={existing} busy={busy} hint="已有相同名称或目标。可打开原任务，或单独创建。"
          open={dismiss}/>}
        {!followUp&&editor}
        {more && <>
        {compact&&<p role="status">已将 {materials?.length} 份资料的节选放入任务背景。创建前可以编辑，原文仍在项目里。</p>}
        {files.length>0&&<section className="qh-task-originals">
          <label><input type="checkbox" checked={includeFiles} disabled={busy} onChange={event=>attach(event.target.checked)}/>随任务附上原件</label>
          {files.map((file,index)=><div key={index}><Icon name="attachment" size={15}/><span>{file.name}</span><small>{fileSize(file.size)}</small></div>)}
          <small>{includeFiles?'创建后可核对任务，启动时才交给执行者。':'只带入任务背景，原件留在项目里。'}</small>
        </section>}
        {!action&&<>{field('background','任务背景')}{field('plan','方案')}</>}
        {field('deliverable','输出物')}{field('criteria','交付标准')}
        {action&&<details className="qh-action-details">
          <summary>来源与方案</summary>
          {field('background','任务背景')}{field('plan','方案')}
        </details>}
        </>}
      </div>}
      {(error||planIssue) && <p className="qh-task-error" role="alert">{error||planIssue}</p>}
      <footer>
        {action&&!plan&&<span className="qh-action-notice">只创建任务，稍后安排执行</span>}
        {step===2 && mayExecute && <button type="button" disabled={busy||!canContinue||!title.trim()} onClick={()=>void submit()}>仅创建</button>}
        <button type="submit" disabled={busy || !canContinue || step===2 && (!title.trim() || !!planIssue)}
          title={step===2 && mayExecute ? (plan?'按所选分工并行执行':chosenAgent?'仅交给 '+available.get(chosenAgent):
            available.size>1?'自动决定分工，完成后交付一份结果':'交给 '+available.get(defaultId)):undefined}>
          {busy?(sending?'正在安排…':'正在创建…'):step===1?'下一步':mayExecute?'创建并执行':'创建任务'}</button></footer>
    </form>
  </ModalDialog>
    {discard&&<ConfirmDialog destructive="discard" title="放弃新建任务？" confirmLabel={discard.existing?'放弃并打开原任务':'放弃修改'}
      text="这次填写的要求和选择的素材将不会保存。原笔记和文件会保留。"
      onClose={()=>setDiscard(undefined)} onConfirm={()=>leave(discard.existing)}/>}
  </>;
}
