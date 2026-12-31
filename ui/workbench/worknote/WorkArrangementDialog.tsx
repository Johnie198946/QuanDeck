import {hasMaterials,preparationText,type TaskPreparation} from '../../../src/data/taskPreparation';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {chooseSubproject,DispatchComposer,DispatchHeading,DispatchPath} from '../../../src/components/projects/DispatchComposer';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {noteDueLabel} from '../../../src/data/noteTodos';
import {arrangementAppointment,checkDispatchScope,dispatchProjects,noteDispatchScope} from '../../../src/data/projections/noteDispatchScope';
import {visibleSubprojects} from '../../../src/data/businessTasks';
import {scopeKey} from '../../../src/data/workNote';
import {TaskEntry,taskContext} from '../../../src/components/projects/TaskEntry';
import {foldName,taskMatches} from '../../../src/data/noteTaskIdentity';
import {useTaskAgents} from '../../../src/components/projects/useTaskAgents';
import {blankNote} from '../../../src/components/knowledge/noteDraft';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {suggestedScope,workBrief} from '../../../src/data/workBrief';
import {prepareArrangement,syncArrangement,dispatchArrangement} from '../../../src/data/workArrangement';
import {writingDirectory} from '../../../src/data/projections/workWriting';
import type {Membership} from '../../../src/data/studioStore';
import {checkedProductionBrief,suggestBriefing,type ProductionBrief} from '../../../src/data/workProduction';
import {editionChannel} from '../../../src/data/chat/channels';
import {PreparationPreview} from './PreparationFields';
import {ProductionFields} from './ProductionFields';
import {dateInZone} from '../../../src/data/timeline';
import {isLocalOnly,hasSecret} from '../../../src/data/chat/privacy';
import {parallelPlanIssue} from '../../../src/components/projects/ParallelPlanEditor';
import {checkWorkContent,type WorkJob} from '../../../src/data/workIntake';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {Studio} from '../../../src/data/travelStudio';
import {WorkLinkPicker,projectOptions} from '../WorkLinkPicker';
import {ReviewDatePicker} from '../ReviewDatePicker';
import {I,Modal} from './common';
import {message} from './Projects';
import './work-arrangement.css';

const fresh='@new';
type Props={
  notes?:KnowledgeNote[];request:string;inline?:{
    draft:TaskPreparation;project?:string;sub?:string;agent?:string;scopeChanged:boolean;
    persist:(draft:TaskPreparation)=>Promise<KnowledgeNote>;
    busy:(active:boolean)=>void;changed:()=>void;
  };preset?:ProductionBrief;existing?:KnowledgeNote;current?:Membership;clips?:Studio['clips'];
  close:()=>void;opened:(saved:KnowledgeNote)=>void;discuss?:()=>void;
};

function JobDate({index,job,zone,change}:{index:number;job:WorkJob;zone:string;change:(due?:WorkJob['due'])=>void}){
  const [open,show]=useState(false),anchor=useRef<HTMLButtonElement>(null);
  const today=dateInZone(Date.now(),zone);
  return <><button type="button" ref={anchor} aria-label={'任务 '+index+' 截止日期'} aria-haspopup="dialog"
    aria-expanded={open} onClick={()=>show(true)}><I n="calendar" size={14}/>{job.due?[job.due.date.slice(5).replace('-','/'),job.due.time].join(' '):'未排期'}</button>
    {open&&anchor.current&&<ReviewDatePicker title={'任务 '+index+' 截止日期'} anchor={anchor.current}
      value={job.due?.date||today} today={today} time={job.due?.time||''} initiallyUnset={!job.due}
      onClear={job.due?()=>change():undefined} onApply={(date,time)=>change({date,time:time||''})} onClose={()=>show(false)}/>}
  </>;
}

