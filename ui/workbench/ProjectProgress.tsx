import {TaskOwnerMark} from '../../src/components/projects/TaskOwnerMark';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {readKnowledge} from '../../src/data/knowledgeStore';
import {ProgressTrail} from './ProgressTrail';
import {ProgressCount,ProgressEditor,ProgressEvent} from '../../src/components/projects/ProgressControls';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryDialog';
import {memoryExcerpt,projectWorkFacts} from '../../src/data/projectMemoryFacts';
import {deriveLedger} from '../../src/data/collaboration';
import {dayBounds,timeInZone} from '../../src/data/timeline';
import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot,TaskProgressOrigin} from '../../src/data/types';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {pathLabel,taskScope,progressByTask,taskForTodo,type ProgressPoint} from '../../src/data/projections/projectProgress';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {isBusinessTask} from '../../src/data/projectWorkflow';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {TaskScheduleButton,TaskScheduleDialog} from '../../src/components/schedule/TaskScheduleButton';
import './project-progress.css';


const labels={home:'首页',note:'帮你记',project:'帮你管',schedule:'日程',agent:'Agent',todo:'笔记待办'};
const emptyNotes:KnowledgeNote[]=[];
type Target={projectId:string;taskId:string};
type Props={
  projects:Snapshot[];origin:TaskProgressOrigin;notes?:KnowledgeNote[];initial?:Target;
  date?:string;prepare?:()=>Promise<unknown>;onDismiss:()=>void;initialText?:string;onSaved?:(projectId:string,taskId:string)=>void;
};
type Row=ReturnType<typeof subprojectOverview>['loose'][number];

