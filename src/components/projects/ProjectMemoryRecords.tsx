import {coordinationLines,masterSummary} from '../../data/projections/masterRecord';
import type {Section} from './LedgerSections';
import {AcceptedResultNextStep} from '../../../ui/workbench/AcceptedResultNextStep';
import type {ProjectRegisterTable} from '../../data/projectLedgerTable';
import {ProjectDispatchPreview,TaskSources} from './ProjectDispatchPreview';
import {useEffect,useState} from 'react';
import type {Snapshot} from '../../data/types';
import type {CollaborationDecision,LedgerRow} from '../../data/collaboration';
import type {ProjectMemory} from '../../data/projectMemory';
import {supersededProgress,progressIdentity,type ProjectWorkFact} from '../../data/projectMemoryFacts';
import {taskAnnotationContext} from '../../data/annotationHistory';
import {LOCAL_PRINCIPAL} from '../../data/governance';
import {projectProfile} from '../../data/projectUnderstanding';
import {projectGoal} from '../../data/projectGoal';
import {readKnowledge} from '../../data/knowledgeStore';
import type {KnowledgeNote} from '../../data/knowledgeNotes';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ProgressBody} from './ProgressBody';
import {Icon} from '../ui/Icon';

const stamp=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const date=(input?:string)=>input && Number.isFinite(Date.parse(input))?stamp.format(new Date(input)):'';
const source={home:'首页',project:'项目',note:'笔记',schedule:'日程',todo:'笔记待办',reply:'确认回复',agent:'Agent'};
type Editor={snapshot:Snapshot;pending:boolean;setPending:(value:boolean)=>void;setEditing:(value:boolean)=>void};
type Edit={field:'goal'|'note'|'rule';text:string;revision:number;rule?:CollaborationDecision;row?:LedgerRow};
const formTitles={goal:'项目目标',note:'交接批注',rule:'项目条件'};
function MemoryEditor({editor,edit,close}:{editor:Editor;edit:Edit;close:()=>void}){
  const {api,refreshProjects}=useWorkdeck();
  const [text,setText]=useState(edit.text),[error,setError]=useState('');
  const {snapshot,pending,setPending}=editor;
  const projectId=snapshot.project.id;
  const {field,rule,row,revision}=edit;
  async function save(withdrawn=false){
    if(pending || !text.trim())return;
    setError('');setPending(true);
    try {
      const result=field==='goal' ? await api.updateProject(projectId,{description:text.trim(),goalSource:'human',expectedGoalRevision:revision}) :
        await api.collaborate({projectId,idempotencyKey:crypto.randomUUID(),
          ...(row && {taskId:row.taskId,workItemId:row.workItemId,expectedVersion:row.version}),
          type:field==='note'?'write_task_annotation':'record_decision',
          payload:{text:withdrawn?rule!.text:text.trim(),expectedRevision:revision,
            ...(field==='rule' && {kind:rule?.kind??'constraint',decisionId:rule?.decisionId,withdrawn})}});
      if(!result.ok)throw Error(result.message||'保存失败，请重试。');
      await refreshProjects();
      close();
    } catch(cause) {setError(cause instanceof Error?cause.message:'请检查最新版本后重试。');}
    finally {setPending(false);}
  }
  return <form className="qm-ctx-edit" onSubmit={event=>{event.preventDefault();event.stopPropagation();void save();}}>
    <textarea aria-label={formTitles[field]} value={text} onChange={e=>setText(e.target.value)} autoFocus
      maxLength={field==='goal'?Math.max(2000,edit.text.length):2000} disabled={pending} rows={3}
      placeholder={field==='goal'?'这个项目最终要交付什么？':field==='note'?'下一位接手时需要知道什么？':'所有任务都应遵循什么约定？'}/>
    <small>{field==='rule'?'条件改动会停止受影响的执行，相关成果需要复核。':field==='goal'?
      '后续派发使用新目标。已保存的交接仍保留当时的版本。':'下次执行这项任务时，Agent 会读到这份批注。'}</small>
    {error && <p role="alert">{error}</p>}
    <div>{rule && <button type="button" className="qm-ctx-revoke" disabled={pending} onClick={()=>void save(true)}>撤回条件</button>}
      <button type="button" onClick={close} disabled={pending}>取消</button>
      <button type="submit" className="qm-ctx-save" disabled={pending || !text.trim() || (field!=='goal' && text.trim()===edit.text)}>
        {pending?'保存中…':field==='rule'?'确认生效':'保存'+formTitles[field]}</button></div>
  </form>;
}