export function WorkArrangementDialog({request:input,notes,inline,preset,existing,current,clips,close,opened,discuss}:Props){
  const {api,snap,projectSnapshots,refreshProjects,toast}=useWorkdeck();
  const projects=useMemo(()=>dispatchProjects(snap,projectSnapshots),[snap,projectSnapshots]);
  // Only the goal may suggest jobs, dates or a destination. Quoted material
  // is made visible for review but cannot assign work by itself.
  const prepared=!!inline;
  const intent=inline?inline.draft.goal:input;
  const work=current??existing?.studio?.work;
  const intake=existing?.studio?.work?.intake;
  const pending=intake?.pending;
  const [inherited]=useState(()=>existing&&!current?noteDispatchScope(existing,projects,notes??[existing]):undefined);
  const [hint]=useState(()=>pending?{project:pending.project,sub:pending.sub}:
    inline?.project?{project:inline.project,sub:inline.sub}:inherited?.choose?undefined:
    suggestedScope(intent,projects,work?.owner??inherited?.scope)??
    (prepared&&projects.length===1?{project:projects[0].project.id,sub:undefined}:undefined));
  const [appointment]=useState(()=>{
    const due=!pending&&!preset&&existing?arrangementAppointment(existing):undefined;
    return due&&(inline?intent===due.text:input===existing?.title)?due:undefined;
  });
  const [brief]=useState(()=>{
    const base=workBrief(intent,new Date(),preset?.edition);
    if(!appointment)return base;
    const zone=projects.find(s=>s.project.id===hint?.project)?.project.timeZone;
    const {date,time}=noteDueLabel(appointment,zone);
    return {...base,title:appointment.text.slice(0,90),
      jobs:[{title:appointment.text,due:{date,time:time==='24:00'?'':time}}]};
  });
  const [touched,touch]=useState(!!inline?.scopeChanged);
  const [project,select]=useState(hint?.project||(!projects.length?fresh:''));
  const [sub,under]=useState(pending?.newGroup?fresh:!pending&&!touched&&inherited?.chooseSub?chooseSubproject:hint?.sub||'');
  const seed=inline&&!intent.trim()?'':brief.title;
  const [name,rename]=useState(pending?.title||seed),[group,groupName]=useState(pending?.newGroup||seed);
  const [title,edit]=useState(pending?.title||seed);
  const draft=inline&&{...inline.draft,goal:intent.trim()?intent:title};
  const request=draft?preparationText(draft):appointment?.text??input;
  // Unset drafts follow the live default, even when connections load after
  // the form. An explicit personal choice or a pending batch is never promoted.
  const [drafts,set]=useState<(WorkJob & {personal?:boolean})[]>(()=>pending?.jobs.map(job=>({...job,personal:!job.agentId}))??(inline&&!seed?[{title:''}]:
    inline?.agent&&brief.jobs.length===1?[{...brief.jobs[0],agentId:inline.agent}]:brief.jobs));
  const [linked,link]=useState(pending?.linked??[]);
  const [keys,setKeys]=useState(()=>drafts.map(()=>crypto.randomUUID()));
  const form=useRef<HTMLFieldSetElement>(null);
  const [needs,fill]=useState(()=>pending?.brief||preset||suggestBriefing(intent,brief.kind||'briefing'));
  const [material,include]=useState(!!(pending?.brief||!pending&&!prepared&&brief.kind));
  const [requirements,clarify]=useState(!pending&&!preset&&!prepared&&!!brief.kind);
  const [busy,wait]=useState(false),[error,warn]=useState('');
  const admission=useRef(false),creation=useRef<{name:string;id:string}>(undefined);
  const target=projects.find(s=>s.project.id===project);
  const groups=useMemo(()=>target?visibleSubprojects(target):[],[target]);
  const invalidScope=project&&project!==fresh&&!target?'原项目不可用，请重新选择。':
    sub===chooseSubproject?'关联了多个子项目，请选择归属。':
    sub&&sub!==fresh&&!groups.some(g=>g.id===sub)?'原子项目不可用，请重新选择。':'';
  const {available,defaultId,runtime}=useTaskAgents(target);
  const local=isLocalOnly(request)||hasSecret(request);
  const jobs=useMemo<WorkJob[]>(()=>drafts.map(({personal,...job})=>{
    if(personal||pending||job.agentId&&!job.automatic||local||!defaultId)return job;
    return {...job,automatic:true,agentId:defaultId};
  }),[drafts,pending,local,defaultId]);
  const canPlan=!local&&available.size>=2&&!!runtime.runParallelTask;
  const zone=target?.project.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
  const options=useMemo(()=>target?writingDirectory([target],[]).tasks.filter(t=>!sub||t.owner.sub===sub):[],[target,sub]);
  // Do not intercept an outbox replay after the project already accepted it.
  const matches=useMemo(()=>jobs.map(job=>{
    if(!target||sub===fresh||pending)return [];
    const ids=new Set(taskMatches(target,job.title,{sub:sub||undefined,noteId:existing?.id},true).map(t=>t.id));
    return options.filter(row=>ids.has(row.task));
  }),[jobs,target,sub,pending,existing?.id,options]);
  const unassigned=jobs.filter((_,i)=>!matches[i].length);
  const duplicate=unassigned.length!==jobs.length;
  const agents=unassigned.filter(j=>j.agentId).length;
  const recipients=unassigned.flatMap(j=>j.parallel?.assignments.map(a=>a.agentId)??[j.automatic?'@auto':j.agentId||'@me']);
  const counts=new Map<string,number>();
  for(const {agentId='',parallel,automatic} of unassigned){
    const key=parallel?'@adjust':automatic?'@auto':agentId;
    counts.set(key,(counts.get(key)||0)+1);
  }
  // Focus during the row commit. A later animation frame can steal a user's
  // keystrokes from a different row they have already started editing.
  const nextFocus=useRef<number | undefined>(undefined);
  useLayoutEffect(()=>{
    const index=nextFocus.current;
    nextFocus.current=undefined;
    if(index!==undefined)form.current?.querySelector<HTMLElement>('[data-job="'+index+'"]')?.focus();
  },[keys]);
  function remove(i:number){
    inline?.changed();set(drafts.filter((_,n)=>n!==i));setKeys(keys.filter((_,n)=>n!==i));
    nextFocus.current=Math.min(i,jobs.length-2);
  }
  function useOriginal(i:number,id:string){
    remove(i);
    if(!linked.includes(id))link([...linked,id]);
    warn('');
  }
  function update(i:number,patch:Partial<WorkJob>&{personal?:boolean}){
    inline?.changed();set(current=>current.map((row,index)=>index===i?{...row,...patch}:row));
  }
  function switchScope(id:string,next:string){
    if(id===project&&next===sub)return;
    inline?.changed();select(id);under(next);touch(true);link([]);warn('');
    if(id!==project)set(drafts.map(({title,due})=>({title,due})));
  }
  async function save(){
    if(admission.current||duplicate||invalidScope)return;
    admission.current=true;wait(true);inline?.busy(true);warn('');
    let saved:KnowledgeNote|undefined,presented=false;
    try{
      const label=title.trim(),newGroup=sub===fresh?group.trim():undefined;
      if(request.length>6000)throw Error('分项安排最多带入 6,000 字，请精简共同材料。');
      if(!label||!request.trim()||jobs.some(j=>!j.title.trim())||!jobs.length&&!linked.length)
        throw Error('请填写工作主题和任务，或关联已有任务。');
      if(sub===fresh&&!newGroup)throw Error('请填写子项目名称。');
      checkWorkContent([label,request,newGroup||'',project===fresh?name.trim():'',...jobs.map(j=>j.title)]);
      if(existing?.studio?.work?.production?.approval?.marks.length)throw Error('请先回到文案处理成品批注，再安排工作。');
      for(const job of jobs)if(job.parallel){
        const issue=parallelPlanIssue(job.parallel,available);
        if(!canPlan||issue)throw Error(issue||'请核对并行分工。');
      }
      if(jobs.some(j=>j.automatic&&(!defaultId||local)))throw Error('连接已变化，请重新选择执行方式。');
      if(jobs.some(j=>j.agentId&&!available.has(j.agentId)))throw Error('请核对执行者，或先选择自己跟进。');
      if(!touched&&!pending&&existing&&inherited?.via){
        const [library,snapshots]=await Promise.all([readKnowledge(),api.listProjects()]);
        const live=library.notes.find(n=>n.id===existing.id&&!n.archivedAt);
        if(!live||library.deletedNoteIds?.includes(existing.id))throw Error('来源笔记已删除，请关闭后重新选择。');
        checkDispatchScope(inherited,noteDispatchScope(live,snapshots,library.notes));
      }
      const confirmed=material?checkedProductionBrief(needs):undefined;
      if(jobs.length+linked.length>16)throw Error('每次最多安排 16 项任务。');
      if(new Set(jobs.map(j=>foldName(j.title))).size!==jobs.length)
        throw Error('任务名称重复，请合并或更名。');
      if(project===fresh&&!name.trim())throw Error('请填写新项目名称。');
      if(project!==fresh&&!target)throw Error('请选择所属项目。');
      const source=inline&&draft?await inline.persist(draft):existing;
      let snapshot=target;
      if(project===fresh){
        const value=name.trim();
        if(!value)throw Error('请填写新项目名称。');
        if(creation.current?.name!==value)creation.current={name:value,id:crypto.randomUUID()};
        const result=await api.createProject({name:value,requestId:creation.current.id,...material&&{outcomeNoteTemplate:editionChannel(needs.edition)}});
        if(!result.ok||!result.projectId)throw Error(result.message||'项目未创建。');
        const latest=(await api.listProjects()).filter(s=>!s.project.deletedAt);
        select(result.projectId);void refreshProjects().catch(()=>undefined);
        snapshot=latest.find(s=>s.project.id===result.projectId);
      }
      if(!snapshot)throw Error('请选择所属项目。');
      const batch={title:label,request,brief:confirmed,project:snapshot.project.id,sub:sub&&sub!==fresh?sub:undefined,newGroup,
        jobs:jobs.map(j=>({...j,title:j.title.trim()})),linked,expectedRevision:snapshot.projectPlanning?.revision??0};
      saved=await prepareArrangement(api,{blank:blankNote(),existing:source,prepared,batch,edition:material?needs.edition:undefined,refs:work?.refs||[],
        clips:clips||[]});
      const receipt=await syncArrangement(api,saved);
      saved=receipt.saved;
      await refreshProjects().catch(()=>toast('请重新打开项目查看最新任务。','error'));
      opened(saved);presented=true;
      if(receipt.dispatch.length){
        const result=await dispatchArrangement(runtime,receipt);
        void refreshProjects().catch(()=>undefined);
        toast('Agent 已受理 '+result.started.length+' 项'+(result.failed.length?'，'+result.failed.length+' 项需核对。'+result.failed[0].message:''),
          result.failed.length?'error':undefined);
      }else toast(receipt.replayed?'已核对原任务，未重复派发。':agents?'任务已保存，请在项目中核对派发状态。':'已关联 '+(linked.length+jobs.length)+' 项任务',{noteId:saved.id});
    }catch(e){
      if(saved){if(!presented)opened(saved);toast(message(e),'error')}
      else{
        warn(message(e));
        void refreshProjects().catch(()=>undefined);
      }
    }finally{admission.current=false;wait(false);inline?.busy(false)}
  }
  const canAdd=jobs.length+linked.length<16;
  const next=()=>{
    try{checkedProductionBrief(needs);warn('');clarify(false)}catch(e){warn(message(e))}
  };
  const via=!touched&&hint&&(sub===chooseSubproject||!invalidScope&&scopeKey(hint)===scopeKey({project,sub}))?
    (pending?'待同步':inherited?.via??(work?.owner?'已关联':prepared&&projects.length===1?'当前项目':'按要求匹配')):undefined;
  const footer=<>
    {discuss&&(!material||requirements)&&<button type="button" disabled={busy} onClick={discuss}>仅对话与写作</button>}
    {!inline&&material&&!requirements&&!pending&&<button type="button" onClick={()=>clarify(true)}>上一步 · 材料需求</button>}
    {!requirements&&!discuss&&!material&&<small className="qd-arrange-summary" aria-live="polite">
      {agents?agents+' 项交给 Agent'+(unassigned.length>agents?' · '+(unassigned.length-agents)+' 项我跟进':''):linked.length?'关联原任务，不重复派发':'只保存，不发送消息'}
    </small>}
    <span className="grow"/>
    {requirements?<button type="button" className="primary" onClick={next}>下一步 · 核对分工</button>:
    <button type="button" className="primary" disabled={busy||!project||duplicate||!!invalidScope||!jobs.length&&!linked.length||!!inline&&(!title.trim()||jobs.some(j=>!j.title.trim()||j.agentId&&!available.has(j.agentId)))} onClick={()=>void save()}>
      {!!agents&&!busy&&<I n="plane" size={15}/>}{busy?'保存中…':agents?'确认并派发 '+agents+' 项':'确认保存'}</button>}</>;
  const fields=<fieldset ref={form} disabled={busy} className="qd-arrange" onChangeCapture={inline?.changed}>
      <DispatchHeading available={available} defaultId={defaultId} recipients={requirements?[]:linked.length&&!recipients.length?['@link']:recipients}>
        <label className="qd-work-topic">工作主题<input type="text" value={title} placeholder="这几项工作要一起完成什么？" maxLength={100} onChange={e=>edit(e.target.value)}/></label>
      </DispatchHeading>
      {(draft?hasMaterials(draft)||draft.goal.trim()!==title.trim():agents>0&&request!==title)&&<details className="qd-shared-material"><summary>{draft?hasMaterials(draft)?'查看共同材料':'查看共同目标':'查看原始要求'} · {request.length.toLocaleString()} 字</summary>
        {draft?<PreparationPreview value={draft}/>:<p>{request}</p>}</details>}
      {requirements?<><ProductionFields value={needs} change={fill}/>
        <p className="helper">确认文案后再排版，预览时还可以批注。</p>
      </>:<>
      <DispatchPath stamp={project+'/'+sub} via={via} parent={<>
        <WorkLinkPicker value={project} label="所属项目" placeholder={project?'重新选择项目':'选择或新建项目'} search="搜索项目" icon="folder"
          disabled={!!pending} items={[{id:fresh,title:'新建项目',icon:'plus'},...projectOptions(projects)]}
          onChange={id=>{if(id!==project)switchScope(id,'')}}/>
        {project===fresh&&<input aria-label="新项目名称" placeholder="项目名称" type="text" maxLength={80} value={name} onChange={e=>rename(e.target.value)}/>}
      </>} child={<>
        <WorkLinkPicker label="子项目" placeholder={sub===chooseSubproject?'请选择子项目':sub?'重新选择子项目':'直接放入项目'} value={sub} search="搜索子项目" icon="folder"
          disabled={!project||!!pending} items={[{id:'',title:'直接放入项目'},{id:fresh,title:'新建子项目',icon:'plus'},
            ...groups.map(g=>({id:g.id,title:g.name}))]} onChange={id=>switchScope(project,id)}/>
        {sub===fresh&&<input type="text" aria-label="新子项目名称" placeholder="子项目名称" maxLength={80} value={group} onChange={e=>groupName(e.target.value)}/>}
      </>}/>
      {invalidScope?<p role="alert" className="warn">{invalidScope}</p>:inherited?.choose&&!project&&<p className="helper">请为这次分工选择项目。</p>}
      <h3>分工与日程 <small>共 {jobs.length+linked.length} 项</small></h3>
      {agents>0&&jobs.length+linked.length>1&&<div className="qd-arrange-counts" role="status" aria-label="分工汇总">
        {Array.from(counts,([id,n])=><span key={id}>{id==='@adjust'?'并行分工':id==='@auto'?'auto':id?available.get(id)||'执行者不可用':'我跟进'} <strong>{n} 项</strong></span>)}
        {!!linked.length&&<span>仅关联 <strong>{linked.length} 项</strong></span>}
      </div>}
      <div className="qd-arrange-jobs">
      {jobs.map((job,i)=>{
        const goal=<textarea rows={1} data-job={i} aria-label={'任务 '+(i+1)} value={job.title} maxLength={160}
          placeholder="这项任务要完成什么？" onChange={e=>update(i,{title:e.target.value})}/>;
        return <div className="qd-arrange-row" key={keys[i]} data-existing={!!matches[i].length||undefined}>
        <span className="qd-row-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
        {matches[i].length?goal:<DispatchComposer key={project} available={available} busy={busy} disabled={local}
          choices={{label:'任务 '+(i+1)+' 执行者',personal:'我跟进',parallelLabel:'任务 '+(i+1)+' 并行分工'}}
          agentId={job.automatic?'@auto':job.agentId||'@me'} defaultId={defaultId} canAdjust={canPlan} plan={job.parallel}
          change={(value,parallel)=>update(i,{parallel,personal:value==='@me',automatic:value==='@auto'?true:undefined,
            agentId:parallel?.coordinatorId??(value==='@me'?undefined:value==='@auto'?defaultId:value)})}
          tools={<JobDate job={job} index={i+1} zone={zone} change={due=>update(i,{due})}/>}>
          {goal}
        </DispatchComposer>}
        <button type="button" className="icon" aria-label={'移除任务 '+(i+1)} onClick={()=>remove(i)}><I n="close" size={14}/></button>
      {!!matches[i].length&&<section className="qd-existing-tasks" aria-label={'任务 '+(i+1)+' 的已有任务'}>
        <p role="status">关联后沿用原任务的执行者和排期，不再派发。独立任务请另写目标。</p>
        {matches[i].map(row=><TaskEntry key={row.key} row={row}
          action={linked.includes(row.task)?'仅保留原任务':'关联原任务'} onSelect={()=>useOriginal(i,row.task)}/>)}
      </section>}
      </div>})}
      </div>
      {linked.map(id=>{
        const row=options.find(t=>t.task===id);
        return <div className="line qd-arranged-link" key={id}><I n="link"/>
          <span className="grow">{row?.title||'任务已变化'}{row&&<small>{taskContext(row)}</small>}</span>
          <small>仅关联</small><button type="button" aria-label="取消关联" onClick={()=>{inline?.changed();link(linked.filter(t=>t!==id))}}><I n="close"/></button></div>;
      })}
      <div className="line qd-arrange-more"><button data-job="-1" type="button" disabled={!canAdd} onClick={()=>{
        inline?.changed();setKeys([...keys,crypto.randomUUID()]);set([...drafts,{title:''}]);nextFocus.current=jobs.length;
      }}><I n="plus"/>添加任务</button>
        {!!options.length&&<WorkLinkPicker value="" label="关联已有任务" placeholder="关联已有任务" search="搜索任务" disabled={!canAdd}
          items={options.filter(t=>!linked.includes(t.task)).map(t=>({id:t.task,title:t.title,detail:[taskContext(t),t.status].join(' · ')}))}
          onChange={id=>{inline?.changed();link([...linked,id])}} icon="link"/>}</div>
      <p className="helper">{canPlan?'每项任务单独跟进，多位 Agent 可共同交付一份结果。':''}截止日期会同步到日程。</p>
      {!pending&&!local&&<label className="line qd-arrange-draft">
        <input type="checkbox" checked={material} onChange={e=>{include(e.target.checked);if(!inline)clarify(e.target.checked)}}/>
        {material?'按已确认的需求准备材料，稍后起草文案':'这项工作还需要准备材料'}
      </label>}
      {inline&&material&&<ProductionFields value={needs} change={fill}/>}
      </>}
      {!requirements&&!invalidScope&&existing&&project&&(work?.owner?.project!==project||(work?.owner?.sub||'')!==sub)&&
        <p className="helper">确认后，整篇笔记将归入「{[target?.project.name||name,sub===fresh?group:target?.projectPlanning?.subprojects?.find(g=>g.id===sub)?.name].filter(Boolean).join(' / ')}」，原有待办不变。</p>}
      {agents>0&&!inline&&<p className="helper">确认后，所选 Agent 将收到任务、原始要求和相关项目记忆。</p>}
      {!inline&&error&&<p role="alert" className="warn">{error}</p>}
    </fieldset>;
  if(inline)return <div className="qprep-pane qprep-batch">
    <div className="modalBody">{fields}</div>
    <footer>{error&&<p role="alert" className="warn">{error}</p>}{footer}</footer>
  </div>;
  return <div className="qd-writing qd-arrangement"><Modal wide lead={material&&!pending?<span className="arrangeStep" aria-label={requirements?'第一步，共两步':'第二步，共两步'}>
    <i data-active={requirements||undefined}>01</i><i data-active={!requirements||undefined}>02</i>
  </span>:<span className="qd-send-mark"><I n="plane" size={18}/></span>} title={pending?'核对未同步的工作':requirements?'明确材料需求':'安排工作'} onClose={()=>!busy&&close()} foot={footer}>{fields}</Modal></div>;
}
