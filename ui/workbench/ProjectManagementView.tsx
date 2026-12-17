import {useMemo,useRef,useState,type ReactNode} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {Icon} from '../../src/components/ui/Icon';
import {TaskOwnerMark} from '../../src/components/projects/TaskOwnerMark';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {ProgressButton} from './ProjectProgress';
import {managementOverview} from '../../src/data/projections/projectManagement';
import {visibleCollection} from '../../src/data/collectionChoices';
import {downloadOutputFile} from '../../src/data/outputFiles';
import {outcomeGuideSources} from '../../src/data/outcomeGuide';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {uploadProjectCollectionFiles,type ProjectCollectionItem} from './projectSpaceCollectionData';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import type {Snapshot} from '../../src/data/types';
import type {KnowledgeLibrary} from '../../src/data/knowledgeNotes';
import {OutcomeSwitch} from './OutcomeSwitch';
import './project-management.css';

const day=(iso?:string)=>iso&&Number.isFinite(Date.parse(iso))?
  new Date(iso).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}):'';
const tabs=[{id:'work',label:'任务进度'},{id:'events',label:'最新进展'},{id:'files',label:'资料库'}] as const;

export function ProjectManagementView({snapshot,library,materials,onTask,onMaterial,children,controls,organize}:{
  snapshot:Snapshot;library:KnowledgeLibrary;materials:Map<string,ProjectCollectionItem>;
  onTask?:(taskId:string)=>void;onMaterial?:(id:string)=>void;children:ReactNode;controls:ReactNode;organize:ReactNode;
}){
  const {toast}=useWorkdeck(),{project}=snapshot;
  const note=projectTripNote(library,project.id);
  const report=note?.projectOutcome??note?.projectOutcomeDraft;
  const model=useMemo(()=>managementOverview(snapshot,library),[snapshot,library]);
  const {info,rows,groups}=model;
  const stale=useMemo(()=>!!report&&report.sourceKey!==outcomeGuideSources(snapshot,library).sourceKey,[snapshot,library,report]);
  const [adding,create]=useState(false),[busy,load]=useState(false),[error,fail]=useState('');
  const [view,show]=useState<typeof tabs[number]['id']>('work'),[filter,choose]=useState<'all'|'watch'|'open'|'done'>('all');
  const [group,scope]=useState('');
  const picker=useRef<HTMLInputElement>(null);
  const files=visibleCollection([...materials.values()],note);
  const attached=Array.from(new Map([...model.projectFiles,...rows.flatMap(r=>r.files)].map(f=>[f.id,f])).values());
  const issues=rows.filter(r=>r.needsAttention);
  const next=rows.filter(r=>r.state!=='done').sort((a,b)=>Number(b.needsAttention)-Number(a.needsAttention)||
    Number(b.milestone)-Number(a.milestone)||(a.due||'9999').localeCompare(b.due||'9999'));
  const milestones=rows.filter(row=>row.milestone);
  const deliveries=milestones.length?milestones:(next.length?next:rows).slice(0,3);
  const alerts=report?.coverage?.filter(entry=>entry.status!=='read');
  const currentGroup=groups.find(g=>g.name===group);
  const selected=rows.filter(r=>(!currentGroup||currentGroup.name===(r.group||'项目任务'))&&
    (filter==='all'||(filter==='watch'?r.needsAttention:filter==='done'?r.state==='done':r.state!=='done')));
  const recent=rows.flatMap(r=>r.evidence.updates.map(item=>({...item,row:r}))).sort((a,b)=>b.at.localeCompare(a.at));
  async function upload(list:File[]){
    if(!list.length||busy)return;
    load(true);fail('');
    try{
      await uploadProjectCollectionFiles(project,list);
      show('files');toast('已加入项目资料，整理结果将随资料更新。');
    }catch(reason){fail(reason instanceof Error?reason.message:'添加文件失败，请重试。');}
    finally{load(false);}
  }
  const percentage=info.total?Math.round(info.completed*100/info.total):0;
  return <div className="qpm-view">
    {(controls||organize)&&<div className="qbr-bar">{controls}{organize}</div>}
    <section className="qpm-head" aria-label="项目概况">
      <div>
        <header><Icon name="folder" size={16}/>项目管理
          {info.owner&&<span>{info.owner}</span>}{info.deadline&&<span>截止 {info.deadline}</span>}
        </header>
        <h2>{info.goal||project.name}</h2>
        <p>{next.length?(issues.length?'需要关注':'接下来')+' · '+next[0].title:
          !rows.length?'先放入已有资料，或从一个待办开始。':'当前任务已完成，可以整理交付成果了。'}</p>
        <div className="qpm-actions">
          <button type="button" onClick={()=>picker.current?.click()} disabled={busy}>
            <Icon name="attachment" size={16}/>{busy?'正在上传…':'添加资料'}</button>
          <button type="button" onClick={()=>create(true)}><Icon name="plus" size={16}/>新建任务</button>
          <ProgressButton projects={[snapshot]} origin={{kind:'project'}} notes={library.notes}/>
        </div>
      </div>
      <div className="qpm-dial" role="img" aria-label={'已完成 '+info.completed+' / '+info.total+' 项任务'}>
        <svg viewBox="0 0 150 150" aria-hidden="true">
          <circle cx="75" cy="75" r="65" fill="none" stroke="#dce6da" strokeWidth="10"/>
          <circle cx="75" cy="75" r="65" fill="none" stroke="#327057" pathLength="100" strokeDasharray={percentage+' 100'}
            strokeLinecap="round" strokeWidth="10" transform="rotate(-90 75 75)" opacity={percentage?1:0}/>
        </svg><strong>{percentage}<small>%</small></strong><span>{info.completed} / {info.total} 完成</span>
      </div>
    </section>
    <input hidden multiple type="file" ref={picker} aria-label="上传项目资料" disabled={busy} onChange={e=>{
      const next=Array.from(e.target.files??[]);e.target.value='';void upload(next);
    }}/>
    {error&&<p role="alert">{error}</p>}
    <div className="qpm-content">
      <section className="qpm-ledger" aria-label="跟踪项目">
        <OutcomeSwitch value={view} options={tabs} onChange={show} label="项目管理视图"/>
        {view==='work'&&<>
          <div className="qpm-filters">
            {([['all','全部',rows.length],['open','未完成',rows.length-info.completed],['watch','待处理',issues.length],['done','已完成',info.completed]] as const).map(([id,name,count])=>
              <button key={id} type="button" aria-pressed={filter===id} onClick={()=>choose(id)}>{name} <small>{count}</small></button>)}
            {groups.length>1&&<select aria-label="按子项目筛选" value={currentGroup?.name||''} onChange={e=>scope(e.target.value)}>
              <option value="">全部子项目</option>{groups.map(g=><option key={g.name} value={g.name}>{g.name} · {g.done}/{g.total}</option>)}
            </select>}
          </div>
          {selected.map(r=><article key={r.key} className="qpm-row" data-state={r.state}>
            <span className="qpm-dot"><Icon name={r.state==='done'?'check':r.milestone?'pin':r.needsAttention?'clock':'check-square'} size={16}/></span>
            <div>
              <button type="button" className="qpm-title" disabled={!r.taskId||!onTask} onClick={()=>r.taskId&&onTask?.(r.taskId)}>{r.title}</button>
              <div className="qpm-who">
                <TaskOwnerMark snapshot={snapshot} task={r.taskId?snapshot.tasks[r.taskId]:undefined} agent={r.owner!=='我'&&r.owner!=='待分派'} size={14}/>
                {r.owner}{r.group&&<span>{r.group}</span>}{r.due&&<span>{day(r.due)} 到期</span>}{r.milestone&&<span>里程碑</span>}
              </div>
              {r.latest&&<p>{resultExcerpt(r.latest.text,120)}</p>}
              {r.latest?.nextStep&&<p className="qpm-next">下一步 · {r.latest.nextStep}</p>}
            </div>
            <span className="qpm-state">{r.status}</span>
          </article>)}
          {!selected.length&&<p className="qpm-empty">{rows.length?'没有符合条件的任务。':'在首页新建待办时选中这个项目，任务和进展会出现在这里。'}</p>}
        </>}
        {view==='events'&&<section className="qpm-recent">
          {recent.map(({row,at,text,next,origin},i)=><article key={i}><time>{day(at)}</time>
            <div><button className="qpm-title" type="button" disabled={!row.taskId||!onTask} onClick={()=>row.taskId&&onTask?.(row.taskId)}>{row.title}</button>
              <small>{origin==='agent'?'Agent 回复':origin==='todo'||origin==='schedule'?'日程进展':'任务进展'}</small>
              <p>{resultExcerpt(text,320)}</p>{next&&<p className="qpm-next">下一步 · {next}</p>}
            </div></article>)}
          {!recent.length&&<p className="qpm-empty">写下进展后，可以在这里按时间回看每项变化。</p>}
        </section>}
        {view==='files'&&<section className="qpm-files" onDragOver={event=>event.preventDefault()} onDrop={event=>{
          event.preventDefault();void upload(Array.from(event.dataTransfer.files));
        }}>
          <button type="button" className="qpm-drop" disabled={busy} onClick={()=>picker.current?.click()}>拖入资料，或点击选择文件</button>
          {files.map(item=><button key={item.id} type="button" onClick={()=>onMaterial?.(item.id)} disabled={!onMaterial}>
            <Icon name="bookmark" size={17}/><strong>{item.title}</strong><small>{item.noteTitle||'项目收藏'}</small><Icon name="chevron-right" size={14}/>
          </button>)}
          {attached.map(file=><button key={file.id} type="button" onClick={()=>void downloadOutputFile(project.id,file).catch(()=>toast('无法读取这份附件。','error'))}>
            <Icon name="attachment" size={17}/><strong>{file.name}</strong><small>另存原件</small><Icon name="external" size={14}/>
          </button>)}
        </section>}
      </section>
      <aside className="qpm-side">
        <h3>里程碑与交付</h3>
        {deliveries.map(r=><button key={r.key} type="button" onClick={()=>r.taskId&&onTask?.(r.taskId)} disabled={!r.taskId}>
          <span>{r.milestone?r.title:r.evidence.deliverable||r.title}</span>
          <small>{r.milestone||r.state==='done'?r.status:day(r.due)||'待排期'}</small>
        </button>)}
        {!rows.length&&<p>在任务中填写预期成果，或在甘特图中设置里程碑。</p>}
        <h3>整理依据</h3>
        <button type="button" onClick={()=>show('files')}><span>收藏与附件</span><small>{files.length+attached.length} 份</small></button>
        <button type="button" onClick={()=>show('events')}><span>近期进展</span><small>{recent.length} 条</small></button>
        <p role="status">{report?(stale?'有新资料或进展，以下分析仍是上一版。':'已按当前资料整理 · '+day(report.at)):
          '连接 Agent 后，资料或进度变化会自动刷新下方的项目分析。'}</p>
        {!!alerts?.length&&<details><summary>部分读取或未读 · {alerts.length}</summary>
          {alerts.map((item,index)=><p key={index}>{item.name} · {item.status==='partial'?'只读到节选':'未读到正文'}</p>)}
        </details>}
      </aside>
    </div>
    {!!children&&<div className="qpm-report">{children}</div>}
    {adding&&<HomeTaskDialog projects={[snapshot]} initialProject={project.id} projectLocked onClose={()=>create(false)}/>}
  </div>;
}
