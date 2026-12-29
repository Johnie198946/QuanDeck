import {useMemo,useRef,useState,type ReactNode} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {Icon} from '../../src/components/ui/Icon';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {useScheduleClock} from '../../src/components/schedule/useScheduleClock';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {ProgressButton,ProgressDialog} from './ProjectProgress';
import type {ProgressSlot} from '../../src/data/projections/progressTargets';
import {managementOverview,managementAgenda,managementFileKey} from '../../src/data/projections/projectManagement';
import {visibleCollection} from '../../src/data/collectionChoices';
import {outcomeGuideSources} from '../../src/data/outcomeGuide';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {logKinds,type ProjectLogEntry} from '../../src/data/projectLog';
import {uploadProjectCollectionFiles,type ProjectCollectionItem} from './projectSpaceCollectionData';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import type {Snapshot} from '../../src/data/types';
import type {KnowledgeLibrary} from '../../src/data/knowledgeNotes';
import {chapterView} from './projectGuideEdits';
import {ChapterEditor} from './ProjectGuideChapter';
import type {GuideChapter} from './projectSpaceGuideData';
import {ProjectLogDialog} from './ProjectLogDialog';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {ProjectTrackingPanel,type TrackingView} from './ProjectTrackingPanel';
import './project-management.css';

export function ProjectManagementView({onOpenNote,snapshot,library,materials,onTask,onMaterial,children,controls,organize,onPlan,onShowPanel,management,choices}:{
  onOpenNote?:OpenCollectionNote;snapshot:Snapshot;library:KnowledgeLibrary;materials:Map<string,ProjectCollectionItem>;
  onTask?:(taskId:string)=>void;onMaterial?:(id:string)=>void;onPlan?:()=>void;
  onShowPanel?:()=>void;children:((openLog:(id:string)=>void)=>ReactNode)|null;controls:ReactNode;organize:ReactNode;choices:ReactNode;management:boolean;
}){
  const {project}=snapshot;
  const [recording,record]=useState<ProgressSlot>();
  const {toast}=useWorkdeck();
  const note=projectTripNote(library,project.id);
  const report=note?.projectOutcome??note?.projectOutcomeDraft;
  const model=useMemo(()=>managementOverview(snapshot,library),[snapshot,library]);
  const {info,rows,appointments}=model;
  const clock=useScheduleClock(project.timeZone||'Asia/Shanghai');
  const agenda=useMemo(()=>managementAgenda(model,project.timeZone||'Asia/Shanghai',clock),[model,project.timeZone,clock]);
  const input=useMemo(()=>report&&!report.manual?outcomeGuideSources(snapshot,library):undefined,[snapshot,library,report]);
  const stale=!!input&&report?.sourceKey!==input.sourceKey;
  const delta=stale?input?.revisions?.delta:report?.managementDelta;
  const [draft,write]=useState<GuideChapter>();
  const openDraft=useRef<HTMLButtonElement>(null);
  const deliveries=agenda.deliveries.slice(0,3);
  const recheck=agenda.rows.filter(row=>row.evidence.needsUpdate);
  const [adding,create]=useState(false),[busy,load]=useState(false),[error,fail]=useState('');
  const [view,show]=useState<TrackingView>('work'),[log,edit]=useState<{entry?:ProjectLogEntry}>();
  const [uploaded,remember]=useState<string[]>([]),[dropping,drag]=useState(false);
  const picker=useRef<HTMLInputElement>(null),locked=useRef(false),panel=useRef<HTMLElement>(null);
  const files=visibleCollection([...materials.values()],note);
  const batch=files.filter(item=>uploaded.includes(item.id));
  const inLibrary=new Set(files.flatMap(item=>item.files?.map(managementFileKey)??[]));
  const attached=Array.from(new Map([...model.projectFiles,...rows.flatMap(r=>r.files)]
    .filter(f=>!inLibrary.has(managementFileKey(f))).map(f=>[managementFileKey(f),f])).values());
  const alerts=report?.coverage?.filter(entry=>entry.status!=='read');
  const next=agenda.active[0];
  const last=agenda.updates[0];
  const pending=agenda.pending;
  const stamp=report?.at||[last?.at,files[0]?.at,deliveries[0]?.at].filter(Boolean).sort().at(-1);
  const fmt=(iso:string)=>new Date(iso).toLocaleDateString('zh-CN',{month:'long',day:'numeric',timeZone:project.timeZone});
  function openPanel(tab:TrackingView){
    onShowPanel?.();show(tab);
    requestAnimationFrame(()=>{
      const node=panel.current;
      node?.scrollIntoView({block:'nearest'});
      node?.querySelector<HTMLButtonElement>('.qo-choice button[aria-pressed=true]')?.focus({preventScroll:true});
    });
  }
  async function upload(list:File[]){
    if(!list.length||locked.current)return;
    locked.current=true;load(true);fail('');
    try{
      const ids=await uploadProjectCollectionFiles(project,list);
      remember(ids);show('files');
      toast('已保存到项目资料。');
    }catch(reason){fail(reason instanceof Error?reason.message:'添加文件失败，请重试。');}
    finally{locked.current=false;load(false);}
  }
  const browse=()=>picker.current?.click();
  const openTask=(taskId?:string)=>{if(taskId)onTask?.(taskId);else onPlan?.();};
  function openLog(id:string){
    const entry=model.log.find(row=>row.id===id);
    if(entry)edit({entry});
    else toast('找不到该记录，原笔记已保留。','error');
  }
  return <div className="qpm-view" data-dragging={dropping||undefined}
    onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drag(true);}}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))drag(false);}}
    onDrop={e=>{drag(false);if(e.dataTransfer.files.length){e.preventDefault();void upload(Array.from(e.dataTransfer.files));}}}>
    <div className="qpm-toolbar">
      <div className="qpm-controls">{controls}</div>
      <div className="qpm-actions">
        <button type="button" onClick={browse} disabled={busy}><Icon name="attachment" size={16}/>{busy?'正在上传…':'添加资料'}</button>
        <ProjectScheduleButton project={snapshot}/>
        <ProgressButton onOpenNote={onOpenNote} projects={[snapshot]} origin={{kind:'project'}} notes={library.notes}/>
        <button type="button" onClick={()=>create(true)}><Icon name="plus" size={16}/>新建任务</button>
        {organize}
      </div>
    </div>
    <input hidden multiple type="file" ref={picker} aria-label="上传项目资料" disabled={busy} onChange={event=>{
      const list=Array.from(event.target.files??[]);event.target.value='';void upload(list);
    }}/>
    {error&&<p role="alert">{error}</p>}
    {batch.length>0&&uploaded.length===batch.length&&<div className="qpm-uploaded">
      <span role="status"><Icon name="check-circle" size={16}/>{batch.length===1?batch[0].title:batch.length+' 份资料'} 已加入项目</span>
      <ProjectMaterialActions snapshot={snapshot} items={batch} onTask={onTask} onDone={()=>remember([])}/>
      <button type="button" onClick={()=>remember([])}>仅收藏</button>
    </div>}
    <div className="qpm-content">
      <section className="qpm-paper" aria-label="项目成果笔记">
        <div className="qpm-edition">
          <span><Icon name="list-bullets" size={15}/>成果笔记</span><i/>
          <span>{draft||report?.manual?'手写稿':report?(stale?'上次整理':'最近整理'):children?'交付记录':'实时记录'}</span>
          {stamp&&<time dateTime={stamp}>{fmt(stamp)}</time>}
          {!report&&!draft&&<button type="button" className="qpm-write" ref={openDraft}
            onClick={()=>write({id:'organized-outcome',title:project.name,text:'',at:'',tasks:[]})}>
            <Icon name="pencil" size={14}/>写成果笔记</button>}
          <button type="button" className="qpm-small-panel" onClick={()=>openPanel('work')}>项目进度 <Icon name="chevron-down" size={13}/></button>
        </div>
        {choices}
        {!!appointments.length&&<details className="qpm-changes qpm-appointments">
          <summary>项目日程 · {appointments.length} 次</summary>
          {appointments.map(o=><button key={o.slot.key} onClick={()=>record(o.slot)} type="button">
            <Icon name="calendar" size={14}/><span>{o.entry.subproject&&o.entry.subproject+' · '}{o.label}{o.entry.done?' · 已完成':''}</span>
            <small>{o.entry.progress?.filter(p=>!p.source).length||0} 条进展</small><Icon name="chevron-right" size={13}/></button>)}
        </details>}
        {!!recheck.length&&<div className="qpm-recheck" role="status">
          <strong>{recheck.length} 项交付需重新核对</strong>
          <p>条件或依据有变化。请在任务中复核，原交付仍可查阅。</p>
          {recheck.map(row=><button type="button" key={row.key} onClick={()=>openTask(row.taskId)}>
            {row.title}<Icon name="chevron-right" size={14}/></button>)}
        </div>}
        {delta?<details className="qpm-changes" data-stale={stale||undefined}>
          <summary>{stale?'上次整理后':'本次整理'} · {delta.changed.length+delta.removed} 处变化</summary>
          {delta.changed.map(change=>{
            const row=input?.sources.find(item=>item.id===change.sourceId);
            const go=row?.logId?()=>openLog(row.logId!):row?.materialId?()=>onMaterial?.(row.materialId!):
              row?.taskId?()=>openTask(row.taskId):undefined;
            return <button type="button" key={change.sourceId} disabled={!go} onClick={go}>
              <small>{change.change}{change.kind}</small>{row?.title||change.sourceId}{go&&<Icon name="chevron-right" size={13}/>}</button>;
          })}
          {delta.removed>0&&<p>{delta.removed} 项来源已移出本次整理范围。</p>}
        </details>:stale&&<p className="qpm-notice" role="status"><Icon name="clock" size={15}/>项目有新变化，重新整理后可核对更新。</p>}
        {!!alerts?.length&&<details className="qpm-notice"><summary>上次整理有 {alerts.length} 份资料未完整读取</summary>
          {alerts.map((item,index)=><p key={index}>{item.name} · {item.status==='partial'?'只读到节选':'未读到正文'}</p>)}
        </details>}
        {draft?<div className="qpm-report">
          <ChapterEditor initialTemplate={management?'management':'notebook'} library={library} chapter={draft} project={project}
            entry={chapterView(note,undefined,draft)} materials={materials} onDone={()=>{
              write(undefined);requestAnimationFrame(()=>openDraft.current?.focus({preventScroll:true}));
            }}/>
        </div>:children?<div className="qpm-report">{children(openLog)}</div>:<div className="qpm-live">
          <h1>{project.name}</h1>
          {info.goal&&info.goal!==project.name&&<p className="qpm-goal">{info.goal}</p>}
          {(info.owner||info.deadline)&&<div className="qpm-meta">
            {info.owner&&<span><Icon name="user" size={14}/>{info.owner}</span>}
            {info.deadline&&<span><Icon name="calendar" size={14}/>{info.deadline.slice(0,10)} 截止</span>}
          </div>}
          {!!deliveries.length&&<section>
            <h2>最近交付</h2>
            {deliveries.map(result=><div className="qpm-update" key={result.row.key}>
              <div><button type="button" onClick={()=>openTask(result.row.taskId)}>{result.row.title}<Icon name="chevron-right" size={13}/></button>
                <small>{result.label} · {result.status} · {fmt(result.at)}</small></div>
              <p>{resultExcerpt(result.text,420)}</p>
            </div>)}
          </section>}
          {!!last&&<section>
            <h2>最新进展</h2>
            {agenda.updates.slice(0,3).map((point,index)=><div className="qpm-update" key={point.row.key+index}>
              <div><button type="button" onClick={()=>openTask(point.row.taskId)}>{point.row.title}<Icon name="chevron-right" size={13}/></button>
                <small>{point.origin==='agent'?'Agent 回复 · ':''}{fmt(point.at)}</small></div>
              <p>{resultExcerpt(point.text,350)}</p>
              {point.next&&<p className="qpm-next">下一步 · {point.next}</p>}
            </div>)}
          </section>}
          {next&&<section>
            <h2>{next.watch?'需要处理':'下一项交付'}</h2>
            <button type="button" className="qpm-next-task" onClick={()=>openTask(next.taskId)}>{next.title}<Icon name="arrow-right" size={16}/></button>
            <p>{[next.owner&&'负责人 · '+next.owner,next.date&&next.days!==0&&next.date+' 到期',...next.tags].filter(Boolean).join(' · ')}</p>
            {next.evidence.background&&<p>背景 · {next.evidence.background}</p>}
            {next.evidence.plan&&<p>验收方案 · {next.evidence.plan}</p>}
            {next.evidence.deliverable&&<p>交付物 · {next.evidence.deliverable}</p>}
            {next.evidence.criteria?.map((c,i)=><p key={i} className="qpm-criterion"><Icon name="check-square" size={15}/>{c}</p>)}
            {next.evidence.block&&<p>当前阻碍 · {next.evidence.block}</p>}
            {!!next.evidence.waitingFor.length&&<p>等待 · {next.evidence.waitingFor.join('、')}</p>}
          </section>}
          {!next&&!!info.total&&<section><h2>交付记录</h2>
            <p>已完成 {info.completed} 项任务，其中 {info.accepted} 项已通过正式验收。{info.manual>0&&'手动完成 '+info.manual+' 项。'}</p>
            {rows.slice(0,4).map(row=><button type="button" key={row.key} onClick={()=>openTask(row.taskId)} className="qpm-inline-item">
              <Icon name="check-circle" size={16}/>{row.title}<small>{row.status}</small></button>)}
          </section>}
          {!!pending.length&&<section><h2>待跟进</h2>
            {pending.slice(0,3).map(entry=><button type="button" className="qpm-inline-item" key={entry.id} onClick={()=>edit({entry})}>
              <small>{logKinds[entry.kind]}</small>{entry.subject}<Icon name="chevron-right" size={14}/></button>)}
          </section>}
          {(files.length+attached.length)>0?<section><h2>项目资料</h2>
            {files.slice(0,3).map(item=><button className="qpm-inline-item" type="button" key={item.id} onClick={()=>onMaterial?.(item.id)}>
              <Icon name="bookmark" size={16}/><span>{item.title}</span><small>{fmt(item.at)}</small></button>)}
            {attached.slice(0,Math.max(0,3-files.length)).map(file=><button className="qpm-inline-item" type="button" key={file.id} onClick={()=>openPanel('files')}>
              <Icon name="attachment" size={16}/><span>{file.name}</span><Icon name="chevron-right" size={14}/></button>)}
            <button type="button" className="qpm-text-action" onClick={()=>openPanel('files')}>使用资料继续任务<Icon name="arrow-right" size={14}/></button>
          </section>:!rows.length&&<section className="qpm-start">
            <h2>从手头的资料开始</h2>
            <button type="button" onClick={browse} disabled={busy}><Icon name="attachment" size={22}/>
              <strong>拖入项目文件，或点击添加</strong>
              <small>先收藏，再选择新建任务或补充到已有任务</small></button>
          </section>}
          <p className="qpm-footnote">{management?'这里汇集项目记录。整理后，Agent 会标出变化、交付和待核对的来源。':'需要汇总任务和进度时，可将成果模板切换为「项目进展」。'}</p>
        </div>}
      </section>
      <aside ref={panel} className="qpm-side" aria-label="跟踪项目">
        <ProjectTrackingPanel snapshot={snapshot} files={files} attached={attached} agenda={agenda} model={model} view={view} show={show}
          onMaterial={onMaterial} onTask={openTask} onPlan={onPlan} onCreate={()=>create(true)} browse={browse} busy={busy}
          onLog={entry=>edit({entry})}/>
      </aside>
    </div>
    {recording&&<ProgressDialog onOpenNote={onOpenNote} projects={[snapshot]} notes={library.notes} origin={{kind:'project'}}
      initial={{projectId:project.id,taskId:'',slot:recording}} onDismiss={()=>record(undefined)}/>}
    {adding&&<HomeTaskDialog projects={[snapshot]} initialProject={project.id} projectLocked onOpenTask={onTask&&((_,id)=>openTask(id))} onCreated={openTask} onClose={()=>create(false)}/>}
    {log&&<ProjectLogDialog snapshot={snapshot} agenda={agenda} entry={log.entry} onClose={()=>edit(undefined)}/>}
  </div>;
}
