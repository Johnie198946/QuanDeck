import {TaskParallelEntry} from '../../src/components/projects/TaskParallelEntry';
import {useTaskMaterialReview} from './worknote/TaskMaterialPicker';
import {personalOwnerLabel,TaskOwnerMark} from '../../src/components/projects/TaskOwnerMark';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {OutlineInbox} from '../../src/components/projects/OutlineReview';
import {AUTO_AGENT,PlannedOwnerPicker,plannedRecipient} from '../../src/components/projects/TaskAgentPicker';
import {useTaskAgents} from '../../src/components/projects/useTaskAgents';
import {ReviewSplitTasks} from './ReviewSplitTasks';
import {startableSplit,startSubprojectTasks} from '../../src/data/startSubprojectTasks';
import {ProgressButton} from './ProjectProgress';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {progressByTask,taskForTodo,writingProgress} from '../../src/data/projections/projectProgress';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {taskKey} from '../../src/data/workNote';
import {appointmentsByTask,type Occurrence} from '../../src/data/projections/progressTargets';
import {SelectedResultDialog,selectResultReview,type ResultReviewSelection} from './ResultReviewEntry';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot} from '../../src/data/types';
import {hasSubprojectRecords,type SubprojectEdit} from '../../src/data/subprojects';
import {subprojectOverview,taskActivity} from '../../src/data/projections/subprojects';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import './subprojects.css';

type Props={agenda:Occurrence[];selected?:string;select:(id?:string)=>void;create:()=>void;groups:ReturnType<typeof subprojectOverview>;children:(all:boolean)=>ReactNode;snapshot:Snapshot;notes?:KnowledgeNote[];initial?:string;openTask:(id:string)=>void;openNote:OpenCollectionNote};
type Row=ReturnType<typeof subprojectOverview>['loose'][number];
type EditInput<T=SubprojectEdit>=T extends SubprojectEdit?Omit<T,'kind'|'expectedRevision'>:never;
type Draft={mode:'rename'|'task';value:string;scope?:string;id?:string;goal?:string;agentId?:string;version?:number};