function useEdit(editor:Editor){
  const [edit,setEdit]=useState<Edit>();
  function start(value?:Edit){editor.setEditing(!!value);setEdit(value);}
  return {start,edit,form:edit && <MemoryEditor editor={editor} edit={edit} close={()=>start()}/>};
}
export function MemoryGoal(props:Editor){
  const {snapshot}=props;
  const profile=projectProfile(snapshot);
  const {start,form}=useEdit(props);
  const project=snapshot.project;
  return <section className="qm-ctx-goal">
    <div className="qm-ctx-row">
      <h3><Icon name="folder" size={17}/>{project.name}</h3>
      {!form && <button type="button" className="qm-ctx-action" onClick={()=>start({field:'goal',text:profile.goal,revision:profile.revision})}>
        <Icon name="pencil" size={14}/>{profile.goal?'编辑目标':'补充目标'}</button>}
    </div>
    {form || (profile.goal?<p>{profile.goal}</p>:<p className="qm-ctx-muted">尚未填写项目目标</p>)}
    {profile.reference && <div className="qm-ctx-quote"><Icon name="bookmark" size={14}/><span>笔记参考　{profile.reference}</span></div>}
    {profile.background && <details><summary>项目背景</summary><ProgressBody text={profile.background}/></details>}
    {(project.ownerName || project.deadline || profile.revision>0) && <small>{[project.ownerName,project.deadline && project.deadline+' 截止',profile.revision && '目标 v'+profile.revision].filter(Boolean).join(' · ')}</small>}
  </section>;
}

function NoteReply({snapshot,fact}:{snapshot:Snapshot;fact:ProjectWorkFact}){
  const {reply}=fact;
  const [note,setNote]=useState<KnowledgeNote>();
  const noteId=reply?.noteId;
  useEffect(()=>{
    if(!noteId)return;
    let active=true;
    void readKnowledge().then(library=>{if(active)setNote(library.notes.find(n=>n.id===noteId&&!n.archivedAt));}).catch(()=>{});
    return ()=>{active=false;};
  },[noteId]);
  if(!reply)return null;
  const latest=snapshot.sessions[reply.sessionId]?.rounds.find(round=>round.id===reply.roundId);
  if(!latest)return null;
  return <section><div className="qm-ctx-row"><h4>最新公开回复</h4><small>{date(reply.at)}</small></div>
    <ProgressBody text={latest.reply} note={note?.id===noteId?note:undefined} runId={reply.runId}/></section>;
}

