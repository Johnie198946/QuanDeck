import {useWorkdeck} from '../../src/state/WorkdeckContext';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import {Activity,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryButton';
import {ProjectResources,resourceView} from './ProjectResources';
import {projectResources} from '../../src/data/projections/projectResources';
import {projectWriting} from '../../src/data/projections/projectWriting';
import {ProjectSubprojects} from './ProjectSubprojects';
import {NewSubproject,ScopeActions,ScopeSelect} from './ProjectScope';
import {AgendaPreview,ProjectAgenda} from './ProjectAgenda';
import {subprojectOverview} from '../../src/data/projections/subprojects';
import {projectAgenda} from '../../src/data/projections/projectAgenda';
import {collectMissingTripPhoto} from '../../src/data/maps/tripCoverPhotos';
import type { LibraryProps } from './DeferredProjects';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import type {ProductAttention} from '../../src/data/productAttention';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {useConversationEntry} from '../../src/components/chat/ConversationAccess';
import type {Snapshot} from '../../src/data/types';
import {projectCoverId,useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import {projectDesk,type ProjectStep} from '../../src/data/projections/projectDesk';
import {projectDeliverables,type ProjectResult} from '../../src/data/projections/projectDeliverables';
import {projectIntroduction} from './projectDirectorySummary';
import {ProjectSpaceSummary} from './ProjectSpaceSummary';
import {readTripPlan} from './tripPlanStore';
import {tripWithCollection} from './tripCollectionGuide';
import {TripPlanner} from './TripPlanner';
import type {TripView} from './TripHeader';
import {projectTripSummary,workspaceNoteTemplate} from './projectSpaceGuideData';
import {ProjectSpaceGuide} from './ProjectSpaceGuide';
import {ProjectSpaceCollection,type CollectionNavigation,type OpenCollectionNote} from './ProjectSpaceCollection';
import {collectionTripSource,isTripMaterial,getProjectSpaceCollection,projectCollectionIndex} from './projectSpaceCollectionData';
import {ProjectSpaceMilestones} from './ProjectSpaceMilestones';
import {useTaskBoardData} from '../../src/components/homepage/HomeProjects';
import {HomeProjectGantt} from '../../src/components/homepage/HomeProjectGantt';
import {ProjectWorkPanel} from './ProjectWorkPanel';
import {ProjectSpaceAttention} from './ProjectSpaceAttention';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {ProgressButton} from './ProjectProgress';
import {DiscussionContext,type Focus,type Discussion} from './projectDiscussion';
import './project-space.css';
import './project-discussion.css';

const views=[
  {id:'summary',label:'概览',icon:'folder'},
  {id:'overview',label:'任务',icon:'check-square'},
  {id:'agenda',label:'日程',icon:'calendar'},
  {id:'board',label:'看板',icon:'kanban'},
  {id:'timeline',label:'时间线',icon:'gantt'},
  {id:'documents',label:'资料与成果',icon:'document'},
] as const satisfies ReadonlyArray<{id:string;label:string;icon:IconName}>;

// 'overview' remains the plan destination for saved links and the planning tool.
type View=typeof views[number]['id']|'guide'|'collection';
const parentTab=(view:View)=>view==='guide'||view==='collection'?'documents':view;
type ProjectLocation={view:View;discussion?:boolean;agendaTask?:string;presentation?:boolean;actionKey?:string;itemId?:string;tripDestination?:string;tripView?:TripView};
type Props={
  snapshot:Snapshot;
  now:number;
  onEdit:()=>void;
  initialSubproject?:string;
  requested?:ProjectLocation;
  reminders:ProductAttention[];
  onHandleReminder:(id:string)=>void;
  onBack:()=>void;
  onRecord:(view:'journal'|'results')=>void;
  onOpenNote:OpenCollectionNote;
  onOpenWorkflow:(taskId:string,itemId?:string,resultId?:string,attentionId?:string)=>void;
  onOpenSchedule:(key:string,at:number)=>void;
  askedTask?:{taskId:string;itemId?:string};
  renderDiscussion?:()=>ReactNode;
};

export function ProjectSpace({knowledge,snapshot,now,onEdit,requested,initialSubproject,reminders,onHandleReminder,onBack,onRecord,onOpenNote,onOpenWorkflow,onOpenSchedule,renderDiscussion,askedTask}:Props & LibraryProps) {
  const {project}=snapshot;
  const [location,setLocation]=useState<ProjectLocation>(requested??{view:initialSubproject!==undefined?'overview':'summary'});
  const {itemId,tripDestination}=location;
  const contents=useSurfaceChange<HTMLDivElement>(location.view,'page');
  useEffect(()=>{
    if(requested){setLocation(requested);setFocus(false);}
    else if(initialSubproject!==undefined){setLocation({view:'overview'});setFocus(false);}
  },[initialSubproject,requested]);
  const collection=useRef<CollectionNavigation>(null);
  const history=useRef<{location:ProjectLocation;top:number;trigger:Element|null}[]>([]);
  const [backRevision,setBackRevision]=useState(0);
  const [mapButtonHost,setMapButtonHost]=useState<HTMLDivElement|null>(null);
  const [newGroup,addGroup]=useState(false);
  const [selection,select]=useState(initialSubproject);
  useEffect(()=>select(initialSubproject),[initialSubproject]);
  const subprojects=useMemo(()=>subprojectOverview(snapshot),[snapshot]);
  const selectedId=selection?.startsWith('task:')?snapshot.tasks[selection.slice(5)]?.subprojectId:selection;
  const current=subprojects.groups.find(row=>row.id===selectedId);
  const [creating,setCreating]=useState(false),[focus,setFocus]=useState(false);
  const [discussion,talk]=useState(!!requested?.discussion);
  const [target,aim]=useState<Focus>();
  const scrollBefore=useRef(0);
  const [guideVisited,visitGuide]=useState(false);
  const container=useRef<HTMLElement>(null),focusButton=useRef<HTMLButtonElement>(null);
  const discussionButton=useRef<HTMLButtonElement>(null);
  useConversationEntry('project',container,()=>showDiscussion(target));
  function showDiscussion(next:Focus={}){
    if(!discussion)scrollBefore.current=container.current?.scrollTop??0;
    setFocus(false);aim(next);talk(true);
  }
  function closeDiscussion(){
    const top=contents.current?.scrollTop??0;
    talk(false);
    requestAnimationFrame(()=>{
      container.current?.scrollTo({top});
      discussionButton.current?.focus({preventScroll:true});
    });
  }
  useEffect(()=>{
    if(askedTask)showDiscussion({scope:{taskId:askedTask.taskId,itemId:askedTask.itemId}});
    else if(requested?.discussion)showDiscussion();
    else if(requested)talk(false);
  },[askedTask,requested]);
  useEffect(()=>{
    if(discussion)contents.current?.scrollTo({top:scrollBefore.current});
  },[discussion]);
  const {library,ready,error}=knowledge;
  const {toast,projectSnapshots}=useWorkdeck();
  useEffect(()=>{
    if(location.view!=='guide'||!location.actionKey||!ready)return;
    const frame=requestAnimationFrame(()=>{
      const button=Array.from(contents.current?.querySelectorAll<HTMLButtonElement>('[data-action-source]')??[])
        .find(element=>element.dataset.actionSource===location.actionKey&&element.getClientRects().length);
      if(!button){toast('当前版本找不到这条行动。创建时的原文仍保留在任务中。');return;}
      button.focus({preventScroll:true});
      button.scrollIntoView({block:'center'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[location,ready,contents,toast]);
  const documents=useMemo(()=>projectWriting(snapshot,library.notes),[snapshot,library.notes]);
  const view=location.view;
  useEffect(()=>{if(view==='guide')visitGuide(true);},[view]);
  const analysis=library.notes.find(note=>note.id===analysisNoteId(project.id)&&!note.archivedAt);
  const results=useMemo(()=>projectDeliverables(snapshot,analysis),[snapshot,analysis]);
  const introduction=useMemo(()=>projectIntroduction(snapshot,analysis),[snapshot,analysis]);
  const chosenCover=useNoteCover(analysis?.coverId);
  const cover=useNoteCover(analysis?.coverId??projectCoverId(project.id));
  const projects=useMemo(()=>[snapshot],[snapshot]);
  const directory=useMemo(()=>[snapshot,...projectSnapshots.filter(s=>s.project.id!==project.id&&!s.project.deletedAt)],[snapshot,projectSnapshots,project.id]);
  const boardData=useTaskBoardData(directory,library.notes,undefined,project.id);
  const agenda=useMemo(()=>projectAgenda(projects,boardData.calendarEntries),[projects,boardData.calendarEntries]);
  const dates=useMemo(()=>current?agenda.filter(row=>row.slot.subprojectId===current.id):agenda,[agenda,current]);
  const byTask=useMemo(()=>{
    const groups=new Map<string,typeof dates>();
    for(const row of dates)if(row.slot.taskId){
      const list=groups.get(row.slot.taskId)??[];
      list.push(row);
      groups.set(row.slot.taskId,list);
    }
    return groups;
  },[dates]);
  const desk=useMemo(()=>projectDesk(project,boardData.cards,reminders,now),[project,boardData.cards,reminders,now]);
  const {total,done}=desk;
  const cards=useMemo(()=>current?boardData.cards.filter(card=>card.taskId&&snapshot.tasks[card.taskId]?.subprojectId===current.id):boardData.cards,[boardData.cards,current,snapshot]);
  const scope=useMemo(()=>[{snapshot,desk:current?projectDesk(project,cards,reminders,now):desk}],[current,project,snapshot,desk,cards,reminders,now]);
  const items=useMemo(()=>getProjectSpaceCollection(library,project.id,snapshot),[library,project.id,snapshot]);
  const index=useMemo(()=>projectCollectionIndex(library,project.id),[library,project.id]);
  const resources=useMemo(()=>projectResources(items,index,documents,results.all),[items,index,documents,results.all]);
  const [resourceState,browse]=useState(()=>resourceView());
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
    history.current.push({location,top:(discussion?contents:container).current?.scrollTop??0,trigger:document.activeElement});
  }
  function choose(next:View,itemId?:string,tripDestination?:string,presentation?:boolean){
    if(next===view&&!itemId&&!tripDestination)return;
    if(next==='documents')browse(resourceView());
    // The overview is the project root. Back there always returns to the
    // folder list, while source links preserve the previous reader position.
    if(next!=='summary'&&(next==='guide'||next==='collection'||view==='guide'||view==='collection'))remember();
    else history.current=[];
    setFocus(false);
    if(next==='summary')select(undefined);
    setLocation({view:next,itemId,tripDestination,presentation});
    (discussion?contents:container).current?.scrollTo({top:0});
  }
  function chooseTripView(next:TripView,current:TripView){
    if(next===current)return;
    remember();
    history.current.at(-1)!.location={...location,tripView:current};
    setLocation({...location,tripView:next});
  }
  function back(){
    if(discussion){closeDiscussion();return;}
    if(focus){leaveFocus();return;}
    if(view==='collection' && collection.current?.back())return;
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
  function showResult(row:ProjectResult){
    if(row.kind==='delivery')return onOpenWorkflow(row.taskId,row.itemId,row.resultId);
    if(row.kind==='reply'||row.kind==='draft')return onOpenWorkflow(row.taskId,row.itemId);
    choose('guide',row.kind==='publication'?row.versionId:undefined,undefined,row.kind==='presentation');
  }
  function openTask(taskId:string,itemId?:string){
    if(discussion&&branches.some(b=>b.taskId===taskId&&b.itemId===itemId))showDiscussion({scope:{taskId,itemId}});
    else onOpenWorkflow(taskId,itemId);
  }
  function openStep({card,reminder}:ProjectStep){
    if(card.taskId)return onOpenWorkflow(card.taskId,reminder?.itemId,undefined,reminder?.id);
    if(reminder)return onHandleReminder(reminder.id);
    if(card.noteId)return onOpenNote(card.noteId,card.todoId);
    if(card.schedule?.[0])return onOpenSchedule(card.schedule[0].key,card.schedule[0].at);
    choose('overview');
  }
  const remindersHere=view==='summary'?desk.responses.filter(r=>r.kind!=='review'||!results.pending.some(row=>
    row.kind==='delivery'&&row.taskId===r.taskId&&row.itemId===r.itemId)):desk.responses;
  const attention=remindersHere.length>0&&<ProjectSpaceAttention snapshot={snapshot} reminders={remindersHere} onOpenTask={openTask}
    onHandle={id=>{
      const alert=desk.responses.find(r=>r.id===id);
      if(alert?.taskId&&alert.kind==='partial')onOpenWorkflow(alert.taskId,alert.itemId,undefined,id);
      else onHandleReminder(id);
    }}/>;
  const writing=<><ProjectScheduleButton project={snapshot}/>
    <ProgressButton onOpenNote={onOpenNote} projects={[snapshot]} notes={library.notes} origin={{kind:'project'}}/></>;
  function enterGroup(id:string){
    addGroup(false);
    select(id);
    choose('overview');
    container.current?.scrollTo({top:0});
    requestAnimationFrame(()=>{
      const row=container.current?.querySelector<HTMLButtonElement>('.qsub-list [aria-pressed=true]');
      row?.scrollIntoView({block:'nearest',inline:'nearest'});
      container.current?.querySelector<HTMLButtonElement>('.qsub-current .qr-primary-action')?.focus({preventScroll:true});
    });
  }
  function relatedDates(taskId:string){
    const list=byTask.get(taskId);
    if(!list?.length)return null;
    const title=snapshot.tasks[taskId].title;
    const row=list.find(r=>!r.entry.done&&r.date>=desk.today)??list.at(-1)!;
    const when=row.date===desk.today?'今天':row.date.slice(5).replace('-','/');
    return <button className="qpa-related" type="button" aria-label={'查看关联日程 · '+title+' · '+list.length+' 项'}
      title={row.slot.title+' · '+row.date+' '+row.time} onClick={()=>{
        remember();setLocation({view:'agenda',agendaTask:taskId});container.current?.scrollTo({top:0});
      }}>
      <Icon name="calendar" size={13}/><span>{when} {row.time.split(' – ')[0]} · {row.slot.title}</span>
      {list.length>1&&<small>+{list.length-1}</small>}
    </button>;
  }
  const pickScope=<ScopeSelect groups={subprojects.groups} selected={current?.id} select={select}/>;
  const panel=(mode:'tasks'|'timeline'|'board')=><section className="qpw-section" aria-label="任务进展">
    <ProjectWorkPanel key={mode+':'+(current?.id??'')} mode={mode} relatedDates={relatedDates} scopes={scope} cards={cards} notes={library.notes} note={onOpenNote}
      create={()=>setCreating(true)} step={openStep} project={()=>choose('summary')}
      schedule={(items,actions,query)=>{
        const term=query.term?.trim().toLocaleLowerCase();
        const appointments=dates.filter(row=>(!query.owner||query.owner==='me')&&
          (!term||[row.slot.title,row.taskTitle,row.group].some(label=>label?.toLocaleLowerCase().includes(term))));
        return <div className="qpt qh-panel-projects"><HomeProjectGantt {...boardData} projects={projects} today={desk.today}
          cards={items.map(item=>item.card)} appointments={appointments}
          planning={{byCard:new Map(items.map(item=>[item.card.key,item])),actions}}
          onCreateTask={()=>setCreating(true)} onOpenNote={onOpenNote} onOpenMonitor={onHandleReminder}
          onOpenSchedule={onOpenSchedule} onOpenProject={()=>choose('summary')}
          onOpenBoardTask={(_projectId,taskId,childId,resultId)=>onOpenWorkflow(taskId,childId,resultId)}/></div>;
      }}/>
  </section>;
  const title=<header className="qspace-short"><h1>{project.name}</h1>
    {!!total&&<span>已完成 {done} / {total} 项任务</span>}
    {!!project.deadline&&<span>{project.deadline.slice(0,10)} 截止</span>}
  </header>;
  const chat:Discussion={
    active:discussion,target:target??{},view,viewTitle:views.find(v=>v.id===parentTab(view))!.label,resources:resources.rows,
    total,done,appointments:dates.length,select:showDiscussion,close:closeDiscussion,
    showResource:key=>{
      const row=resources.rows.find(r=>r.key===key);
      if(!row)return;
      if(row.kind==='materials'){aim({});choose('collection',row.item.id);}
      else if(row.kind==='notes')onOpenNote(row.document.id);
      else showResult(row.result);
    },
    showOverview:id=>{
      aim({});choose('summary');
      if((container.current?.clientWidth??window.innerWidth)<=810)talk(false);
      requestAnimationFrame(()=>{
        const entry=container.current?.querySelector<HTMLElement>('[data-log-id="'+CSS.escape(id)+'"]');
        entry?.scrollIntoView({block:'center'});entry?.querySelector('button')?.focus({preventScroll:true});
      });
    },
    showTimeline:()=>{aim({});choose('timeline');if((container.current?.clientWidth??window.innerWidth)<=810)talk(false);}
  };
  return <DiscussionContext.Provider value={renderDiscussion?chat:null}>
    <main className="qspace" data-discussion={discussion||undefined} data-project-view={view} data-project-focus={focus||undefined} ref={container} aria-label="项目空间">
      <header className="qspace-top qd-detail-titlebar qd-centered-header">
        <div className="qspace-top-start qd-header-start">
          <button type="button" className="qspace-parent" onClick={back} aria-label="返回上一页" title="返回上一页"><Icon name="chevron-left" size={17}/></button>
          <span className="qspace-top-project">{(discussion||view!=='summary')&&chosenCover&&<img src={chosenCover} alt=""/>}<strong>{view==='summary'&&!discussion?'项目管理':project.name}</strong></span>
        </div>
        <nav className="qspace-nav qd-header-center qd-header-controls qd-header-controls--compact" aria-label="项目空间页面" onKeyDown={event=>{
          const start=views.findIndex(tab=>tab.id===parentTab(view));
          const index=({ArrowLeft:start-1,ArrowRight:start+1,Home:0,End:views.length-1} as Record<string,number>)[event.key];
          if(index===undefined||event.altKey||event.metaKey||event.ctrlKey)return;
          event.preventDefault();
          const target=views[(index+views.length)%views.length].id;
          event.currentTarget.querySelector<HTMLButtonElement>('[data-view="'+target+'"]')?.focus();
          if(discussion)aim({});choose(target);
        }}>
          {views.map(tab=><button key={tab.id} data-view={tab.id} type="button" tabIndex={parentTab(view)===tab.id?0:-1} aria-current={parentTab(view)===tab.id?'page':undefined} onClick={()=>{if(discussion)aim({});choose(tab.id)}}>
            <Icon name={tab.icon} size={15}/>{tab.label}
          </button>)}
        </nav>
          <div className="qd-header-end qspace-tools">
            {view==='guide'&&trip&&<div className="qdt-map-tools" ref={setMapButtonHost}/>}
            {view==='guide'&&!trip&&!discussion&&<button type="button" className="qspace-focus" ref={focusButton} aria-label={focus?'退出专注':'专注阅读'}
              title={focus?'退出专注 (Esc)':'专注阅读'} aria-pressed={focus} onClick={()=>focus?leaveFocus():setFocus(true)}>
              <Icon name={focus?'contract':'expand'} size={16}/><span>{focus?'退出专注':'专注'}</span>
            </button>}
            {view==='overview'&&!discussion&&<ProjectMemoryButton snapshot={snapshot}/>}
            {renderDiscussion&&<button type="button" ref={discussionButton} className="qspace-focus qdt-toggle" onClick={()=>discussion?closeDiscussion():showDiscussion(target)}
              aria-label={discussion?'收起对话':'项目对话'} aria-expanded={discussion} title={discussion?'收起对话':'问项目'}>
                <Icon name={discussion?'close':'message'} size={15}/><span>{discussion?'收起对话':'问项目'}</span></button>}
          </div>
      </header>
      <div ref={contents} className="qspace-inner">
        {view==='summary'&&<ProjectSpaceSummary desk={desk} record={onRecord} introduction={introduction} cover={chosenCover} snapshot={snapshot} results={results} showResult={showResult} documents={documents} attention={attention}
          agenda={<AgendaPreview rows={agenda} today={desk.today} open={onOpenSchedule} all={()=>{select(undefined);choose('agenda')}}/>}
          branches={branches} counts={resources.counts} groups={subprojects.groups} enterGroup={enterGroup} newGroup={()=>addGroup(true)}
          tools={<>{writing}<ProjectMemoryButton snapshot={snapshot}/></>} edit={onEdit} open={openStep} openTask={openTask} tasks={()=>choose('overview')} board={()=>choose('board')} timeline={()=>choose('timeline')} create={()=>setCreating(true)}
          trip={trip} materialCount={items.length} read={onOpenNote} guide={()=>choose('guide')} resources={filter=>{choose('documents');browse(resourceView(filter))}} materials={()=>choose('collection')}/>}
        {(view==='timeline'||view==='board')&&<div>
          <div className="qspace-plan-title"><div className="qscope-heading"><h1>{view==='timeline'?'甘特图':'看板'}</h1>{pickScope}</div></div>
          {panel(view)}
        </div>}
        {view==='agenda'&&<div>
          <div className="qspace-plan-title"><div className="qscope-heading"><h1>日程</h1>{pickScope}</div></div>
          {error?<p role="alert">{error}</p>:!ready?<LoadingState size="page">正在读取日程</LoadingState>:
            <ProjectAgenda key={current?.id} initialTask={location.agendaTask} rows={dates} selected={current?.id} today={desk.today} snapshot={snapshot}
              notes={library.notes} open={onOpenSchedule} note={onOpenNote} task={openTask}/>}
        </div>}
        {view==='overview'&&<div>
          <div className="qspace-plan-title"><div className="qscope-heading"><h1>任务</h1>
            {!current&&!!total&&<small>已完成 {done} / {total} 项</small>}
            <ScopeActions snapshot={snapshot} create={()=>addGroup(true)}/>
          </div></div>
          <ProjectSubprojects notes={library.notes} key={current?.id} snapshot={snapshot} initial={selection}
            selected={current?.id} select={select} agenda={dates} groups={subprojects} create={()=>setCreating(true)} openTask={openTask} openNote={onOpenNote}>
          {all=><div className="qspace-columns">
            {attention}
            {all&&panel('tasks')}
            {all&&<ProjectSpaceMilestones cover={cover} snapshot={snapshot} notes={ready?library.notes:undefined} branches={branches} onOpen={key=>{
              const branch=branches.find(row=>row.key===key);
              if(branch)openTask(branch.taskId,branch.itemId);
            }}/>}
          </div>}
          </ProjectSubprojects>
        </div>}
        {view==='documents'&&<div className="qdesk-resources">
          {error?<p role="alert">{error}</p>:!ready?<LoadingState size="page">正在打开资料</LoadingState>:
            <ProjectResources snapshot={snapshot} notes={library.notes} items={items} index={index} directory={resources} trip={trip}
              view={resourceState} change={browse} read={onOpenNote} guide={()=>choose('guide')}
              collection={id=>choose('collection',id)} show={showResult}/>}
        </div>}
        {view==='collection'&&<ProjectSpaceCollection snapshot={snapshot} initialItemId={itemId} navigation={collection} title="全部资料" travel={trip} onOpenNote={onOpenNote} onOpenTask={openTask}
          onGuide={()=>choose('guide')} onOpenTrip={destination=>choose('guide',undefined,destination)}/>}
        {error&&view==='guide'&&<p role="alert">{error}</p>}
        {!ready&&view==='guide'&&!error&&<LoadingState size="page">正在打开成果笔记</LoadingState>}
        {ready&&trip&&view==='guide'&&<section className="qspace-trip" aria-label="行程攻略">
          <TripPlanner key={backRevision} navigation={{view:location.tripView,onChange:chooseTripView}} snapshot={snapshot} entry={null} initialDestination={tripDestination}
            placement="project" heading={title} mapButtonHost={mapButtonHost} onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>
        </section>}
        {ready&&!trip&&(view==='guide'||guideVisited)&&<Activity mode={view==='guide'?'visible':'hidden'}>
          <ProjectSpaceGuide requestedEdition={view==='guide'?location:undefined} onOpenNote={onOpenNote} canOrganize template={template} snapshot={snapshot} onOpenWorkflow={openTask}
            onPlan={()=>choose('overview')} onShowPanel={()=>setFocus(false)} onOpenMaterial={id=>choose('collection',id)}/>
        </Activity>}
        {newGroup&&<NewSubproject snapshot={snapshot} enter={enterGroup} close={()=>addGroup(false)}/>}
        {creating&&<HomeTaskDialog projects={projects} initialProject={project.id} initialSub={view==='summary'?undefined:current?.id} projectLocked onOpenTask={(_,id)=>openTask(id)} onCreated={id=>openTask(id)} onClose={()=>setCreating(false)}/>}
      </div>
      {target&&renderDiscussion&&<div className="qdt-host" hidden={!discussion}>{renderDiscussion()}</div>}
    </main>
  </DiscussionContext.Provider>;
}