export function ProjectSubprojects({snapshot,initial,agenda,openTask,openNote,notes,children,groups:{groups,loose},selected,select,create}:Props) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [draft,edit]=useState<Draft>();
  const [manage,setManage]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const current=groups.find(group=>group.id===selected);
  const [review,inspect]=useState<ResultReviewSelection>();
  const appointments=useMemo(()=>{
    if(!current)return;
    const now=Date.now();
    return appointmentsByTask(agenda.slice().sort((a,b)=>Math.abs(now-a.slot.at)-Math.abs(now-b.slot.at)),now);
  },[agenda,current]);
  function switchGroup(id?:string){
    select(id);edit(undefined);remove(undefined);setError('');setManage(false);pick(false);check([]);setBatch('');
  }
  const anchor=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!initial)return;
    const frame=requestAnimationFrame(()=>{
      const row=anchor.current?.querySelector<HTMLElement>('.qsub-row[data-target="true"] .qsub-read');
      (row??anchor.current)?.scrollIntoView({block:'center'});
      row?.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[initial]);
  const activity=useMemo(()=>progressByTask(snapshot,{includeAgent:true,notes,lookup:taskForTodo([snapshot],undefined,notes)}),[snapshot,notes]);
  const projectId=snapshot.project.id;
  const materials=useTaskMaterialReview();
  const {runtime,available,defaultId}=useTaskAgents(snapshot);
  const [picking,pick]=useState(false);
  const [checked,check]=useState<string[]>([]);
  const [removing,remove]=useState<string>();
  const [batch,setBatch]=useState('');
  const ready=(current?.tasks??[]).filter(row=>startableSplit(snapshot,row.task.id));
  const chosen=ready.filter(row=>!picking||checked.includes(row.task.id));
  const allSelected=chosen.length===ready.length;
  const selectedAgents=chosen.filter(row=>row.owner==='agent').length;
  async function begin(){
    if(pending.current||!chosen.length)return;
    await perform(async()=>{
      const reviewed=await materials.review(snapshot,chosen.filter(row=>row.owner==='agent').map(row=>row.task),chosen.length>1);
      if(!reviewed)return {ok:true};
      setBatch('正在开始 0 / '+chosen.length);
      const result=await startSubprojectTasks(runtime,snapshot,chosen.map(row=>row.task.id),n=>setBatch('正在开始 '+n+' / '+chosen.length));
      const failed=result.failed.map(row=>row.id);
      check(failed);pick(!!failed.length);
      setBatch('已开始 '+result.started.length+' 项'+(failed.length?'，'+failed.length+' 项待核对':''));
      return {ok:!failed.length,message:failed.length?result.failed.map(f=>snapshot.tasks[f.id].title+' · '+f.message).join('，'):undefined};
    });
  }
  const expectedRevision=snapshot.projectPlanning?.revision??0;

  async function perform(command:()=>Promise<{ok:boolean;message?:string}>,onSaved?:()=>void) {
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const result=await command();
      if(!result.ok)throw Error(result.message||'暂时无法保存，请重试。');
      onSaved?.();
      if(result.message)toast(result.message);
    }catch(cause){setError(cause instanceof Error?cause.message:'无法保存这次调整。');}
    finally{
      await refreshProjects().catch(()=>setError('请重新打开项目以查看最新进度。'));
      pending.current=false;setBusy(false);
    }
  }
  function save(change:EditInput,onSaved?:()=>void) {
    if(!api.updateProjectPlanning){setError('当前版本不支持编辑子项目。');return;}
    void perform(()=>api.updateProjectPlanning!(projectId,{...change,kind:'subproject',expectedRevision}),onSaved);
  }
  function progress({task,state}:Row,status:string) {
    void perform(()=>api.collaborate({projectId,taskId:task.id,expectedVersion:state?.version,
      type:status==='reopen'?'reopen':'set_task_state',idempotencyKey:crypto.randomUUID(),
      payload:status==='reopen'?{reason:'继续推进个人任务'}:{status}}));
  }
  function input() {
    if(!draft)return;
    const {mode,scope,value}=draft;
    const label=mode==='task'?'任务名称':'修改子项目名称';
    return <form className="qsub-entry" onSubmit={event=>{
      event.preventDefault();
      const name=value.trim();
      if(!name||busy)return;
      if(current && scope===current.id){
        const recipient=plannedRecipient(draft.agentId??(defaultId?AUTO_AGENT:''),defaultId);
        if(mode==='task'&&((recipient.automatic&&!defaultId)||(recipient.agentId&&!available.has(recipient.agentId)))){
          setError('连接已变化，请重新选择负责人。');return;
        }
        const goal=draft.goal?.trim()||name;
        if(mode==='rename')save({action:'rename',id:scope,name},()=>edit(undefined));
        else if(draft.id)save({action:'revise',taskId:draft.id,title:name,goal,...recipient,expectedVersion:draft.version!},()=>edit(undefined));
        else save({action:'add',name:current.name,...recipient,task:name,goal},()=>edit(undefined));
      }
    }}>
      <input autoFocus aria-label={label} placeholder={label} value={value} disabled={busy} maxLength={mode==='task'?160:80}
        onChange={event=>edit({...draft,value:event.target.value})} onKeyDown={event=>{if(event.key==='Escape')edit(undefined);}}/>
      {mode==='task'&&<>
        <input aria-label="完成条件" placeholder="完成条件" value={draft.goal??''} maxLength={1800} disabled={busy} onChange={e=>edit({...draft,goal:e.target.value})}/>
        <PlannedOwnerPicker available={available} defaultId={defaultId} value={draft.agentId??(defaultId?AUTO_AGENT:'')}
          busy={busy} change={agentId=>edit({...draft,agentId})}/>
      </>}
      <button type="button" disabled={busy} onClick={()=>edit(undefined)}>取消</button>
      <button className="qsub-save" disabled={busy||!value.trim()}>{mode==='rename'||draft.id?'保存':'添加'}</button>
    </form>;
  }
  function renderRow(row:Row) {
    if(!current)return null;
    const {task,source,done,owner,personal,label,state,goal}=row;
    const planned=task.plannedAutomatic?defaultId:task.plannedAgentId;
    const updates=activity.get(task.id);
    const latest=updates?.[0];
    const progressNote=(latest?.origin==='note'||latest?.progressOrigin?.kind==='note')&&latest.noteId?{noteId:latest.noteId,progressId:latest.id}:undefined;
    const agent=snapshot.agents.find(agent=>agent.id===planned)?.name||planned||'Agent';
    return <li key={task.id} data-target={initial==='task:'+task.id} data-done={done} className="qsub-row">
      {picking?<input type="checkbox" aria-label={'选择 '+task.title} disabled={busy||!startableSplit(snapshot,task.id)}
          checked={chosen.some(r=>r.task.id===task.id)} onChange={e=>check(e.target.checked?[...checked,task.id]:checked.filter(id=>id!==task.id))}/>:
        personal?<button type="button" className="qsub-mark" role="checkbox" aria-checked={done} aria-label={task.title}
        disabled={busy} onClick={()=>progress(row,done?'reopen':'done')}>{done&&<Icon name="check" size={14}/>}</button>
        :done?<Icon name="check" size={16}/>:<Icon name={owner==='agent'?'plane':'user'} size={16}/>}
      <button type="button" className="qsub-read" title={goal&&goal!==task.title?goal:undefined} onClick={()=>openTask(task.id)}>
        <strong>{task.title}</strong>
        {latest && <span className="q-work-progress-last" title={latest.text}><small>{latest.text}</small></span>}
        <span>{owner==='agent'?<TaskOwnerMark snapshot={snapshot} task={task} withName/>:owner==='me'?personalOwnerLabel(task):'待分配'}<b>·</b>{taskActivity(label,personal,done,!!writingProgress(updates).length)}</span>
      </button>
      <div className="qsub-actions">
        {!manage&&!picking&&!done&&<ProjectScheduleButton project={snapshot} taskId={task.id} appointments={appointments?.get(taskKey(projectId,task.id))}/>}
        {!manage&&!picking&&row.reviewArtifact&&<button className="qsub-action qsub-primary" type="button" aria-haspopup="dialog" onClick={()=>{
          const selection=selectResultReview({snapshot,taskId:task.id,artifactId:row.reviewArtifact});
          if(selection)inspect(selection);else openTask(task.id);
        }}>去验收<Icon name="arrow-right" size={14}/></button>}
        {!manage&&!picking&&!row.reviewArtifact&&<ProgressButton notes={notes} onOpenNote={openNote} projects={[snapshot]} origin={{kind:'project'}} initial={{projectId,taskId:task.id}}/>}
        {!manage&&!picking&&progressNote&&<button type="button" onClick={()=>openNote(progressNote)} title="打开最新进展对应的笔记">
          <Icon name="pencil" size={13}/>进展笔记</button>}
        {!manage&&!picking&&source&&<button type="button" onClick={()=>openNote(source.noteId,source.todoId,source.lineIndex,source.selection?.quote,source.selection)}>
          <Icon name="bookmark" size={13}/>{progressNote?'任务来源':'回到笔记'}</button>}
        {!picking && !manage && personal && !done && <button type="button" className="qsub-action" disabled={busy} onClick={()=>progress(row,state?.status==='running'?'paused':'running')}>
          {state?.status==='running'?'暂停':state?.status==='paused'?'继续':'开始'}</button>}
        {!picking && !manage && !done && owner==='agent' && planned && available.has(planned) && !task.sessionIds.length && !state?.activeRunId && runtime.dispatchProjectTask &&
          <button type="button" className="qsub-action" disabled={busy} onClick={()=>void perform(async()=>{
            if(!await materials.review(snapshot,[task]))return {ok:true};
            return runtime.dispatchProjectTask!(projectId,task.id,planned,undefined,false,undefined,task.plannedAutomatic?'auto':'single');
          })}><TaskOwnerMark snapshot={snapshot} id={planned} size={15}/>{task.plannedAutomatic?'自动派发':'交给 '+agent}</button>}
        {!manage&&!picking&&!done&&startableSplit(snapshot,task.id)&&<TaskParallelEntry snapshot={snapshot} task={task}
          label={'并行分工 · '+task.title} disabled={busy} onStarted={()=>openTask(task.id)}/>}
        {manage&&!done&&<TaskDispositionButton snapshot={snapshot} taskId={task.id} disabled={busy}/>}
        {manage && state && startableSplit(snapshot,task.id) && <>
          <button disabled={busy} aria-label={'编辑 '+task.title} type="button" onClick={()=>edit({mode:'task',scope:current.id,id:task.id,version:state.version,value:task.title,goal,agentId:task.plannedAutomatic?AUTO_AGENT:planned??''})}><Icon name="pencil" size={14}/>编辑</button>
          {removing===task.id?<><button disabled={busy} type="button" onClick={()=>remove(undefined)}>取消</button>
            <button disabled={busy} className="qsub-action" type="button" onClick={()=>void perform(()=>api.collaborate({projectId,taskId:task.id,expectedVersion:state.version,type:'archive_task',
              idempotencyKey:crypto.randomUUID(),payload:{reason:'移出子项目工作清单'}}),()=>{remove(undefined);edit(undefined);})}>确认归档</button></>:
            <button type="button" disabled={busy} aria-label={'归档 '+task.title} onClick={()=>remove(task.id)}><Icon name="trash" size={14}/>归档</button>}
        </>}
        {manage && <select disabled={busy} aria-label={'移动任务 '+task.title} value={current.id}
          onChange={e=>save({action:'move',id:e.target.value||undefined,taskId:task.id})}>
          <option value="">移回主项目</option>
          {groups.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}
        </select>}
      </div>
    </li>;
  }
  const total=loose.length+groups.reduce((n,g)=>n+g.total,0);
  const completed=loose.filter(row=>row.done).length+groups.reduce((n,g)=>n+g.done,0);
  return <>{materials.dialog}<section ref={anchor} aria-label="子项目" className="qsub">
    <OutlineInbox projects={[snapshot]}/>
    <ReviewSplitTasks snapshot={snapshot} openNote={openNote}/>
    {!!groups.length&&<div className="qsub-list" role="group" aria-label="选择子项目">
      {[{id:undefined,name:'全部任务',total,done:completed,running:0},...groups].map(g=>
        <button type="button" key={g.id??'all'} aria-pressed={current?.id===g.id}
          aria-label={g.name+'，'+g.done+' / '+g.total+' 已完成'+(g.running?'，'+g.running+' 进行中':'')}
          title={g.name+' · 已完成 '+g.done+' / '+g.total+(g.running?' · '+g.running+' 进行中':'')} disabled={busy} onClick={()=>switchGroup(g.id)}>
          <strong>{g.name}</strong>
          <span aria-hidden="true">{g.done}<i>/</i>{g.total}</span>
        </button>)}
    </div>}
    {current&&<>
      <header className="qsub-current">
        <h3>{current.name}<small>{current.total} 项任务</small></h3>
        {!manage && (picking||ready.length>1) && <button disabled={busy} type="button"
          onClick={()=>{pick(!picking);check([]);setBatch('');setError('');}}>{picking?'退出多选':'多选'}</button>}
        {picking&&<button type="button" disabled={busy} onClick={()=>check(allSelected?[]:ready.map(r=>r.task.id))}>{allSelected?'取消全选':'全选'}</button>}
        {!manage && (picking||ready.length>1) && <button type="button" disabled={busy||!chosen.length} className="qsub-primary" onClick={()=>void begin()}>
          <Icon name="plane" size={14}/>{picking?'开始所选':'全部开始'} {chosen.length}</button>}
        {!picking&&<button type="button" disabled={busy} onClick={()=>{setManage(!manage);edit(undefined);remove(undefined);}}>{manage?'完成管理':'管理'}</button>}
        {!picking&&(manage?<button type="button" disabled={busy} onClick={()=>edit({mode:'task',scope:current.id,value:''})}><Icon name="plus" size={14}/>添加任务</button>:
          <button type="button" className="qr-primary-action" disabled={busy} onClick={create} aria-haspopup="dialog"><Icon name="plus" size={15}/>新建任务</button>)}
      </header>
      {batch&&<p role="status">{batch}</p>}
      {!manage&&!busy&&chosen.length>0&&(ready.length>1||picking)&&<p className="qsub-counts">本次开始　我 {chosen.length-selectedAgents} 项 · Agent {selectedAgents} 项</p>}
      {manage && <div className="qsub-tools">
        <button type="button" disabled={busy} onClick={()=>edit({mode:'rename',scope:current.id,value:current.name})}>重命名</button>
        {current.total===0&&hasSubprojectRecords(projectId,current.id,notes??[])?<small>移除前请先调整日程或文档归属</small>:current.total===0 && <button type="button" disabled={busy} onClick={()=>save({action:'remove',id:current.id},()=>switchGroup())}>移除空子项目</button>}
        {loose.length>0 && <select value="" disabled={busy} aria-label="移入已有任务" onChange={e=>{if(e.target.value)save({action:'move',taskId:e.target.value,id:current.id});}}>
          <option value="">移入已有任务</option>
          {loose.map(({task})=><option key={task.id} value={task.id}>{task.title}</option>)}
        </select>}
      </div>}
      {input()}
      {current.total>0?<ul aria-label={current.name+'的任务'}>{current.tasks.map(renderRow)}</ul>:<p>在这里新建任务，或从「管理」移入已有任务。项目记忆与主项目共享。</p>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
  {children(!current)}
  {review&&<SelectedResultDialog snapshot={snapshot} selection={review} close={()=>inspect(undefined)} onOpenSource={()=>openTask(review.taskId)}/>}
  </>;
}
