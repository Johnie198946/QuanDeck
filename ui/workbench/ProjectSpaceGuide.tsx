import {projectGoal} from '../../src/data/projectGoal';
import {GrowingCollection} from './GrowingCollection';
import {isOutcomeNoteTemplate, type OutcomeNoteTemplate} from '../../src/data/outcomeNoteTemplate';
import { itineraryDisplayText } from '../../src/data/maps/itineraryText';
import { guideTitleFont } from './guideTitleFont';
import { useId, useMemo, useRef, useState } from 'react';
import type { Snapshot } from '../../src/data/types';
import { ProjectCover } from '../../src/components/projects/ProjectOverview';
import { Icon } from '../../src/components/ui/Icon';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { useNoteCover } from './coverStore';
import { analysisNoteId } from './projectAnalysisNotes';
import { projectGuideData } from './projectSpaceGuideData';
import { chapterView } from './projectGuideEdits';
import { getProjectSpaceCollection } from './projectSpaceCollectionData';
import {ProjectNoteFlights} from './ProjectNoteFlights';
import { ProjectGuideCoverDialog } from './ProjectGuideCoverDialog';
import type {GoogleNotePoint,GoogleNoteRoute} from '../../src/data/noteMap';
import type {TripPlan} from '../../src/data/tripPlan';
import {tripDayLabel} from '../../src/data/tripSchedule';
import type {GuideChapter} from './projectSpaceGuideData';
import { ProjectGuideChapter } from './ProjectGuideChapter';
import {OrganizeProjectOutcome} from './ProjectOutcomeNote';
import {outcomeGuideFormats} from '../../src/data/outcomeGuide';
import './project-space-guide.css';
import {BriefingWorkspace} from './BriefingWorkspace';
import {TemplateSelect} from './BriefingOptions';

export { projectGuideSummary } from './projectSpaceGuideData';

interface Props {
  canOrganize?:boolean;
  template:OutcomeNoteTemplate;
  snapshot:Snapshot;
  tripPlan?:TripPlan;
  splitDayId?:string;
  onChooseEdition?:(historical:boolean)=>void;
  onLocate?:(dayId:string,point?:GoogleNotePoint,route?:GoogleNoteRoute)=>void;
  onRetryDay?:(dayId:string)=>Promise<void>;
  onEditDay?:(dayId:string)=>void;
  onFlight?:(dayId:string,item:import('../../src/data/tripPlan').TripItem,seed?:Record<string,string>)=>void;
  onConfirmRoute?:(dayId:string,item:import('../../src/data/tripPlan').TripItem,route:import('../../src/data/maps/confirmedRoute').AtlasRouteInput)=>Promise<boolean>;
  onOpenWorkflow?:(taskId:string,itemId?:string)=>void;
  onOpenMaterial?:(id:string)=>void;
}

export function ProjectSpaceGuide(props:Props) {return <Guide key={props.snapshot.project.id} {...props}/>;}

