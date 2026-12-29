import {Fragment,useMemo,useRef,useState} from 'react';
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
import {ProductionFields} from './ProductionFields';
import {dateInZone} from '../../../src/data/timeline';
import {isLocalOnly,hasSecret} from '../../../src/data/chat/privacy';
import {ParallelPlanEditor,newParallelPlan,parallelPlanIssue} from '../../../src/components/projects/ParallelPlanEditor';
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
  request:string;prepared?:boolean;preset?:ProductionBrief;existing?:KnowledgeNote;current?:Membership;clips?:Studio['clips'];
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

export function WorkArrangementDialog({request,prepared,preset,existing,current,clips,close,opened,discuss}:Props){
  const {api,projectSnapshots,refreshProjects,toast}=useWorkdeck();
  const [projects,load]=useState(()=>projectSnapshots.filter(s=>!s.project.deletedAt&&s.project.id));
  // Only the goal may suggest jobs, dates or a destination. Quoted material
  // is made visible for review but cannot assign work by itself.
  const intent=prepared?existing?.taskPreparation?.goal||'':request;
  const [brief]=useState(()=>workBrief(intent,new Date(),preset?.edition));
  const work=current??existing?.studio?.work;
  const intake=existing?.studio?.work?.intake;
  const pending=intake?.pending;
  const [hint]=useState(()=>suggestedScope(intent,projects,work?.owner));
  const [project,select]=useState(hint?.project||(!projects.length?fresh:''));
  const [sub,under]=useState(pending?.newGroup?fresh:hint?.sub||'');
  const [name,rename]=useState(pending?.title||brief.title),[group,groupName]=useState(pending?.newGroup||brief.title);
  const [title,edit]=useState(pending?.title||brief.title);
  const [jobs,set]=useState<WorkJob[]>(pending?.jobs??brief.jobs),[linked,link]=useState(pending?.linked??[]);
  const [needs,fill]=useState(()=>pending?.brief||preset||suggestBriefing(intent,brief.kind||'briefing'));
  const [material,include]=useState(!!(pending?.brief||!pending&&!prepared&&brief.kind));
  const [requirements,clarify]=useState(!pending&&!preset&&!prepared&&!!brief.kind);
  const [busy,wait]=useState(false),[error,warn]=useState('');
  const admission=useRef(false),creation=useRef<{name:string;id:string}>(undefined);
  const target=projects.find(s=>s.project.id===project);
  const {available,runtime}=useTaskAgents(target);
  const local=isLocalOnly(request)||hasSecret(request);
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
  const counts=new Map<string,number>();
  for(const {agentId='',parallel} of unassigned){
    const key=parallel?'@adjust':agentId;
    counts.set(key,(counts.get(key)||0)+1);
  }
  function useOriginal(i:number,id:string){
    set(jobs.filter((_,n)=>n!==i));
    if(!linked.includes(id))link([...linked,id]);
    warn('');
  }
  function update(i:number,patch:Partial<WorkJob>){
    set(jobs.map((row,index)=>index===i?{...row,...patch}:row));
  }
  function switchScope(id:string,next:string){
    select(id);under(next);link([]);warn('');
    if(id!==project)set(jobs.map(({agentId,parallel,...job})=>job));
  }
  async function save(){
    if(admission.current||duplicate)return;
    admission.current=true;wait(true);warn('');
    let saved:KnowledgeNote|undefined,presented=false;
    try{
      const label=title.trim(),newGroup=sub===fresh?group.trim():undefined;
      if(!label||!request.trim()||request.length>6000||jobs.some(j=>!j.title.trim())||!jobs.length&&!linked.length)
        throw Error('请填写工作主题和任务，或关联已有任务。');
      if(sub===fresh&&!newGroup)throw Error('请填写子项目名称。');
      checkWorkContent([label,request,newGroup||'',project===fresh?name.trim():'',...jobs.map(j=>j.title)]);
      if(existing?.studio?.work?.production?.approval?.marks.length)throw Error('请先回到文案处理成品批注，再安排工作。');
      for(const job of jobs)if(job.parallel){
        const issue=parallelPlanIssue(job.parallel,available);
        if(!canPlan||issue)throw Error(issue||'请核对并行分工。');
      }
      if(jobs.some(j=>j.agentId&&!available.has(j.agentId)))throw Error('请核对执行者，或先选择自己跟进。');
      const confirmed=material?checkedProductionBrief(needs):undefined;
      if(jobs.length+linked.length>16)throw Error('每次最多安排 16 项任务。');
      if(new Set(jobs.map(j=>foldName(j.title))).size!==jobs.length)
        throw Error('任务名称重复，请合并或更名。');
      let snapshot=target;
      if(project===fresh){
        const value=name.trim();
        if(!value)throw Error('请填写新项目名称。');
        if(creation.current?.name!==value)creation.current={name:value,id:crypto.randomUUID()};
        const result=await api.createProject({name:value,requestId:creation.current.id,...material&&{outcomeNoteTemplate:editionChannel(needs.edition)}});
        if(!result.ok||!result.projectId)throw Error(result.message||'项目未创建。');
        const latest=(await api.listProjects()).filter(s=>!s.project.deletedAt);
        load(latest);select(result.projectId);
        snapshot=latest.find(s=>s.project.id===result.projectId);
      }
      if(!snapshot)throw Error('请选择所属项目。');
      const batch={title:label,request,brief:confirmed,project:snapshot.project.id,sub:sub&&sub!==fresh?sub:undefined,newGroup,
        jobs:jobs.map(j=>({...j,title:j.title.trim()})),linked,expectedRevision:snapshot.projectPlanning?.revision??0};
      saved=await prepareArrangement(api,{blank:blankNote(),existing,prepared,batch,edition:material?needs.edition:undefined,refs:work?.refs||[],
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
        try{load((await api.listProjects()).filter(s=>!s.project.deletedAt))}catch{/* Keep the review open. */}
      }
    }finally{admission.current=false;wait(false)}
  }
  const canAdd=jobs.length+linked.length<16;
  const next=()=>{
    try{checkedProductionBrief(needs);warn('');clarify(false)}catch(e){warn(message(e))}
  };
  return <div className="qd-writing"><Modal wide lead={material&&!pending&&<span className="arrangeStep" aria-label={requirements?'第一步，共两步':'第二步，共两步'}>
    <i data-active={requirements||undefined}>01</i><i data-active={!requirements||undefined}>02</i>
  </span>} title={pending?'核对未同步的工作':requirements?'明确材料需求':'安排工作'} onClose={()=>!busy&&close()} foot={<>
    {discuss&&(!material||requirements)&&<button type="button" disabled={busy} onClick={discuss}>仅对话与写作</button>}
    {material&&!requirements&&!pending&&<button type="button" onClick={()=>clarify(true)}>上一步 · 材料需求</button>}
    <span className="grow"/>
    {requirements?<button type="button" className="primary" onClick={next}>下一步 · 核对分工</button>:
    <button type="button" className="primary" disabled={busy||!project||duplicate} onClick={()=>void save()}>
      {busy?'保存中…':agents?'确认并派发 '+agents+' 项':'确认保存'}</button>}</>}>
    <fieldset disabled={busy} className="qd-arrange">
      <label>工作主题<input type="text" value={title} maxLength={100} onChange={e=>edit(e.target.value)}/></label>
      {prepared&&<details className="qd-shared-material"><summary>查看共同材料 · {request.length.toLocaleString()} 字</summary>
        <p>{request}</p></details>}
      {requirements?<><ProductionFields value={needs} change={fill}/>
        <p className="helper">确认文案后再排版，预览时还可以批注。</p>
      </>:<>
      <div className="qd-arrange-scope">
        <div>所属项目<WorkLinkPicker value={project} label="所属项目" placeholder="选择或新建项目" search="搜索项目" icon="folder"
          disabled={!!pending} items={[{id:fresh,title:'新建项目',icon:'plus'},...projectOptions(projects)]} onChange={id=>switchScope(id,'')}/>
          {project===fresh&&<input aria-label="新项目名称" placeholder="项目名称" type="text" maxLength={80} value={name} onChange={e=>rename(e.target.value)}/>}</div>
        <div>子项目<WorkLinkPicker label="子项目" placeholder="直接放入项目" value={sub} search="搜索子项目" icon="folder"
          disabled={!project||!!pending} items={[{id:'',title:'直接放入项目'},{id:fresh,title:'新建子项目',icon:'plus'},
            ...target?.projectPlanning?.subprojects?.map(g=>({id:g.id,title:g.name}))||[]]} onChange={id=>switchScope(project,id)}/>
          {sub===fresh&&<input type="text" aria-label="新子项目名称" placeholder="子项目名称" maxLength={80} value={group} onChange={e=>groupName(e.target.value)}/>}</div>
      </div>
      <h3>分工与日程 <small>共 {jobs.length+linked.length} 项</small></h3>
      {agents>0&&<div className="qd-arrange-counts" role="status" aria-label="分工汇总">
        {Array.from(counts,([id,n])=><span key={id}>{id==='@adjust'?'并行分工':id?available.get(id)||'执行者不可用':'我跟进'} <strong>{n} 项</strong></span>)}
        {!!linked.length&&<span>仅关联 <strong>{linked.length} 项</strong></span>}
      </div>}
      <p className="helper">每项任务单独跟进，截止日期同步到日程。选「我跟进」不会给同事发消息。</p>
      {jobs.map((job,i)=><Fragment key={i}><div className="qd-arrange-row" data-existing={!!matches[i].length||undefined}>
        <span className="qd-row-number" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
        <input type="text" aria-label={'任务 '+(i+1)} value={job.title} maxLength={160} placeholder="要完成什么" onChange={e=>update(i,{title:e.target.value})}/>
        {!matches[i].length&&<><select aria-label={'任务 '+(i+1)+' 执行者'} value={job.parallel?'@adjust':job.agentId||''} disabled={local} onChange={e=>{
          const parallel=e.target.value==='@adjust'?newParallelPlan(available,job.agentId):undefined;
          update(i,{agentId:parallel?.coordinatorId||e.target.value||undefined,parallel});
        }}>
          <option value="">我跟进</option>
          {(canPlan||job.parallel)&&<option value="@adjust">并行分工</option>}
          {[...available].map(([id,label])=><option key={id} value={id}>{'派给 '+label}</option>)}
        </select>
        <JobDate job={job} index={i+1} zone={zone} change={due=>update(i,{due})}/></>}
        <button type="button" className="icon" aria-label={'移除任务 '+(i+1)} onClick={()=>set(jobs.filter((_,n)=>n!==i))}><I n="close" size={14}/></button>
      </div>
      {!matches[i].length&&job.parallel&&<ParallelPlanEditor agents={available} busy={busy} plan={job.parallel}
        change={parallel=>update(i,{agentId:parallel.coordinatorId,parallel})}/>}
      {!!matches[i].length&&<section className="qd-existing-tasks" aria-label={'任务 '+(i+1)+' 的已有任务'}>
        <p role="status">关联后沿用原任务的执行者和排期，不再派发。独立任务请另写目标。</p>
        {matches[i].map(row=><TaskEntry key={row.key} row={row}
          action={linked.includes(row.task)?'仅保留原任务':'关联原任务'} onSelect={()=>useOriginal(i,row.task)}/>)}
      </section>}
      </Fragment>)}
      {linked.map(id=>{
        const row=options.find(t=>t.task===id);
        return <div className="line qd-arranged-link" key={id}><I n="link"/>
          <span className="grow">{row?.title||'任务已变化'}{row&&<small>{taskContext(row)}</small>}</span>
          <small>仅关联</small><button type="button" aria-label="取消关联" onClick={()=>link(linked.filter(t=>t!==id))}><I n="close"/></button></div>;
      })}
      <div className="line"><button type="button" disabled={!canAdd} onClick={()=>set([...jobs,{title:''}])}><I n="plus"/>添加任务</button>
        {!!options.length&&<WorkLinkPicker value="" label="关联已有任务" placeholder="关联已有任务" search="搜索任务" disabled={!canAdd}
          items={options.filter(t=>!linked.includes(t.task)).map(t=>({id:t.task,title:t.title,detail:[taskContext(t),t.status].join(' · ')}))}
          onChange={id=>link([...linked,id])} icon="link"/>}</div>
      {!pending&&!local&&<label className="line qd-arrange-draft">
        <input type="checkbox" checked={material} onChange={e=>{include(e.target.checked);clarify(e.target.checked)}}/>
        {material?'按已确认的需求准备材料，稍后起草文案':'这项工作还需要准备材料'}
      </label>}
      </>}
      {!requirements&&existing&&project&&(work?.owner?.project!==project||(work?.owner?.sub||'')!==sub)&&
        <p className="helper">确认后，整篇笔记将归入「{[target?.project.name||name,sub===fresh?group:target?.projectPlanning?.subprojects?.find(g=>g.id===sub)?.name].filter(Boolean).join(' / ')}」，原有待办不变。</p>}
      {agents>0&&<p className="helper">{prepared?'每个执行者会收到自己的任务、相同的共同材料和相关项目记忆。':'确认后，所选 Agent 将收到任务、原始要求和相关项目记忆。'}</p>}
      {error&&<p role="alert" className="warn">{error}</p>}
    </fieldset>
  </Modal></div>;
}
