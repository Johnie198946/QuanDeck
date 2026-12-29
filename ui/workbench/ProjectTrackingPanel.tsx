import {useMemo,useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {ProgressCount} from '../../src/components/projects/ProgressControls';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryDialog';
import {personalOwnerLabel,TaskOwnerMark} from '../../src/components/projects/TaskOwnerMark';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import type {ManagementOverview,ManagementAgenda,ManagementFile} from '../../src/data/projections/projectManagement';
import type {ProjectCollectionItem} from '../../src/data/projections/projectSpaceCollection';
import {downloadOutputFile,fileSize} from '../../src/data/outputFiles';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {logKinds,type ProjectLogEntry} from '../../src/data/projectLog';
import {projectFileItem} from '../../src/data/projectTaskMaterials';
import type {Snapshot} from '../../src/data/types';
import {OutcomeSwitch} from './OutcomeSwitch';
import {SelectedResultDialog,selectResultReview,type ResultReviewSelection} from './ResultReviewEntry';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {taskKey} from '../../src/data/workNote';
import {taskDeadline} from '../../src/data/agentScheduleTime';
import {ProjectSpacePlanning} from './ProjectSpacePlanning';
import {logIcons} from './ProjectLogDialog';

const tabs=[{id:'work',label:'进度'},{id:'log',label:'跟进'},{id:'events',label:'动态'},{id:'files',label:'资料'}] as const;
export type TrackingView=typeof tabs[number]['id'];
type Props={
  snapshot:Snapshot;agenda:ManagementAgenda;model:ManagementOverview;view:TrackingView;
  show:(view:TrackingView)=>void;onTask:(id?:string)=>void;onPlan?:()=>void;onCreate:()=>void;
  onLog:(entry?:ProjectLogEntry)=>void;browse:()=>void;busy:boolean;
  files:ProjectCollectionItem[];attached:ManagementFile[];onMaterial?:(id:string)=>void;
};

export function ProjectTrackingPanel({snapshot,agenda,model,view,show,onTask,onPlan,onCreate,onLog,browse,busy,files,attached,onMaterial}:Props){
  const {info,groups}=model;
  function deadlineLabel(taskId:string){
    const due=taskDeadline(snapshot,snapshot.tasks[taskId]);
    return due?due.display+' 截止':'排期';
  }
  const [filter,choose]=useState<'all'|'watch'|'milestone'|'done'>('all');
  const [group,scope]=useState('');
  const [planning,plan]=useState<string>();
  // A reviewed row can leave the current filter while its receipt is still open.
  const [review,inspect]=useState<ResultReviewSelection>();
  const branches=useMemo(()=>new Map(buildProjectBranches(snapshot).filter(b=>!b.itemId).map(b=>[b.taskId,b])),[snapshot]);
  const branch=planning?branches.get(planning):undefined;
  const fmt=(iso:string)=>new Date(iso).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric',timeZone:snapshot.project.timeZone});
  const openGroup=groups.some(g=>g.name===group)?group:'';
  const done=agenda.rows.filter(row=>!row.open);
  const selected=(filter==='watch'?agenda.watch:filter==='milestone'?agenda.milestones:filter==='done'?done:
    [...agenda.active,...done]).filter(r=>!openGroup||openGroup===(r.group||'项目任务'));
  return <>
    <div className="qpm-rail-header">
      <div><h2>项目进度</h2><ProjectMemoryButton snapshot={snapshot}/></div>
      {info.total>0&&<>
        <div aria-label={'已完成 '+info.completed+' / '+info.total+' 项任务'}><ProgressCount done={info.completed} total={info.total} label="已完成任务数"/></div>
        <div className="qpm-stats">
          <span>已验收 <b>{info.accepted}</b></span>
          {info.manual>0&&<span>手动完成 <b>{info.manual}</b></span>}
          {!!agenda.watch.length&&<button type="button" onClick={()=>{show('work');scope('');choose('watch');}}>
            需关注 <b>{agenda.watch.length}</b><Icon name="chevron-right" size={11}/></button>}
          {!!agenda.pending.length&&<button type="button" onClick={()=>show('log')}>待跟进 <b>{agenda.pending.length}</b></button>}
        </div>
      </>}
      <OutcomeSwitch value={view} options={tabs} onChange={show} label="项目跟踪视图"/>
    </div>
    {view==='work'&&<section className="qpm-ledger" aria-label="任务进度">
      {!!info.total&&<div className="qpm-filters">
        {([['all','全部',info.total],['watch','关注',agenda.watch.length],['milestone','里程碑',agenda.milestones.length],['done','完成',done.length]] as const)
          .map(([key,label,count])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>choose(key)}>{label} <small>{count}</small></button>)}
      </div>}
      {groups.length>1&&<div className="qpm-groups" role="group" aria-label="按子项目筛选">
        <button type="button" aria-pressed={!openGroup} onClick={()=>scope('')}>全部子项目</button>
        {groups.map(g=><button key={g.name} type="button" aria-pressed={g.name===openGroup} onClick={()=>scope(openGroup===g.name?'':g.name)}>
          {g.name} · {g.done}/{g.total}</button>)}
      </div>}
      {selected.map(r=><article key={r.key} className="qpm-row" data-state={r.state}>
        <i className="qpm-marker"><Icon name={r.state==='done'?'check-circle':r.state==='review'?'check-square':r.milestone?'pin':r.watch?'alert':r.state==='running'?'play':'clock'} size={16}/></i>
        <div>
          <div className="qpm-row-top">
            <button type="button" className="qpm-title" onClick={()=>onTask(r.taskId)}>{r.title}</button>
            {r.reviewArtifact&&r.taskId?
              <button className="qr-result-review-open" type="button" aria-haspopup="dialog" onClick={()=>{
                const selection=selectResultReview({snapshot,taskId:r.taskId!,artifactId:r.reviewArtifact});
                if(selection)inspect(selection);else onTask(r.taskId);
              }}>去验收</button>:
              <small>{r.status}</small>}
          </div>
          <div className="qpm-who">
            <TaskOwnerMark snapshot={snapshot} task={r.taskId?snapshot.tasks[r.taskId]:undefined} agent={r.owner!=='我'&&r.owner!=='待分派'} size={14}/>
            {r.owner==='我'&&r.taskId?personalOwnerLabel(snapshot.tasks[r.taskId]):r.owner}{r.group&&<span>{r.group}</span>}
            {r.taskId&&branches.has(r.taskId)?<button type="button" aria-label={'排期与里程碑 · '+r.title}
              title="修改日期、优先级和里程碑" onClick={()=>plan(r.taskId)}><Icon name="pin" size={13}/>
              {deadlineLabel(r.taskId)}</button>:r.date&&<span>{r.date}</span>}
            {r.taskId&&r.open&&<ProjectScheduleButton project={snapshot} taskId={r.taskId}
              appointments={model.byTask.get(taskKey(snapshot.project.id,r.taskId))}/>}
            {r.milestone&&<strong>里程碑</strong>}
            {r.evidence.priority&&<span>{r.evidence.priority}</span>}
          </div>
          {r.tags.some(tag=>tag!==r.status)&&<div className="qpm-tags">{r.tags.filter(tag=>tag!==r.status).map(tag=><span key={tag}>{tag}</span>)}</div>}
          {r.evidence.block&&<p>{r.evidence.block}</p>}
          {r.open&&r.evidence.waitingFor.length>0&&<p>等待 · {r.evidence.waitingFor.join('、')}</p>}
          {r.result&&(!r.latest||r.result.at>=r.latest.at)?<p>{r.result.label} · {resultExcerpt(r.result.text,120)}</p>
            :r.latest&&<p>{resultExcerpt(r.latest.text,120)}</p>}
          {r.latest?.nextStep&&r.open&&<p className="qpm-next">下一步 · {r.latest.nextStep}</p>}
          {(r.evidence.background||r.evidence.plan||r.evidence.deliverable||!!r.evidence.criteria?.length||r.evidence.firstEnd)&&<details>
            <summary>交付与验收</summary>
            {r.evidence.firstEnd&&<p>首次排期 · {r.evidence.firstEnd}</p>}
            {r.evidence.background&&<p>背景 · {r.evidence.background}</p>}
            {r.evidence.plan&&<p>验收方案 · {r.evidence.plan}</p>}
            {r.evidence.deliverable&&<p>交付 · {r.evidence.deliverable}</p>}
            {r.evidence.criteria?.map((text,i)=><p key={i}>{i+1}. {text}</p>)}
          </details>}
        </div>
      </article>)}
      {!selected.length&&<div className="qpm-empty">
        <p>{!info.total?'先确定一个要交付的结果。':filter==='milestone'?'在任务行点击日期或「排期」，可将这项任务设为里程碑。':'没有符合条件的任务。'}</p>
        {!info.total?<button className="qpm-text-action" type="button" onClick={onCreate}><Icon name="plus" size={14}/>创建第一项任务</button>:
          <button className="qpm-text-action" type="button" onClick={()=>{choose('all');scope('');}}>查看全部任务</button>}
      </div>}
      {!!agenda.pending.length&&<button className="qpm-follow-link" type="button" onClick={()=>show('log')}>
        <Icon name="alert" size={15}/>{agenda.pending.length} 项跟进 · {agenda.pending[0].subject}<Icon name="chevron-right" size={13}/></button>}
      {onPlan&&<button type="button" className="qpm-rail-foot" onClick={onPlan}>子项目、看板与甘特图<Icon name="arrow-right" size={15}/></button>}
    </section>}
    {view==='log'&&<section className="qpm-log" aria-label="风险与决策">
      <div className="qpm-log-add"><strong>待跟进 · {agenda.pending.length}</strong>
        <button className="qr-primary-action" type="button" onClick={()=>onLog()}><Icon name="plus" size={14}/>添加事项</button></div>
      {!model.log.length&&<p className="qpm-empty">在这里记录风险、问题、决策和变更，约定谁来跟进以及何时核对。</p>}
      {model.log.map(item=>{
        const task=item.taskId&&snapshot.tasks[item.taskId];
        return <article data-kind={item.kind} className="qpm-log-item" key={item.id}>
          <button type="button" onClick={()=>onLog(item)}>
            <span><Icon name={item.resolution?'check-circle':logIcons[item.kind]} size={15}/>{logKinds[item.kind]} · {item.resolution?'已处理':item.due&&item.due<agenda.today?'已逾期':'待跟进'}</span>
            <strong>{item.subject}</strong>
            {item.impact&&<p>{item.impact}</p>}
            {(item.action||item.resolution)&&<p>{item.resolution?'处理结果 · ':'下一步 · '}{item.resolution||item.action}</p>}
            <small>{item.owner||'待指定'} · {item.due||'未排期'}</small>
          </button>
          {task&&<button type="button" className="qpm-text-action" onClick={()=>onTask(task.id)}>{task.title}<Icon name="chevron-right" size={13}/></button>}
        </article>;
      })}
    </section>}
    {view==='events'&&<section className="qpm-recent" aria-label="最新进展">
      {agenda.updates.map(({row,at,text,next,origin},i)=><article key={row.key+i}>
        <time dateTime={at}>{fmt(at)} · {origin==='agent'?'Agent 回复':origin==='todo'||origin==='schedule'?'日程进展':'任务进展'}</time>
        <button className="qpm-title" type="button" onClick={()=>onTask(row.taskId)}>{row.title}</button>
        <p>{resultExcerpt(text,320)}</p>{next&&<p className="qpm-next">下一步 · {next}</p>}
      </article>)}
      {!agenda.updates.length?<p className="qpm-empty">写下进展后，可以在这里按时间回看变化。</p>:
        <p className="qpm-footnote">每项任务最近 5 条，点击任务查看完整记录。</p>}
    </section>}
    {view==='files'&&<TrackingMaterials {...{snapshot,files,attached,browse,busy,onTask,onMaterial}}/>}
    {review&&<SelectedResultDialog snapshot={snapshot} selection={review} close={()=>inspect(undefined)} onOpenSource={()=>onTask(review.taskId)}/>}
    {branch&&<ProjectSpacePlanning branch={branch} onClose={()=>plan(undefined)}/>}
  </>;
}