function Guide({canOrganize,template,snapshot,onOpenWorkflow,onOpenMaterial,onEditDay,onConfirmRoute,onFlight,onRetryDay,tripPlan,splitDayId,onChooseEdition,onLocate}:Props) {
  const [versionId,setVersionId]=useState<string>(),[choosing,setChoosing]=useState(false);
  const coverButton=useRef<HTMLButtonElement>(null);
  const {publications,version:publishedVersion,chapters:deliveryChapters}=useMemo(()=>projectGuideData(snapshot,versionId,template),[snapshot,versionId,template]);
  const {library,ready,error}=useKnowledgeLibrary();
  const ownerId=analysisNoteId(snapshot.project.id);
  const note=library.notes.find(row=>row.id===ownerId&&!row.archivedAt);
  const outcome=note?.projectOutcome ?? note?.projectOutcomeDraft;
  const cover=useNoteCover(note?.coverId??'mist-2');
  const materials=useMemo(()=>new Map(getProjectSpaceCollection(library,snapshot.project.id,snapshot).map(item=>[item.id,item])),[library,snapshot]);
  const id=useId();
  const travelPlan = template==='travel' ? tripPlan : undefined;
  const acceptedEdition = !publications.length && deliveryChapters.length>0;
  const chosenEdition = publications.some(row=>row.id===versionId) || (acceptedEdition && versionId==='accepted');
  const livePlan = chosenEdition ? undefined : travelPlan;
  const currentNote = !chosenEdition && !!outcome;
  const currentTemplate=snapshot.project.outcomeNoteTemplate ?? (template==='briefing' ? template : outcome?.template ?? template);
  const liveBriefing=!chosenEdition && currentTemplate==='briefing' && !travelPlan;
  const version = livePlan || currentNote || liveBriefing ? undefined : publishedVersion;
  const dayGuides=new Map(outcome?.travel?.days.map(row=>[row.dayId,row]));
  const plannedChapters = livePlan ? livePlan.days.flatMap((day,index) => {
    const guide=dayGuides.get(day.id);
    const text=guide?.text;
    if (splitDayId ? day.id!==splitDayId : !day.items.length && !text) return [];
    const startDate=outcome?.travel?.startDate;
    const heading = tripDayLabel(livePlan,index,text ? startDate : undefined);
    const chapter:GuideChapter = {id:'itinerary-'+day.id,title:day.title ? heading+' · '+day.title : heading,
      at:'',tasks:[],text:text ?? '',pictureIds:guide?.pictureIds};
    return [{chapter,day}];
  }) : [];
  const itinerary = new Map(plannedChapters.map(item=>[item.chapter.id,item]));
  const regular=livePlan ? plannedChapters.map(item=>item.chapter) : (currentNote || liveBriefing) && publishedVersion ? [] : deliveryChapters;
  const chapters:GuideChapter[]=currentNote && outcome && !splitDayId
    ? [{id:'organized-outcome',title:outcome.title,text:outcome.body,at:outcome.at,tasks:[],outcome,pictureIds:outcome.travel?.pictureIds},...regular]
    : regular;
  const title=version?.title || livePlan?.title || snapshot.project.name;
  const showVersions=liveBriefing ? publications.length>0 : travelPlan ? publications.length>0 || deliveryChapters.length>0 : outcome ? publications.length>0 || acceptedEdition : publications.length>1;
  const editionKey=currentNote||livePlan||liveBriefing?'':version?.id??'accepted';
  const date=version?.at??chapters.reduce((latest,chapter)=>chapter.at>latest?chapter.at:latest,'');
  const coverDate=date && Number.isFinite(Date.parse(date))?new Date(date).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',timeZone:snapshot.project.timeZone}):'';
  const editionTemplate=version ? (isOutcomeNoteTemplate(version.outcomeNoteTemplate) ? version.outcomeNoteTemplate : 'notebook') : livePlan ? 'travel' : currentTemplate;
  const organize=canOrganize && <OrganizeProjectOutcome snapshot={snapshot} current={outcome} disabled={!ready} onSaved={()=>{setVersionId(undefined);onChooseEdition?.(false);}}/>;
  const versionSelect=showVersions && <label className="qsg-select">{travelPlan?'阅读版本':'已发布报告'}
      <select className="qd-select" value={editionKey} onChange={e=>{setVersionId(e.target.value||undefined);onChooseEdition?.(!!e.target.value);}}>
        {(travelPlan || outcome || currentTemplate==='briefing') && <option value="">{travelPlan && !outcome?'当前行程':'当前成果笔记'}</option>}
        {(travelPlan || outcome || currentTemplate==='briefing') && acceptedEdition && <option value="accepted">已验收成果</option>}
        {publications.map(row=><option value={row.id} key={row.id}>{row.title} · v{row.version}</option>)}
      </select></label>;
  const picker=canOrganize && !travelPlan && <TemplateSelect projectId={snapshot.project.id} template={currentTemplate}
    onChange={()=>{setVersionId(undefined);onChooseEdition?.(false);}}/>;
  const flights=(!travelPlan && editionTemplate!=='briefing' || !!note?.projectFlights?.length) && !versionId &&
    <ProjectNoteFlights project={snapshot.project} flights={note?.projectFlights}
      allowNew={!travelPlan && editionTemplate!=='briefing'} onOpenWorkflow={onOpenWorkflow}/>;
  const growth=!version && !chosenEdition && !splitDayId && <GrowingCollection items={Array.from(materials.values())} project={snapshot.project} note={note} open={onOpenMaterial}/>;
  if(editionTemplate==='briefing') return <div className="qsg-reader" data-template="briefing">
    {error && <p role="alert">{error}</p>}
    <BriefingWorkspace key={editionKey} snapshot={snapshot} library={library} note={note} chapters={chapters} versionId={version?.id}
      title={title} controls={<>{picker}{versionSelect}</>} organize={organize} materials={materials} id={id}
      onOpenWorkflow={onOpenWorkflow} onOpenMaterial={onOpenMaterial}/>
    {growth}
    {flights}
  </div>;
  return <div className="qsg-reader" data-template={editionTemplate}>
    {picker && <div className="qbr-bar">{picker}</div>}
    <header className="qsg-cover"><div className="qsg-cover-text">
      <div className="qsg-cover-meta"><span>{version?'已发布成果':'项目成果笔记'}</span>{version && <span>v{version.version}</span>}{currentNote && outcome && <span>{outcomeGuideFormats[editionTemplate]?.label}</span>}</div>
      <h2 className={livePlan ? undefined : guideTitleFont(title)}>{title}</h2>
      {projectGoal(snapshot.project).goal && <p>{itineraryDisplayText(projectGoal(snapshot.project).goal)}</p>}
      {chapters.length>0 && <div className="qsg-edition"><span><Icon name="list-bullets" size={12}/>{splitDayId && livePlan ? livePlan.days.length : chapters.length} 个章节</span>{coverDate && <time dateTime={date}>{coverDate}</time>}</div>}
      {organize}
    </div><div className="qsg-cover-figure">
      {cover?<img className="qsg-cover-picture" src={cover} alt=""/>:<ProjectCover project={snapshot.project}/>}
      <button type="button" ref={coverButton} aria-label="编辑封面" title="编辑封面" disabled={!ready} aria-haspopup="dialog" onClick={()=>setChoosing(true)}><Icon name="pencil" size={13}/><span>编辑封面</span></button>
    </div></header>
    {choosing && <ProjectGuideCoverDialog project={snapshot.project} coverId={note?.coverId} settings={note?.projectGuideCover} coverUrl={cover} onClose={()=>{
      setChoosing(false);coverButton.current?.focus({preventScroll:true});
    }}/>}
    {error && <p role="alert">{error}</p>}

    {versionSelect}
    {growth}
    {flights}
    {chapters.length>0?<div className="qsg-layout" key={editionKey} data-day-strip={!!(livePlan && splitDayId) || undefined}>
      {!(livePlan && splitDayId) && <nav className="qsg-toc" aria-label="成果目录"><h3>目录</h3><ol>{chapters.map((chapter,index)=>{
        const entry=chapterView(note,version?.id,chapter);
        return <li key={chapter.id}><Icon name="pin" size={13} className="qsg-stop"/><button type="button" onClick={()=>{
          const heading=document.getElementById(id+'-chapter-'+index);heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});
        }}>{entry.displayFigure?.url && <img src={entry.displayFigure.url} alt="" loading="lazy"/>}<span>{entry.title}</span></button></li>;
      })}</ol></nav>}
      <div className="qsg-pages">{chapters.map((chapter,index)=>{
        const day=itinerary.get(chapter.id);
        return <ProjectGuideChapter key={chapter.id} headingId={id+'-chapter-'+index} index={index}
        itinerary={day && {items:day.day.items,onFlight:onFlight && ((item,seed)=>onFlight(day.day.id,item,seed)),dayCard:day.day.routeCard,onRetryDay:onRetryDay && (()=>onRetryDay(day.day.id)),onConfirmRoute:onConfirmRoute && ((item,route)=>onConfirmRoute(day.day.id,item,route)),onLocate:onLocate && ((point,scope)=>onLocate(day.day.id,point,scope)),onOverview:onLocate && (scope=>onLocate(day.day.id,undefined,scope)),onEdit:onEditDay && (()=>onEditDay(day.day.id))}}
        template={editionTemplate} snapshot={snapshot} chapter={chapter} library={library} note={note} versionId={version?.id} materialById={materials} onOpenWorkflow={onOpenWorkflow} onOpenMaterial={onOpenMaterial}/>;
      })}</div>
    </div>:<div className="qsg-empty"><Icon name="bookmark" size={23}/><div>
      <h3>{livePlan?'尚未安排行程':'尚无已验收成果'}</h3>
      <p>{livePlan?'先在「想去」收藏地点，再设置出行天数。':'任务通过验收后，交付内容会在这里汇集成篇。'}</p>
    </div></div>}
  </div>;
}