export function TaskRecord(props:Editor & {row:LedgerRow;table:ProjectRegisterTable;annotate:boolean;openSheet:(sheet:Section)=>void;fact:ProjectWorkFact;onBack:()=>void;onTask:(key:string)=>void}){
  const {row,snapshot,fact,onBack,onTask}=props;
  const {start,form}=useEdit(props);
  const c=snapshot.collaboration;
  const handoff=row.handoff?.record;
  const active=new Set(taskAnnotationContext(snapshot,row.key).pins.map(pin=>pin.id));
  const annotations=c?.taskAnnotations?.filter(entry=>active.has(entry.id))??[];
  const mine=annotations.find(note=>note.author===LOCAL_PRINCIPAL);
  const {table,annotate}=props;
  const entry=table.rows.find(r=>r.key===row.key);
  const criteria=entry?.readableCriteria??row.spec.criteria;
  const incoming=table.transfers.filter(t=>t.targetTaskKey===row.key);
  const files=table.files.filter(f=>entry?.fileIds.includes(f.id));
  useEffect(()=>{
    if(annotate && !row.archived)start({field:'note',row,text:mine?.text??'',revision:mine?.revision??0});
  },[]);
  const updates=fact.updates;
  const previous=supersededProgress(updates);
  const read=c?.contextPackages.filter(item=>item.key===row.key && item.projectIndexHash).at(-1);
  const displayed=read?.projectMemory?.project;
  const owner=row.owner==='agent'?'Agent':row.owner==='me'?'我':row.owner;
  return <div className="qm-ctx-detail">
    <button type="button" className="qm-ctx-back" onClick={onBack}><Icon name="chevron-left" size={15}/>全部任务</button>
    <div className="qm-ctx-row"><small>{[fact.subproject?.name || '直属任务',owner,'要求 v'+row.specRevision].join(' · ')}</small>
      <span className="qm-ctx-badge" data-state={entry?.reviewRequired?'pending':fact.state}>{entry?.reviewRequired?'待核对':fact.label}</span></div>
    <h3>{row.title}</h3>
    {entry?.reviewRequired?<p className="qm-ctx-next">旧版拆分，尚待核对。可在项目的子项目区保留或归档。</p>:
      <div className="qm-inline-tools">
        <button type="button" onClick={()=>props.openSheet('fields')}><Icon name="pencil" size={13}/>核对任务要点</button>
        {!!files.length&&<button type="button" onClick={()=>props.openSheet('files')}><Icon name="attachment" size={13}/>{files.length} 份材料</button>}
      </div>}
    {row.spec.goal && row.spec.goal!==row.title && <ProgressBody text={row.spec.goal}/>}
    {!!(criteria.length||entry?.background||entry?.approach||entry?.delivery) && <details>
      <summary>{criteria.length?'验收标准 · '+criteria.length:'任务要求'}</summary>
      {entry?.background&&<p>任务背景 · {entry.background}</p>}
      {entry?.delivery&&<p>预期成果 · {entry.delivery}</p>}
      <ul>{criteria.map((text,i)=><li key={i} className="whitespace-pre-wrap">{text}</li>)}</ul>
      {entry?.approach&&<p>验收方案 · {entry.approach}</p>}
    </details>}
    {!!row.dependencies.length && <div className="qm-ctx-links">前置任务
      {row.dependencies.map(key=><button type="button" key={key} onClick={()=>onTask(key)}>{c?.tasks[key]?.title??'来源已移除'}</button>)}</div>}
    {!!entry?.following.length && <div className="qm-ctx-links">后续任务
      {entry.following.map(key=><button type="button" key={key} onClick={()=>onTask(key)}>{c?.tasks[key]?.title??'历史任务'}</button>)}</div>}
    {incoming.map(t=><p className="qm-ctx-next" key={t.id}>{t.current?'承接已验收版本':'来源已变化，需重新核对'} · {c?.artifacts.find(a=>a.id===t.sourceArtifactId)?.title} · {date(t.at)}</p>)}
    {entry?.delivery && <details><summary>交付要求</summary><p>{entry.delivery}</p></details>}
    {entry?.coordination && <details>
      <summary>{masterSummary(snapshot,entry.coordination)}</summary>
      {coordinationLines(snapshot,entry.coordination).slice(1).map((line,i)=><p key={i}>{line}</p>)}
    </details>}
    {entry?.pastCoordination?.map((past,i)=>past.record && <details key={i}>
      <summary>历史调度 · {date(past.closedAt)}</summary>
      {coordinationLines(snapshot,past.record).map((line,j)=><p key={j}>{line}</p>)}
    </details>)}
    <TaskSources snapshot={snapshot} row={row}/>
    {!entry?.reviewRequired&&<ProjectDispatchPreview snapshot={snapshot} row={row}/>}
    {fact.returned && <section><h4>最新退回意见</h4><ProgressBody text={fact.returned.note}/></section>}
    {row.blockReason && <section><h4>需要处理</h4><p>{row.blockReason}</p></section>}
    {fact.nextStep && <p className="qm-ctx-next">下一步　{fact.nextStep}</p>}
    {!row.archived && !entry?.reviewRequired && <section>
      <div className="qm-ctx-row"><h4>交接批注</h4>
        {!form && <button type="button" className="qm-ctx-action"
          onClick={()=>start({field:'note',row,text:mine?.text??'',revision:mine?.revision??0})}>
          <Icon name={mine?'pencil':'plus'} size={14}/>{mine?'编辑批注':'写批注'}</button>}</div>
      {form || (!annotations.length && <small>为下次任务留下一条说明。</small>)}
      {annotations.filter(n=>!form || n!==mine).map(note=><div key={note.id}>
        <ProgressBody text={note.text}/><small>v{note.revision} · {date(note.at)}</small></div>)}
    </section>}
    {!!updates.length && <section><h4>工作进展</h4>
      {updates.map(point=><div className="qm-ctx-point" key={progressIdentity(point)} data-old={previous(point)}>
        <small>{source[point.origin]} · {date(point.at)}{previous(point)?' · 已更正':''}</small>
        <ProgressBody text={point.text}/>
      </div>)}</section>}
    <NoteReply fact={fact} snapshot={snapshot}/>
    {fact.checkpoint && <section><h4>执行记录</h4>
      <ProgressBody text={[fact.checkpoint.note,...fact.checkpoint.completed,...fact.checkpoint.remaining.map(t=>'待处理　'+t)].filter(Boolean).join('\n\n')}/></section>}
    {handoff && <section><div className="qm-ctx-row"><h4>{fact.accepted?'已验收成果':fact.stale?'历史交接 · 需复核':'交付记录'}</h4><small>{date(handoff.createdAt)}</small></div>
      <ProgressBody text={handoff.content.summary}/>
      {([['已完成',handoff.content.completed],['工作决定',handoff.content.decisions],['剩余事项',handoff.content.remaining],['提交时的建议',handoff.content.nextSteps]] as const)
        .map(([label,lines])=>lines.length?<details key={label}><summary>{label}</summary>{lines.map((line,i)=><ProgressBody key={i} text={line}/>)}</details>:null)}
    </section>}
    {fact.accepted && !form && entry?.artifact && <AcceptedResultNextStep s={snapshot} target={{
      row:{projectId:snapshot.project.id,taskId:row.taskId,itemId:row.workItemId},scope:row.key,
      submission:entry.submissionId??undefined,artifact:entry.artifact.id,version:entry.artifact.version,hash:entry.artifact.hash,
    }} onOpenTask={(_,id)=>onTask(id)}/>}
    {read && <details className="qm-ctx-trace"><summary>最近一次派发 · {date(read.createdAt)}</summary>
      <p>要求 v{read.specRevision} · {read.sources.length} 份交付来源</p>
      {displayed && <p>当时的目标　{displayed.goal||'未填写'}</p>}
      {((displayed?.revision??0)!==(snapshot.project.goalRevision??0) || read.specRevision!==row.specRevision) &&
        <p>派发后要求有变化，请核对当前版本。</p>}
      {read.sources.map(item=><div key={item.id}>{c?.artifacts.find(a=>a.id===item.id)?.title??'所用成果'}</div>)}
      <small>记忆校验值　{read.projectIndexHash?.slice(0,12)}</small>
    </details>}
  </div>;
}