function entries(project:Snapshot,opts:Pick<Props,'origin'|'notes'>,lookup:ReturnType<typeof taskForTodo>){
  const {groups,loose}=subprojectOverview(project);
  const all=[...groups,...(loose.length?[{id:'',name:'直属任务',tasks:loose}]:[])].filter(group=>group.tasks.length);
  const updates=progressByTask(project,{notes:opts.notes,lookup,includeAgent:true});
  const linked=new Set<string>();
  const noteId=opts.origin.noteId;
  for(const group of all)for(const {task} of group.tasks){
    if(noteId && (task.inputs?.some(input=>input.noteSource?.noteId===noteId) ||
      task.personalRecords?.some(entry=>entry.progressOrigin?.noteId===noteId)))linked.add(task.id);
  }
  return {project,groups:all,updates,linked};
}
export function ProgressDialog({projects,origin,initial,notes:attached,date,prepare,onDismiss,initialText,onSaved}:Props){
  // The project directory can open this dialog before a notebook is mounted.
  const [restored,setRestored]=useState(emptyNotes);
  useEffect(()=>{
    if(attached)return;
    let current=true;
    void readKnowledge().then(data=>{if(current)setRestored(data.notes);}).catch(()=>{});
    return ()=>{current=false;};
  },[attached]);
  const notes=attached??restored;
  const [showNext,filterNext]=useState(false);
  const {api,refreshProjects,toast}=useWorkdeck();
  const pending=useRef(false);
  const [saving,setSaving]=useState(false);
  const [issue,setIssue]=useState('');
  const [discard,setDiscard]=useState(false);
  const [scheduling,schedule]=useState<string>();
  const [timeBusy,setTimeBusy]=useState(false);
  const panel=useRef<HTMLDivElement>(null);
  function returnFromSchedule(){
    schedule(undefined);
    requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('.qd-schedule-trigger')?.focus({preventScroll:true}));
  }
  const [onlyRelated,setRelated]=useState(true);
  const input=useRef<HTMLTextAreaElement>(null);
  const [drafts,setDrafts]=useState<Record<string,{id:string;text:string;next?:string}>>({});
  const [target,change]=useState<Target|undefined>(initial);
  const options=useMemo(()=>{
    const lookup=taskForTodo(projects);
    return projects.filter(s=>!s.project.deletedAt).map(s=>entries(s,{notes,origin},lookup)).filter(o=>o.groups.length);
  },[projects,notes,origin.kind,origin.noteId]);
  const related=!!origin.noteId && options.some(row=>row.linked.size);
  const scoped=related && onlyRelated;
  const choices=scoped?options.filter(row=>row.linked.size):options;
  const selected=choices.find(row=>row.project.project.id===target?.projectId)??choices[0];
  const snapshot=selected?.project;
  const projectId=snapshot?.project.id;
  const coverId=useMemo(()=>{
    if(!projectId)return;
    const id=analysisNoteId(projectId);
    return notes.find(note=>note.id===id)?.coverId??projectCoverId(projectId);
  },[projectId,notes]);
  const cover=useNoteCover(coverId);
  const groups=selected?.groups.map(g=>({...g,tasks:scoped?g.tasks.filter(row=>selected.linked.has(row.task.id)):g.tasks})).filter(g=>g.tasks.length)??[];
  const group=groups.find(g=>g.tasks.some(row=>row.task.id===target?.taskId))??groups[0];
  const active=group?.tasks.find(row=>row.task.id===target?.taskId)??group?.tasks.find(t=>!t.done)??group?.tasks[0];
  const taskId=active?.task.id;
  const key=JSON.stringify([projectId,taskId]);
  const seed=useRef(initialText);
  useEffect(()=>{
    if(!seed.current||!taskId||!projectId)return;
    const text=seed.current;seed.current=undefined;
    const id=crypto.randomUUID();
    setDrafts(prev=>prev[key]?prev:{...prev,[key]:{id,text}});
  },[key,taskId,projectId]);
  const draft=drafts[key],value=draft?.text??'';
  const history=selected?.updates.get(taskId)??[];
  const nextSteps=history.filter(row=>row.nextStep);
  const onlyNext=showNext && nextSteps.length>0;
  const unsaved=Object.values(drafts).some(item=>item.text.trim()||item.next?.trim());
  function switchTo(id:string,task=''){
    filterNext(false);
    setConfirm(undefined);setReason('');
    change({projectId:id,taskId:task});
    setIssue('');
    setDiscard(false);
  }
  function dismiss(){
    if(pending.current)return;
    if(unsaved)setDiscard(true);
    else onDismiss();
  }
  async function post(){
    if(!draft || !value.trim() || pending.current || !active || !projectId)return;
    setIssue('');setSaving(true);pending.current=true;
    try{
      if(prepare && !(await prepare()))throw Error('请先保存笔记，再记录进展。');
      const result=await api.addTaskInput(projectId,taskId,value,draft.id,[],{personal:true,progressOrigin:origin,
        expectedTaskVersion:active.state?.version,nextStep:draft.next?.trim()||undefined});
      if(!result.ok)throw Error(result.message||'进展暂时未保存。');
      setDrafts(prev=>{const next={...prev};delete next[key];return next;});
      switchTo(projectId,taskId);
      toast('已记录到「'+active.task.title+'」');
      try{await refreshProjects();}catch{setIssue('已保存进展，请重新打开项目查看最新记录。');}
      onSaved?.(projectId,taskId);
    }catch(error){setIssue(error instanceof Error?error.message:'进展暂时未保存。');}
    finally{pending.current=false;setSaving(false);}
  }
  const total=groups.reduce((n,g)=>n+g.tasks.length,0);
  const done=groups.reduce((n,g)=>n+g.tasks.filter(t=>t.done).length,0);
  const next=draft?.next;
  function editDraft(patch:{text?:string;next?:string}){
    const id=crypto.randomUUID();
    setDrafts(previous=>({...previous,[key]:{...previous[key],text:previous[key]?.text??'',...patch,id}}));
    setDiscard(false);setIssue('');
  }
  const [updating,setUpdating]=useState(false);
  const [confirm,setConfirm]=useState<'done'|'blocked'>();
  const [reason,setReason]=useState('');
  async function setStatus(status:string){
    if(!active?.personal || pending.current || !status)return;
    pending.current=true;
    setSaving(true);setUpdating(true);setIssue('');
    try{
      const result=await api.collaborate({projectId,taskId,expectedVersion:active.state?.version,
        type:status==='reopen'?'reopen':'set_task_state',idempotencyKey:crypto.randomUUID(),
        payload:status==='reopen'?{reason:'继续推进个人任务'}:{status,...(status==='blocked'&&{reason:reason.trim()})}});
      if(!result.ok)throw Error(result.message||'状态未更新，请重试。');
      switchTo(projectId,taskId);
      await refreshProjects();
    }catch(error){setIssue(error instanceof Error?error.message:'状态未更新，请重试。');}
    finally{pending.current=false;setSaving(false);setUpdating(false);}
  }
  const state=active?.done?'done':active?.state?.status;
  const memoryStatus=useMemo(()=>{
    if(!snapshot || !taskId || active.personal)return;
    return projectWorkFacts(snapshot,deriveLedger(snapshot,[taskId])).get(taskId)?.label;
  },[snapshot,taskId,active?.personal]);
  const currentStatus=memoryStatus??(state==='paused'?'已暂停':state==='blocked'?'待协作':active?.label==='待推进'&&history.length?'有进展':active?.label);
  const states=[
    ['ready','待开始','clock'],['running','进行中','play'],['blocked','待协作','alert'],['paused','暂停','pause'],['done','已完成','check-circle'],
  ] as const;
  const close=<DialogCloseButton label="关闭项目进展" onClick={dismiss} disabled={saving}/>;
  return <ModalDialog className="q-work-progress-dialog" aria-label="项目进展" busy={saving||timeBusy} onDismiss={scheduling?returnFromSchedule:dismiss} initialFocus="textarea">
    {active && snapshot ? <div className="q-progress-layout" data-extended={history.some(p=>p.text.length>=180 || p.text.split('\n',5).length>=4) || groups.some(g=>g.tasks.some(row=>(selected?.updates.get(row.task.id)?.length??0)>=3)) || undefined}>
      <div className="q-progress-project" inert={scheduling!==undefined}>
        <div className="q-progress-overview">
          <div className="q-progress-eyebrow">项目进展<ProjectMemoryButton snapshot={snapshot} taskId={taskId}/></div>
          <label className="q-progress-select">
            {cover && <img className="q-progress-cover" alt="" src={cover}/>}
            <strong title={snapshot.project.name}>{snapshot.project.name}</strong>
            <Icon name="chevron-down" size={16}/>
            <select aria-label="进展所属项目" value={projectId} disabled={saving} onChange={e=>switchTo(e.target.value)}>
              {choices.map(({project:{project}})=><option value={project.id} key={project.id}>{project.name}</option>)}
            </select>
          </label>
          <ProgressCount done={done} total={total} scoped={!!scoped}/>
        </div>
        <div className="q-progress-tree" role="group" aria-label="进展所属子项目">
          {groups.map(g=><div key={g.id} data-selected={group===g}>
            <button type="button" className="q-progress-branch" aria-pressed={group===g} disabled={saving}
              onClick={()=>{if(group!==g)switchTo(projectId,(g.tasks.find(t=>!t.done)??g.tasks[0]).task.id);}}>
              <Icon name={group===g?'chevron-down':'chevron-right'} size={15}/>
              <span>{g.name}</span>
              <small>{g.tasks.filter(t=>t.done).length}/{g.tasks.length}</small>
            </button>
            {g===group && <div className="q-work-progress-tasks" role="group" aria-label="选择进展任务">
              {group.tasks.map((row:Row)=>{
                const local=drafts[JSON.stringify([projectId,row.task.id])];
                const touched=!!(local?.text.trim() || local?.next?.trim());
                return <button type="button" key={row.task.id} disabled={saving} aria-pressed={row===active}
                  title={row.task.title} onClick={()=>switchTo(projectId,row.task.id)}>
                  <i aria-hidden="true" data-running={row.state?.status==='running'} data-done={row.done}>
                    {row.done && <Icon name="check" size={10}/>}
                  </i><span>{row.task.title}</span>
                  {touched ? <small>草稿</small> : row.owner==='agent'?<TaskOwnerMark task={row.task} snapshot={snapshot}/>:null}
                </button>;
              })}
            </div>}
          </div>)}
        </div>
        {related && <button type="button" className="q-work-progress-filter" aria-label="本篇关联" aria-pressed={scoped}
          disabled={saving} onClick={()=>{setRelated(!scoped);if(!scoped&&!selected.linked.has(taskId))switchTo('');}}>
          <Icon name="link" size={14}/>只看本篇关联<i/></button>}
        <ProgressTrail done={done} total={total}/>
      </div>
      {scheduling && <TaskScheduleDialog embedded initialDate={scheduling} initialProjectId={projectId} initialTaskId={taskId}
        onBusy={setTimeBusy} onClose={returnFromSchedule}/>}
      <div className="q-progress-page" ref={panel} hidden={!!scheduling}>
        <header><span><Icon name="folder" size={15}/>{group.name}</span>{close}</header>
        <div className="q-progress-body" key={key}>
          <h2>{active.task.title}</h2>
          <div className="q-progress-byline">
            <span className="q-progress-status" data-state={currentStatus==='有进展'?'recorded':state}><i/>{currentStatus}</span>
            <span><TaskOwnerMark task={active.task} snapshot={snapshot} agent={active.owner==='agent'} withName/></span>
            {!active.done&&!active.personal&&<TaskDispositionButton snapshot={snapshot} taskId={taskId} action="complete" disabled={saving}/>}
            {!active.done && <TaskScheduleButton progress openEditor={schedule} taskId={taskId} projectId={projectId} date={date}/>}
          </div>
          {active.personal&&<div className="q-progress-states" role="group" aria-label="修改任务状态">
            {active.done?<button type="button" disabled={saving} data-state="running" onClick={()=>void setStatus('reopen')}>
              <Icon name="play" size={16}/>重新开启</button>:states.map(([id,label,icon])=><button
                key={id} type="button" data-state={id} aria-pressed={id===state} disabled={saving}
                onClick={()=>{
                  setConfirm(undefined);
                  if(id===state)return;
                  if(id==='blocked'||id==='done')setConfirm(id);else void setStatus(id);
                }}><Icon name={icon} size={19}/>{label}{state===id&&<Icon className="q-progress-active" name="check" size={12}/>}</button>)}
          </div>}
          {confirm&&active.personal&&!active.done&&<div className="q-progress-confirm" role="group" aria-label="确认状态">
            {confirm==='blocked'?<input autoFocus maxLength={2000} aria-label="阻塞原因" value={reason} placeholder="需要谁提供什么帮助？"
              onChange={e=>setReason(e.target.value)} disabled={saving}/>:
              <span>将个人任务标为完成。交付物的验收状态保持不变。</span>}
            <button type="button" disabled={saving} onClick={()=>setConfirm(undefined)}>取消</button>
            <button type="button" disabled={saving||confirm==='blocked'&&!reason.trim()} onClick={()=>void setStatus(confirm)}>
              {confirm==='blocked'?'记录阻碍':'确认完成'}</button>
          </div>}
          {state==='blocked'&&active.state?.blockReason&&<p className="q-progress-reason">{active.state.blockReason}</p>}
          <ProgressEditor label="写项目进展" field={input} value={value} busy={saving}
            submit={saving&&!updating?'记录中…':'记录进展'} save={()=>void post()} change={text=>editDraft({text})}
            placeholder={active.done?'补充这项任务的复盘…':'记录'+(active.task.title.length<=14?'「'+active.task.title+'」的':'')+'新进展…'}
            actions={next===undefined ? <button type="button" disabled={saving} className="q-progress-add" onClick={()=>editDraft({next:''})}>
                <Icon name="plus" size={15}/>下一步</button> : <small>一起记入工作汇报</small>}>
            {next!==undefined && <label className="q-progress-next"><Icon name="arrow-right" size={15}/>
              <input aria-label="下一步" autoFocus placeholder="下一步打算做什么？" disabled={saving}
                maxLength={240} value={next} onChange={e=>editDraft({next:e.target.value})}/>
              {!next && <button type="button" aria-label="移除下一步" disabled={saving} onClick={()=>{editDraft({next:undefined});input.current?.focus();}}><Icon name="close" size={14}/></button>}
            </label>}
          </ProgressEditor>
          {issue && <p role="alert">{issue}</p>}
          <section className="q-work-progress-history" aria-label="进展记录">
            <div className="q-progress-tabs" role="group" aria-label="浏览进展">
              <button type="button" aria-pressed={!onlyNext} onClick={()=>filterNext(false)}>进展记录 <small>{history.length}</small></button>
              {nextSteps.length>0 && <button type="button" aria-pressed={onlyNext} onClick={()=>filterNext(true)}>下一步 <small>{nextSteps.length}</small></button>}
            </div>
            {history.length ? <ol key={onlyNext?'next':history[0]?.id}>{(onlyNext?nextSteps:history).map((event:ProgressPoint)=>
              <ProgressEvent key={event.id} at={event.at} label={labels[event.origin]} origin={event.origin}
                icon={event.origin==='agent'?'ask-ai':event.origin==='schedule'?'calendar':
                  event.origin==='home'?'home':event.origin==='project'?'folder':event.origin==='todo'?'check-square':'pencil'}
                text={onlyNext?event.nextStep!:event.text} runId={event.runId}
                note={event.noteId?notes.find(note=>note.id===event.noteId && !note.archivedAt):undefined}>
                {!onlyNext && event.nextStep && <small className="q-progress-follow"><Icon name="arrow-right" size={14}/>{event.nextStep}</small>}
              </ProgressEvent>)}</ol> : <div className="q-progress-empty"><Icon name="pencil" size={16}/><p>记下第一条进展，写工作汇报时就能回顾。</p></div>}
          </section>
        </div>
      </div>
    </div> : <div className="q-progress-unavailable"><strong>项目进展</strong>{close}<p>暂时没有可记录的任务。可以先从笔记选段创建任务。</p></div>}
    {discard && <div className="q-work-progress-discard" role="alert">还有未保存的进展。
      <button type="button" onClick={()=>setDiscard(false)}>继续写</button>
      <button type="button" onClick={onDismiss}>放弃草稿</button></div>}
  </ModalDialog>;
}

