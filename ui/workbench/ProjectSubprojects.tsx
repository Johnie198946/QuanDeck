import {ProgressButton} from './ProjectProgress';
import {progressByTask} from '../../src/data/projections/projectProgress';
import {useMemo,useRef,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import type {Snapshot} from '../../src/data/types';
import type {RuntimeCommands} from '../../src/data/runtimeContracts';
import type {SubprojectEdit} from '../../src/data/subprojects';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import './subprojects.css';

type Props={snapshot:Snapshot;initial?:string;openTask:(id:string)=>void;openNote:OpenCollectionNote};
type Row=ReturnType<typeof subprojectOverview>['loose'][number];
type EditInput<T=SubprojectEdit>=T extends SubprojectEdit?Omit<T,'kind'|'expectedRevision'>:never;
type Draft={mode:'add'|'rename'|'task';value:string;scope?:string};

export function ProjectSubprojects({snapshot,initial,openTask,openNote}:Props) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const {groups,loose}=useMemo(()=>subprojectOverview(snapshot),[snapshot]);
  const [selected,select]=useState(()=>initial?.startsWith('task:')?snapshot.tasks[initial.slice(5)]?.subprojectId:initial);
  const [draft,edit]=useState<Draft>();
  const [manage,setManage]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const current=groups.find(group=>group.id===selected||'name:'+group.name===selected)??groups[0];
  const activity=useMemo(()=>progressByTask(snapshot,{includeAgent:true}),[snapshot]);
  const projectId=snapshot.project.id;
  const runtime=api as Partial<RuntimeCommands>;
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
    const label=mode==='task'?'我的新任务':mode==='rename'?'修改子项目名称':'子项目名称';
    return <form className="qsub-entry" onSubmit={event=>{
      event.preventDefault();
      const name=value.trim();
      if(!name||busy)return;
      if(mode==='add')save({action:'add',name},()=>{edit(undefined);select('name:'+name);setManage(false);});
      else if(current && scope===current.id)save(mode==='task'?{action:'add',name:current.name,task:name}:{action:'rename',id:scope,name},()=>edit(undefined));
    }}>
      <input autoFocus aria-label={label} placeholder={label} value={value} disabled={busy} maxLength={mode==='task'?160:80}
        onChange={event=>edit({...draft,value:event.target.value})} onKeyDown={event=>{if(event.key==='Escape')edit(undefined);}}/>
      <button type="button" disabled={busy} onClick={()=>edit(undefined)}>取消</button>
      <button className="qsub-save" disabled={busy||!value.trim()}>{mode==='rename'?'保存':'添加'}</button>
    </form>;
  }
  function renderRow(row:Row) {
    const {task,source,done,owner,personal,label,state,goal}=row;
    const planned=task.plannedAgentId;
    const latest=activity.get(task.id)?.[0];
    const agent=snapshot.agents.find(agent=>agent.id===planned)?.name||planned||'Agent';
    return <li key={task.id} data-done={done} className="qsub-row">
      {personal?<button type="button" className="qsub-mark" role="checkbox" aria-checked={done} aria-label={task.title}
        disabled={busy} onClick={()=>progress(row,done?'reopen':'done')}>{done&&<Icon name="check" size={14}/>}</button>
        :<Icon name={done?'check':owner==='agent'?'plane':'user'} size={16}/>}
      <button type="button" className="qsub-read" onClick={()=>openTask(task.id)}>
        <strong>{task.title}</strong>
        {latest && <span className="q-work-progress-last" title={latest.text}><small>{latest.text}</small></span>}
        <span>{owner==='agent'?agent:owner==='me'?'我':'待分配'}<b>·</b>{label}{goal && goal!==task.title && <small title={goal}>{goal}</small>}</span>
      </button>
      <div className="qsub-actions">
        {!manage && <ProgressButton projects={[snapshot]} origin={{kind:'project'}} initial={{projectId,taskId:task.id}}/>}
        {source && <button type="button" onClick={()=>openNote(source.noteId,source.todoId,source.lineIndex,source.selection?.quote,source.selection)}>
          <Icon name="bookmark" size={13}/>回到笔记</button>}
        {personal && !done && <button type="button" className="qsub-action" disabled={busy} onClick={()=>progress(row,state?.status==='running'?'paused':'running')}>
          {state?.status==='running'?'暂停':state?.status==='paused'?'继续':'开始'}</button>}
        {!done && owner==='agent' && planned && !task.sessionIds.length && !state?.activeRunId && runtime.dispatchProjectTask &&
          <button type="button" className="qsub-action" disabled={busy} onClick={()=>void perform(()=>runtime.dispatchProjectTask!(projectId,task.id,planned))}>交给 {agent}</button>}
        {manage && <select disabled={busy} aria-label={'移动任务 '+task.title} value={current.id}
          onChange={e=>save({action:'move',id:e.target.value||undefined,taskId:task.id})}>
          <option value="">移回主项目</option>
          {groups.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}
        </select>}
      </div>
    </li>;
  }
  return <section aria-label="子项目" className="qsub">
    <header>
      <h2><Icon name="folder" size={19}/>子项目 {groups.length>0&&<small>{groups.length}</small>}</h2>
      <button type="button" disabled={busy} onClick={()=>edit({mode:'add',value:''})}><Icon name="plus" size={15}/>新建子项目</button>
    </header>
    {draft?.mode==='add' && input()}
    {current && <>
      <div className="qsub-list" role="group" aria-label="选择子项目">
        {groups.map(g=><button type="button" key={g.id} aria-pressed={current.id===g.id} disabled={busy}
          onClick={()=>{select(g.id);edit(undefined);setError('');setManage(false);}}>
          <strong>{g.name}</strong>
          <span>{g.done} / {g.total} 已完成{g.running>0 && <small>{g.running} 进行中</small>}</span>
          <i><i style={{width:(g.total?100*g.done/g.total:0)+'%'}}/></i>
        </button>)}
      </div>
      <header className="qsub-current">
        <h3>{current.name}<small>{current.total} 项任务</small></h3>
        <button type="button" disabled={busy} onClick={()=>{setManage(!manage);edit(undefined);}}>{manage?'完成管理':'管理'}</button>
        <button type="button" disabled={busy} onClick={()=>edit({mode:'task',scope:current.id,value:''})}><Icon name="plus" size={14}/>添加个人任务</button>
      </header>
      {manage && <div className="qsub-tools">
        <button type="button" disabled={busy} onClick={()=>edit({mode:'rename',scope:current.id,value:current.name})}>重命名</button>
        {current.total===0 && <button type="button" disabled={busy} onClick={()=>save({action:'remove',id:current.id},()=>{edit(undefined);setManage(false);})}>移除空子项目</button>}
        {loose.length>0 && <select value="" disabled={busy} aria-label="移入已有任务" onChange={e=>{if(e.target.value)save({action:'move',taskId:e.target.value,id:current.id});}}>
          <option value="">移入已有任务</option>
          {loose.map(({task})=><option key={task.id} value={task.id}>{task.title}</option>)}
        </select>}
      </div>}
      {draft?.mode!=='add' && input()}
      {current.total>0?<ul aria-label={current.name+'的任务'}>{current.tasks.map(renderRow)}</ul>:<p>可以添加个人任务，或在「管理」里移入已有任务。</p>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
