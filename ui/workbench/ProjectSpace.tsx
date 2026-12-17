import {ProjectChoices} from '../../src/components/projects/ProjectChoices';
import {ProjectMemoryButton} from '../../src/components/projects/ProjectMemoryDialog';
import {ProjectSubprojects} from './ProjectSubprojects';
import {previewTitle} from './previewText';
import { FormatGlyph, formatsFor, materialFormat } from './collectionPresentation';
import { cachedMaterialInsight } from '../../src/data/materialInsight';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { itineraryDisplayText } from '../../src/data/maps/itineraryText';
import { guideTitleFont } from './guideTitleFont';
import {collectMissingTripPhoto} from '../../src/data/maps/tripCoverPhotos';
import {useEffect, useMemo, useRef, useState} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon, type IconName} from '../../src/components/ui/Icon';
import type {ProductAttention} from '../../src/data/productAttention';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import type {Snapshot} from '../../src/data/types';
import {useNoteCover} from './coverStore';
import {analysisNoteId} from './projectAnalysisNotes';
import {directorySummary} from './projectDirectorySummary';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import {LinkedTaskDialog} from '../../src/components/projects/LinkedTaskDialog';
import {readTripPlan} from './tripPlanStore';
import {tripWithCollection} from './tripCollectionGuide';
import {TripPlanner} from './TripPlanner';
import type {TripView} from './TripHeader';
import {projectTripSummary,workspaceNoteTemplate} from './projectSpaceGuideData';
import {ProjectSpaceGuide, projectGuideSummary} from './ProjectSpaceGuide';
import {CollectionPreviewHeader, type CollectionPreviewMode} from './CollectionPreviewHeader';
import {ProjectSpaceCollection, type OpenCollectionNote} from './ProjectSpaceCollection';
import {collectionTripSource,isTripMaterial,getProjectSpaceCollection, projectCollectionIndex} from './projectSpaceCollectionData';
import {ProjectSpaceMilestones} from './ProjectSpaceMilestones';
import { HomeProjects, useTaskBoardData } from '../../src/components/homepage/HomeProjects';
import {ProjectSpaceAttention} from './ProjectSpaceAttention';
import './project-space.css';

const views = [
  {id:'overview', label:'总览', icon:'home'},
  {id:'collection', label:'资料收藏', icon:'bookmark'},
  {id:'guide', label:'成果笔记', icon:'list-bullets'},
] as const satisfies ReadonlyArray<{id:string;label:string;icon:IconName}>;

type View = typeof views[number]['id'];
type ProjectLocation = {view:View; itemId?:string; recentPreview?:CollectionPreviewMode; tripDestination?:string; tripView?:TripView};
type Props = {
  snapshot:Snapshot;
  initialSubproject?:string;
  reminders:ProductAttention[];
  onHandleReminder:(id:string)=>void;
  onBack:()=>void;
  onOpenNote:OpenCollectionNote;
  onOpenWorkflow:(taskId:string,itemId?:string,resultId?:string)=>void;
  onOpenSchedule:(key:string,at:number)=>void;
};