export function ProgressButton(props:Omit<Props,'onDismiss'>){
  const [open,setOpen]=useState(false);
  const {projects,origin,initial}=props;
  const enabled=useMemo(()=>projects.some(project=>!project.project.deletedAt && Object.keys(project.tasks).some(id=>
    !project.collaboration?.tasks[id]?.archived && isBusinessTask(project,id))),[projects]);
  if(!enabled && !open)return null;
  return <>
    <button type="button" className="q-work-progress-trigger" data-from={origin.kind} aria-haspopup="dialog"
      aria-label={initial?'写进展 · '+projects.find(s=>s.project.id===initial.projectId)?.tasks[initial.taskId]?.title:'写项目进展'}
      title="记录已做的事和下一步，同步到任务台账与工作汇报" onClick={()=>setOpen(true)}>
      <Icon name="pencil" size={14}/><span>写进展</span>
    </button>
    {open && createPortal(<ProgressDialog {...props} onDismiss={()=>setOpen(false)}/>,document.body)}
  </>;
}

/** Keep the day summary cheap. Pre-group records once per snapshot or calendar change. */
export function ProjectDay({projects,notes,date,zone}:{projects:Snapshot[];notes:KnowledgeNote[];date:string;zone:string}){
  const [expandedDay,setExpandedDay]=useState<string>();
  const [target,setTarget]=useState<Target>();
  const expanded=expandedDay===date;
  const day=useMemo(()=>{
    const lookup=taskForTodo(projects);
    const [from,until]=dayBounds(date,zone);
    const points:(Target & {key:string;time:number;source:string;name:string;text:string})[]=[];
    let available=false;
    for(const snapshot of projects){
      if(snapshot.project.deletedAt)continue;
      if(!Object.keys(snapshot.tasks).some(id=>!snapshot.collaboration?.tasks[id]?.archived && isBusinessTask(snapshot,id)))continue;
      available=true;
      const index=progressByTask(snapshot,{notes,lookup,includeAgent:true});
      for(const [id,items] of index){
        const task=snapshot.tasks[id];
        if(!task || snapshot.collaboration?.tasks[id]?.archived)continue;
        for(const item of items){
          const time=Date.parse(item.at);
          if(!Number.isFinite(time) || time<from||time>=until)continue;
          points.push({time,projectId:snapshot.project.id,taskId:id,key:JSON.stringify([snapshot.project.id,id,item.id]),
            source:labels[item.origin],name:pathLabel(taskScope(snapshot,task))+' · '+task.title,text:memoryExcerpt(item.text,150)});
        }
      }
    }
    return {available,points:points.sort((a,b)=>b.time-a.time)};
  },[projects,notes,date,zone]);
  if(!day.available)return null;
  const latest=day.points[0];
  return <section aria-label="当天项目进展">
    <div className="q-work-progress-home">
      {latest ? <button type="button" className="q-day-toggle" aria-label="查看当天项目进展" aria-expanded={expanded}
        onClick={()=>setExpandedDay(expanded?undefined:date)}>
        <strong>项目进展 · {day.points.length}<Icon name={expanded?'chevron-down':'chevron-right'} size={14}/></strong>
        {!expanded && <small title={latest.name+' · '+latest.text}>{latest.name} · {latest.text}</small>}
      </button> : <strong>项目进展</strong>}
      <ProgressButton projects={projects} notes={notes} origin={{kind:'home'}} date={date}/>
    </div>
    {expanded && latest && <ol className="q-day-progress-list" aria-label="进展时间线">
      {day.points.map(point=><li key={point.key}>
        <button type="button" onClick={()=>setTarget({projectId:point.projectId,taskId:point.taskId})}>
          <time dateTime={new Date(point.time).toISOString()}>{timeInZone(point.time,zone)}</time>
          <span><small>{point.name} · {point.source}</small><span>{point.text}</span></span>
          <Icon name="chevron-right" size={14}/>
        </button>
      </li>)}
    </ol>}
    {target && createPortal(<ProgressDialog projects={projects} notes={notes} origin={{kind:'home'}} date={date}
      initial={target} onDismiss={()=>setTarget(undefined)}/>,document.body)}
  </section>;
}
