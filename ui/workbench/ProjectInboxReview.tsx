import {useEffect,useMemo,useRef,useState} from 'react';
import {useProjectMenu} from './useProjectMenu';
import {usePreferences} from '../../src/state/preferences';
import {LoadingState} from '../../src/components/ui/LoadingState';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {projectFacts,byProjectOrder,type ProjectOrder,type ProjectFacts} from '../../src/data/projections/projectPortfolio';
import {ProjectHealth,ProjectRiskDialog} from './ProjectHealth';
import {deskDue,deskStep,projectDesk,type ProjectStep,type ProjectDesk} from '../../src/data/projections/projectDesk';
import {compareProductAttention,type ProductAttention} from '../../src/data/productAttention';
import {responsePreview} from '../../src/data/projections/projectBriefs';
import {redactRuntimeText} from '../../src/data/runtimePresentation';
import {Icon} from '../../src/components/ui/Icon';
import {useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {ArchivedProjectsDialog,DeleteProjectButton} from '../../src/components/projects/ProjectLifecycle';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {ProjectWorkPanel} from './ProjectWorkPanel';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {ProjectGuideCoverDialog} from './ProjectGuideCoverDialog';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {projectDeliverables,resultMatches,type ProjectDeliverables} from '../../src/data/projections/projectDeliverables';
import {getProjectSpaceCollection} from '../../src/data/projections/projectSpaceCollection';
import {projectIntroduction} from './projectDirectorySummary';
import {AddProjectTask,ProjectEmptyArt,ProjectFolder,useProjectReorder} from './ProjectSignals';
import './subprojects.css';
import './project-inbox-review.css';
import './project-desk.css';
import './project-portfolio.css';

export function ProjectBackButton({onClick,label='返回项目列表'}:{onClick:()=>void;label?:string}){
  return <button className="qr-project-back" type="button" title={label} aria-label={label} onClick={onClick}>
    <Icon name="chevron-left" size={18}/>
  </button>;
}

type Props={
  projects:Snapshot[];reminders:ProductAttention[];now:number;inboxRequest?:object;
  onOpen:(id:string,groupId?:string,target?:{view:'guide'|'collection';itemId?:string;presentation?:boolean})=>void;
  onCreate:()=>void;
  onEdit:(id:string)=>void;
  onTask:(id:string,taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void;
  onNote:OpenCollectionNote;
  onSchedule:(key:string,at:number)=>void;
  onAttention:(id:string)=>void;
};

function ProjectActions({project,note,ready,pinned,toggle,edit,risk}:{
  project:Snapshot['project'];note?:KnowledgeNote;ready:boolean;pinned:boolean;toggle:()=>void;edit:()=>void;risk:()=>void;
}){
  const {panel,mounted,close}=useProjectMenu();
  const [editing,setEditing]=useState(false);
  const coverUrl=useNoteCover(mounted ? note?.coverId??projectCoverId(project.id) : undefined);
  return <>
    <button type="button" className="qdesk-more" aria-label={'更多操作：'+project.name} title="更多操作" popoverTarget={panel.id}>
      <svg width="19" height="19" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.45"/><circle cx="10" cy="10" r="1.45"/><circle cx="16" cy="10" r="1.45"/>
      </svg>
    </button>
    <div {...panel} className="qdesk-menu" aria-label="项目操作">{mounted&&<>
      <button type="button" aria-pressed={pinned} onClick={()=>{close();toggle()}}><Icon name="pin" size={16}/>{pinned?'取消固定':'固定项目'}</button>
      <button type="button" onClick={()=>{close();edit()}}><Icon name="pencil" size={16}/>编辑项目</button>
      <button type="button" onClick={()=>{close();risk()}}><Icon name="alert" size={16}/>登记风险</button>
      <button type="button" disabled={!ready} onClick={()=>{close();setEditing(true)}}><Icon name="picture" size={16}/>更换封面</button>
      <DeleteProjectButton label projectId={project.id} title={project.name}/>
    </>}</div>
    {editing&&<ProjectGuideCoverDialog project={project} coverId={note?.coverId} coverUrl={coverUrl} settings={note?.projectGuideCover} onClose={()=>setEditing(false)}/>}
  </>;
}

type PortfolioRow={
  results:ProjectDeliverables;
  snapshot:Snapshot;desk:ProjectDesk;facts:ProjectFacts;index:string;note?:KnowledgeNote;summary:string;pinned:boolean;
  groups:ReturnType<typeof subprojectOverview>['groups'];documents:ReturnType<typeof projectWriting>;
};
function ProjectRow({row,next,match,onOpen,onStep,add,edit,children}:{
  row:PortfolioRow;next?:ProjectStep;match?:{title:string;open:()=>void;status?:string;tone?:string};
  onOpen:Props['onOpen'];onStep:(step:ProjectStep)=>void;add:()=>void;edit:()=>void;children:React.ReactNode;
}){
  const {snapshot,desk,note,pinned,summary,groups,facts}=row;
  const {project,done,total,today,responses}=desk;
  const cover=useNoteCover(note?.coverId);
  const name=project.ownerName?.trim();
  const progress=total?Math.round(done*100/total):0;
  return <li className="qdesk-row" data-row={project.id}>
    <div className="qdesk-line">
      <button type="button" className="qdesk-name" aria-label={'打开项目：'+project.name}
        data-project-id={project.id} onClick={()=>onOpen(project.id)} aria-description={summary||undefined} title={[project.name,summary].filter(Boolean).join(' · ')}>
        <ProjectFolder id={project.id} color={project.color} cover={cover} complete={facts.finished}/>
        <span><strong>{project.name}</strong>{pinned&&<Icon name="pin" size={14}/>}</span>
      </button>
      <div className="qdesk-step">
        {match?<button type="button" onClick={match.open} aria-label={(match.status?'打开'+match.status+' · ':'打开项目文档 ')+match.title}
          title={match.title}>
          <span>{match.title}</span>{match.status&&<small data-result={match.tone??'reference'}>{match.status}</small>}<Icon name="arrow-right" size={14}/></button>
        :next?<button type="button" onClick={()=>onStep(next)} aria-label={'打开任务：'+next.card.title}
          title={[next.card.title,next.card.ownerName,next.due].filter(Boolean).join(' · ')}>
          <span>{next.card.title}</span>{(next.reminder||next.card.state==='review'||next.card.state==='blocked'||next.card.state==='done')&&
          <small>{next.reminder?.label||next.status}</small>}<Icon name="arrow-right" size={14}/>
        </button>:responses.length?<span>{responses[0].label}</span>:facts.finished?<span className="qdesk-done">任务已全部完成</span>:<AddProjectTask first onClick={add}/>}
      </div>
      <div className="qpf-condition"><ProjectHealth snapshot={snapshot} facts={facts} step={onStep} edit={edit}/></div>
      <div className="qdesk-count">
        {total?<div className="qpf-meter" role="progressbar" aria-label={project.name+'任务完成度'} aria-valuemin={0} aria-valuemax={total}
          aria-valuenow={done} aria-valuetext={'已完成 '+done+' 项，共 '+total+' 项'} title={'已完成 '+done+' / '+total+' 项任务'}>
          <span><i style={{width:progress+'%'}}/></span><b>{done}<i>/</i>{total}</b>
        </div>:<span className="qpf-no-tasks">{row.results.latest?row.results.versions.length?row.results.versions.length+' 个交付版本':'成果笔记':'尚无任务'}</span>}
      </div>
      <button className="qpf-lead" type="button" onClick={edit} title={name?'修改项目负责人：'+name:'设置项目负责人'}
        aria-label={'项目负责人：'+(name||'未设置')+' · '+project.name} data-empty={!name||undefined}>
        {name&&name!=='我'?<i>{Array.from(name)[0]}</i>:<Icon name="user" size={15}/>}<span>{name||'未指定'}</span>
      </button>
      <button className="qpf-target" type="button" onClick={edit} title={facts.target?'修改项目截止日':'设置项目截止日'}
        aria-label={'项目截止日：'+(facts.target||'未设置')+' · '+project.name} data-empty={!facts.target||undefined} data-late={facts.overdue||undefined}>
        <Icon name="calendar" size={15}/>{facts.target?<time dateTime={facts.target}>{deskDue(facts.target,today)}</time>:'未排期'}
      </button>
      <div className="qdesk-tools">{children}</div>
    </div>
    {groups.length>0&&<details className="qdesk-groups"><summary><Icon name="chevron-right" size={13}/>{groups.length} 个子项目</summary>
      {groups.map(group=><button type="button" key={group.id} onClick={()=>onOpen(project.id,group.id)}
        aria-label={'打开子项目 '+group.name+'，已完成 '+group.done+' / '+group.total+' 项任务'}>
        <Icon name="folder" size={14}/><strong>{group.name}</strong><span>{group.done} / {group.total}</span>
      </button>)}
    </details>}
  </li>;
}

function ResponseQueue({items,open,handle}:{items:{desk:ProjectDesk;alert:ProductAttention}[];open:Props['onOpen'];handle:(alert:ProductAttention)=>void}){
  const [selected,select]=useState('');
  if(!items.length)return null;
  const i=Math.max(0,items.findIndex(item=>item.alert.id===selected));
  const {desk,alert}=items[i];
  const current=desk.steps.find(s=>s.card.taskId===alert.taskId&&alert.taskId);
  const title=current?.card.title||alert.title;
  // A parent task can have more than one pending submission. Only the matching
  // alert may use a preview. All other rows stay on their own public excerpt.
  const preview=current?.card.attention?.id===alert.id?responsePreview(current.card):undefined;
  const detail=redactRuntimeText(preview||alert.detail);
  function show(index:number){
    if(items[index])select(items[index].alert.id);
  }
  return <section className="qdesk-response" data-kind={alert.kind} aria-label="等我处理">
    <div className="qdesk-feature" aria-live="polite" aria-atomic="true">
      <div key={alert.id} className="qdesk-enter">
        <div className="qdesk-queue-title">
          <h2><span/>{alert.label||'等我处理'}</h2>
          <h3 title={title}>{title}</h3>
        </div>
        <div className="qdesk-context">
          <button type="button" className="qdesk-source" onClick={()=>open(desk.project.id)} title={desk.project.name}>
            <Icon name="folder" size={14}/><span>{desk.project.name}</span>
          </button>
          {detail&&detail!==title&&<p title={detail}>{detail}</p>}
        </div>
      </div>
    </div>
    <div className="qdesk-reply">
      {items.length>1&&<div className="qdesk-pager" role="group" aria-label="切换待处理事项" onKeyDown={event=>{
        if(event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
        const index=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:items.length-1} as Record<string,number>)[event.key];
        if(index==null)return;
        event.preventDefault();
        show(index);
      }}>
        <button type="button" aria-label="上一项待处理" aria-disabled={!i} onClick={()=>show(i-1)}><Icon name="chevron-left" size={15}/></button>
        <span>{i+1} / {items.length}</span>
        <button type="button" aria-label="下一项待处理" aria-disabled={i===items.length-1} onClick={()=>show(i+1)}><Icon name="chevron-right" size={15}/></button>
      </div>}
      <button type="button" className="qdesk-resolve" onClick={()=>handle(alert)}>{alert.action||'查看并处理'}<Icon name="arrow-right" size={15}/></button>
    </div>
  </section>;
}

const managementViews=[
  {id:'directory',label:'项目总览',icon:'folder'},
  {id:'today',label:'我的今天',icon:'calendar'},
  {id:'board',label:'任务看板',icon:'kanban'},
] as const;
type IndexView=typeof managementViews[number]['id'];

function ManagementTabs({active,choose}:{active:IndexView;choose:(view:IndexView)=>void}){
  return <nav className="qpw-nav" aria-label="项目管理视图" onKeyDown={event=>{
    const current=managementViews.findIndex(tab=>tab.id===active);
    const position=({ArrowLeft:current-1,ArrowRight:current+1,Home:0,End:managementViews.length-1} as Record<string,number>)[event.key];
    if(position===undefined||event.ctrlKey||event.altKey||event.metaKey)return;
    event.preventDefault();
    const tab=managementViews[(position+managementViews.length)%managementViews.length];
    event.currentTarget.querySelector<HTMLButtonElement>('[data-tab="'+tab.id+'"]')?.focus();
    choose(tab.id);
  }}>
    {managementViews.map(({id,icon,label})=><button key={id} type="button" data-tab={id} aria-current={id===active?'page':undefined}
      tabIndex={id===active?0:-1} onClick={()=>choose(id)}><Icon name={icon} size={16}/>{label}</button>)}
  </nav>;
}

export function ProjectInboxIndex({projects,reminders,now,inboxRequest,onOpen,onCreate,onTask,onSchedule,onNote,onEdit,onAttention}:Props){
  const {library,ready,error}=useKnowledgeLibrary();
  const {preferences,update}=usePreferences();
  const pins=preferences.pinnedOutcomes;
  const {cards}=useTaskBoardData(projects,library.notes);
  const page=useRef<HTMLElement>(null);
  const [view,showView]=useState<IndexView>('directory');
  function switchView(next:IndexView){
    page.current?.scrollTo({top:0});
    showView(next);
  }
  const surface=useSurfaceChange<HTMLDivElement>(view,'page');
  const [query,search]=useState(''),[filter,choose]=useState('all');
  useEffect(()=>{
    if(inboxRequest){switchView('directory');search('');choose('response');}
  },[inboxRequest]);
  const [risk,setRisk]=useState<Snapshot>();
  const [order,sort]=useState<ProjectOrder>('recent');
  const [layout,setLayout]=useState(()=>{
    try{return localStorage.getItem('quandeck.projects.layout.v1');}catch{return null;}
  });
  const gallery=layout?layout==='folders':projects.length<7;
  function chooseLayout(value:'folders'|'list'){
    setLayout(value);
    try{localStorage.setItem('quandeck.projects.layout.v1',value);}catch{ /* Still switches in this window. */ }
  }
  const [archive,showArchive]=useState(false);
  const [adding,add]=useState<string>();
  const searching=!!query.trim();
  const rows=useMemo(()=>{
    const notes=new Map(library.notes.filter(n=>!n.archivedAt).map(n=>[n.id,n]));
    const byProject=new Map<string,typeof cards>();
    for(const card of cards)if(card.projectId){
      const group=byProject.get(card.projectId)??[];
      group.push(card);byProject.set(card.projectId,group);
    }
    return projects.map(snapshot=>{
      const {project}=snapshot;
      const desk=projectDesk(project,byProject.get(project.id)??[],reminders,now);
      const note=notes.get(analysisNoteId(project.id));
      const {description:summary}=projectIntroduction(snapshot,note);
      const groups=snapshot.projectPlanning?.subprojects?.length?subprojectOverview(snapshot).groups:[];
      const documents=projectWriting(snapshot,library.notes);
      const results=projectDeliverables(snapshot,note);
      const files=searching?getProjectSpaceCollection(library,project.id,snapshot)
        .flatMap(item=>(item.files??[]).map(file=>({title:file.name,id:item.id}))):[];
      const index=[project.name,project.ownerName,summary,...results.all.flatMap(row=>[row.title,...row.fileNames??[]]),
        ...files.map(f=>f.title),...groups.map(g=>g.name),
        ...documents.map(d=>d.title),...(byProject.get(project.id)??[]).map(card=>card.title)].join('\n').toLocaleLowerCase();
      return {snapshot,desk,note,results,files,facts:projectFacts(snapshot,desk,!!results.latest),pinned:!!pins?.includes(project.id),summary,groups,index,documents};
    }).sort(byProjectOrder(order));
  },[projects,reminders,now,library,pins,cards,order,searching]);
  const attention=rows.flatMap(({desk})=>desk.responses.map(alert=>({desk,alert}))).sort((a,b)=>compareProductAttention(a.alert,b.alert));
  const late=rows.filter(row=>row.desk.late>0||row.facts.overdue);
  const risks=rows.filter(row=>row.facts.risk);
  const waiting=rows.filter(row=>row.desk.responses.length);
  const filters=[['all','全部项目',rows.length],['response','等我处理',waiting.length],['late','有逾期',late.length],['risk','有风险',risks.length]] as const;
  const selected=filter==='late'?late:filter==='response'?waiting:filter==='risk'?risks:rows;
  const term=query.trim().toLocaleLowerCase();
  const shown=term?selected.filter(row=>row.index.includes(term)):selected;
  const list=useProjectReorder(shown.map(row=>row.desk.project.id),view!=='directory'?view:gallery?'folders':'list');
  function handle(alert:ProductAttention){
    if(alert.taskId&&alert.kind==='partial')onTask(alert.projectId,alert.taskId,alert.itemId,undefined,alert.id);
    else onAttention(alert.id);
  }
  function openStep({card,reminder}:ProjectStep){
    if(card.projectId&&card.taskId)return onTask(card.projectId,card.taskId,reminder?.itemId,undefined,reminder?.id);
    if(reminder)return handle(reminder);
    if(card.noteId)return onNote(card.noteId,card.todoId);
    if(card.schedule?.[0])return onSchedule(card.schedule[0].key,card.schedule[0].at);
    if(card.projectId)onOpen(card.projectId);
  }
  const create=<button type="button" className="qr-primary-action qr-inbox-create" onClick={onCreate}>
    <Icon name="plus" size={16}/>新建项目</button>;
  return <main ref={page} className="qdesk" aria-label="项目管理" data-index-view={view}>
    <div className="qdesk-canvas">
      <header className="qdesk-heading"><h1>项目管理</h1><div>
        <button type="button" className="qdesk-archive" aria-label="已归档项目" title="已归档项目" onClick={()=>showArchive(true)}>
          <Icon name="box" size={18}/></button>{!!rows.length&&create}
      </div></header>
      {!!rows.length&&<ManagementTabs active={view} choose={switchView}/>}
      <div ref={surface}>
      {!rows.length?<section className="qdesk-empty">
        <ProjectEmptyArt/><h2>创建你的第一个项目</h2>
        <p>先取个名字，任务和资料随时可以补充。</p>{create}
      </section>:view!=='directory'?<ProjectWorkPanel
        key={view} scopes={rows} mode={view} cross cards={cards} notes={library.notes}
        note={onNote} create={id=>add(id??'')} step={openStep} project={onOpen}/>:<>
        {!term&&(filter==='all'||filter==='response')&&<ResponseQueue items={attention} open={onOpen} handle={handle}/>}
        <div className="qdesk-toolbar">
          <div role="group" aria-label="项目筛选" data-segment-control className="qdesk-choices">
            {filters.map(([id,label,count])=><button type="button" key={id} aria-pressed={id===filter} onClick={()=>choose(id)}>
              {label}{!!count&&<small>{count}</small>}</button>)}
          </div>
          <div className="qpf-tools">
            <label className="qdesk-search"><Icon name="search" size={16}/><input type="search" aria-label="搜索项目、任务与成果" placeholder="搜索项目、任务与成果" value={query} onChange={e=>search(e.target.value)}/></label>
            <label className="qpf-sort"><Icon name="sliders" size={15}/>
              <select aria-label="项目排序" value={order} onChange={e=>sort(e.target.value as ProjectOrder)}>
                <option value="recent">最近创建</option><option value="target">截止日期</option>
                <option value="risk">风险优先</option><option value="name">项目名称</option>
              </select>
            </label>
            <div className="qpf-layout" role="group" aria-label="项目显示方式">
              <button type="button" title="列表视图" aria-label="列表视图" aria-pressed={!gallery} onClick={()=>chooseLayout('list')}><Icon name="list-bullets" size={17}/></button>
              <button type="button" title="文件夹视图" aria-label="文件夹视图" aria-pressed={gallery} onClick={()=>chooseLayout('folders')}><Icon name="grid" size={16}/></button>
            </div>
          </div>
        </div>
        {!ready&&!error&&<LoadingState size="inline">正在读取关联笔记</LoadingState>}
        {error&&<p className="qdesk-warning" role="alert">笔记暂时无法读取，项目任务仍可查看。</p>}
        <div className="qpf-portfolio" data-layout={gallery?'folders':'list'}>
          {!gallery&&shown.length>0&&<div className="qpf-head" aria-hidden="true">
            <span>项目 / 下一步</span><span>状态</span><span>任务进度</span><span>负责人</span><span>项目截止日</span>
          </div>}
          <ul className="qdesk-list" ref={list} aria-label="项目列表">
            {shown.map(row=>{
              const {desk,pinned,note,documents,snapshot}=row;
              const {project}=desk;
              const next=deskStep(desk,filter,term)??deskStep(desk,'all',term);
              const doc=term&&!project.name.toLocaleLowerCase().includes(term)&&documents.find(d=>d.title.toLocaleLowerCase().includes(term));
              const result=term?row.results.all.find(entry=>resultMatches(entry,term)):
                filter==='all'?row.results.pending[0]??row.results.latest:undefined;
              const file=term&&row.files.find(f=>f.title.toLocaleLowerCase().includes(term));
              const match=result?{
                title:term&&result.fileNames?.find(name=>name.toLocaleLowerCase().includes(term))||result.title,
                tone:result.reviewable?'pending':['已发布','已验收'].includes(result.status)?'accepted':'reference',
                status:[result.version,result.status].filter(Boolean).join(' · '),
                open:()=>{
                  if(result.kind==='delivery')onTask(project.id,result.taskId,result.itemId,result.resultId);
                  else if(result.kind==='reply')onTask(project.id,result.taskId,result.itemId);
                  else if(result.kind==='draft')onOpen(project.id);
                  else onOpen(project.id,undefined,{view:'guide',presentation:result.kind==='presentation',itemId:result.kind==='publication'?result.versionId:undefined});
                },
              }:file?{title:file.title,status:'项目资料',open:()=>onOpen(project.id,undefined,{view:'collection',itemId:file.id})}
                :doc?{title:doc.title,open:()=>onNote(doc.id)}:undefined;
              const edit=()=>onEdit(project.id);
              return <ProjectRow key={project.id} {...{row,next,match,onOpen,edit}} onStep={openStep} add={()=>add(project.id)}>
                <ProjectActions project={project} note={note} ready={ready} pinned={pinned} edit={edit} risk={()=>setRisk(snapshot)}
                  toggle={()=>update({pinnedOutcomes:pinned?pins?.filter(id=>id!==project.id):[project.id,...(pins??[])]})}/>
              </ProjectRow>;
            })}
          </ul>
        </div>
        {(ready||error)&&!shown.length&&<div className="qdesk-no-result" role="status">
          <p>{term?'没有找到匹配的项目':filter==='late'?'没有逾期项目或任务':filter==='risk'?'没有需要跟进的风险':'暂时没有需要你处理的事项'}</p>
          <button type="button" onClick={()=>{search('');choose('all')}}>查看全部项目</button>
        </div>}
      </>}
      </div>
    </div>
    {risk&&<ProjectRiskDialog snapshot={risk} close={()=>setRisk(undefined)}/>}
    {archive&&<ArchivedProjectsDialog onClose={()=>showArchive(false)}/>}
    {adding!==undefined&&<HomeTaskDialog projects={projects} initialProject={adding||undefined} projectLocked={!!adding}
      onOpenTask={onTask} onCreated={(task,id)=>onTask(id,task)} onClose={()=>add(undefined)}/>}
  </main>;
}