function TrackingMaterials({snapshot,files,attached,browse,busy,onTask,onMaterial}:Pick<Props,'snapshot'|'files'|'attached'|'browse'|'busy'|'onTask'|'onMaterial'>){
  const {toast}=useWorkdeck();
  // Hold the exact selected revisions. prepareTaskMaterials rechecks them against
  // both storage locations before an attachment or excerpt can leave the project.
  const [selected,select]=useState<ProjectCollectionItem[]>();
  const choose=(item:ProjectCollectionItem)=>{
    if(!selected)return <ProjectMaterialActions compact snapshot={snapshot} items={[item]} onTask={onTask}/>;
    const checked=selected.some(row=>row.id===item.id);
    return <label className="qpm-select-material">
      <input type="checkbox" aria-label={'选择资料 '+item.title} checked={checked} disabled={!checked&&selected.length>=20}
        onChange={e=>select(e.target.checked?[...selected,item]:selected.filter(row=>row.id!==item.id))}/>
      {checked?'已选择':'选择'}
    </label>;
  };
  return <section className="qpm-files" aria-label="资料库">
    <button type="button" className="qpm-drop" disabled={busy} onClick={browse}><Icon name="attachment" size={15}/>拖入资料，或点击选择文件</button>
    {(files.length+attached.length>1||selected)&&<div className="qpm-batch">
      <div><span>{selected?'已选 '+selected.length+' / 20':'共 '+(files.length+attached.length)+' 份资料'}</span>
        <button type="button" aria-pressed={!!selected} onClick={()=>select(selected?undefined:[])}>{selected?'取消多选':'多选资料'}</button>
      </div>
      {!!selected?.length&&<ProjectMaterialActions compact snapshot={snapshot} items={selected} onTask={onTask} onDone={()=>select(undefined)}/>}
    </div>}
    {files.map(item=><article key={item.id}>
      <button type="button" onClick={()=>onMaterial?.(item.id)} disabled={!onMaterial}>
        <Icon name="bookmark" size={16}/><strong>{item.title}</strong><Icon name="chevron-right" size={14}/></button>
      <small>{item.noteTitle||'项目收藏'}</small>
      {choose(item)}
    </article>)}
    {attached.map(file=><article key={file.id}>
      <button type="button" onClick={()=>void downloadOutputFile(snapshot.project.id,file).catch(()=>toast('无法读取这份附件。','error'))}>
        <Icon name="attachment" size={17}/><strong>{file.name}</strong><Icon name="external" size={14}/></button>
      <small>项目附件 · {fileSize(file.size)} · 另存原件</small>
      {choose(projectFileItem(file))}
    </article>)}
  </section>;
}
