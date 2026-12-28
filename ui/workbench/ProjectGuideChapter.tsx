import { InlineAiStatus } from '../../src/components/ui/ai/InlineAiStatus';
import {analysisNoteId} from '../../src/data/projectAnalysisIdentity';
import {OutcomePictures} from './OutcomePictures';
import {AgentAnswerMarkdown} from './AgentAnswerMarkdown';
import {ProjectOutcomeContent} from './ProjectOutcomeNote';
import {TaskReportAnnotationThread} from './TaskReportAnnotationThread';
import {buildProjectBranches} from '../../src/data/projections/projectBranches';
import type {OutcomeNoteTemplate} from '../../src/data/outcomeNoteTemplate';
import { AttachmentPreview } from '../../src/components/runtime/AttachmentPreview';
import { GuidePictureChoices } from './GuidePictureChoices';
import { guideTitleFont } from './guideTitleFont';
import { Fragment, useMemo, useRef, useState } from 'react';
import { OutputPictures, StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { OutputAssets } from '../../src/components/outputs/OutputAssets';
import { OutputPreview, isHtmlDocument, isVisualDocument } from '../../src/components/results/OutputPreview';
import { ResultContent } from '../../src/components/results/ResultDocument';
import { Icon } from '../../src/components/ui/Icon';
import { TravelStopLabel } from '../../src/components/ui/TravelStopLabel';
import type { GoogleNotePoint, GoogleNoteRoute } from '../../src/data/noteMap';
import { tripItemMap } from '../../src/data/maps/tripMapData';
import { itineraryDisplayText } from '../../src/data/maps/itineraryText';
import { urlImages, type TripItem } from '../../src/data/tripPlan';
import { tripCoverPoint } from '../../src/data/maps/tripCoverPhotos';
import { ItemPicture } from './TripItemPicture';
import {atlasNoteMap,atlasDisplayText,inferAtlasRoute,type AtlasRouteInput} from '../../src/data/maps/confirmedRoute';
import {FlightItineraryCard} from './CheckFlight';
import {flightSourceAction} from './ProjectNoteFlights';
import {ConfirmedRouteCard} from './ConfirmedRouteCard';
import { DrivingRouteCard } from './DrivingRouteCard';
import { drivingRouteStory } from '../../src/data/maps/drivingRouteStory';
import { itineraryDrivingSections } from '../../src/data/maps/itineraryDrivingCards';
import type { KnowledgeNote, KnowledgeLibrary } from '../../src/data/knowledgeNotes';
import type { Snapshot } from '../../src/data/types';
import { chapterView, guideSourceHash, isGuidePhoto, readGuidePhoto, saveGuideChapter, type GuideFigure } from './projectGuideEdits';
import type { GuideChapter } from './projectSpaceGuideData';
import type { ProjectCollectionItem } from './projectSpaceCollectionData';

interface ChapterProps {
  snapshot:Snapshot;chapter:GuideChapter;onOpenWorkflow?:(id:string,itemId?:string)=>void;
  onLog?:(id:string)=>void;material?:ProjectCollectionItem;onOpenMaterial?:(id:string)=>void;
}
function Sources({chapter,material,onOpenWorkflow,onOpenMaterial}:ChapterProps) {
  if (!chapter.tasks.length && !material) return null;
  return <footer className="qsg-sources"><span>来源</span>{chapter.tasks.map(task=>task.archived
    ? <span className="qsg-chip" data-kind="archive" key={task.key}><Icon name="box" size={13}/>{task.title} · 已归档</span>
    : !onOpenWorkflow ? <span className="qsg-chip" data-kind="task" key={task.key}><Icon name="check-square" size={14}/>{task.title}</span>
    : <button className="qsg-chip" data-kind="task" type="button" key={task.key} onClick={()=>onOpenWorkflow(task.id,task.itemId)}>
      <Icon name="check-square" size={14}/>{task.title}<Icon name="chevron-right" size={12}/></button>)}
    {material && (onOpenMaterial ? <button className="qsg-chip" type="button" data-kind="material" onClick={()=>onOpenMaterial(material.id)}>
      <Icon name="bookmark" size={14}/>{material.title}<Icon name="chevron-right" size={12}/></button> :
      <span className="qsg-chip" data-kind="material"><Icon name="bookmark" size={14}/>{material.title}</span>)}</footer>;
}

type GuideContentProps=Pick<ChapterProps,'chapter'|'snapshot'> & {text:string;omit?:string;template?:OutcomeNoteTemplate};
export function GuideContent(props: GuideContentProps) {
  const {snapshot,chapter}=props;
  const source=chapter.tasks.length===1 && chapter.tasks[0];
  const html=!!chapter.confirmedBriefing || chapter.attachments?.some(isHtmlDocument) ||
    props.template==='briefing' && /^\s*(?:<!doctype html|<html)/i.test(props.text);
  const branch=useMemo(()=>html && source && !source.archived && !snapshot.tasks[source.id]?.manualClosure ?
    buildProjectBranches(snapshot).find(item=>item.taskId===source.id && item.itemId===source.itemId) : undefined,
    [html,source,snapshot]);
  if(!branch)return <GuideContentBody {...props}/>;
  const sourceSession=chapter.sessionId ? {sessionId:chapter.sessionId,runId:chapter.confirmedBriefing?.runId} : undefined;
  return <TaskReportAnnotationThread branch={branch} resultId={chapter.replyRoundId ?? chapter.id} source={sourceSession}>
    <GuideContentBody {...props}/>
  </TaskReportAnnotationThread>;
}

function GuideContentBody({chapter,snapshot,text,omit,template}:GuideContentProps) {
  const files=chapter.attachments??[];
  const rest=files.filter(file=>file.id!==omit),previews=chapter.outputId?rest.filter(isVisualDocument):[];
  const other=rest.filter(file=>!previews.includes(file));
  const htmlFile=template==='briefing' ? previews.find(isHtmlDocument) : undefined;
  const preview=(file:typeof files[number])=><OutputPreview key={file.id} projectId={snapshot.project.id} outputId={chapter.outputId!} file={file}
    initialOpen={file===htmlFile} publishedAttachment={chapter.publishedAttachment}/>;
  if(chapter.confirmedBriefing){
    const {files,runId}=chapter.confirmedBriefing;
    return <>{files.map((file,index)=><AttachmentPreview key={JSON.stringify([runId,file.path])} runId={runId} attachment={file} initialOpen={index===0}/>)}
      <details className="qd-delivery-provenance"><summary>查看回复说明</summary><ResultContent text={text}/></details></>;
  }
  return <>
    {htmlFile && preview(htmlFile)}
    {text && <OutputPictures.Provider value={chapter.outputId?{projectId:snapshot.project.id,outputId:chapter.outputId,files,publishedAttachment:chapter.publishedAttachment}:undefined}>
      <ResultContent text={text} template={template} title={chapter.title}/>
    </OutputPictures.Provider>}
    {previews.filter(file=>file!==htmlFile).map(preview)}
    {(!!chapter.links?.length||other.length>0) && <OutputAssets projectId={snapshot.project.id} report={{...chapter,attachments:other}}/>}
  </>;
}

export function PendingGuideContent(props:ChapterProps) {
  return <><GuideContent {...props} text={props.chapter.text}/><Sources {...props}/></>;
}

interface EditProps {initialTemplate?:'management'|'notebook';fixedTitle?:boolean;library:KnowledgeLibrary;chapter:GuideChapter;project:Snapshot['project'];entry:ReturnType<typeof chapterView>;materials:Map<string,ProjectCollectionItem>;onDone:()=>void}
export function ChapterEditor({initialTemplate,chapter,project,entry,materials,library,onDone,fixedTitle}:EditProps) {
  const [sourceHash]=useState(()=>guideSourceHash(chapter)),[edition]=useState(chapter.outcome?.id);
  const [comparing,compare]=useState(false);
  const [base]=useState(entry),[title,setTitle]=useState(entry.title),[text,setText]=useState(entry.text);
  const [figure,setFigure]=useState<GuideFigure|null|undefined>(entry.edit?.figure),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const changed=!!initialTemplate&&library.notes.some(n=>n.id===analysisNoteId(project.id)&&(n.projectOutcome||n.projectOutcomeDraft))||sourceHash!==guideSourceHash(chapter)||edition!==chapter.outcome?.id||entry.revision!==base.revision;
  const uploadRef=useRef<HTMLInputElement>(null);
  const displayFigure=figure===undefined?base.figure:figure;
  async function upload(file:File) {
    setBusy(true);setError('');
    try {setFigure({url:await readGuidePhoto(file),caption:''});}
    catch(e){setError(e instanceof Error?e.message:'配图读取失败。');}
    finally {setBusy(false);}
  }
  async function save() {
    if(busy)return;
    setBusy(true);setError('');
    try {
      if (changed) throw Error('章节原件有更新，请保留修改，重新打开编辑。');
      await saveGuideChapter(project,base.key,base.revision,{title,text,figure,sourceHash},edition,initialTemplate);
      onDone();
    } catch(e){setError(e instanceof Error?e.message:'章节保存失败。');setBusy(false);}
  }
  return <form className="qsg-editor qd-form-fields" aria-label="编辑章节" aria-busy={busy} onSubmit={e=>{e.preventDefault();void save();}}>
    {changed&&<p role="status">另一处已更新，修改仍在这里。请复制需要保留的文字，再打开新版。</p>}
    {(chapter.outcome||initialTemplate)&&<div className="qsg-compare-actions">
      <button type="button" disabled={busy} aria-pressed={comparing} onClick={()=>compare(value=>!value)}>
        <Icon name={comparing?'pencil':'list-bullets'} size={15}/>{comparing?'继续编辑':initialTemplate?'预览笔记':'预览与对照'}</button>
      {changed&&<button type="button" onClick={()=>navigator.clipboard.writeText(title+'\n\n'+text)
        .then(()=>setError('已复制当前修改。'),()=>setError('请在编辑区选中文字后复制。'))}>复制修改</button>}
    </div>}
    {comparing?<div className="qsg-compare" aria-label="对照修改">
      {!initialTemplate&&<section><small>{chapter.outcome?.manual?'最初的手稿':'当前整理稿'}</small><h4>{chapter.title}</h4><AgentAnswerMarkdown text={chapter.text}/></section>}
      <section><small>我的修改</small><h4>{title}</h4><AgentAnswerMarkdown text={text}/></section>
    </div>:<>
    {!fixedTitle && <label>{initialTemplate?'笔记标题':'章节标题'}<input value={title} disabled={busy} required maxLength={chapter.outcome||initialTemplate?160:undefined} autoFocus={!initialTemplate} onChange={e=>setTitle(e.target.value)}/></label>}
    <label>正文<textarea aria-label="正文" placeholder={initialTemplate?'写下项目目标、当前结论和待核对的依据…':undefined} autoFocus={fixedTitle||!!initialTemplate} rows={8} value={text} disabled={busy} onChange={e=>setText(e.target.value)}/></label>
    {displayFigure && <div className="qsg-editor-photo"><img src={displayFigure.url} alt="当前章节配图"/><label>图片说明
      <input value={displayFigure.caption} disabled={busy} onChange={e=>setFigure({...displayFigure,caption:e.target.value})}/></label></div>}
    {displayFigure && materials.size>0 && <label>配图来源
      <select className="qd-select" value={displayFigure.materialId??''} disabled={busy} onChange={e=>setFigure({...displayFigure,materialId:e.target.value||undefined})}>
        <option value="">选择项目资料（可选）</option>{Array.from(materials.values(),item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>}
    <div className="qsg-editor-media"><button type="button" disabled={busy} title={displayFigure?'更换配图':'上传配图'} aria-label={displayFigure?'更换配图':'上传配图'} onClick={()=>uploadRef.current?.click()}><Icon name="picture" size={17}/></button>{displayFigure && <button type="button" disabled={busy} title="移除配图" aria-label="移除配图" onClick={()=>setFigure(null)}><Icon name="trash" size={17}/></button>}
      <GuidePictureChoices materials={materials} library={library} busy={busy} onBusy={setBusy} onChoose={setFigure} onError={setError}/>
      <input type="file" hidden ref={uploadRef} accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void upload(file);
      }}/></div></>}
    {error && <p role="alert">{error}</p>}
    <footer><button type="button" disabled={busy} onClick={onDone}>取消</button>
      <button className="qsg-primary" type="submit" disabled={busy||!title.trim()||changed||!!initialTemplate&&!text.trim()}>{busy?'处理中…':initialTemplate?'保存笔记':'保存章节'}</button></footer>
  </form>;
}

interface ItineraryVisitsProps {
  dayCard?:import('../../src/data/maps/dayRoute').DayRouteCard;
  onFlight?:(item:TripItem,seed?:Record<string,string>)=>void;onRetryDay?:()=>Promise<void>;items:TripItem[];onConfirmRoute?:(item:TripItem,route:AtlasRouteInput)=>Promise<boolean>;onLocate?:(point:GoogleNotePoint,scope?:GoogleNoteRoute)=>void;onOverview?:(scope:GoogleNoteRoute)=>void}
function ItineraryVisits({items,project,onOpenWorkflow,onFlight,onConfirmRoute,onLocate,onOverview,dayCard,onRetryDay}:ItineraryVisitsProps & {project:string;onOpenWorkflow?:(taskId:string)=>void}) {
  const [confirming,setConfirming]=useState<string>();
  if(!items.length)return <p className="qsg-empty-day">这一天还没有安排。</p>;
  const dayScope=dayCard && atlasNoteMap(dayCard.route);
  return <>{dayCard && dayScope && <section className="qsg-day-route" aria-label="当天路线">
    {dayCard.status==='ready' && dayCard.artwork ? <ConfirmedRouteCard route={dayCard.route} artwork={dayCard.artwork}
      onFocus={onLocate} onOverview={onOverview}
      onRestore={onRetryDay && (async()=>{await onRetryDay();return true;})}/> :
      <p role="status">{dayCard.status==='pending'?<InlineAiStatus state="researching" label="正在查询当天路线并生成插画…" announced/>:dayCard.issue}
        {dayCard.status==='error' && onRetryDay && <button type="button" className="qtrip-sub" onClick={onRetryDay}>重试当天路线</button>}</p>}
  </section>}
  <ol className="qsg-visits">{items.map(item=>{
    const editFlight=onFlight && ((seed?:Record<string,string>)=>onFlight(item,seed));
    if(item.flight && !item.routeAtlas)return <li key={item.id}><FlightItineraryCard fields={item.flight} actions={flightSourceAction(item.flight,onOpenWorkflow)} onEdit={editFlight}/></li>;
    const title=itineraryDisplayText(item.title).trim();
    const body=atlasDisplayText(itineraryDisplayText(item.body)).trim();
    const map=tripItemMap(item);
    const sections=itineraryDrivingSections(body===title ? '' : body,map);
    const confirmed=item.routeAtlas;
    const confirmedMap=confirmed && atlasNoteMap(confirmed.route);
    const itemScope:GoogleNoteRoute|undefined=confirmedMap ?? sections.find(section=>section.drive)?.drive?.route ?? map;
    const locate=onLocate && ((point:GoogleNotePoint)=>onLocate(point,itemScope));
    const atlas=confirmed ? <ConfirmedRouteCard route={confirmed.route} artwork={confirmed.artwork}
      onFocus={onLocate} onOverview={onOverview} onRestore={onConfirmRoute && (()=>onConfirmRoute(item,confirmed.route))}/> : undefined;
    const routeSection=sections.findIndex(section=>section.drive);
    const draft=!item.routeAtlas && onConfirmRoute && inferAtlasRoute(title,item.body,map);
    const itineraryPlaces=locate && {stops:itemScope?.stops ?? [],onLocate:locate};
    const image=item.images[0];
    const embedded=image?.url && urlImages(body).some(other=>other.url===image.url);
    return <li key={item.id}>
      <div className="qsg-visit-copy"><h4><TravelStopLabel label={title} stops={itemScope?.stops} route={!!map?.legs?.length || !!itemScope?.to} onLocate={locate}/></h4>
        {item.visitTime && <small><Icon name="clock" size={12}/>{item.visitTime.start} · {item.visitTime.minutes} 分钟</small>}
        {draft && <button type="button" className="qtrip-sub" disabled={!!confirming} onClick={async()=>{
          setConfirming(item.id);
          try {await onConfirmRoute?.(item,draft);}finally{setConfirming(undefined);}
        }}>{confirming===item.id?'正在生成插画…':'确认路线并生成插画'}</button>}
        {sections.map(({text,drive},index)=>{
          const content=text && <ResultContent key={index} text={text} itineraryPlaces={itineraryPlaces}/>;
          if(!drive)return content;
          const {story,absorbed}=drivingRouteStory(drive.route,text,body);
          if(atlas){
            const onPlate=absorbed&&story.asset&&story.asset===confirmed?.artwork.registeredPlate;
            return <Fragment key={index}>{!onPlate&&content}{index===routeSection && atlas}</Fragment>;
          }
          return <DrivingRouteCard key={index} {...drive} story={story} description={absorbed ? undefined : content}
            onFocus={onLocate && (point=>onLocate(point,drive.route))} onOverview={onOverview && (()=>onOverview(drive.route))}/>;
        })}
        {routeSection<0 && atlas}
        {item.flight ? <FlightItineraryCard fields={item.flight} actions={flightSourceAction(item.flight,onOpenWorkflow)} onEdit={editFlight}/> :
          confirmed?.route.legs.some(leg=>leg.mode==='flight') && editFlight && <button type="button" className="qsg-inline-action" onClick={()=>editFlight()}><Icon name="airplane" size={15}/>找航班</button>}
      </div>
      {(image || tripCoverPoint(item)) && !embedded && <figure className="qsg-visit-photo"><ItemPicture item={item} project={project}/></figure>}
    </li>;
  })}</ol></>;
}

interface Props extends ChapterProps {template:OutcomeNoteTemplate;library:KnowledgeLibrary;note?:KnowledgeNote;versionId?:string;headingId:string;index:number;itinerary?:ItineraryVisitsProps & {onEdit?:()=>void};materialById:Map<string,ProjectCollectionItem>}
export function ProjectGuideChapter({template,library,note,versionId,headingId,index,itinerary,materialById,...props}:Props) {
  const {chapter,snapshot}=props;
  const entry=chapterView(note,versionId,chapter);
  const [editing,setEditing]=useState(false),[original,setOriginal]=useState(false);
  const editTrigger=useRef<HTMLButtonElement>(null);
  const title=original?chapter.title:entry.title,text=original?chapter.text:entry.text;
  const figure=original?entry.figure:entry.displayFigure;
  const pinned=entry.edit?.sourceEdition;
  const newer=!!pinned&&pinned.id!==chapter.outcome?.id;
  const photo=figure && isGuidePhoto(figure.url) ? figure : undefined;
  const file=!photo && (original || entry.edit?.figure!==null) && chapter.outputId
    ? chapter.attachments?.find(file=>/^image\/(?:png|jpe?g|webp|gif)$/i.test(file.type) && !text.includes(file.id) && !text.includes(file.name)) : undefined;
  const done=()=>{setEditing(false);setOriginal(false);requestAnimationFrame(()=>editTrigger.current?.focus({preventScroll:true}));};
  return <article className={'qsg-chapter'+(index%2?' qsg-reverse':'')} aria-labelledby={headingId} data-illustrated={!!photo||!!file}>
    {chapter.confirmedBriefing && <small className="qsg-edit-state">已确认汇报</small>}
    <header className="qsg-chapter-head"><h3 className={itinerary ? undefined : guideTitleFont(title)} id={headingId} tabIndex={-1}>{title}</h3>
      {itinerary ? itinerary.onEdit && <div><button type="button" className="qsg-inline-action" onClick={itinerary.onEdit}><Icon name="pencil" size={14}/>编辑行程</button></div> :
        !editing && <div>{entry.edit && <button onClick={()=>setOriginal(!original)}>{original?'查看编辑稿':chapter.outcome?.manual?'查看初稿':chapter.outcome?'查看整理稿':'查看原件'}</button>}
        <button type="button" ref={editTrigger} aria-label={'编辑章节「'+entry.title+'」'} onClick={()=>{setOriginal(false);setEditing(true);}}>
          <Icon name="pencil" size={14}/>编辑</button></div>}</header>
    {itinerary ? <>
      {text && <div className="qsg-body qsg-day-details"><AgentAnswerMarkdown text={text}/></div>}
      {(!text || itinerary.items.length>0) && <ItineraryVisits onOpenWorkflow={props.onOpenWorkflow} onFlight={itinerary.onFlight} dayCard={itinerary.dayCard} onRetryDay={itinerary.onRetryDay} items={itinerary.items} project={snapshot.project.id} onConfirmRoute={itinerary.onConfirmRoute} onLocate={itinerary.onLocate} onOverview={itinerary.onOverview}/>}
    </> : editing ? <ChapterEditor library={library} chapter={chapter} project={snapshot.project} entry={entry} materials={materialById} onDone={done}/> : <>
      {entry.edit && <small className="qsg-edit-state">{original?(chapter.outcome?.manual?'最初的手稿':chapter.outcome?'Agent 整理稿':versionId?'发布原件':chapter.confirmedBriefing?'确认回复原件':'验收原件')
        :newer?(pinned?.manual?'手写稿 · Agent 已整理，可切换核对':'编辑稿 · Agent 已更新，正文与引用保留在原版本'):'章节编辑稿'}</small>}
      <div className="qsg-spread"><div className="qsg-body">{chapter.outcome ? <ProjectOutcomeContent
          reader={!versionId&&props.onOpenWorkflow&&template!=='travel'?{snapshot,onTask:props.onOpenWorkflow,report:title,
            edition:(!original&&pinned?pinned:chapter.outcome).id,sources:(!original&&pinned?pinned:chapter.outcome).sources}:undefined}
          sources={(!original&&pinned?pinned:chapter.outcome).sources} onLog={props.onLog} text={text} onTask={props.onOpenWorkflow} onMaterial={props.onOpenMaterial}/> : <GuideContent template={template} chapter={chapter} snapshot={snapshot} text={text} omit={file?.id}/>}</div>
        {(photo||file) && <figure data-uncropped={photo?.fullFrame || undefined}>{photo?<img src={photo.url} alt={photo.caption} loading="lazy"/>:
          <StoredPicture projectId={snapshot.project.id} outputId={chapter.outputId!} file={file!} publishedAttachment={chapter.publishedAttachment}/>}
          {(photo?.caption||file?.name) && <figcaption>{photo?.caption||file?.name}</figcaption>}</figure>}</div>
      <Sources {...props} material={figure?.materialId?materialById.get(figure.materialId):undefined}/>
    </>}
    {!!chapter.pictureIds?.length && <OutcomePictures snapshot={snapshot} library={library} ids={chapter.pictureIds}/>}
  </article>;
}
