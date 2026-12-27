import {noteLinkedTaskTitle} from '../../src/data/taskDisplayTitle';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import {TaskOwnerMark} from '../../src/components/projects/TaskOwnerMark';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {recordProgress} from '../../src/data/progressCommands';
import {WorkLinkPicker,projectOptions} from './WorkLinkPicker';
import {progressOccurrences,occurrenceLabel,whenLabel,sameSlot,type Occurrence,type ProgressSlot} from '../../src/data/projections/progressTargets';
import {OccurrenceSelect,fromNote,scheduleOptions} from './ProgressDestination';
import {ProgressTrail} from './ProgressTrail';
import {ProgressCount,ProgressEditor,ProgressEvent} from '../../src/components/projects/ProgressControls';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryDialog';
import {memoryExcerpt,projectWorkFacts} from '../../src/data/projectMemoryFacts';
import {deriveLedger} from '../../src/data/collaboration';
import {dayBounds,timeInZone} from '../../src/data/timeline';
import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {clearTaskInputDraft,newTaskInputDraft,readTaskInputDraft,storeTaskInputDraft} from '../../src/data/taskInput';
import type {Snapshot,Task,TaskProgressOrigin} from '../../src/data/types';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {pathLabel,taskScope,progressByTask,taskForTodo,writtenProgress,type ProgressPoint} from '../../src/data/projections/projectProgress';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {isBusinessTask} from '../../src/data/projectWorkflow';
import {Icon} from '../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {TaskScheduleButton,TaskScheduleDialog} from '../../src/components/schedule/TaskScheduleButton';
import './project-progress.css';