export function ProjectRules(props:Editor & {rules:ProjectMemory;onTask:(key:string)=>void}){
  const {rules,snapshot,onTask}=props;
  const {start,form,edit}=useEdit(props);
  const ledger=snapshot.collaboration;
  return <div className="qm-ctx-board qm-ctx-rules">
    <p className="qm-ctx-muted">母项目与子项目共享这些约定。每次派发都会带上适用的版本，新加入的 Agent 首次接手时即可读取。无需群发，也不会改写 Agent 的全局配置。</p>
    <section><div className="qm-ctx-row"><h3>已确认条件</h3>
      {!form && <button className="qm-ctx-action" type="button" onClick={()=>start({field:'rule',text:'',revision:0})}>
        <Icon name="plus" size={15}/>增加项目条件</button>}</div>
      {form && ledger && <p className="qm-ctx-muted" role="status">本次调整涉及 {Object.values(ledger.tasks).filter(t=>t.activeRunId).length} 项执行和 {ledger.artifacts.length} 份历史成果，已保存的版本可追溯。</p>}
      {!edit?.rule && form}
      {!rules.constraints.length && !form && <p className="qm-ctx-muted">项目条件会随每项任务传递。单项说明可以写在任务台账的交接批注里。</p>}
      {rules.constraints.map(item=>{
        const rule=ledger?.decisions.find(value=>value.id===item.id);
        if(edit?.rule?.id===item.id)return <div key={item.id}>{form}</div>;
        return <div className="qm-ctx-rule" key={item.id}>
          <ProgressBody text={item.text}/>
          <div className="qm-ctx-row"><small>{item.scope==='project'?'整个项目':ledger?.tasks[item.scope]?.title??'历史任务'} · v{item.revision}</small>
            {item.scope==='project' && rule && !form?<button className="qm-ctx-action" type="button"
              onClick={()=>start({field:'rule',text:item.text,revision:item.revision,rule})}>修改或撤回</button>:
              item.scope!=='project' && <button type="button" className="qm-ctx-action" onClick={()=>onTask(item.scope)}>查看任务</button>}</div>
        </div>;
      })}
    </section>
    {!!rules.directions.length && <section><h3>已采用方向</h3>
      {rules.directions.map(direction=>direction.sections.map((section,i)=>
        <details key={direction.id+'-'+i}><summary>{section.title} · v{direction.version}</summary>
          {section.lines.map(line=><p key={line.id}>{line.state!=='fixed' && <small>{line.state==='tentative'?'暂定':'待决定'}　</small>}{line.text}</p>)}
        </details>))}</section>}
    <section><h3>正式规范</h3>
      {rules.projectSpec?rules.projectSpec.sections.map((section,i)=><details key={i}>
        <summary>{section.title} · v{rules.projectSpec?.version}</summary><ProgressBody text={section.body}/></details>):
        <p className="qm-ctx-muted">项目尚未发布规范。</p>}</section>
  </div>;
}

export function MemoryChanges({snapshot}:{snapshot:Snapshot}){
  const history=snapshot.project.goalHistory??[];
  const rules=snapshot.collaboration?.decisions??[];
  const changes=[
    ...history.map(item=>({at:item.at,kind:'目标修订前 · v'+item.revision,
      text:projectGoal({description:item.text,goalSource:item.source}).goal||'没有明确目标'})),
    ...rules.map(rule=>({at:rule.at,kind:(rule.authority==='withdrawn'?'撤回条件':'记录条件')+' · v'+rule.revision,text:rule.text})),
    ...(snapshot.collaboration?.taskAnnotations??[]).map(note=>({at:note.at,kind:'任务批注 · '+(snapshot.collaboration?.tasks[note.key]?.title??'已移除')+' · v'+note.revision,text:note.text})),
  ].sort((a,b)=>b.at.localeCompare(a.at));
  if(!changes.length)return null;
  return <details><summary>修订记录</summary>
    <div>{changes.map((row,i)=><div key={i}><small>{row.kind} · {date(row.at)}</small><p>{row.text}</p></div>)}</div>
  </details>;
}