export function ProjectSpace({snapshot,initialSubproject,reminders,onHandleReminder,onBack,onOpenNote,onOpenWorkflow,onOpenSchedule}:Props) {
  const {project}=snapshot;
  const [location,setLocation]=useState<ProjectLocation>({view:'overview'});
  const {view,itemId,recentPreview,tripDestination}=location;
  const history=useRef<ProjectLocation[]>([]);
  const [backRevision,setBackRevision]=useState(0);
  const [mapButtonHost,setMapButtonHost]=useState<HTMLDivElement|null>(null);
  const [creating,setCreating]=useState(false);
  const [sourceKey,setSourceKey]=useState<string>();
  const container=useRef<HTMLElement>(null);
  const {library,ready,error}=useKnowledgeLibrary();
  const analysis=library.notes.find(note=>note.id===analysisNoteId(project.id) && !note.archivedAt);
  const cover=useNoteCover(analysis?.coverId??'mist-2');
  const summary=itineraryDisplayText(directorySummary(snapshot,analysis).text);
  const branches=useMemo(()=>buildProjectBranches(snapshot),[snapshot]);
  const sourceBranch=branches.find(branch=>branch.key===sourceKey);
  const projects=useMemo(()=>[snapshot],[snapshot]);
  const boardData=useTaskBoardData(projects,library.notes,undefined,project.id);
  const tasks=boardData.cards;
  const running=tasks.filter(card=>card.state==='running').length;
  const done=tasks.filter(card=>card.state==='done').length;
  const status=running ? running+' 项任务执行中' : !tasks.length ? '尚无任务' : done===tasks.length ? '任务已全部完成' : '当前无任务执行';
  const items=useMemo(()=>getProjectSpaceCollection(library,project.id,snapshot),[library,project.id,snapshot]);
  const template=useMemo(()=>workspaceNoteTemplate(snapshot,items,!!projectTripSummary(analysis) || analysis?.projectOutcome?.template==='travel'),[snapshot,items,analysis]);
  const guide=useMemo(()=>projectGuideSummary(snapshot,analysis,template),[snapshot,analysis,template]);
  const plan=useMemo(()=>template==='travel'?tripWithCollection(readTripPlan(library,project.id,project.name),items.filter(isTripMaterial).map(collectionTripSource)):undefined,[template,library,items,project]);
  useEffect(()=>{
    if(plan)for(const item of [...plan.ideas,...plan.days.flatMap(day=>day.items)])collectMissingTripPhoto(item);
  },[plan]);
  const trip=useMemo(()=>{
    if(!plan)return;
    const all=[...plan.days.flatMap(day=>day.items),...plan.ideas];
    return {title:plan.title,count:all.length,excerpt:all.slice(0,3).map(item=>previewTitle(itineraryDisplayText(item.title))).join('、')};
  },[plan]);
  const showTrip=!!trip;
  const answered=tasks.filter(card=>card.taskId && card.state==='done' && card.queryLabel==='已完成')
    .sort((a,b)=>b.at.localeCompare(a.at));
  const index=projectCollectionIndex(library,project.id);
  const activeItemIds=new Set(items.map(item=>item.id));
  const activeFolders=index.folders.filter(folder=>folder.itemIds.some(id=>activeItemIds.has(id)));
  const activeTagIds=new Set([...activeFolders.flatMap(folder=>folder.tagIds),
    ...items.flatMap(item=>index.itemTags[item.id]??[])]);
  const headerTags=index.tags.filter(tag=>activeTagIds.has(tag.id)).slice(0,3);
  const purposes=headerTags.length ? headerTags.map(tag=>tag.name) : activeFolders.slice(0,2).map(folder=>folder.name);
  function choose(view:View,itemId?:string,recentPreview?:CollectionPreviewMode,tripDestination?:string) {
    if(view===location.view && !itemId && !recentPreview && !tripDestination)return;
    history.current.push(location);
    setSourceKey(undefined);
    setLocation({view,itemId,recentPreview,tripDestination});
    container.current?.scrollTo({top:0});
  }
  function chooseTripView(next:TripView,current:TripView) {
    if(next===current)return;
    history.current.push({...location,tripView:current});
    setLocation({...location,tripView:next});
  }
  function back() {
    const previous=history.current.pop();
    if(!previous){onBack();return;}
    setSourceKey(undefined);
    setLocation(previous);
    setBackRevision(value=>value+1);
    container.current?.scrollTo({top:0});
  }
  function openTask(taskId:string,childId?:string) {
    const branch=branches.find(row=>row.taskId===taskId && row.itemId===childId);
    if(branch) setSourceKey(branch.key);
    else onOpenWorkflow(taskId,childId);
  }
  const guideHeading=<header className="qspace-short"><h1>{project.name}</h1><span>{status}</span></header>;
  return <main className="qspace" data-project-view={view} ref={container} aria-label="项目空间">
    <header className="qspace-top qd-detail-titlebar qd-centered-header">
      <div className="qspace-top-start qd-header-start"><button type="button" className="qspace-parent" onClick={back} aria-label="返回上一页" title="返回上一页"><Icon name="chevron-left" size={17}/></button>
      <span className="qspace-top-project">{cover && <img src={cover} alt=""/>}<strong>{project.name}</strong></span></div>
      <nav className="qspace-nav qd-header-center qd-header-controls qd-header-controls--compact" aria-label="项目空间页面">
        {views.map(tab=><button key={tab.id} data-view={tab.id} type="button" aria-current={view===tab.id?'page':undefined} onClick={()=>choose(tab.id)}>
          <Icon name={tab.icon} size={15}/>{tab.label}
          {tab.id==='overview' && reminders.length>0 && <span className="qspace-count" aria-label={reminders.length+' 项待处理'}>{reminders.length}</span>}
          {tab.id==='collection'&&ready&&<small>{items.length}</small>}
        </button>)}
      </nav>
      {view==='overview'&&<div className="qd-header-end qm-space-memory"><ProjectMemoryButton snapshot={snapshot}/></div>}
      {view==='guide' && showTrip && <div className="qd-header-end" ref={setMapButtonHost}/>}
    </header>
    <div className="qspace-inner">
      {view==='overview' ? <header className="qspace-cover">
        {cover && <img alt="" src={cover}/>}
        <div className="qspace-cover-copy">
          <span className="qspace-status"><i data-live={running>0}/>{status}</span>
          <h1>{project.name}</h1>
          {summary && <p>{summary}</p>}
          {(project.deadline || project.ownerName || purposes.length>0) && <div className="qspace-cover-facts">
            {project.deadline && <span><Icon name="calendar" size={13}/>{project.deadline.slice(0,10)} 截止</span>}
            {project.ownerName && <span><Icon name="user" size={13}/>{project.ownerName}</span>}
            {purposes.map(name=><span key={name}><Icon name="bookmark" size={12}/>{name}</span>)}
          </div>}
        </div>
      </header> : view==='guide' && !trip && guideHeading}
      {view==='overview' && <ProjectSubprojects key={initialSubproject} snapshot={snapshot} initial={initialSubproject} openTask={openTask} openNote={onOpenNote}/>}
      {view==='overview' && <div className="qspace-columns">
        <ProjectSpaceAttention snapshot={snapshot} reminders={reminders} onHandle={onHandleReminder} onOpenTask={openTask}/>
        <section className="qh-panel-projects" aria-label="任务进展">
          <HomeProjects {...boardData} heading={<h2><Icon name="check-square" size={20}/>任务进展</h2>}
            onCreateTask={()=>setCreating(true)} onOpenNote={onOpenNote} onOpenMonitor={onHandleReminder}
            onOpenSchedule={onOpenSchedule} onOpenProject={()=>choose('overview')}
            onOpenBoardTask={(_projectId,taskId,childId,resultId)=>resultId ? onOpenWorkflow(taskId,childId,resultId) : openTask(taskId,childId)}/>
        </section>
        <ProjectSpaceMilestones cover={cover} snapshot={snapshot} branches={branches} onOpen={setSourceKey}/>
        <div className="qspace-side">
          <section className="qspace-exhibit">
            <div className="qspace-section-heading"><h2>成果笔记</h2><Icon name="list-bullets" size={16}/></div>
            {template!=='management'&&!showTrip && !guide.chapterCount && !guide.published && answered.length>0?<div className="qspace-answers">
              <strong>已确认问答 · {answered.length}</strong>
              {answered.slice(0,4).map(card=><button key={card.key} type="button" onClick={()=>openTask(card.taskId!)}>
                <span>{card.title}</span><Icon name="chevron-right" size={14}/></button>)}
              <button type="button" className="qspace-guide-open" onClick={()=>choose('guide')}>阅读成果笔记<Icon name="arrow-right" size={14}/></button>
            </div>:<button type="button" className="qspace-guide-link" onClick={()=>choose('guide')}>
              <span className="qspace-guide-cover">
                {cover && <img alt="" src={cover}/>}
                <span className="qspace-guide-status"><Icon name="bookmark" size={12}/>{template==='management'?'项目管理':showTrip?'行程攻略':guide.published?'已发布':guide.confirmedBriefingCount ? (guide.confirmedBriefingCount===guide.chapterCount?'已确认汇报':'项目成果') : guide.chapterCount?'已验收':'待交付'}</span>
              </span>
              <span className="qspace-guide-caption">
                <strong className={guideTitleFont(trip?.title || guide.title)}>{trip?.title || (showTrip||template==='management'?project.name:guide.chapterCount?guide.title:'项目成果')}</strong>
                {(trip || guide.chapterCount>0) && <small className="qspace-chapter-chip"><Icon name="list-bullets" size={12}/>{trip?trip.count+' 项安排':guide.chapterCount+' 个章节'}</small>}
                <span className="qspace-guide-excerpt">{template==='management'?[tasks.filter(t=>t.state==='done').length+' / '+tasks.length+' 已完成',items.length+' 份收藏','查看里程碑与最新进展'].join(' · '):trip?.excerpt || (showTrip?items.slice(0,3).map(item=>previewTitle(item.title)).join('、'):'') || guide.excerpt || '任务交付后，在这里阅读成果'}</span>
                <span className="qspace-guide-open">阅读成果笔记<Icon name="arrow-right" size={14}/></span>
              </span>
            </button>}
          </section>
          <section className="qspace-recent-section">
            <CollectionPreviewHeader section title="最近收藏" onPreview={mode=>choose('collection',undefined,mode)}>
              <button className="qsc-header-action" type="button" onClick={()=>choose('collection',undefined,'cards')}>查看全部</button>
            </CollectionPreviewHeader>
            <ProjectChoices snapshot={snapshot} library={library} onOpenMaterial={id=>choose('collection',id,'notes')}/>
            {error?<p role="alert">{error}</p>:!ready?<p role="status">正在加载收藏…</p>:items.length?<ul className="qspace-recent">{
              items.slice(0,3).map(item=>{
                const insight=cachedMaterialInsight(library,project.id,item);
                const excerpt=insight?.points[0]?.text || resultExcerpt(item.text,150) || [materialFormat(item),item.noteTitle].filter(Boolean).join(' · ');
                return <li key={item.id}>
                  <button type="button" onClick={()=>choose('collection',item.id,'notes')} aria-label={item.title}>
                    <span className="qspace-recent-icon"><FormatGlyph format={formatsFor(item)[0]}/></span>
                    <span className="qspace-recent-copy"><strong title={item.title}>{item.flight?item.title:previewTitle(item.title)}</strong>{excerpt && <small>{excerpt}</small>}</span>
                    <Icon name="chevron-right" size={14}/>
                  </button>
                </li>;
              })
            }</ul>:<p className="qspace-empty">项目里还没有收藏。</p>}
          </section>
        </div>
      </div>}
      {view==='collection'&&<ProjectSpaceCollection snapshot={snapshot} initialItemId={itemId} initialMode={recentPreview} title={recentPreview ? '最近收藏' : '资料收藏'} onOpenNote={onOpenNote} onOpenTask={openTask}
        onOpenTrip={destination=>choose('guide',undefined,undefined,destination)}/>}
      {view==='guide' && (trip ? <section className="qspace-trip" aria-label="行程攻略">
        <TripPlanner key={backRevision} navigation={{view:location.tripView,onChange:chooseTripView}} snapshot={snapshot} entry={null} initialDestination={tripDestination} placement="project" heading={guideHeading} mapButtonHost={mapButtonHost}
          onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>
      </section> : <ProjectSpaceGuide canOrganize template={template} snapshot={snapshot} onOpenWorkflow={openTask} onOpenMaterial={id=>choose('collection',id)}/>)}
      {creating && <HomeTaskDialog projects={[snapshot]} initialProject={project.id} projectLocked onClose={()=>setCreating(false)}/>}
      {sourceBranch && <LinkedTaskDialog key={sourceBranch.key} cover={cover} projects={[snapshot]}
        target={{projectId:snapshot.project.id,taskId:sourceBranch.taskId,itemId:sourceBranch.itemId}}
        onAttention={onHandleReminder} onOpenNote={onOpenNote} initialTab={0}
        onClose={()=>setSourceKey(undefined)}/>}
    </div>
  </main>;
}