const labels={home:'首页',note:'帮你记',project:'项目管理',schedule:'日程',agent:'Agent',todo:'笔记待办',reply:'确认回复'};
const emptyNotes:KnowledgeNote[]=[];
type Target={projectId:string;taskId:string;slot?:ProgressSlot;group?:string};
type Props={
  projects:Snapshot[];origin:TaskProgressOrigin;notes?:KnowledgeNote[];initial?:Target;
  date?:string;prepare?:()=>Promise<unknown>;onDismiss:()=>void;initialText?:string;onOpenNote?:OpenCollectionNote;onSaved?:(projectId:string,taskId:string,slot?:ProgressSlot)=>void;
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
export function ProgressDialog({projects,origin,initial,notes:attached,date,prepare,onDismiss,initialText,onSaved,onOpenNote}:Props){
  const {library,ready}=useKnowledgeLibrary();
  const notes=ready?library.notes:attached??emptyNotes;
  const {api,refreshProjects,toast,projectSnapshots}=useWorkdeck();
  // Resolve a note split across projects before restricting the project picker.
  const all=useMemo(()=>origin.kind==='project'?
    [...projects,...projectSnapshots.filter(p=>!projects.some(s=>s.project.id===p.project.id))]:projects,
    [origin.kind,projects,projectSnapshots]);
  const occurrences=useMemo(()=>progressOccurrences(all,notes).filter(o=>
    origin.kind!=='project'||projects.some(p=>p.project.id===o.slot.projectId)),[all,projects,notes,origin.kind]);
  const [showNext,filterNext]=useState(false);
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
  const [fromHere,filterHere]=useState(false);
  const options=useMemo(()=>{
    const lookup=taskForTodo(all,undefined,notes);
    const list=projects.filter(s=>!s.project.deletedAt).map(s=>entries(s,{notes,origin},lookup));
    for(const row of list){
      if(origin.noteId)for(const [id,points] of row.updates)if(points.some(p=>p.noteId===origin.noteId))row.linked.add(id);
      for(const o of occurrences)if(o.slot.projectId===row.project.project.id&&o.slot.taskId&&fromNote(o,origin.noteId))row.linked.add(o.slot.taskId);
    }
    return list.filter(o=>o.groups.length||occurrences.some(row=>row.slot.projectId===o.project.project.id));
  },[all,projects,notes,origin.kind,origin.noteId,occurrences]);
  const related=!!origin.noteId && options.some(row=>row.linked.size);
  const scoped=related && onlyRelated;
  const choices=scoped?options.filter(row=>row.linked.size):options;
  const selected=choices.find(row=>row.project.project.id===target?.projectId)??choices[0];
  const snapshot=selected?.project;
  const projectId=snapshot?.project.id??'';
  const coverId=useMemo(()=>{
    if(!projectId)return;
    const id=analysisNoteId(projectId);
    return notes.find(note=>note.id===id)?.coverId??projectCoverId(projectId);
  },[projectId,notes]);
  const cover=useNoteCover(coverId);
  const groups=selected?.groups.map(g=>({...g,tasks:scoped?g.tasks.filter(row=>selected.linked.has(row.task.id)):g.tasks})).filter(g=>g.tasks.length)??[];
  const group=groups.find(g=>g.tasks.some(row=>row.task.id===target?.taskId))??groups.find(g=>g.id===target?.group)??groups[0];
  const active=projectId===target?.projectId?group?.tasks.find(row=>row.task.id===target?.taskId):undefined;
  const activeTitle=active&&noteLinkedTaskTitle(active.task);
  const taskId=active?.task.id??'';
  const slot=target?.slot;
  const occurrence=slot&&occurrences.find(o=>sameSlot(o.slot,slot));
  const stale=!!slot&&!occurrence;
  const key=JSON.stringify([target?.projectId,taskId,slot?.key]);
  const calendar=useMemo(()=>scoped?occurrences.filter(o=>fromNote(o,origin.noteId)||options.some(c=>
    c.project.project.id===o.slot.projectId&&!!o.slot.taskId&&c.linked.has(o.slot.taskId))):occurrences,
    [occurrences,scoped,origin.noteId,options]);
  const dates=useMemo(()=>scheduleOptions(calendar,true,origin.noteId),[calendar,origin.noteId]);
  const slots=useMemo(()=>active?occurrences.filter(o=>o.slot.projectId===projectId&&o.slot.taskId===taskId):
    target?.projectId?calendar.filter(o=>o.slot.projectId===target.projectId):calendar,
    [active,occurrences,projectId,taskId,calendar,target?.projectId]);
  const hasTarget=!!active||!!occurrence;
  const seed=useRef(initialText);
  useEffect(()=>{
    if(!seed.current||!hasTarget)return;
    const text=seed.current;seed.current=undefined;
    const id=crypto.randomUUID();
    setDrafts(prev=>prev[key]?prev:{...prev,[key]:{id,text}});
  },[key,hasTarget]);
  const draft=drafts[key],value=draft?.text??'';
  const updates=selected?.updates.get(taskId)??[];
  const log:ProgressPoint[]=slot?(occurrence?.entry.progress??[]).filter(p=>!p.source).map(p=>({...p,
    noteId:p.progressOrigin?.noteId,origin:slot.planId?'schedule' as const:'todo' as const})).reverse():updates;
  const history=fromHere&&origin.noteId?log.filter(p=>p.noteId===origin.noteId):log;
  const nextSteps=history.filter(row=>row.nextStep);
  const onlyNext=showNext && nextSteps.length>0;
  const unsaved=Object.values(drafts).some(item=>item.text.trim()||item.next?.trim());
  function switchTo(id:string,task='',slot?:ProgressSlot,group?:string){
    filterNext(false);filterHere(false);
    setConfirm(undefined);setReason('');
    change({projectId:id,taskId:task,slot,group});
    setIssue('');
    setDiscard(false);
  }
  function chooseOccurrence(o?:Occurrence){
    if(o?.slot.taskId&&!options.some(row=>row.project.project.id===o.slot.projectId&&row.linked.has(o.slot.taskId!)))setRelated(false);
    if(o)switchTo(o.slot.projectId??'',o.slot.taskId??'',o.slot);
    else switchTo(projectId??'',taskId);
  }
  function dismiss(){
    if(pending.current)return;
    if(unsaved)setDiscard(true);
    else onDismiss();
  }
  async function post(){
    if(!draft || !value.trim() || pending.current || stale || (!slot&&(!active||!projectId)))return;
    setIssue('');setSaving(true);pending.current=true;
    try{
      if(prepare && !(await prepare()))throw Error('请先保存笔记，再记录进展。');
      await recordProgress(api,{id:draft.id,text:value,origin,nextStep:draft.next?.trim()||undefined,
        ...(slot?{slot}:{projectId:projectId!,taskId,version:active?.state?.version})});
      setDrafts(prev=>{const next={...prev};delete next[key];return next;});
      filterNext(false);
      toast('已记录到 '+(occurrence?occurrenceLabel(occurrence):snapshot?.project.name+' / '+activeTitle));
      try{await refreshProjects();}catch{setIssue('已保存进展，请重新打开项目查看最新记录。');}
      onSaved?.(slot?.projectId??(slot?'':projectId!),taskId,slot);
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
    if(!snapshot || !taskId || active?.personal)return;
    return projectWorkFacts(snapshot,deriveLedger(snapshot,[taskId])).get(taskId)?.label;
  },[snapshot,taskId,active?.personal]);
  const currentStatus=memoryStatus??(state==='paused'?'已暂停':state==='blocked'?'待协作':active?.label==='待推进'&&history.length?'有进展':active?.label);
  const states=[
    ['ready','待开始','clock'],['running','进行中','play'],['blocked','待协作','alert'],['paused','暂停','pause'],['done','已完成','check-circle'],
  ] as const;
  const close=<DialogCloseButton label="关闭项目进展" onClick={dismiss} disabled={saving}/>;
  return <ModalDialog className="q-work-progress-dialog" aria-label="项目进展" busy={saving||timeBusy} onDismiss={scheduling?returnFromSchedule:dismiss} initialFocus="textarea">
    {<div className="q-progress-layout" data-empty={!snapshot||undefined} data-extended={history.some(p=>p.text.length>=180 || p.text.split('\n',5).length>=4) || groups.some(g=>g.tasks.some(row=>(selected?.updates.get(row.task.id)?.length??0)>=3)) || undefined}>
      {snapshot&&<div className="q-progress-project" inert={scheduling!==undefined}>
        <div className="q-progress-overview">
          <div className="q-progress-eyebrow">{occurrence&&!occurrence.slot.projectId?'浏览项目':'项目进展'}
            {(!slot||occurrence?.slot.projectId===projectId)&&<ProjectMemoryButton snapshot={snapshot} taskId={active?.task.id}/>}
          </div>
          <div className="q-progress-select">
            <WorkLinkPicker label="进展所属项目" icon="folder" placeholder="选择项目" search="搜索项目"
              heading={cover?<img className="q-progress-cover" alt="" src={cover}/>:undefined}
              items={projectOptions(choices.map(o=>o.project))} value={projectId??''}
              disabled={saving} onChange={id=>switchTo(id)}/>
          </div>
          <ProgressCount done={done} total={total} scoped={!!scoped}/>
        </div>
        {!!dates.length&&<div className="q-by-slot">
          <WorkLinkPicker label="从日程选择" icon="calendar" placeholder="从日程选择" search="搜索日期、日程、项目或任务"
            value="" items={dates} disabled={saving} onChange={key=>chooseOccurrence(calendar.find(o=>o.slot.key===key))}/>
        </div>}
        <div className="q-progress-tree" role="group" aria-label="进展所属子项目">
          {groups.map(g=><div key={g.id} data-selected={group===g}>
            <button type="button" className="q-progress-branch" aria-pressed={group===g} disabled={saving}
              onClick={()=>{if(group!==g)switchTo(projectId,'',undefined,g.id);}}>
              <Icon name={group===g?'chevron-down':'chevron-right'} size={15}/>
              <span>{g.name}</span>
              <small>{g.tasks.filter(t=>t.done).length}/{g.tasks.length}</small>
            </button>
            {g===group && <div className="q-work-progress-tasks" role="group" aria-label="选择进展任务">
              {group.tasks.map((row:Row)=>{
                const title=noteLinkedTaskTitle(row.task);
                const touched=Object.entries(drafts).some(([k,d])=>{
                  const [p,t]=JSON.parse(k);
                  return p===projectId&&t===row.task.id&&(d.text.trim()||d.next?.trim());
                });
                return <button type="button" key={row.task.id} disabled={saving} aria-pressed={row===active}
                  title={title} onClick={()=>switchTo(projectId,row.task.id)}>
                  <i aria-hidden="true" data-running={row.state?.status==='running'} data-done={row.done}>
                    {row.done && <Icon name="check" size={10}/>}
                  </i><span>{title}</span>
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
      </div>}
      {scheduling && <TaskScheduleDialog embedded initialDate={scheduling} initialProjectId={projectId} initialTaskId={taskId}
        onBusy={setTimeBusy} onClose={returnFromSchedule}/>}
      <div className="q-progress-page" ref={panel} hidden={!!scheduling}>
        <header><span><Icon name="folder" size={15}/>{active?pathLabel(taskScope(snapshot!,active.task)):occurrence?.path??'记录进展'}</span>{close}</header>
        <div className="q-progress-body" key={key}>
          {active&&snapshot?<><h2>{activeTitle}</h2>
          <div className="q-progress-byline">
            <span className="q-progress-status" data-state={currentStatus==='有进展'?'recorded':state}><i/>{currentStatus}</span>
            <span><TaskOwnerMark task={active.task} snapshot={snapshot} agent={active.owner==='agent'} withName/></span>
            {!slot&&!active.done&&!active.personal&&<TaskDispositionButton snapshot={snapshot} taskId={taskId} action="complete" disabled={saving}/>}
            {!slot&&!active.done && <TaskScheduleButton progress openEditor={schedule} taskId={taskId} projectId={projectId} date={date}/>}
          </div>
          {!slot&&active.personal&&<div className="q-progress-states" data-options={!active.done||undefined} role="group" aria-label="修改任务状态">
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
          </>:<div className="q-progress-welcome">
            <h2>{occurrence?.slot.title??'选择记录位置'}</h2>
            {!occurrence&&<p>{snapshot?'选择一项任务，或直接指定一次日程。':'从日程里选择要补充进展的那一次安排。'}</p>}
          </div>}
          <div className="q-progress-assignment">
            <OccurrenceSelect rows={slots} global={!active} timeOnly={!active&&!!occurrence} scope={!active&&!occurrence&&target?.projectId&&snapshot?snapshot.project.name:undefined} noteId={origin.noteId} disabled={saving} value={slot} choose={chooseOccurrence}/>
            {stale&&<span role="alert">原日程已变化，请重新选择。</span>}
          </div>
          {hasTarget&&<><ProgressEditor label="写项目进展" field={input} value={value} busy={saving} disabled={stale}
            submit={saving&&!updating?'记录中…':slot?'记录到本次日程':'记录进展'} save={()=>void post()} change={text=>editDraft({text})}
            placeholder={slot?'补充本次日程的进展…':active?.done?'补充这项任务的复盘…':'记录'+(activeTitle&&activeTitle.length<=14?'「'+activeTitle+'」的':'')+'新进展…'}
            actions={next===undefined ? <button type="button" disabled={saving} className="q-progress-add" onClick={()=>editDraft({next:''})}>
                <Icon name="plus" size={15}/>下一步</button> : <small>一起记入工作汇报</small>}>
            {next!==undefined && <label className="q-progress-next"><Icon name="arrow-right" size={15}/>
              <input aria-label="下一步" autoFocus placeholder="下一步打算做什么？" disabled={saving}
                maxLength={240} value={next} onChange={e=>editDraft({next:e.target.value})}/>
              {!next && <button type="button" aria-label="移除下一步" disabled={saving} onClick={()=>{editDraft({next:undefined});input.current?.focus();}}><Icon name="close" size={14}/></button>}
            </label>}
          </ProgressEditor>
          {issue && <p role="alert">{issue}</p>}
          {origin.noteId&&<div className="q-progress-tabs" role="group" aria-label="来源筛选">
            <button type="button" aria-pressed={!fromHere} onClick={()=>filterHere(false)}>{slot?'本次进展':'任务全部进展'}</button>
            <button type="button" aria-pressed={fromHere} onClick={()=>filterHere(true)}>来自本文</button></div>}
          <section className="q-work-progress-history" aria-label="进展记录">
            <div className="q-progress-tabs" role="group" aria-label="浏览进展">
              <button type="button" aria-pressed={!onlyNext} onClick={()=>filterNext(false)}>进展记录 <small>{history.length}</small></button>
              {nextSteps.length>0 && <button type="button" aria-pressed={onlyNext} onClick={()=>filterNext(true)}>下一步 <small>{nextSteps.length}</small></button>}
            </div>
            {history.length ? <ol key={onlyNext?'next':history[0]?.id}>{(onlyNext?nextSteps:history).map((event:ProgressPoint)=>
              <ProgressEvent key={event.id} at={event.at} label={labels[event.progressOrigin?.kind??event.origin]} origin={event.origin}
                openNote={onOpenNote&&(event.origin==='note'||event.progressOrigin?.kind==='note')?id=>{
                  if(saving)return;
                  if(unsaved){setIssue('请先保存草稿，再打开来源笔记。');return}
                  const ref=event.occurrence??slot;
                  onDismiss();onOpenNote({noteId:id,progressId:event.id},ref?.noteId===id?ref.todoId:undefined);
                }:undefined}
                icon={event.origin==='reply'?'check-circle':event.origin==='agent'?'ask-ai':event.origin==='schedule'?'calendar':
                  event.origin==='home'?'home':event.origin==='project'?'folder':event.origin==='todo'?'check-square':'pencil'}
                text={onlyNext?event.nextStep!:event.text} runId={event.runId}
                note={event.noteId?notes.find(note=>note.id===event.noteId && !note.archivedAt):undefined}>
                {event.occurrence&&<small className="q-progress-follow"><Icon name="calendar" size={14}/>{whenLabel(event.occurrence)}{event.occurrence.title!==activeTitle?' · '+event.occurrence.title:''}</small>}
                {!onlyNext && event.nextStep && <small className="q-progress-follow"><Icon name="arrow-right" size={14}/>{event.nextStep}</small>}
              </ProgressEvent>)}</ol> : <div className="q-progress-empty"><Icon name="pencil" size={16}/><p>记下第一条进展，写工作汇报时就能回顾。</p></div>}
          </section></>}
        </div>
      </div>
    </div>}
    {discard && <div className="q-work-progress-discard" role="alert">还有未保存的进展。
      <button type="button" onClick={()=>setDiscard(false)}>继续写</button>
      <button type="button" onClick={onDismiss}>放弃草稿</button></div>}
  </ModalDialog>;
}

/** The task drawer already fixes the destination. Keep a quick entry here
 * and leave switching projects or selecting occurrences to ProgressDialog. */
export function PersonalProgress({snapshot,task}:{snapshot:Snapshot;task:Task}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const projectId=snapshot.project.id,taskId=task.id;
  const key='quandeck.task-progress-draft.v1.'+JSON.stringify([projectId,taskId]);
  const [draft,setDraft]=useState(()=>readTaskInputDraft(sessionStorage,key));
  const [editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[issue,setIssue]=useState('');
  const trigger=useRef<HTMLButtonElement>(null),pending=useRef(false);
  const records=writtenProgress(task).reverse();
  const finish=()=>{
    setEditing(false);
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  };
  function change(text:string){
    const next=newTaskInputDraft(text);
    setDraft(next);setIssue('');
    try{storeTaskInputDraft(sessionStorage,key,next);}catch{setIssue('草稿暂时无法保留，请先记录进展。');}
  }
  async function save(){
    if(pending.current||!draft.text.trim())return;
    pending.current=true;setSaving(true);setIssue('');
    try{
      await recordProgress(api,{projectId,taskId,version:snapshot.collaboration?.tasks[taskId]?.version,
        id:draft.id,text:draft.text.trim(),origin:{kind:'project'}});
      setDraft(newTaskInputDraft());
      try{clearTaskInputDraft(sessionStorage,key,draft);}catch{ /* The saved id also protects a retry. */ }
      finish();
      toast('已记录任务进展');
      try{await refreshProjects();}catch{setIssue('进展已保存，请重新打开任务查看。');}
    }catch(error){setIssue(error instanceof Error?error.message:'进展暂时未保存，请重试。');}
    finally{setSaving(false);pending.current=false;}
  }
  return <section className="qps-manual-progress" aria-label="任务进展" onKeyDown={event=>{
    if(editing&&event.key==='Escape'&&!event.nativeEvent.isComposing){
      event.preventDefault();event.stopPropagation();if(!pending.current)finish();
    }
  }}>
    {editing?<div className="qdesk-enter">
      <ProgressEditor label="写项目进展" value={draft.text} change={change} busy={saving} save={()=>void save()} autoFocus
        submit={saving?'记录中…':'记录进展'} placeholder="这项任务有什么新进展？"
        actions={<button type="button" disabled={saving} onClick={finish}>收起</button>}/>
    </div>:<button ref={trigger} type="button" className="q-work-progress-trigger" aria-label={'写进展 · '+noteLinkedTaskTitle(task)}
      onClick={()=>setEditing(true)}><Icon name="pencil" size={16}/>{draft.text.trim()?'继续写进展':'写进展'}</button>}
    {issue&&<p role="alert">{issue}</p>}
    {records.length>0&&<details className="qps-manual-records" key={records[0].id} open>
      <summary>进展记录 · {records.length}</summary>
      <ol>{records.map(record=><li key={record.id}>
        <time dateTime={record.at}>{new Date(record.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
        <p>{record.text}</p>{record.nextStep&&<p>下一步　{record.nextStep}</p>}
      </li>)}</ol>
    </details>}
  </section>;
}

export function ProgressButton(props:Omit<Props,'onDismiss'>){
  const [open,setOpen]=useState(false);
  const {projects,origin,initial}=props;
  const initialTask=initial&&projects.find(s=>s.project.id===initial.projectId)?.tasks[initial.taskId];
  const enabled=useMemo(()=>projects.some(project=>!project.project.deletedAt && Object.keys(project.tasks).some(id=>
    !project.collaboration?.tasks[id]?.archived && isBusinessTask(project,id))),[projects]);
  if(!enabled&&!open&&!props.notes?.some(n=>!n.archivedAt&&n.todos?.some(t=>origin.kind!=='project'||projects.some(s=>s.project.id===t.association?.projectId)))&&
    !projects.some(p=>p.plans.some(plan=>!plan.cancelled)))return null;
  return <>
    <button type="button" className="q-work-progress-trigger" data-from={origin.kind} aria-haspopup="dialog"
      aria-label={initialTask?'写进展 · '+noteLinkedTaskTitle(initialTask):'写项目进展'}
      title="记录已做的事和下一步，同步到任务台账与工作汇报" onClick={()=>setOpen(true)}>
      <Icon name="pencil" size={14}/><span>写进展</span>
    </button>
    {open && createPortal(<ProgressDialog {...props} onDismiss={()=>setOpen(false)}/>,document.body)}
  </>;
}

/** Keep the day summary cheap. Pre-group records once per snapshot or calendar change. */
export function ProjectDay({projects,notes,date,zone,onOpenNote}:{onOpenNote?:OpenCollectionNote;projects:Snapshot[];notes:KnowledgeNote[];date:string;zone:string}){
  const [expandedDay,setExpandedDay]=useState<string>();
  const [target,setTarget]=useState<Target>();
  const expanded=expandedDay===date;
  const day=useMemo(()=>{
    const lookup=taskForTodo(projects,undefined,notes);
    const [from,until]=dayBounds(date,zone);
    const points:(Target & {key:string;time:number;source:string;name:string;text:string})[]=[];
    const calendar=progressOccurrences(projects,notes);
    const byPlan=new Map(calendar.filter(o=>o.slot.planId).map(o=>[JSON.stringify([o.slot.projectId,o.slot.planId]),o.slot]));
    const byTodo=new Map(calendar.filter(o=>o.slot.noteId).map(o=>[JSON.stringify([o.slot.noteId,o.slot.todoId]),o.slot]));
    for(const {slot,entry,path} of calendar){
      if(!slot.projectId||slot.taskId)continue;
      for(const p of entry.progress??[]){
        const time=Date.parse(p.at);
        if(p.source||!Number.isFinite(time)||time<from||time>=until)continue;
        points.push({time,projectId:slot.projectId,taskId:'',slot,key:JSON.stringify([slot.key,p.id]),
          source:labels[p.progressOrigin?.kind??'schedule'],name:path+' · '+slot.title+' · '+whenLabel(slot,zone),text:memoryExcerpt(p.text,150)});
      }
    }
    let available=false;
    for(const snapshot of projects){
      if(snapshot.project.deletedAt)continue;
      if(!Object.keys(snapshot.tasks).some(id=>!snapshot.collaboration?.tasks[id]?.archived && isBusinessTask(snapshot,id)))continue;
      available=true;
      const index=progressByTask(snapshot,{notes,lookup,includeAgent:true});
      for(const [id,items] of index){
        const task=snapshot.tasks[id];
        if(!task || snapshot.collaboration?.tasks[id]?.archived)continue;
        const scope=taskScope(snapshot,task);
        for(const item of items){
          const time=Date.parse(item.at);
          if(!Number.isFinite(time) || time<from||time>=until)continue;
          const ref=item.occurrence;
          const slot=ref?.planId?byPlan.get(JSON.stringify([snapshot.project.id,ref.planId])):
            ref?.todoId?byTodo.get(JSON.stringify([ref.noteId,ref.todoId])):undefined;
          points.push({time,projectId:snapshot.project.id,taskId:id,slot,key:JSON.stringify([snapshot.project.id,id,item.id]),
            source:labels[item.progressOrigin?.kind??item.origin],name:pathLabel(scope)+' · '+scope.taskTitle+
              (slot?' · '+whenLabel(slot,zone)+(slot.title===scope.taskTitle?'':' · '+slot.title):''),text:memoryExcerpt(item.text,150)});
        }
      }
    }
    return {available,points:points.sort((a,b)=>b.time-a.time)};
  },[projects,notes,date,zone]);
  if(!day.available&&!notes.some(n=>!n.archivedAt&&n.todos?.length)&&!projects.some(s=>s.plans.length))return null;
  const latest=day.points[0];
  return <section aria-label="当天项目进展">
    <div className="q-work-progress-home">
      {latest ? <button type="button" className="q-day-toggle" aria-label="查看当天项目进展" aria-expanded={expanded}
        onClick={()=>setExpandedDay(expanded?undefined:date)}>
        <strong>项目进展 · {day.points.length}<Icon name={expanded?'chevron-down':'chevron-right'} size={14}/></strong>
        {!expanded && <small title={latest.name+' · '+latest.text}>{latest.name} · {latest.text}</small>}
      </button> : <strong>项目进展</strong>}
      <ProgressButton onOpenNote={onOpenNote} projects={projects} notes={notes} origin={{kind:'home'}} date={date}/>
    </div>
    {expanded && latest && <ol className="q-day-progress-list" aria-label="进展时间线">
      {day.points.map(point=><li key={point.key}>
        <button type="button" onClick={()=>setTarget({projectId:point.projectId,taskId:point.taskId,slot:point.slot})}>
          <time dateTime={new Date(point.time).toISOString()}>{timeInZone(point.time,zone)}</time>
          <span><small>{point.name} · {point.source}</small><span>{point.text}</span></span>
          <Icon name="chevron-right" size={14}/>
        </button>
      </li>)}
    </ol>}
    {target && createPortal(<ProgressDialog onOpenNote={onOpenNote} projects={projects} notes={notes} origin={{kind:'home'}} date={date}
      initial={target} onDismiss={()=>setTarget(undefined)}/>,document.body)}
  </section>;
}
