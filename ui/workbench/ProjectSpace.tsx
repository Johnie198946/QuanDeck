import { LoadingState } from '../../src/components/ui/LoadingState';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {Activity,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryDialog';
import {previewTitle} from './previewText';
import {FormatGlyph,formatsFor,materialFormat} from './collectionPresentation';
import {cachedMaterialInsight} from '../../src/data/materialInsight';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {CollectionPreviewHeader,type CollectionPreviewMode} from './CollectionPreviewHeader';
import {ProjectLibrary} from './ProjectLibrary';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {ProjectSubprojects} from './ProjectSubprojects';
import {collectMissingTripPhoto} from '../../src/data/maps/tripCoverPhotos';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import type {ProductAttention} from '../../src/data/productAttention';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import type {Snapshot} from '../../src/data/types';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import {LinkedTaskDialog} from '../../src/components/projects/LinkedTaskDialog';
import {readTripPlan} from './tripPlanStore';
import {tripWithCollection} from './tripCollectionGuide';
import {TripPlanner} from './TripPlanner';
import type {TripView} from './TripHeader';
import {projectTripSummary,workspaceNoteTemplate} from './projectSpaceGuideData';
import {ProjectSpaceGuide} from './ProjectSpaceGuide';
import {ProjectSpaceCollection,type OpenCollectionNote} from './ProjectSpaceCollection';
import {collectionTripSource,isTripMaterial,getProjectSpaceCollection} from './projectSpaceCollectionData';
import {ProjectSpaceMilestones} from './ProjectSpaceMilestones';
import {HomeProjects,useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import {ProjectSpaceAttention} from './ProjectSpaceAttention';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {ProgressButton} from './ProjectProgress';
import './project-space.css';

const views=[
  {id:'documents',label:'项目文档',icon:'document'},
  {id:'guide',label:'成果笔记',icon:'list-bullets'},
  {id:'overview',label:'任务计划',icon:'check-square'},
  {id:'collection',label:'资料收藏',icon:'bookmark'},
] as const satisfies ReadonlyArray<{id:string;label:string;icon:IconName}>;

type View=typeof views[number]['id'];
type ProjectLocation={view:View;itemId?:string;tripDestination?:string;tripView?:TripView;preview?:CollectionPreviewMode};
type Props={
  snapshot:Snapshot;
  initialSubproject?:string;
  requested?:{view:View};
  reminders:ProductAttention[];
  onHandleReminder:(id:string)=>void;
  onBack:()=>void;
  onOpenNote:OpenCollectionNote;
  onOpenWorkflow:(taskId:string,itemId?:string,resultId?:string)=>void;
  onOpenSchedule:(key:string,at:number)=>void;
  renderDiscussion?:(back:()=>void)=>ReactNode;
};

export function ProjectSpace({snapshot,requested,initialSubproject,reminders,onHandleReminder,onBack,onOpenNote,onOpenWorkflow,onOpenSchedule,renderDiscussion}:Props) {
  const {project}=snapshot;
  const [location,setLocation]=useState<ProjectLocation>(requested??{view:initialSubproject!==undefined?'overview':'documents'});
  const {itemId,tripDestination}=location;
  const contents=useSurfaceChange<HTMLDivElement>(location.view,'page');
  useEffect(()=>{
    if(requested){setLocation(requested);setFocus(false);}
    else if(initialSubproject!==undefined){setLocation({view:'overview'});setFocus(false);}
  },[initialSubproject,requested]);
  const history=useRef<{location:ProjectLocation;top:number;trigger:Element|null}[]>([]);
  const [backRevision,setBackRevision]=useState(0);
  const [mapButtonHost,setMapButtonHost]=useState<HTMLDivElement|null>(null);
  const [creating,setCreating]=useState(false),[focus,setFocus]=useState(false);
  const [discussion,talk]=useState(false);
  const [target,selectTask]=useState<{taskId:string;itemId?:string}>();
  const container=useRef<HTMLElement>(null),focusButton=useRef<HTMLButtonElement>(null);
  const discussionButton=useRef<HTMLButtonElement>(null);
  const {library,ready,error}=useKnowledgeLibrary();
  const documents=useMemo(()=>projectWriting(snapshot,library.notes),[snapshot,library.notes]);
  const hasDocuments=documents.length>0;
  const view=location.view==='documents'&&(ready||!!error)&&!hasDocuments?'guide':location.view;
  const analysis=library.notes.find(note=>note.id===analysisNoteId(project.id)&&!note.archivedAt);
  const cover=useNoteCover(analysis?.coverId??projectCoverId(project.id));
  const projects=useMemo(()=>[snapshot],[snapshot]);
  const boardData=useTaskBoardData(projects,library.notes,undefined,project.id);
  const tasks=boardData.cards;
  const done=tasks.filter(card=>card.state==='done').length;
  const items=useMemo(()=>getProjectSpaceCollection(library,project.id,snapshot),[library,project.id,snapshot]);
  const template=useMemo(()=>workspaceNoteTemplate(snapshot,items,!!projectTripSummary(analysis)||analysis?.projectOutcome?.template==='travel'),[snapshot,items,analysis]);
  const trip=template==='travel';
  const branches=useMemo(()=>buildProjectBranches(snapshot),[snapshot]);
  useEffect(()=>{
    if(!trip)return;
    const plan=tripWithCollection(readTripPlan(library,project.id,project.name),items.filter(isTripMaterial).map(collectionTripSource));
    for(const item of [...plan.ideas,...plan.days.flatMap(day=>day.items)])collectMissingTripPhoto(item);
  },[trip,library,project,items]);
  function leaveFocus(){
    setFocus(false);
    requestAnimationFrame(()=>focusButton.current?.focus({preventScroll:true}));
  }
  useEffect(()=>{
    if(!focus||discussion)return;
    const key=(e:KeyboardEvent)=>{
      if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open],:popover-open'))return;
      e.preventDefault();leaveFocus();
    };
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[focus,discussion]);
  function remember(){
    history.current.push({location,top:container.current?.scrollTop??0,trigger:document.activeElement});
  }
  function choose(next:View,itemId?:string,tripDestination?:string,preview?:CollectionPreviewMode){
    if(next===view&&!itemId&&!tripDestination)return;
    remember();setFocus(false);selectTask(undefined);
    setLocation({view:next,itemId,tripDestination,preview});
    container.current?.scrollTo({top:0});
  }
  function chooseTripView(next:TripView,current:TripView){
    if(next===current)return;
    remember();
    history.current.at(-1)!.location={...location,tripView:current};
    setLocation({...location,tripView:next});
  }
  function back(){
    if(focus){leaveFocus();return;}
    const previous=history.current.pop();
    if(!previous){onBack();return;}
    selectTask(undefined);
    setLocation(previous.location);
    setBackRevision(value=>value+1);
    requestAnimationFrame(()=>{
      container.current?.scrollTo({top:previous.top});
      const trigger=previous.trigger;
      if(trigger instanceof HTMLElement&&trigger.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
      else container.current?.querySelector<HTMLButtonElement>('[data-view="'+previous.location.view+'"]')?.focus({preventScroll:true});
    });
  }
  function openTask(taskId:string,itemId?:string){selectTask({taskId,itemId});}
  const writing=<><ProjectScheduleButton project={snapshot}/>
    <ProgressButton onOpenNote={onOpenNote} projects={[snapshot]} notes={library.notes} origin={{kind:'project'}}/></>;
  const title=<header className="qspace-short"><h1>{project.name}</h1>
    {!!tasks.length&&<span>已完成 {done} / {tasks.length} 项任务</span>}
    {!!project.deadline&&<span>{project.deadline.slice(0,10)} 截止</span>}
  </header>;
  return <>
    <Activity mode={discussion?'hidden':'visible'}>
    <main className="qspace" data-project-view={view} data-project-focus={focus||undefined} ref={container} aria-label="项目空间">
      <header className="qspace-top qd-detail-titlebar qd-centered-header">
        <div className="qspace-top-start qd-header-start">
          <button type="button" className="qspace-parent" onClick={back} aria-label="返回上一页" title="返回上一页"><Icon name="chevron-left" size={17}/></button>
          <span className="qspace-top-project">{cover&&<img src={cover} alt=""/>}<strong>{project.name}</strong></span>
        </div>
        <nav className="qspace-nav qd-header-center qd-header-controls qd-header-controls--compact" aria-label="项目空间页面">
          {views.filter(tab=>tab.id!=='documents'||hasDocuments).map(tab=><button key={tab.id} data-view={tab.id} type="button" aria-current={view===tab.id?'page':undefined} onClick={()=>choose(tab.id)}>
            <Icon name={tab.icon} size={15}/>{hasDocuments&&tab.id==='guide'?'任务成果':tab.label}
            {tab.id==='overview'&&reminders.length>0&&<span className="qspace-count" aria-label={reminders.length+' 项待处理'}>{reminders.length}</span>}
            {tab.id==='collection'&&ready&&<small>{items.length}</small>}
          </button>)}
        </nav>
        {view==='guide'&&trip?<div className="qd-header-end" ref={setMapButtonHost}/>:
          <div className="qd-header-end qspace-tools">
            {view==='guide'&&<button type="button" className="qspace-focus" ref={focusButton} aria-label={focus?'退出专注':'专注阅读'}
              title={focus?'退出专注 (Esc)':'专注阅读'} aria-pressed={focus} onClick={()=>focus?leaveFocus():setFocus(true)}>
              <Icon name={focus?'contract':'expand'} size={16}/><span>{focus?'退出专注':'专注'}</span>
            </button>}
            {view==='overview'?<ProjectMemoryButton snapshot={snapshot}/>:renderDiscussion&&
              <button type="button" ref={discussionButton} className="qr-primary-action" onClick={()=>talk(true)} aria-label="项目对话">
                <Icon name="message" size={15}/><span>对话</span></button>}
          </div>}
      </header>
      <div ref={contents} className="qspace-inner">
        {view==='documents'&&(ready?<ProjectLibrary actions={writing} name={project.name} documents={documents} notes={library.notes}
          open={onOpenNote} tasks={()=>choose('overview')} progress={tasks.length?'任务进度 '+done+' / '+tasks.length:'安排任务'}/>:<LoadingState size="page">正在打开项目</LoadingState>)}
        {view==='overview'&&<>
          <div className="qspace-plan-title">{title}<div className="qspace-tools">{writing}</div></div>
          <ProjectSubprojects notes={library.notes} key={initialSubproject} snapshot={snapshot} initial={initialSubproject} openTask={openTask} openNote={onOpenNote}>
          {all=><div className="qspace-columns">
            <ProjectSpaceAttention snapshot={snapshot} reminders={reminders} onHandle={onHandleReminder} onOpenTask={openTask}/>
            {all&&<section className="qh-panel-projects" aria-label="任务进展">
              <HomeProjects {...boardData} heading={<h2><Icon name="check-square" size={20}/>任务进展</h2>}
                onCreateTask={()=>setCreating(true)} onOpenNote={onOpenNote} onOpenMonitor={onHandleReminder}
                onOpenSchedule={onOpenSchedule} onOpenProject={()=>choose('guide')}
                onOpenBoardTask={(_projectId,taskId,childId,resultId)=>resultId?onOpenWorkflow(taskId,childId,resultId):openTask(taskId,childId)}/>
            </section>}
            {all&&<ProjectSpaceMilestones cover={cover} snapshot={snapshot} branches={branches} onOpen={key=>{
              const branch=branches.find(row=>row.key===key);
              if(branch)openTask(branch.taskId,branch.itemId);
            }}/>}
            {all&&!!items.length&&<section className="qspace-recent-section">
              <CollectionPreviewHeader section title="最近收藏" onPreview={mode=>choose('collection',undefined,undefined,mode)}>
                <button className="qsc-header-action" type="button" onClick={()=>choose('collection',undefined,undefined,'cards')}>查看全部</button>
              </CollectionPreviewHeader>
              <ul className="qspace-recent">{
                items.slice(0,3).map(item=>{
                  const insight=cachedMaterialInsight(library,project.id,item);
                  const excerpt=insight?.points[0]?.text || resultExcerpt(item.text,150) || [materialFormat(item),item.noteTitle].filter(Boolean).join(' · ');
                  return <li key={item.id}>
                    <button type="button" onClick={()=>choose('collection',item.id,undefined,'notes')} aria-label={item.title}>
                      <span className="qspace-recent-icon"><FormatGlyph format={formatsFor(item)[0]}/></span>
                      <span className="qspace-recent-copy"><strong title={item.title}>{item.flight?item.title:previewTitle(item.title)}</strong>{excerpt && <small>{excerpt}</small>}</span>
                      <Icon name="chevron-right" size={14}/>
                    </button>
                  </li>;
                })
              }</ul>
            </section>}
          </div>}
          </ProjectSubprojects>
        </>}
        {view==='collection'&&<ProjectSpaceCollection snapshot={snapshot} initialItemId={itemId} initialMode={location.preview} title="资料收藏" onOpenNote={onOpenNote} onOpenTask={openTask}
          onOpenTrip={destination=>choose('guide',undefined,destination)}/>}
        {error&&view==='guide'&&<p role="alert">{error}</p>}
        {!ready&&view==='guide'&&!error&&<LoadingState size="page">正在打开成果笔记</LoadingState>}
        {ready&&trip&&view==='guide'&&<section className="qspace-trip" aria-label="行程攻略">
          <TripPlanner key={backRevision} navigation={{view:location.tripView,onChange:chooseTripView}} snapshot={snapshot} entry={null} initialDestination={tripDestination}
            placement="project" heading={title} mapButtonHost={mapButtonHost} onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>
        </section>}
        {ready&&!trip&&<Activity mode={view==='guide'?'visible':'hidden'}>
          <ProjectSpaceGuide onOpenNote={onOpenNote} canOrganize hasDocuments={hasDocuments} template={template} snapshot={snapshot} onOpenWorkflow={openTask}
            onPlan={()=>choose('overview')} onShowPanel={()=>setFocus(false)} onOpenMaterial={id=>choose('collection',id)}/>
        </Activity>}
        {creating&&<HomeTaskDialog projects={projects} initialProject={project.id} projectLocked onCreated={taskId=>openTask(taskId)} onClose={()=>setCreating(false)}/>}
        {target&&snapshot.tasks[target.taskId]&&<LinkedTaskDialog key={JSON.stringify(target)} cover={cover} projects={projects}
          target={{projectId:project.id,...target}} onAttention={onHandleReminder} onOpenNote={onOpenNote} initialTab={0}
          onClose={()=>selectTask(undefined)}/>}
      </div>
    </main>
    </Activity>
    {discussion&&renderDiscussion?.(()=>{talk(false);requestAnimationFrame(()=>discussionButton.current?.focus({preventScroll:true}));})}
  </>;
}
