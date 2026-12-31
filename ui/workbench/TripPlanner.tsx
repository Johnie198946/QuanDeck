import { LoadingState } from '../../src/components/ui/LoadingState';
import {workspaceNoteTemplate} from './projectSpaceGuideData';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon} from '../../src/components/ui/Icon';
import {TravelStopLabel,placeIcon} from '../../src/components/ui/TravelStopLabel';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import {saveOutputFile} from '../../src/data/outputFiles';
import type {Snapshot} from '../../src/data/types';
import {MAX_TRIP_DAYS,applyTripSource,hasTripDays,newTripDay,newTripItem,tripItemPlaces,tripCardStops,type TripItem,type TripPlan,type TripSource,type TripTarget} from '../../src/data/tripPlan';
import {collectMissingTripPhoto} from '../../src/data/maps/tripCoverPhotos';
import {tripAfterEdit,tripWithCollection} from './tripCollectionGuide';
import {linkedTripNote,projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import {readTripPlan,saveTripPlan} from './tripPlanStore';
import {collectionTripSource,isTripMaterial,getProjectSpaceCollection} from './projectSpaceCollectionData';
import {ReplyResourceImage} from '../../src/components/results/ReplyResourcePreview';
import {rehypeReplyPhotos} from '../../src/components/results/rehypeReplyPhotos';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {ResultContent} from '../../src/components/results/ResultDocument';
import {MediaRowButton} from '../../src/components/ui/MediaRowButton';
import {ItemPicture,transitTitle} from './TripItemPicture';
import type {CollectedReply} from './ProjectCollectionDrawer';
import {TripItemEditor,type TripItemDraft} from './TripItemEditor';
import {tripItemMap} from '../../src/data/maps/tripMapData';
import {dayMapRoute,tripMapOverview} from '../../src/data/maps/studioRoute';
import {routeOptions} from '../../src/data/maps/itineraryMap';
import {SavedDirectionsMap} from './TaskResultRouteMap';
import {FigureCode} from '../../src/components/runtime/FigureCode';
import {TripMap} from './TripMap';
import {TripCalendar} from './TripCalendar';
import {CheckFlightDialog,FlightItineraryCard} from './CheckFlight';
import {flightSearchSeed} from '../../src/data/maps/confirmedRoute';
import {nextDate} from '../../src/data/timeline';
import {TripHeader,TripMapIcon,type TripView} from './TripHeader';
import {TripSortableRows} from './TripSortableRows';
import {TripScheduleControl} from './TripScheduleControl';
import {extendTripDates,tripDayLabel} from '../../src/data/tripSchedule';
import {FlightTripDates} from './FlightSearchForm';
import {ProjectSpaceGuide} from './ProjectSpaceGuide';
import type {GoogleNotePoint} from '../../src/integration/desktop';
import './trip-planner.css';

const drafts=new Map<string,TripItemDraft>();
const itemsIn=(plan:TripPlan,id:string)=>id==='ideas'?plan.ideas:plan.days.find(day=>day.id===id)?.items;
function setItems(plan:TripPlan,id:string,items:TripItem[]):TripPlan {
  if(id==='ideas')return {...plan,ideas:items};
  if(!plan.days.some(day=>day.id===id))throw Error('此日期已更新，请重新选择。');
  return {...plan,days:plan.days.map(day=>day.id===id?{...day,items}:day)};
}
function distanceBetween(from:TripItem,to:TripItem) {
  const a=tripItemPlaces(from).at(-1), b=tripItemPlaces(to)[0];
  if(!a||!b)return;
  const rad=Math.PI/180;
  const hav=Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  const meters=12742000*Math.asin(Math.sqrt(Math.min(1,hav)));
  return meters<1000 ? Math.round(meters)+' 米' : new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(meters/1000)+' 公里';
}
const timePrefix=/^(凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|晚上|夜间|全天|\d{1,2}[:：]\d{2}(?:\s*[–—~-]\s*\d{1,2}[:：]\d{2})?)[\s·—–|:：-]+(.+)$/u;
const lodgingNote=(item:TripItem)=>!item.images.length && /^(?:住宿[：:]|宿于|住在|staying at\b)/iu.test(item.title);
function ItemLabel({item,stops}:{item:TripItem;stops:GoogleNotePoint[]}) {
  const label=item.title.replace(/\[([^\]]+)\]\(https?:\/\/[^\s]+\)/g,'$1');
  const timed=timePrefix.exec(label);
  const time=item.visitTime?.start ?? timed?.[1] ?? timePrefix.exec(item.body.trim().replace(/^[-*+]\s+/,''))?.[1];
  const title=timed?.[2]??label;
  return <span className="qtrip-row-copy"><strong><TravelStopLabel label={title} stops={stops} route={!!item.map?.legs?.length}/></strong><small>
    {time&&<span><Icon name="clock" size={13}/>{time}</span>}
    {stops.map((place,i)=>{
      const area=place.address?.startsWith(place.label) ? place.address.slice(place.label.length).replace(/^[\s,，·-]+/u,'') : place.address;
      return <span key={place.placeId || place.label+i} className="qtrip-place-chip" title={place.address || place.label}>
        <Icon name={placeIcon(place.kind,place.label)} size={13}/>{place.label}{area && <span className="qtrip-place-address"> · {area}</span>}
      </span>;
    })}
  </small></span>;
}
export function TripPlanner({snapshot,entry,pendingSource,onClose,onBack,initialDestination,placement='drawer',heading,navigation,mapButtonHost,onOpenWorkflow,onOpenMaterial}:{
  snapshot:Snapshot;entry:CollectedReply|null;pendingSource?:TripSource;onClose?:()=>void;onBack?:()=>void;initialDestination?:string;placement?:'drawer'|'project'|'note'|'note-calendar';heading?:ReactNode;mapButtonHost?:HTMLElement|null;
  navigation?:{view?:TripView;onChange:(next:TripView,current:TripView)=>void};
  onOpenWorkflow?:(taskId:string,itemId?:string)=>void;onOpenMaterial?:(id:string)=>void;
}) {
  const embedded=placement!=='drawer';
  const calendarOnly=placement==='note-calendar';
  const project=snapshot.project.id,name=snapshot.project.name;
  const {library,error:loadError,ready}=useKnowledgeLibrary();
  const stored=useMemo(()=>readTripPlan(library,project,name),[library,project,name]);
  const [saved,setSaved]=useState<TripPlan>();
  const persisted=saved && saved.revision>stored.revision?saved:stored;
  const collection=useMemo(()=>getProjectSpaceCollection(library,project,snapshot),[library,project,snapshot]);
  const panelId=useId();
  const scroll=useRef<HTMLDivElement>(null);
  const [activeTab,setActiveTab]=useState<TripView>(()=>(drafts.get(project)?.from ?? initialDestination)==='ideas'?'ideas':'itinerary');
  const view=calendarOnly?'calendar':navigation?.view ?? activeTab;
  function setView(next:TripView) {
    setActiveTab(next);
    if(next!==view)navigation?.onChange(next,view);
  }
  const [distances,setDistances]=useState(true);
  const sources=useMemo(()=>{
    const all:TripSource[]=collection.filter(isTripMaterial).map(collectionTripSource);
    if(entry && !all.some(s=>s.id===entry.id))all.unshift({id:entry.id,title:entry.savedName??entry.title,text:entry.text,images:entry.images??[]});
    if(pendingSource)return [pendingSource,...all.filter(s=>s.id!==pendingSource.id)];
    return all;
  },[collection,entry,pendingSource]);
  const travel=useMemo(()=>workspaceNoteTemplate(snapshot,collection,persisted.revision>0)==='travel',[snapshot,collection,persisted.revision]);
  const plan=useMemo(()=>travel
    ? tripWithCollection(persisted,collection.filter(isTripMaterial).map(collectionTripSource)) : persisted,[travel,collection,persisted]);

  useEffect(()=>{
    if(travel)for(const item of [...plan.ideas,...plan.days.flatMap(day=>day.items)])collectMissingTripPhoto(item);
  },[travel,plan]);

  const [form,setForm]=useState<TripItemDraft|undefined>(()=>calendarOnly?undefined:drafts.get(project));
  const [flight,setFlight]=useState<{dayId:string;item?:TripItem;seed?:Record<string,string>}>();
  const daySelection=useId();
  const [rename,setRename]=useState<{key:string;value:string;original:string}>();
  const [editingDays,setEditingDays]=useState(()=>!!drafts.get(project) && drafts.get(project)?.from!=='ideas');
  const readingDays=travel && view==='itinerary' && !editingDays && !form && !rename;
  function editDays(dayId?:string) {
    setReadingEdition(false);setEditingDays(true);
    if(!dayId)return;
    openDestination(dayId);
    requestAnimationFrame(()=>{
      const group=document.getElementById(panelId+dayId);
      group?.querySelector<HTMLButtonElement>('.qtrip-toggle')?.focus({preventScroll:true});
      group?.scrollIntoView({block:'nearest'});
    });
  }
  const [sourceId,setSourceId]=useState<string|undefined>(pendingSource?.id);
  const [target,setTarget]=useState('ideas');
  const [mapScope,setMapScope]=useState<'all'>();
  const [closedMaps,setClosedMaps]=useState<Set<string>>(()=>new Set());
  const [hasOpenedOverview,setHasOpenedOverview]=useState(false);
  const [readingEdition,setReadingEdition]=useState(false);
  const [mapSelection,setMapSelection]=useState<{dayId:string;point?:GoogleNotePoint;revision:number}>();
  const [fullTrip,setFullTrip]=useState(false);
  const activeDay=plan.days.find(day=>day.id===mapSelection?.dayId) ?? plan.days[0];
  const overviewOpen=mapScope==='all';
  const readingDay=readingDays && !readingEdition ? activeDay : undefined;
  const mapDay=overviewOpen&&!fullTrip ? readingDay : undefined;
  const options=routeOptions(plan,(linkedTripNote(library,project)??projectTripNote(library,project))?.studio);
  const scheduled=plan.days.flatMap(day=>day.items);
  const tripRoute=readingDay&&!fullTrip?dayMapRoute(readingDay.items,plan.days.indexOf(readingDay),options):
    view==='ideas'?undefined:tripMapOverview(plan.days,[],options);
  // Keep the live iframe and its pending request attached when closing the reading map.
  const keepOverview=overviewOpen || (hasOpenedOverview && !!readingDay);
  function openOverview() {
    setHasOpenedOverview(true);
    setMapScope('all');
  }
  function showDay(dayId:string,point?:GoogleNotePoint) {
    openOverview();setFullTrip(false);
    setMapSelection(previous=>({dayId,point,revision:(previous?.revision ?? 0)+1}));
  }
  const [confirm,setConfirm]=useState<{title:string;text:string;label:string;save:()=>Promise<boolean>}>();
  const [note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [dayOpen,setDayOpen]=useState<Map<string,boolean>>(()=>{
    const group=drafts.get(project)?.from ?? initialDestination;
    return group && group!=='ideas' ? new Map([[group,true]]) : new Map();
  });
  const [expanded,setExpanded]=useState<string>();
  const source=sources.find(s=>s.id===sourceId);
  const allItems=[...plan.ideas,...plan.days.flatMap(day=>day.items)];
  const places=allItems.flatMap(tripItemPlaces);
  useEffect(()=>{
    if(pendingSource){setView(hasTripDays(pendingSource.text)?'itinerary':'ideas');setSourceId(pendingSource.id);setTarget(hasTripDays(pendingSource.text)?'days':'ideas');setNote('');}
  },[pendingSource]);
  function draft(next?:TripItemDraft) {
    if(next){drafts.set(project,next);if(!form && !next.original)scroll.current?.scrollTo({top:0});}else drafts.delete(project);
    setForm(next);setError('');setNote('');
  }
  async function persist(change:(p:TripPlan)=>TripPlan|Promise<TripPlan>,message:string) {
    if(lock.current||!ready||loadError)return false;
    lock.current=true;setBusy(true);setError('');setNote('');
    try {
      const next=await change(plan);
      if(next===plan){setNote('这份内容已收录。');return true;}
      const result=await saveTripPlan(project,name,tripAfterEdit(persisted,plan,next));setSaved(result);setNote(message);return true;
    } catch(e){setError(e instanceof Error?e.message:'暂时无法保存旅行攻略。');return false;}
    finally{lock.current=false;setBusy(false);}
  }
  function chooseFlight(dayId:string,item?:TripItem,seed?:Record<string,string>) {
    document.getElementById(daySelection)?.hidePopover();
    setError('');
    setFlight({dayId,item,seed});
  }
  async function saveFlight(fields:Record<string,string>) {
    if(!flight)return false;
    const {dayId,item:original}=flight;
    const ok=await persist(current=>{
      const group=itemsIn(current,dayId);
      if(!group)throw Error('这一天已被移除，请重新选择日期。');
      const title=[fields.from,fields.to].filter(Boolean).join(' → ') || fields.title || '航班';
      if(!original)return setItems(current,dayId,[...group,{...newTripItem(title),flight:fields}]);
      const stored=group.find(item=>item.id===original.id);
      if(!stored || JSON.stringify(stored.flight)!==JSON.stringify(original.flight))throw Error('航班已被更新或移动，请重新打开。');
      return setItems(current,dayId,group.map(item=>item===stored?{...stored,title:stored.routeAtlas?stored.title:title,flight:fields}:item));
    },'航班已保存');
    if(ok)setFlight(undefined);
    return ok;
  }
  function openDestination(id:string) {
    setView(id==='ideas'?'ideas':'itinerary');
    setDayOpen(previous=>new Map(previous).set(id,true));
  }
  function changeView(next:TripView) {
    setReadingEdition(false);setEditingDays(false);
    setView(next);
    setMapScope(undefined);
    setHasOpenedOverview(false);
    setNote('');
    scroll.current?.scrollTo({top:0});
  }
  async function saveEntry(confirmedItem:TripItem) {
    if(!form)return;
    const data={...form,item:confirmedItem};
    const ok=await persist(async current=>{
      const original=itemsIn(current,data.from)?.find(i=>i.id===data.item.id);
      if(data.original && JSON.stringify(original)!==JSON.stringify(data.original))throw Error('原条目已在其他窗口更新。请取消后重新打开。');
      if(!itemsIn(current,data.to))throw Error('目标日期已变化，请选择新的日期。');
      const images=[...data.item.images];
      for(const upload of data.uploads)images.push({name:upload.name,file:await saveOutputFile(project,upload,true),storageId:project});
      const item={...data.item,title:data.item.title.trim(),images};
      if(original && data.from===data.to)return setItems(current,data.to,itemsIn(current,data.to)!.map(i=>i.id===item.id?item:i));
      const moved=original?setItems(current,data.from,itemsIn(current,data.from)!.filter(i=>i.id!==item.id)):current;
      return setItems(moved,data.to,[...itemsIn(moved,data.to)!,item]);
    },'条目已保存在本机');
    if(ok){drafts.delete(project);setForm(undefined);openDestination(data.to);}
  }
  async function importSource(from:TripSource,destination:string) {
    const action:TripTarget=destination==='ideas'||destination==='days'||destination==='replace-days'?destination:{dayId:destination};
    const ok=await persist(p=>applyTripSource(p,from,action),'收藏已加入旅行攻略');
    if(ok){setSourceId(undefined);openDestination(destination==='days'||destination==='replace-days'?plan.days[0].id:destination);}
    return ok;
  }
  function runImport() {
    if(!source)return;
    if(target==='replace-days')setConfirm({title:'替换这些日期的安排？',text:'回复中列出的日期会使用新条目，其他日期和待安排素材将保留。',label:'替换日期',save:()=>importSource(source,target)});
    else void importSource(source,target);
  }
  function removeItem(item:TripItem,group:string) {
    setConfirm({title:'从攻略移除这项安排？',text:item.title,label:'移除条目',save:()=>persist(p=>setItems(p,group,(itemsIn(p,group)??[]).filter(i=>i.id!==item.id)),'条目已移除')});
  }
  function reorder(group:string,id:string,beforeId:string|undefined) {
    return persist(p=>{
      const previous=itemsIn(p,group) ?? [];
      const moved=previous.find(row=>row.id===id);
      if(!moved)throw Error('条目已更新，请重新打开。');
      const rows=previous.filter(row=>row.id!==id);
      const index=beforeId===undefined ? rows.length : rows.findIndex(row=>row.id===beforeId);
      if(index<0)throw Error('目标位置已更新，请重新调整。');
      rows.splice(index,0,moved);
      return setItems(p,group,rows);
    },'顺序已保存');
  }
  function openScheduledItem(dayId:string,itemId:string) {
    setEditingDays(true);
    openDestination(dayId);
    setExpanded(itemId);
    requestAnimationFrame(()=>{
      const row=document.getElementById(panelId+dayId)?.querySelector<HTMLButtonElement>(
        '[data-trip-row="'+CSS.escape(itemId)+'"] .qtrip-row');
      row?.focus({preventScroll:true});
      row?.scrollIntoView({block:'center'});
    });
  }
  function itemEditor() {
    return form && <TripItemEditor draft={form} days={plan.days} places={places} project={project} busy={busy}
      onChange={draft} onCancel={()=>draft()} onSave={item=>void saveEntry(item)}/>;
  }
  function openSources(){
    scroll.current?.scrollTo({top:0});
    const next=sources.find(s=>s.id===entry?.id)??sources[0];setSourceId(next?.id??'');setTarget(next && hasTripDays(next.text)?'days':'ideas');setNote('');setError('');
  }
  function renderGroup(key:string,label:string,subtitle:string,items:TripItem[]) {
    const idea=key==='ideas';
    const open=idea || (dayOpen.get(key)??key===plan.days[0]?.id);
    const sequence=!idea&&open&&!overviewOpen&&!closedMaps.has(key)?dayMapRoute(items,plan.days.findIndex(day=>day.id===key),options):undefined;
    return <section className={'qtrip-group'+(idea?' qtrip-ideas':'')} key={key} id={panelId+key} aria-label={label}>
      {!idea&&<header><button type="button" className="qtrip-toggle" aria-expanded={open} onClick={()=>setDayOpen(previous=>new Map(previous).set(key,!open))}><Icon name={open?'chevron-down':'chevron-right'} size={17}/><strong>{label}</strong>
        {subtitle&&<span>{subtitle}</span>}</button>
        <button type="button" className="qtrip-icon" aria-label={'编辑 '+label+' 标题'} title="编辑当日标题" onClick={()=>setRename({key,value:subtitle,original:subtitle})}><Icon name="pencil" size={14}/></button>
        {(sequence||items.some(tripItemMap))&&<button type="button" className="qtrip-day-map qtrip-round" aria-label={(sequence?'收起':'查看')+label+'地图'} title={sequence?'收起当天地图':'查看当天地图'} aria-pressed={!!sequence} onClick={()=>{
          setDayOpen(previous=>new Map(previous).set(key,true));setMapScope(undefined);
          setClosedMaps(previous=>{const next=new Set(previous);if(sequence)next.add(key);else next.delete(key);return next});
        }}><TripMapIcon/></button>}
      </header>}
      {open&&<div className="qtrip-stops">{sequence&&<TripMap items={items} scopeRoute={sequence} defer/>}<TripSortableRows items={items} busy={busy||!!form} expanded={expanded} onMove={(id,before)=>reorder(key,id,before)}>{(item,index)=><>
        {index>0&&!idea&&<div className="qtrip-leg">{distances&&distanceBetween(items[index-1],item)}</div>}
        <div className="qtrip-card" data-stay={!idea&&lodgingNote(item)||undefined}
          onDoubleClick={event=>{
            if(form || busy || !(event.target instanceof Element) || event.target.closest('a,button:not(.qtrip-row),input,[contenteditable=true]'))return;
            draft({item,from:key,to:key,original:item,uploads:[]});
          }}>
        {form?.original && form.item.id===item.id ? itemEditor() : <>
        <MediaRowButton className="qtrip-row" aria-expanded={expanded===item.id} title="双击编辑 · 拖动调整顺序" aria-keyshortcuts="F2 Alt+ArrowUp Alt+ArrowDown"
          onKeyDown={event=>{if(event.key==='F2' && !form && !busy){event.preventDefault();draft({item,from:key,to:key,original:item,uploads:[]});}}}
          onClick={()=>setExpanded(expanded===item.id?undefined:item.id)}
          thumbnail={<span className="qtrip-thumb" data-kind={transitTitle.test(item.title)?'transit':undefined}><ItemPicture item={item} project={project}/></span>}
          trailing={<span className="qtrip-details-pill">{expanded===item.id?'收起':'详情'}</span>}>
          <ItemLabel item={item} stops={tripCardStops(item)}/>
        </MediaRowButton>
        {expanded===item.id&&<div className="qtrip-detail">
          {item.travelerNote&&<p className="qd-trip-memo">我的备注 · {item.travelerNote}</p>}
          {item.body&&(item.images.length>0?<div className="qd-result-prose"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={embedded?[rehypeReplyPhotos]:undefined}
            components={{pre:FigureCode,img:()=>null,a:({href,children})=>href?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<>{children}</>}}>{item.body}</ReactMarkdown></div>:<ResultContent text={item.body}/>)}
          {item.images.length>0&&<div className="qtrip-images">{item.images.map((img,i)=><figure key={img.file?.id??img.url??i}>{embedded && img.url?.startsWith('https://')
            ? <ReplyResourceImage src={img.url} alt={img.name}/> : <><ItemPicture item={item} index={i} project={project} details/><figcaption>{img.name}
            {img.url && /^https?:\/\//i.test(img.url)?<a href={img.url} target="_blank" rel="noreferrer">网络图片 · 查看来源<Icon name="external" size={12}/></a>:
              <span>{item.sourceId?.startsWith('note:')?'来自帮你记 · 本地图片':'本地图片'}</span>}
          </figcaption></>}</figure>)}</div>}
          {item.map?.legs?.length ? <TripMap items={[item]} scopeRoute={idea?undefined:dayMapRoute([item],plan.days.findIndex(day=>day.id===key),options)}/> : <SavedDirectionsMap text={item.body}/>}
          {item.flight && <FlightItineraryCard fields={item.flight} onEdit={seed=>chooseFlight(key,item,seed)}/>}
          {item.sourceTitle&&<p className="qtrip-origin">来自收藏 · {item.sourceTitle}</p>}
          <div className="qtrip-actions"><button type="button" className="qtrip-icon" aria-label={'移除 '+item.title} onClick={()=>removeItem(item,key)}><Icon name="trash" size={15}/></button>
          </div></div>}</>}
      </div></>}</TripSortableRows>
      <div className="qtrip-addrow">{!idea&&<button type="button" className="qtrip-link" disabled={busy||!!form} onClick={()=>draft({item:newTripItem(),from:key,to:key,uploads:[]})}><Icon name="plus" size={15}/>添加条目</button>}
      </div></div>}
    </section>;
  }
  if(!ready||loadError)return <div className="qtrip-body">{onBack&&<button type="button" className="qtrip-sub" onClick={onBack}>返回项目收藏</button>}{loadError ? <p role="alert">{loadError}</p> : <LoadingState>正在读取旅行攻略</LoadingState>}</div>;
  const hasDistances=plan.days.some(day=>day.items.some((item,i)=>i>0&&distanceBetween(day.items[i-1],item)!==undefined));
  const travelGuide=projectTripNote(library,project)?.projectOutcome?.travel;
  const dateControls=<TripScheduleControl plan={plan} guideDays={travelGuide?.dayCount} timeZone={snapshot.project.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone}
    busy={busy||!!form||!!rename} onChange={persist} onScheduled={()=>{if(view==='ideas')changeView('itinerary');}}/>;
  const start=plan.schedule?.startDate;
  const tripDates=start&&plan.schedule?.dayCount ? {
    start,end:nextDate(start,plan.schedule.dayCount-1),
    extend:(from:string,to:string)=>persist(current=>extendTripDates(current,from,to),'行程日期已延长'),
  }:undefined;
  return <FlightTripDates.Provider value={tripDates}><div className="qtrip" data-embedded={embedded || undefined} data-map-overview={mapScope==='all'||undefined} aria-label="旅行攻略编辑器">
    <div className="qtrip-scroll" ref={scroll}>
    {overviewOpen&&readingDay && <nav className="qtrip-day-strip" aria-label="成果目录">
      <button type="button" aria-pressed={fullTrip} onClick={()=>setFullTrip(true)}>全程路线</button>
      {plan.days.map((day,index)=>
      <button type="button" key={day.id} aria-pressed={mapDay?.id===day.id} title={tripDayLabel(plan,index)} onClick={()=>{
        showDay(day.id);
        requestAnimationFrame(()=>scroll.current?.querySelector('.qsg-chapter-head')?.scrollIntoView({block:'start'}));
      }}>Day {index+1}</button>)}</nav>}
    {heading}
    {placement!=='project' && dateControls}
    {!calendarOnly && <TripHeader mapButtonHost={mapButtonHost} showOverview={placement!=='project'} title={plan.title} showTitle={!readingDays} days={plan.schedule?.dayCount ?? (plan.days.length>1 || plan.days.some(day=>day.title || day.items.length) ? plan.days.length : undefined)} ideas={plan.ideas.length} stops={allItems.length-plan.ideas.length} view={view} panelId={panelId}
      busy={busy||!!form||!!rename} mapOpen={mapScope==='all'} onView={changeView} onBack={onBack} onClose={embedded?undefined:onClose} onCollect={openSources}
      onRename={()=>{setRename({key:'title',value:plan.title,original:plan.title});scroll.current?.scrollTo({top:0});}}
      onMap={()=>{if(overviewOpen)setMapScope(undefined);else openOverview();scroll.current?.scrollTo({top:0});}}/>}
    <div className="qtrip-body" role={calendarOnly?undefined:'tabpanel'} aria-label={view==='ideas'?'想去':view==='calendar'?'日历':'行程'} id={panelId}>
    {placement==='project' && <div className="qtrip-plan-dates" hidden={readingDays}>{dateControls}</div>}
    {error&&<p className="qtrip-error" role="alert">{error}</p>}
    {form && !form.original ? itemEditor() :
    rename?<form className="qtrip-editor" onSubmit={async e=>{e.preventDefault();
      const ok=await persist(p=>{if(rename.key==='title'){if(p.title!==rename.original)throw Error('攻略名称已更新，请重新编辑。');return {...p,title:rename.value.trim()};}
        const current=p.days.find(d=>d.id===rename.key);if(!current||current.title!==rename.original)throw Error('日期名称已更新，请重新编辑。');
        return {...p,days:p.days.map(d=>d.id===rename.key?{...d,title:rename.value.trim()}:d)};},'名称已保存');
      if(ok)setRename(undefined);
    }}><label>{rename.key==='title'?'攻略名称':'当日主题'}<input autoFocus required={rename.key==='title'} value={rename.value} onChange={e=>setRename({...rename,value:e.target.value})}/></label>
      <footer>{rename.key!=='title' && plan.days.length>1 && <button type="button" className="qtrip-remove-day" disabled={busy} onClick={()=>setConfirm({
        title:'移除这一天？',text:'这一天的条目将移到待安排，后续天数会重新编号。',label:'移除日期',
        save:async()=>{const ok=await persist(p=>{const day=p.days.find(d=>d.id===rename.key);
          if(!day || p.days.length<=1)throw Error('日期已更新，请重新打开。');
          return {...p,ideas:[...p.ideas,...day.items],days:p.days.filter(d=>d.id!==day.id)};
        },'日期已移除');if(ok)setRename(undefined);return ok;}
      })}>移除这一天</button>}<button className="qtrip-sub" type="button" disabled={busy} onClick={()=>setRename(undefined)}>取消</button><button className="qtrip-primary" disabled={busy || (rename.key==='title'&&!rename.value.trim())}>保存名称</button></footer></form>:
    <>
    {sourceId!==undefined&&<section className="qtrip-import" aria-label="从收藏添加"><header><strong>从收藏添加</strong><button data-qd-dismiss className="qtrip-icon" type="button" aria-label="关闭素材选择" onClick={()=>setSourceId(undefined)}><Icon name="close" size={15}/></button></header>
      {sources.length>0?<><label>素材<select aria-label="选择收藏素材" value={source?.id??''} onChange={e=>{setSourceId(e.target.value);const next=sources.find(s=>s.id===e.target.value);setTarget(next&&hasTripDays(next.text)?'days':'ideas');}}>{!source&&<option value="">选择素材</option>}{sources.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
      {source&&<><details><summary>预览{source.images.length?' · '+source.images.length+' 张图片':''}</summary><div className="qtrip-preview">{source.text||source.title}</div></details>
        <div className="qtrip-import-actions"><label>安排到<select aria-label="安排到" value={target} onChange={e=>setTarget(e.target.value)}><option value="ideas">待安排</option>
          {hasTripDays(source.text)&&<><option value="days">按天追加行程</option>{plan.days.some(d=>d.items.length>0)&&<option value="replace-days">替换所列日期</option>}</>}
          {plan.days.map((d,i)=><option key={d.id} value={d.id}>Day {i+1}{d.title?' · '+d.title:''}</option>)}</select></label><button type="button" className="qtrip-primary" disabled={busy} onClick={runImport}>加入攻略</button></div>
      </>}</>:<p>对话里收藏的文案、图片和分日行程会出现在这里。</p>}
    </section>}
    {view!=='calendar' && <div className="qtrip-summary">{!readingDays && <><h3>{view==='ideas'?'想去':'每日行程'}</h3><span>{view==='ideas'?allItems.length+' 项':plan.days.length+' 天'}</span></>}
      {view==='ideas'&&<button type="button" className="qtrip-sub qtrip-add-idea" disabled={busy||!!form} onClick={()=>draft({item:newTripItem(),from:'ideas',to:'ideas',uploads:[]})}><Icon name="plus" size={15}/>添加候选</button>}
      {view==='itinerary' && travel && !readingEdition && (plan.days.length>1 && !mapDay ? <>
        <button type="button" className="qsg-inline-action" disabled={busy||!!form} popoverTarget={daySelection} aria-haspopup="dialog"><Icon name="airplane" size={15}/>找航班</button>
        <div id={daySelection} popover="auto" className="qnb-menu qtrip-flight-days" role="dialog" aria-label="选择航班所属日期">{plan.days.map((day,index)=>
          <button type="button" key={day.id} onClick={()=>chooseFlight(day.id)}>{tripDayLabel(plan,index)}</button>)}</div>
      </> : <button type="button" className="qsg-inline-action" disabled={busy||!!form||!plan.days.length} onClick={()=>chooseFlight((mapDay??plan.days[0]).id)}><Icon name="airplane" size={15}/>找航班</button>)}
      {view==='itinerary' && travel && <button type="button" className="qsg-inline-action qtrip-mode" disabled={busy||!!form}
        onClick={()=>readingDays ? editDays() : changeView('itinerary')}><Icon name={readingDays?'pencil':'list-bullets'} size={14}/>{readingDays?'编排行程':'返回阅读'}</button>}
      {view==='itinerary'&&!readingDays&&hasDistances&&<button type="button" className="qtrip-distance" role="switch" aria-checked={distances} onClick={()=>setDistances(!distances)}>直线距离<i/></button>}
    </div>}
    {view==='calendar'?<TripCalendar plan={plan} travel={travelGuide} projectId={project} zone={snapshot.project.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone} onChange={persist}/>:view==='ideas'?<>
      {plan.ideas.length>0 && <><h4 className="qtrip-wishlist-heading">待安排 <small>{plan.ideas.length}</small></h4>{renderGroup('ideas','待安排','',plan.ideas)}</>}
      {allItems.length>plan.ideas.length && <section className="qtrip-scheduled" aria-label="已排入行程">
        <h4 className="qtrip-wishlist-heading">已排入行程 <small>{allItems.length-plan.ideas.length}</small></h4>
        <ul>{plan.days.flatMap((day,i)=>day.items.map(item=><li key={day.id+':'+item.id}>
          <MediaRowButton className="qtrip-row" disabled={busy||!!form} onClick={()=>openScheduledItem(day.id,item.id)}
            aria-label={`查看 Day ${i+1} 的${item.title}`}
            thumbnail={<span className="qtrip-thumb"><ItemPicture item={item} project={project}/></span>}
            trailing={<Icon name="chevron-right" size={15}/>}>
            <span className="qtrip-row-copy"><strong><TravelStopLabel label={item.title} stops={tripCardStops(item)} route={!!item.map?.legs?.length}/></strong>
              <small>Day {i+1}{item.visitTime?.start && ' · '+item.visitTime.start}</small></span>
          </MediaRowButton>
        </li>))}</ul>
      </section>}
      {!allItems.length && <p className="qtrip-wishlist-empty">还没有想去的地点。可以添加候选，也可以把地点收藏到这个项目。</p>}
    </>:readingDays
      ? <ProjectSpaceGuide canOrganize={placement==='project'} onFlight={chooseFlight} onConfirmRoute={(dayId,original,route)=>persist(current=>{
          const items=itemsIn(current,dayId);
          const item=items?.find(i=>i.id===original.id);
          if(!items || !item || item.body!==original.body || item.title!==original.title)throw Error('行程已更新，请重新确认。');
          return setItems(current,dayId,items.map(i=>i===item?{...item,routeDraft:route}:i));
        },'路线插画已保存')} template="travel" snapshot={snapshot} tripPlan={plan} splitDayId={mapDay?.id} onChooseEdition={setReadingEdition} onLocate={showDay} onEditDay={editDays}
          onOpenWorkflow={onOpenWorkflow} onOpenMaterial={onOpenMaterial}/>
      : <>{plan.days.map((day,i)=>renderGroup(day.id,tripDayLabel(plan,i),day.title,day.items))}
    <button type="button" className="qtrip-addday" disabled={busy||plan.days.length>=MAX_TRIP_DAYS} onClick={async()=>{const day=newTripDay();if(await persist(p=>({...p,days:[...p.days,day]}),'已添加一天'))openDestination(day.id);}}><Icon name="plus" size={15}/>添加一天</button></>}</>}
    {note&&<p role="status" className="qtrip-feedback">{note}</p>}
    </div></div>
    {keepOverview&&<aside className="qtrip-overview-map" aria-label="全程地图" hidden={!overviewOpen}>
      {readingDay&&<select className="qtrip-map-days" aria-label="切换行程地图" value={fullTrip?'overview':readingDay.id}
        onChange={e=>e.target.value==='overview'?setFullTrip(true):showDay(e.target.value)}>
        <option value="overview">全程路线</option>
        {plan.days.map((day,i)=><option key={day.id} value={day.id}>{tripDayLabel(plan,i)}</option>)}
      </select>}
      <TripMap
      key={fullTrip?'overview':readingDay?.id??'all'} items={view==='ideas'?allItems:tripRoute?readingDay&&!fullTrip?readingDay.items:scheduled:[]}
      scopeRoute={tripRoute}
      camera={!fullTrip&&readingDay?{point:mapSelection?.dayId===readingDay.id?mapSelection.point:undefined,revision:mapSelection?.revision??0}:undefined}
      onFocus={mapDay && (point=>showDay(mapDay.id,point))} onCloseOverview={()=>setMapScope(undefined)}/></aside>}
    {flight && <CheckFlightDialog fields={{...(flight.item?.flight ?? {
      ...flightSearchSeed(flight.item?.routeAtlas?.route),...(plan.schedule?.startDate && flight.dayId!=='ideas' &&
        {date:nextDate(plan.schedule.startDate,plan.days.findIndex(day=>day.id===flight.dayId))})}),...flight.seed}}
      onSave={saveFlight} onClose={()=>setFlight(undefined)}/>}
    {confirm&&<ConfirmDialog destructive title={confirm.title} text={confirm.text} confirmLabel={confirm.label} busy={busy} onClose={()=>setConfirm(undefined)} error={error} onConfirm={()=>void confirm.save().then(ok=>{if(ok)setConfirm(undefined);})}/>}
  </div></FlightTripDates.Provider>;
}
