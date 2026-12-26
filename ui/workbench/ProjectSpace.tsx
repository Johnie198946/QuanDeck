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
import {projectDesk,type ProjectStep} from '../../src/data/projections/projectDesk';
import {currentOutcomeText} from './projectGuideEdits';
import {ProjectSpaceSummary} from './ProjectSpaceSummary';
import {readTripPlan} from './tripPlanStore';
import {tripWithCollection} from './tripCollectionGuide';
import {TripPlanner} from './TripPlanner';
import type {TripView} from './TripHeader';
import {projectTripSummary,workspaceNoteTemplate} from './projectSpaceGuideData';
import {ProjectSpaceGuide} from './ProjectSpaceGuide';
import {ProjectSpaceCollection,type OpenCollectionNote} from './ProjectSpaceCollection';
import {collectionTripSource,isTripMaterial,getProjectSpaceCollection} from './projectSpaceCollectionData';
import {ProjectSpaceMilestones} from './ProjectSpaceMilestones';
import {useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import {HomeProjectGantt} from '../../src/components/homepage/HomeProjectGantt';
import {ProjectWorkPanel} from './ProjectWorkPanel';
import {ProjectSpaceAttention} from './ProjectSpaceAttention';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {ProgressButton} from './ProjectProgress';
import './project-space.css';

const views=[
  {id:'summary',label:'概览',icon:'folder'},
  {id:'overview',label:'任务',icon:'check-square'},
  {id:'board',label:'看板',icon:'kanban'},
  {id:'timeline',label:'时间线',icon:'gantt'},
  {id:'documents',label:'资料与成果',icon:'document'},
] as const satisfies ReadonlyArray<{id:string;label:string;icon:IconName}>;

// 'overview' remains the plan destination for saved links and the planning tool.
type View=typeof views[number]['id']|'guide'|'collection';
const parentTab=(view:View)=>view==='guide'||view==='collection'?'documents':view;
type ProjectLocation={view:View;itemId?:string;tripDestination?:string;tripView?:TripView;preview?:CollectionPreviewMode};
type Props={
  snapshot:Snapshot;
  now:number;
  onEdit:()=>void;
  initialSubproject?:string;
  requested?:{view:View};
  reminders:ProductAttention[];
  onHandleReminder:(id:string)=>void;
  onBack:()=>void;
  onOpenNote:OpenCollectionNote;
  onOpenWorkflow:(taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void;
  onOpenSchedule:(key:string,at:number)=>void;
  renderDiscussion?:(back:()=>void)=>ReactNode;
};

export function ProjectSpace({snapshot,now,onEdit,requested,initialSubproject,reminders,onHandleReminder,onBack,onOpenNote,onOpenWorkflow,onOpenSchedule,renderDiscussion}:Props) {
  const {project}=snapshot;
  const [location,setLocation]=useState<ProjectLocation>(requested??{view:initialSubproject!==undefined?'overview':'summary'});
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
  const [guideVisited,visitGuide]=useState(false);
  const container=useRef<HTMLElement>(null),focusButton=useRef<HTMLButtonElement>(null);
  const discussionButton=useRef<HTMLButtonElement>(null);
  const {library,ready,error}=useKnowledgeLibrary();
  const documents=useMemo(()=>projectWriting(snapshot,library.notes),[snapshot,library.notes]);
  const view=location.view;
  useEffect(()=>{if(view==='guide')visitGuide(true);},[view]);
  const analysis=library.notes.find(note=>note.id===analysisNoteId(project.id)&&!note.archivedAt);
  const chosenCover=useNoteCover(analysis?.coverId);
  const cover=useNoteCover(analysis?.coverId??projectCoverId(project.id));
  const projects=useMemo(()=>[snapshot],[snapshot]);
  const boardData=useTaskBoardData(projects,library.notes,undefined,project.id);
  const desk=useMemo(()=>projectDesk(project,boardData.cards,reminders,now),[project,boardData.cards,reminders,now]);
  const {total,done}=desk;
  const scope=useMemo(()=>[{snapshot,desk}],[snapshot,desk]);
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
    if(next==='guide'||next==='collection'||view==='guide'||view==='collection')remember();
    else history.current=[];
    setFocus(false);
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
    setLocation(previous.location);
    setBackRevision(value=>value+1);
    requestAnimationFrame(()=>{
      container.current?.scrollTo({top:previous.top});
      const trigger=previous.trigger;
      if(trigger instanceof HTMLElement&&trigger.isConnected&&trigger.getClientRects().length)trigger.focus({preventScroll:true});
      else container.current?.querySelector<HTMLButtonElement>('[data-view="'+parentTab(previous.location.view)+'"]')?.focus({preventScroll:true});
    });
  }
  function openTask(taskId:string,itemId?:string){onOpenWorkflow(taskId,itemId);}
  function openStep({card,reminder}:ProjectStep){
    if(card.taskId)return onOpenWorkflow(card.taskId,reminder?.itemId,undefined,reminder?.id);
    if(reminder)return onHandleReminder(reminder.id);
    if(card.noteId)return onOpenNote(card.noteId,card.todoId);
    if(card.schedule?.[0])return onOpenSchedule(card.schedule[0].key,card.schedule[0].at);
    choose('overview');
  }
  const attention=<ProjectSpaceAttention snapshot={snapshot} reminders={desk.responses} onOpenTask={openTask}
    onHandle={id=>{
      const alert=desk.responses.find(r=>r.id===id);
      if(alert?.taskId&&alert.kind==='partial')onOpenWorkflow(alert.taskId,alert.itemId,undefined,id);
      else onHandleReminder(id);
    }}/>;
  const writing=<><ProjectScheduleButton project={snapshot}/>
    <ProgressButton onOpenNote={onOpenNote} projects={[snapshot]} notes={library.notes} origin={{kind:'project'}}/></>;
  const panel=(mode:'tasks'|'timeline'|'board')=><section className="qpw-section" aria-label="任务进展">
    <ProjectWorkPanel key={mode} mode={mode} scopes={scope} cards={boardData.cards} notes={library.notes} note={onOpenNote}
      create={()=>setCreating(true)} step={openStep} project={()=>choose('summary')}
      schedule={<HomeProjectGantt {...boardData} onCreateTask={()=>setCreating(true)} onOpenNote={onOpenNote} onOpenMonitor={onHandleReminder}
        onOpenSchedule={onOpenSchedule} onOpenProject={()=>choose('summary')}
        onOpenBoardTask={(_projectId,taskId,childId,resultId)=>onOpenWorkflow(taskId,childId,resultId)}/>}/>
  </section>;
  const title=<header className="qspace-short"><h1>{project.name}</h1>
    {!!total&&<span>已完成 {done} / {total} 项任务</span>}
    {!!project.deadline&&<span>{project.deadline.slice(0,10)} 截止</span>}
  </header>;
  return <>
    <Activity mode={discussion?'hidden':'visible'}>
    <main className="qspace" data-project-view={view} data-project-focus={focus||undefined} ref={container} aria-label="项目空间">
      <header className="qspace-top qd-detail-titlebar qd-centered-header">
        <div className="qspace-top-start qd-header-start">
          <button type="button" className="qspace-parent" onClick={back} aria-label="返回上一页" title="返回上一页"><Icon name="chevron-left" size={17}/></button>
          <span className="qspace-top-project">{view!=='summary'&&chosenCover&&<img src={chosenCover} alt=""/>}<strong>{view==='summary'?'项目管理':project.name}</strong></span>
        </div>
        <nav className="qspace-nav qd-header-center qd-header-controls qd-header-controls--compact" aria-label="项目空间页面" onKeyDown={event=>{
          const start=views.findIndex(tab=>tab.id===parentTab(view));
          const index=({ArrowLeft:start-1,ArrowRight:start+1,Home:0,End:views.length-1} as Record<string,number>)[event.key];
          if(index===undefined||event.altKey||event.metaKey||event.ctrlKey)return;
          event.preventDefault();
          const target=views[(index+views.length)%views.length].id;
          event.currentTarget.querySelector<HTMLButtonElement>('[data-view="'+target+'"]')?.focus();
          choose(target);
        }}>
          {views.map(tab=><button key={tab.id} data-view={tab.id} type="button" tabIndex={parentTab(view)===tab.id?0:-1} aria-current={parentTab(view)===tab.id?'page':undefined} onClick={()=>choose(tab.id)}>
            <Icon name={tab.icon} size={15}/>{tab.label}
          </button>)}
        </nav>
        {view==='guide'&&trip?<div className="qd-header-end" ref={setMapButtonHost}/>:
          <div className="qd-header-end qspace-tools">
            {view==='guide'&&<button type="button" className="qspace-focus" ref={focusButton} aria-label={focus?'退出专注':'专注阅读'}
              title={focus?'退出专注 (Esc)':'专注阅读'} aria-pressed={focus} onClick={()=>focus?leaveFocus():setFocus(true)}>
              <Icon name={focus?'contract':'expand'} size={16}/><span>{focus?'退出专注':'专注'}</span>
            </button>}
            {view==='overview'?<ProjectMemoryButton snapshot={snapshot}/>:renderDiscussion&&
              <button type="button" ref={discussionButton} className="qspace-focus" onClick={()=>talk(true)} aria-label="项目对话">
                <Icon name="message" size={15}/><span>对话</span></button>}
          </div>}
      </header>
      <div ref={contents} className="qspace-inner">
        {view==='summary'&&<ProjectSpaceSummary desk={desk} cover={chosenCover} snapshot={snapshot} report={currentOutcomeText(analysis)} documents={documents} attention={attention}
          tools={<>{writing}<ProjectMemoryButton snapshot={snapshot}/></>} edit={onEdit} open={openStep} tasks={()=>choose('overview')} board={()=>choose('board')} timeline={()=>choose('timeline')} create={()=>setCreating(true)}
          trip={trip} materialCount={items.length} read={onOpenNote} guide={()=>choose('guide')} resources={()=>choose('documents')} materials={()=>choose('collection')}/>}
        {(view==='timeline'||view==='board')&&<div>
          <div className="qspace-plan-title"><h1>{view==='timeline'?'时间线':'看板'}</h1><div className="qspace-tools">{writing}</div></div>
          {panel(view)}
        </div>}
        {view==='overview'&&<div>
          <div className="qspace-plan-title"><h1>任务</h1><div className="qspace-tools">{writing}</div></div>
          <ProjectSubprojects notes={library.notes} key={initialSubproject} snapshot={snapshot} initial={initialSubproject} openTask={openTask} openNote={onOpenNote}>
          {all=><div className="qspace-columns">
            {attention}
            {all&&panel('tasks')}
            {all&&<ProjectSpaceMilestones cover={cover} snapshot={snapshot} branches={branches} onOpen={key=>{
              const branch=branches.find(row=>row.key===key);
              if(branch)openTask(branch.taskId,branch.itemId);
            }}/>}
          </div>}
          </ProjectSubprojects>
        </div>}
        {view==='documents'&&<div className="qdesk-resources">
          <div className="qspace-plan-title"><h1>资料与成果</h1><div className="qspace-tools">{writing}</div></div>
          {error?<p role="alert">{error}</p>:!ready?<p role="status">正在打开资料…</p>:<>
            <div className="qdesk-destinations">
              <button type="button" onClick={()=>choose('guide')}>
                <Icon name={trip?'map':'list-bullets'} size={19}/>{trip?'行程攻略':'成果笔记'}<Icon name="chevron-right" size={15}/>
              </button>
              <button type="button" aria-label="资料收藏" onClick={()=>choose('collection')}>
                <Icon name="bookmark" size={19}/>资料收藏<small>{items.length}</small><Icon name="chevron-right" size={15}/>
              </button>
            </div>
            {!!documents.length&&<ProjectLibrary documents={documents} notes={library.notes} open={onOpenNote}/>}
            {!!items.length&&<section className="qspace-recent-section">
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
          </>}
        </div>}
        {view==='collection'&&<ProjectSpaceCollection snapshot={snapshot} initialItemId={itemId} initialMode={location.preview} title="资料收藏" onOpenNote={onOpenNote} onOpenTask={openTask}
          onOpenTrip={destination=>choose('guide',undefined,destination)}/>}
        {error&&view==='guide'&&<p role="alert">{error}</p>}
        {!ready&&view==='guide'&&!error&&<p role="status">正在打开成果笔记…</p>}
        {ready&&trip&&view==='guide'&&<section className="qspace-trip" aria-label="行程攻略">
          <TripPlanner key={backRevision} navigation={{view:location.tripView,onChange:chooseTripView}} snapshot={snapshot} entry={null} initialDestination={tripDestination}
            placement="project" heading={title} mapButtonHost={mapButtonHost} onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>
        </section>}
        {ready&&!trip&&(view==='guide'||guideVisited)&&<Activity mode={view==='guide'?'visible':'hidden'}>
          <ProjectSpaceGuide onOpenNote={onOpenNote} canOrganize template={template} snapshot={snapshot} onOpenWorkflow={openTask}
            onPlan={()=>choose('overview')} onShowPanel={()=>setFocus(false)} onOpenMaterial={id=>choose('collection',id)}/>
        </Activity>}
        {creating&&<HomeTaskDialog projects={projects} initialProject={project.id} projectLocked onCreated={id=>openTask(id)} onClose={()=>setCreating(false)}/>}
      </div>
    </main>
    </Activity>
    {discussion&&renderDiscussion?.(()=>{talk(false);requestAnimationFrame(()=>discussionButton.current?.focus({preventScroll:true}));})}
  </>;
}
