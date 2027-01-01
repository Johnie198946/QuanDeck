import {placeIcon} from '../../src/data/maps/placeSymbol';
import { LoadingState } from '../../src/components/ui/LoadingState';
import type {GoogleNoteRoute} from '../../src/data/noteMap';
import {createPortal} from 'react-dom';
import {useSidebar} from './studio/StudioInspector';
import {useWritingMode} from './useWritingMode';
import './note-writing.css';
import {latestStays,stayOverview} from '../../src/data/maps/stayOverview';
import {StayNavigation,StaySelectionPanel,type StaySelection} from './StaySelectionPanel';
import {useReadingRoute} from './map/useReadingRoute';
import {noteWorkThreads,workTaskKey} from '../../src/data/projections/noteWorkThreads';
import type {WorkTarget} from './ReadingDetailContext';
import { LoadingDots } from '../../src/components/ui/LoadingDots';
import { preferredReadingLocation, rememberReadingLocation } from './map/noteLocationSession';
import {NoteToolDialog,NoteCalendar} from './NoteToolDialog';
import { FormatGlyph, attachmentFormat } from './collectionPresentation';
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote, NoteChange } from '../../src/data/knowledgeNotes';
import { KNOWLEDGE_FILES } from '../../src/data/knowledgeNotes';
import { markNoteReceiptsRead } from '../../src/data/knowledgeStore';
import { readNoteFilePreview } from '../../src/data/noteFilePreview';
import { downloadOutputFile, fileSize } from '../../src/data/outputFiles';
import { isCommentReceipt, isUnreadReceipt, type ReceiptAnchor } from '../../src/data/noteReceipts';
import type { OutputAttachment, Snapshot } from '../../src/data/types';
import { DocumentContents } from './DocumentContents';
import { Icon } from '../../src/components/ui/Icon';
import { PreviewBody } from '../../src/components/runtime/AttachmentPreview';
import {noteTaskProgress} from '../../src/data/projections/noteTaskProgress';
import { NoteReceiptDetails } from '../../src/components/knowledge/NoteReceiptDetails';
import type { OpenNoteReceipt } from '../../src/components/knowledge/NoteReceiptMarks';
import type { ScheduleProgress } from '../../src/data/scheduleProgress';
import type { ProgressRow } from '../../src/components/knowledge/noteProgressRows';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import type { PictureInfo } from '../../src/data/notePictureGallery';
import { ReadingPictures } from './ReadingPictures';
import {NoteTripGuides,useNoteTrips} from './NoteTripGuides';
import { ReadingDetailContext, ReadingDialogLayer, type ReadingView } from './ReadingDetailContext';
import { ExperienceHint } from './ExperienceHint';
import { ReadingUpdateMarks } from './ReadingUpdateMarks';
import { ReadingAnswerMessage, ReadingUpdateEntry } from './ReadingUpdateEntry';
import { ReadingPlacePicker } from './ReadingPlacePicker';
import { ReadingPlacePanel } from './ReadingPlacePanel';
import {positionMessage, useNoteDeviceLocation} from './map/useNoteDeviceLocation';
import {DeviceLocationMap} from './map/DeviceLocationMap';
import { DocumentMap } from './map/DocumentMap';
import {receiptLinkRoute, receiptMapData} from '../../src/data/maps/receiptMapData';
import {taskResultRoutes} from '../../src/data/taskResultRoutes';
import { documentMapRoutes, mapForLocation, mapRequest, type DocumentMapRoute } from '../../src/data/maps/documentMapRoutes';
import { SplitRouteContext } from './map/SplitRouteContext';
import { linkedPlace, parseItinerary, type ReadingLocation, type SavedItinerary } from '../../src/data/maps/readingPlace';
import { readingTextUpdates, readingUpdates } from './readingUpdates';
import { useNoteCover } from './coverStore';
import { ReadingDrawerResize } from './ReadingDrawerResize';
import { NoteStoryMap } from './storyMap/NoteStoryMap';
import './note-reading.css';
import './note-message-panel.css';
import './review-floating-tabs.css';
import './note-context.css';
import {noteWorkGroups,scheduleNoteDate} from '../../src/data/projections/noteWork';
import {DailyNoteHeading,NoteWorkPanel,type WorkPanelActions} from './NoteWorkPanel';

const labels={updates:'更新',messages:'消息',place:'地点',image:'图片',files:'附件',calendar:'日历'} as const;
type PlaceView = Extract<ReadingView,{kind:'place'}>;
type DetailView = Exclude<ReadingView,{kind:'place'|'work'}>;
const contextTabs=['work','story','map'] as const;
// Keep the last map and its camera while reading. A hidden tab must not
// start work for new places or a newly arrived route in the background.
const ReadingMapSurface=memo(function ReadingMapSurface({visible,children}:{visible:boolean;children:ReactNode}){
  return visible?children:null;
},(_,next)=>!next.visible);

const contextLabels={work:'工作',map:'地图',story:'叙事地图'};
const neverAnchors:ReceiptAnchor[]=[];
const noProjects:{events:ScheduleProgress[]}[]=[];
type Props={
  embedded?:boolean;
  work:WorkPanelActions;
  workRequest?:WorkTarget;discussionProjectId?:string;onInsertAnswer:(id:string)=>Promise<void>;onUploadPictures?:(files:File[])=>Promise<OutputAttachment[]>;onCitePicture?:(file:OutputAttachment,info?:PictureInfo)=>Promise<void>;children:ReactNode;header:ReactNode;note:KnowledgeNote;body:string;indexed:boolean;title:string;setTitle:(text:string)=>void;changes:NoteChange[];
  progress:ProgressRow[];projectMarks:{events:ScheduleProgress[]}[];anchors?:ReceiptAnchor[];files:OutputAttachment[];urls:ReadonlyMap<string,string>;projects:Snapshot[];onSavePlace:(previous:ReadingLocation,route:SavedItinerary)=>Promise<void>;stageRouteCard?:(id:string,card:import('../../src/data/maps/noteRouteCards').NoteRouteVersion)=>void;commitPlace:()=>Promise<unknown>;onOpenReceipt:OpenNoteReceipt};
function FileView({id,file,ready}:{id:string;file:OutputAttachment;ready?:RuntimeAttachmentPreview}) {
  const [data,setData]=useState(ready), [error,setError]=useState('');
  useEffect(()=>{let active=true;if(!ready)void readNoteFilePreview(id,file).then(x=>{if(active)setData(x);},e=>{if(active)setError(e instanceof Error?e.message:'附件暂时无法预览');});return()=>{active=false;};},[id,file.id,ready]);
  return <><p className="qr-file-meta">{fileSize(file.size)} <button type="button" onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,file).catch(()=>setError('下载失败，请重试。'))}>下载原件</button></p>
    {error && <p role="alert">{error}</p>}{data ? <div className="qr-reading-file"><PreviewBody data={data}/></div> : !error && <LoadingState>正在读取附件</LoadingState>}</>;
}
export function NoteReading({embedded=false,work,workRequest,discussionProjectId,onInsertAnswer,onUploadPictures,onCitePicture,children,header,note,body,indexed,title,setTitle,changes,progress,projectMarks=noProjects,anchors=neverAnchors,files,urls,projects,onSavePlace,stageRouteCard,commitPlace,onOpenReceipt}:Props){
  const trips=useNoteTrips(note,anchors,projects);
  const [isOpen,showTool]=useState(false);
  const workTrigger=useRef<{node:HTMLElement;top:number}|null>(null);
  const returnOnClose=useRef<{focus?:HTMLElement|null;offset?:number}|null>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [target,selectWork]=useState<WorkTarget>();
  const side=useSidebar();
  const activity=side?.activity;
  const groups=useMemo(()=>activity?.groups??noteWorkGroups(note,projects,anchors),[activity,note,projects,anchors]);
  const index=useMemo(()=>noteWorkThreads(note,body,work.answers,anchors,groups,work.ideaRuns),[note,body,work.answers,anchors,groups,work.ideaRuns]);
  const thread=target&&index.byId.get(target.id);
  const turn=target?.exact?thread?.turns.find(t=>t.id===target.id):thread?.latest;
  const pendingQuestion=work.conversation.pending.some(p=>target?.id==='answer:'+p.answerId);
  const [view,setView]=useState<DetailView>({kind:'updates'});
  const [mapExpanded,setMapExpanded]=useState(false);
  const [commentRoutes,setCommentRoutes]=useState<DocumentMapRoute[]>([]);
  const [cameraRevision,setCameraRevision]=useState(0);
  const [chosenTab,setTab]=useState<typeof contextTabs[number]>();
  const [manualMapView,setMapView]=useState<PlaceView>();
  const [dismissed,setDismissed]=useState<string>();
  const [storyControls,setStoryControls]=useState<HTMLDivElement|null>(null);
  const split=useRef<HTMLDivElement>(null), contextPane=useRef<HTMLElement>(null);
  const contextTrigger=useRef<HTMLElement|null>(null);
  const returnToWork=useRef<HTMLElement|null>(null);
  const [shownReceipt,setShownReceipt]=useState<string>();
  const main=useRef<HTMLDivElement>(null),root=useRef<HTMLDivElement>(null);
  const [dialogHost,setDialogHost]=useState<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(embedded)setDialogHost(root.current?.closest<HTMLElement>('.qds-work')??root.current);
  },[embedded]);
  const workVisible=!embedded||!!side?.visible;
  const focusMode=useWritingMode(main);
  const trigger=useRef<HTMLElement|null>(null);
  const caret=useRef<{editor:HTMLElement;range:Range;backward:boolean;scroll:[Element,number][]}|undefined>(undefined);
  const stopScrollRestore=useRef<(()=>void)|undefined>(undefined);
  useEffect(()=>()=>stopScrollRestore.current?.(),[]);
  function restoreScroll(scroll:[Element,number][]) {
    if(!scroll.length)return;
    stopScrollRestore.current?.();
    let frame=0;
    const end=performance.now()+500;
    const stop=()=>{
      cancelAnimationFrame(frame);
      for(const name of ['pointerdown','keydown','wheel','touchstart'])window.removeEventListener(name,stop,true);
      stopScrollRestore.current=undefined;
    };
    const restore=()=>{
      for(const [node,y] of scroll)if(node.isConnected && Math.abs(node.scrollTop-y)>0.5)node.scrollTop=y;
      if(performance.now()<end)frame=requestAnimationFrame(restore);else stop();
    };
    stopScrollRestore.current=stop;
    for(const name of ['pointerdown','keydown','wheel','touchstart'])window.addEventListener(name,stop,{capture:true,passive:true});
    restore();
  }
  function rememberPosition(target:EventTarget|null) {
    if(!(target instanceof Element) || !target.closest('[data-reading-stop],.qd-writer-content a,.qr-note-when,.qr-change-pins,.qnr-pill,.qn-file-actions,.qn-inline-picture,img[data-note-image]'))return;
    const editor=main.current?.querySelector<HTMLElement>('.qd-writer-content');
    const selection=window.getSelection();
    if(!editor || !selection?.rangeCount || !editor.contains(selection.getRangeAt(0).commonAncestorContainer))return;
    const range=selection.getRangeAt(0).cloneRange(), scroll:[Element,number][]=[];
    for(let node:Element|null=editor;node;node=node.parentElement){
      if(node.scrollHeight>node.clientHeight && (node===document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(node).overflowY)))scroll.push([node,node.scrollTop]);
    }
    caret.current={editor,range,backward:selection.anchorNode===range.endContainer && selection.anchorOffset===range.endOffset,scroll};
  }
  const cover=useNoteCover(note.coverId);
  const [placeEdit,setPlaceEdit]=useState<{location:ReadingLocation;id:string;source:HTMLElement}>();
  const location=useMemo(()=>preferredReadingLocation(note.id,body),[note.id,body,manualMapView,placeEdit]);
  function configurePlace(source:HTMLElement) {
    const target=(contextPane.current?.contains(source)||source.closest('.qds-place-detail'))&&mapView?.place ? mapView : location;
    setPlaceEdit({location:target,id:target.itinerary?.id ?? crypto.randomUUID(),source});
  }
  const textUpdates = useMemo(() => readingTextUpdates(note, changes), [note, changes]);
  const updates=useMemo(()=>readingUpdates(note,body,textUpdates,progress,anchors,projectMarks),[note,body,textUpdates,progress,anchors,projectMarks]);
  const file=view?.kind==='files' ? files.find(f=>f.id===view.id) : undefined;
  const id=useId();
  const routes=useMemo(()=>documentMapRoutes(body,note.expansions,note.routeCards),[body,note.expansions,note.routeCards]);
  const receiptMap=useMemo(()=>receiptMapData(anchors,location.place?.label,note.receiptEdits,note.expansions),[anchors,location.place?.label,note.receiptEdits,note.expansions]);
  const routeReader=useReadingRoute(main,note.id);
  const suggested=useMemo(()=>latestStays(anchors,note.expansions,note.receiptEdits),[anchors,note.expansions,note.receiptEdits]);
  const autoList=suggested;
  const autoView=useMemo(()=>autoList?.length?stayOverview(autoList,location.place?.label):undefined,[autoList,location.place?.label]);
  const autoKey=autoView && mapRequest(autoView.mapRoute);
  const mapView:PlaceView|undefined=manualMapView ?? (dismissed===autoKey ? undefined : autoView);
  const hasReceiptMap=receiptMap.places.length>0 || receiptMap.routes.length>0;
  // Keep an open result in place as its data refreshes.
  // Reading or confirming a receipt may rebuild its object without changing its map.
  const geography = useMemo(()=>JSON.stringify([
    ...(suggested?[suggested.map(p=>[p.name,p.address,p.lat,p.lon])]:[]),
    ...routes.map(row=>mapRequest(row.route)), ...receiptMap.routes.map(mapRequest),
    ...receiptMap.places.map(({label,placeId,lat,lon})=>[label,placeId,lat,lon]),
  ]),[routes,receiptMap,suggested]);
  const priorMap = useRef<{noteId:string;geography:string}>(undefined);
  useLayoutEffect(()=>{
    const previous = priorMap.current;
    priorMap.current = {noteId:note.id,geography};
    if (geography==='[]' || previous?.noteId===note.id && previous.geography===geography) return;
    if(embedded||focusMode.writing||chosenTab==='work'||(!chosenTab&&scheduleNoteDate(note.id)))return;
    if (previous?.noteId === note.id && (isOpen||chosenTab==='story')) return;
    setTab('map');
    setDismissed(undefined);
    setMapView(undefined);
  },[note.id,geography,chosenTab]);
  const selectedRoute=useMemo(()=>mapView?.mapRoute ?? (mapView && mapForLocation(mapView)),[mapView]);
  const sidebarRoutes=useMemo(()=>{
    if(mapView?.routeOnly && selectedRoute){
      // Explicit route picks keep the other saved directions in the switcher.
      // A set of recommended venues stays isolated from unrelated journeys.
      const alternatives=receiptMap.routes.filter(route=>route.showSequence);
      if(!mapView.stayList&&selectedRoute.showSequence&&alternatives.some(route=>mapRequest(route)===mapRequest(selectedRoute)))
        return alternatives.map(route=>({title:route.from.label+' → '+(route.to?.label??route.stops?.at(-1)?.label??''),route}));
      return [{title:mapView.stayList?'推荐住宿':selectedRoute.to?selectedRoute.from.label+' → '+selectedRoute.to.label:'推荐地点',route:selectedRoute}];
    }
    if(selectedRoute || routes.length || hasReceiptMap || !commentRoutes.length)return routes;
    const byRoute=new Map<string,DocumentMapRoute>();
    for(const row of commentRoutes){
      const key=mapRequest(row.route);
      const existing=byRoute.get(key);
      if(!existing || (row.variants?.length ?? 0)>(existing.variants?.length ?? 0))byRoute.set(key,row);
    }
    return [...byRoute.values()];
  },[routes,commentRoutes,selectedRoute,mapView?.routeOnly,mapView?.stayList,receiptMap.routes,hasReceiptMap]);
  // A scroll must never replace the reader's map, camera or selected stop.
  const focusRoute=selectedRoute ?? (!routes.length&&!hasReceiptMap?commentRoutes[0]?.route:undefined);
  const emptyMap=!sidebarRoutes.length && !focusRoute && !hasReceiptMap && !location.place;
  const {position,refresh:refreshLocation}=useNoteDeviceLocation(note.id,emptyMap&&!embedded);
  const currentLabel=position.status==='ready' ? position.label : '';
  const mapRows=(!sidebarRoutes.length && !hasReceiptMap && location.place)
    ? [{title:location.place.label,route:{from:location.place,mode:'walking' as const}}] : sidebarRoutes;
  const headerRoute=routes[0];
  const headerPlace=location.place ? {
    label:location.place.label,icon:placeIcon(location.place.locationType,location.place.label),editable:true,
    open:(source:HTMLElement)=>open({kind:'place',...location,presentation:'guide'},source),
  } : headerRoute ? {
    label:headerRoute.title,icon:'map' as const,editable:false,
    open:(source:HTMLElement)=>open({kind:'place',presentation:'map',place:headerRoute.route.from,mapRoute:headerRoute.route,readOnly:true},source),
  } : emptyMap && currentLabel ? {
    label:'当前位置 · '+currentLabel,editable:false,
    open:(source:HTMLElement)=>showContext('map',source),
  } : undefined;
  const showingGuide=!!mapView?.place && mapView.presentation!=='map';
  const runningTasks=useMemo(()=>activity?.running??noteTaskProgress(note.id,anchors,projects),[activity,note.id,anchors,projects]);
  const hasDetail=!!turn||pendingQuestion||target?.id.startsWith('idea:')||target?.id==='new'||target?.id==='annotation'||
    runningTasks.some(t=>target?.id==='progress:'+t.key||target?.id===workTaskKey(t.project.project.id,t.taskId));
  const workDay=scheduleNoteDate(note.id);
  const tab=chosenTab??(embedded||workDay||emptyMap?'work':'map');
  const stays:StaySelection|undefined=tab==='map' && mapView?.stayList?.length ? {
    fromComments:!!manualMapView && !!returnToWork.current,
    list:mapView.stayList,index:mapView.stopIndex,rooms:mapView.staySection==='rooms',
    choose(index,staySection){
      const place=mapView.mapRoute?.stops?.[index??0];
      if(!place)return;
      setMapView({...mapView,stopIndex:index,place,staySection});
      if(staySection==='map')setCameraRevision(n=>n+1);
    },
    close(){
      setMapExpanded(false);
      const source=manualMapView && returnToWork.current;
      returnToWork.current=null;
      setMapView(undefined);setDismissed(autoKey);
      if(source){
        setTab('work');
        requestAnimationFrame(()=>source.isConnected?source.focus({preventScroll:true}):focusContext('work'));
        return;
      }
      requestAnimationFrame(()=>contextTrigger.current?.isConnected?contextTrigger.current.focus({preventScroll:true}):focusContext('map'));
    },
  }:undefined;
  // Filters also apply to a manually focused map. Retain an open room
  // only when the same property survives the filter and renumber the pins.
  function filterStays(route:GoogleNoteRoute,list:NonNullable<PlaceView['stayList']>){
    if(!list.length || !mapView?.stayList || !stays || !selectedRoute || mapRequest(route)!==mapRequest(selectedRoute))return;
    const prior=stays.index===undefined?undefined:stays.list[stays.index];
    const index=prior?list.findIndex(p=>p.name===prior.name && p.address===prior.address && p.placeId===prior.placeId):-1;
    const next=stayOverview(list,location.place?.label);
    setMapView(index<0?next:{...next,stopIndex:index,staySection:mapView.staySection,place:next.mapRoute.stops![index]});
    setCameraRevision(n=>n+1);
  }
  function collapse(restore=true){
    const trigger=workTrigger.current,pane=panel.current;
    const current=pane?.querySelector<HTMLElement>('[data-work-current] .qn-work-open');
    const focus=trigger?.node.isConnected?trigger.node:current;
    const offset=trigger?.node.isConnected?trigger.top:focus?.getBoundingClientRect().top;
    workTrigger.current=null;
    returnOnClose.current=restore?{focus,offset}:null;
    // On narrow screens a selection question replaces the editor. Reveal it
    // before restoring focus, only for a question opened from that editor.
    if(restore && focus?.matches('.qd-writer-content') && main.current?.contains(focus))side?.revealEditor?.();
    selectWork(undefined);
    work.onRecall(undefined);
  }
  // Restore during the commit that closed this item. A later frame can
  // already belong to a new annotation, question, or task.
  useLayoutEffect(()=>{
    const back=returnOnClose.current;
    returnOnClose.current=null;
    if(!back||target||tab!=='work')return;
    const {focus,offset}=back,pane=panel.current;
    if(focus?.isConnected&&focus.getClientRects().length){
      if(pane?.contains(focus)&&offset!==undefined){
        const area=pane.getBoundingClientRect();
        pane.scrollTop+=focus.getBoundingClientRect().top-Math.max(area.top,Math.min(offset,area.bottom-55));
      }
      focus.focus({preventScroll:true});
    }else focusContext('work');
  },[target,tab]);
  function chooseContext(next:typeof tab) {
    if(next!=='map')setMapExpanded(false);
    if(next==='work'&&tab==='work'&&target){collapse(false);panel.current?.scrollTo({top:0});}
    setTab(next);
  }
  function focusContext(which:typeof tab) {
    if(side&&which==='work')document.getElementById(side.id+'-tab-work')?.focus({preventScroll:true});
    else document.getElementById(id+'-tab-'+which)?.focus({preventScroll:true});
  }
  function showContext(which:typeof tab,source?:HTMLElement) {
    if(which==='work')side?.work();
    focusMode.exit();
    const fromDetails = source?.closest('.qn-tool-modal');
    if (source && !fromDetails && !contextPane.current?.contains(source)) contextTrigger.current=source;
    if(isOpen)showTool(false);
    setTab(which);
    if (source && which!=='work' && !contextPane.current?.contains(source)) requestAnimationFrame(()=>focusContext(which));
  }
  useLayoutEffect(()=>{
    if(!side?.request)return;
    const request=side.request;
    side.requestWork(undefined);
    open({kind:'work',...request});
  },[side?.request]);
  useEffect(()=>{
    if(!workRequest)return;
    if(workRequest.id==='list'){
      collapse(false);
      showContext('work');
    }else{
      const editor=workRequest.selection?main.current?.querySelector<HTMLElement>('.qd-writer-content'):undefined;
      open({kind:'work',...workRequest},editor??undefined);
    }
  },[workRequest]);
  function open(next:ReadingView,source?:HTMLElement) {
    if(next.kind==='work'){
      const item=index.byId.get(next.id);
      const reader=next.closeReader||
        (target?.closeReader&&item===thread&&source?.closest('.qn-reply-dialog')?target.closeReader:undefined);
      const picked=reader||next.exact?item?.turns.find(t=>t.id===next.id):item?.latest;
      if(reader){
        // Keep the document selection and the underlying sidebar in place.
        // Switching versions within the dialog retains the original return target.
        if(!picked?.receipt){reader();return}
        if(isUnreadReceipt(picked.receipt,note.readReceiptIds))markReceiptRead(picked.receipt.id);
        // An arriving reply must not replace the version being read.
        selectWork({...next,exact:true,closeReader:next.closeReader?()=>{selectWork(target);reader()}:reader});
        return;
      }
      const fromSelection=!source && target?.id==='new' && next.id.startsWith('answer:') &&
        workTrigger.current?.node.matches('.qd-writer-content');
      if(!fromSelection && !source?.closest('[data-work-current]')){
        workTrigger.current=source?{node:source,top:source.getBoundingClientRect().top}:null;
      }
      if(picked?.receipt&&isUnreadReceipt(picked.receipt,note.readReceiptIds))markReceiptRead(picked.receipt.id);
      work.onRecall(picked?.adopted??picked?.selection??next.selection);
      selectWork(next);
      setMapExpanded(false);
      showContext('work',source);
      return;
    }
    if(next.kind==='place') {
      const target=next.place ? next : {...next,...preferredReadingLocation(note.id,body)};
      if(!target.readOnly)rememberReadingLocation(note.id,target);
      returnToWork.current=target.stayList && source && panel.current?.contains(source)?source:null;
      if(target.routeOnly)setCameraRevision(revision=>revision+1);
      setMapView(target);
      showContext('map',source);
      return;
    }
    if(source&&!source.closest('.qn-tool-modal'))trigger.current=source;
    showTool(true);
    setShownReceipt(next.kind === 'messages' ? next.receiptIds?.[0] : undefined);
    setView(next);
  }
  const [receiptError,setReceiptError]=useState('');
  function selectReceipt(receipt:NonNullable<typeof updates[number]['receipt']>) {
    setShownReceipt(shownReceipt===receipt.id?undefined:receipt.id);
    if (isUnreadReceipt(receipt,note.readReceiptIds)) markReceiptRead(receipt.id);
  }
  function markReceiptRead(receiptId:string) {
    if (note.readReceiptIds?.includes(receiptId)) return;
    setReceiptError('');
    void markNoteReceiptsRead(note.id,[receiptId]).catch(()=>setReceiptError('已读标记未保存。'));
  }
  const returnOnToolClose=useRef<{saved:typeof caret.current;previous:HTMLElement|null}|null>(null);
  function close(){
    returnOnToolClose.current={saved:view.kind==='calendar'?undefined:caret.current,previous:trigger.current};
    caret.current=undefined;trigger.current=null;
    showTool(false);
  }
  // The next frame can already contain a new selection and its question.
  // Restore the old caret only during the commit that dismissed the tool.
  useLayoutEffect(()=>{
    const back=returnOnToolClose.current;
    returnOnToolClose.current=null;
    if(!back||isOpen)return;
    const {saved,previous}=back;
    if(saved && saved.editor.contains(saved.range.commonAncestorContainer)){
      saved.editor.focus({preventScroll:true});
      const s=window.getSelection(),r=saved.range;
      if(saved.backward)s?.setBaseAndExtent(r.endContainer,r.endOffset,r.startContainer,r.startOffset);
      else s?.setBaseAndExtent(r.startContainer,r.startOffset,r.endContainer,r.endOffset);
      restoreScroll(saved.scroll);
    } else {
      const outside=previous?.isConnected ? previous.closest<HTMLElement>('button,a[href],input,textarea,[contenteditable=true]') : null;
      (outside??side?.options.anchor.current??root.current?.querySelector<HTMLElement>('.qr-note-calendar'))?.focus({preventScroll:true});
    }
  },[isOpen]);
  function returnToMap() {
    setMapView(previous=>previous && {...previous,presentation:'map'});
    setTab('map');
    requestAnimationFrame(()=>focusContext('map'));
  }
  const edits=useMemo(()=>updates.filter(update=>!update.receipt),[updates]);
  const inlineEdits=useMemo(()=>edits.filter(update=>!update.answer),[edits]);
  const displayed=edits.filter(u=>view.kind==='updates' && (view.updateIds ? view.updateIds.includes(u.id) : view.line===undefined||view.line===u.line));
  const messages=updates.filter(update=>update.receipt || update.answer);
  const inboxRows=useMemo(()=>{
    const read=new Set(note.readReceiptIds);
    const quotes=new Map<string,typeof anchors[number]>();
    for(const anchor of anchors)for(const receipt of anchor.receipts)quotes.set(receipt.id,anchor);
    return updates.flatMap(({receipt,line})=>receipt?[{
      receipt,line,quote:quotes.get(receipt.id)?.quote,arrangement:quotes.get(receipt.id)?.arrangement,prepared:quotes.get(receipt.id)?.prepared,unread:isUnreadReceipt(receipt,read)
    }]:[]);
  },[updates,note.readReceiptIds,anchors]);
  function locateReceipt(id:string,source:HTMLElement){
    const row=inboxRows.find(item=>item.receipt.id===id);
    if(!row)return;
    const key='receipt:'+id;
    if(isCommentReceipt(row.receipt)&&index.byId.has(key))open({kind:'work',id:key,exact:index.byId.get(key)?.latest.id!==key},source);
    else {
      open({kind:'messages',receiptIds:[id]},source);
      if(row.unread)markReceiptRead(id);
    }
  }
  function openTaskReplies(source:HTMLElement) {
    open({kind:'messages',receiptIds:inboxRows.map(row=>row.receipt.id)},source);
    setShownReceipt(undefined);
  }
  const visibleMessages=view.kind==='messages' && view.receiptIds ? messages.filter(update=>view.receiptIds!.includes(update.receipt?.id ?? update.id)) : messages;
  const addAnnotation=<button type="button" className="qn-work-add-note" aria-label="添加批注"
      aria-expanded={target?.id==='annotation'} aria-keyshortcuts={embedded?'Meta+Shift+M Control+Shift+M':undefined}
      title={embedded?'写批注 · '+(/Mac/.test(navigator.platform)?'⌘⇧M':'Ctrl+Shift+M'):'为选段或整篇笔记添加批注'}
            onMouseDown={e=>e.preventDefault()} onClick={e=>target?.id==='annotation'&&!work.selection?collapse():open({kind:'work',id:'annotation',selection:work.selection},e.currentTarget)}>
            <Icon name="pencil" size={15}/>写批注</button>;
  const workList=<div ref={panel} role={embedded?undefined:'tabpanel'} tabIndex={0} id={id+'-work-panel'} className="qn-work" aria-labelledby={side?side.id+'-tab-work':id+'-tab-work'} hidden={!embedded&&tab!=='work'}>
          <NoteWorkPanel compact={embedded} key={note.id}/>
        </div>;
  const mapPanel=<div role={embedded?undefined:'tabpanel'} tabIndex={0} className="qr-context-map" id={id+'-map-panel'} aria-labelledby={embedded?undefined:id+'-tab-map'} hidden={tab!=='map'}>
          {stays && <StayNavigation {...stays}/>}
          <ReadingMapSurface visible={tab==='map'} key={note.id}>
          <div className="qr-context-map-frame" data-room-view={stays?.rooms || undefined} data-with-guide={showingGuide || undefined}>
            {emptyMap ? position.status==='ready'
              ? <DeviceLocationMap fix={position} refresh={refreshLocation}/>
              : <p className="qr-reading-empty qr-location-status" role="status">{position.status==='locating' && <LoadingDots/>}{positionMessage(position)}
                {position.status!=='locating' && <button type="button" onClick={refreshLocation}>{position.status==='idle'?'使用当前位置':'重新定位'}</button>}
              </p>
              : <DocumentMap replyPlaces={mapView?.routeOnly ? undefined : receiptMap.places} replyRoutes={mapView?.routeOnly ? undefined : receiptMap.routes} noteId={note.id} key={note.id} routes={mapRows} focusRoute={focusRoute} focusStop={mapView?.stopIndex} cameraRevision={mapView?.routeOnly?cameraRevision:undefined}
              onPlace={(place,mapRoute,stopIndex,location)=>stays?stays.choose(stopIndex,'map'):open({kind:'place',place,mapRoute,stopIndex,presentation:'guide',
                itinerary:location?.itinerary,readOnly:!location,routeOnly:mapView?.routeOnly})}/>}
          </div>
          </ReadingMapSurface>
          {stays && <StaySelectionPanel {...stays}/>}
          {tab==='map' && showingGuide && mapView && <ReadingPlacePanel {...mapView}/>}
        </div>;
  return <ReadingDetailContext.Provider value={{open,dialogHost:embedded?dialogHost:undefined,writing:focusMode.writing,
    contents:<DocumentContents key={note.id} reader={main} indexed={indexed} writer={focusMode.writing?'focus':'split'}/>,toggleWriting:()=>{
      if(isOpen)showTool(false);
      setMapExpanded(false);stopScrollRestore.current?.();focusMode.toggle();
    },filterStays,selectedStay:stays && stays.index!==undefined?stays.list[stays.index]?.name:undefined,routeReader,routeCards:note.routeCards,stageRouteCard,runningTasks,
    work:{...work,projects,groups,index,note,body,target,thread,turn,embedded,active:workVisible&&tab==='work'&&!target?.closeReader,collapse,panelId:id+'-work-panel'},
    insertCommentAnswer:onInsertAnswer,setCommentRoutes,cover,title,setTitle,configurePlace,commitPlace,updates:edits.length,taskReplies:{rows:inboxRows,locate:locateReceipt,open:openTaskReplies},readReceipt:(row,trigger,mode)=>{
      if(mode==='work')locateReceipt(row.id,trigger);
      else {
        open({kind:'messages',receiptIds:[row.id]},trigger);
        if(isUnreadReceipt(row,note.readReceiptIds))markReceiptRead(row.id);
      }
    },headerPlace,files,current:isOpen?view:undefined}}>
    {receiptError && <p role="alert" className="qr-reply-error">{receiptError}</p>}
    <div ref={root} className="qr-reading-layout" data-writing={focusMode.writing||undefined} data-cover={!!cover || undefined}
      onClickCapture={event=>{
        if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
        const link=event.target instanceof Element && event.target.closest<HTMLAnchorElement>('[data-note-result-tray] a[href], .qnr-records a[href], .qnr-content a[href], .qn-work-text a[href], .qnr-travel-content a[href]');
        if(!link || link.hasAttribute('data-external-map'))return;
        const directions=taskResultRoutes('',[{url:link.href}])[0];
        if(!directions)return;
        event.preventDefault();
        event.stopPropagation();
        const replyId=link.closest<HTMLElement>('[data-travel-reply]')?.dataset.travelReply;
        const reply=replyId && note.receiptEdits?.[replyId]===undefined ?
          anchors.flatMap(anchor=>anchor.receipts).find(row=>row.id===replyId) : undefined;
        const route=receiptLinkRoute(reply,directions);
        open({kind:'place',place:route.from,mapRoute:route,presentation:'map',readOnly:true,routeOnly:true},link);
      }}
      onPointerDownCapture={e=>{if(!(e.target as Element).closest('.qn-tool-modal'))caret.current=undefined;rememberPosition(e.target);}}
      onKeyDownCapture={e=>{
        if(e.key==='Enter'||e.key===' ')rememberPosition(e.target);
        if(embedded&&(e.ctrlKey||e.metaKey)&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='m'&&
          !e.nativeEvent.isComposing&&!e.defaultPrevented&&main.current?.contains(e.target as Node)){
          e.preventDefault();
          if(!e.repeat)open({kind:'work',id:'annotation',selection:work.selection},e.target as HTMLElement);
        }
      }}
      onKeyDown={e=>{
        if(e.key!=='Escape' || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode===229)return;
        if(contextPane.current?.querySelector(':popover-open'))return;
        if(focusMode.writing && !(e.target as Element).closest('dialog,[role=menu],.qd-writer-link')){
          e.stopPropagation();e.preventDefault();focusMode.toggle();return;
        }
        if(stays && contextPane.current?.contains(e.target as Node) && !mapExpanded){e.preventDefault();stays.close();return;}
        if(mapExpanded && contextPane.current?.contains(e.target as Node)){e.preventDefault();setMapExpanded(false);return;}
        if(contextPane.current?.contains(e.target as Node)) {
          if(tab==='work'&&target&&!(e.target as Element).closest('dialog,[role=menu],.qnr-text-edit,.qn-work-annotation')){
            e.preventDefault();collapse();return;
          }
          if(tab==='map' && mapView?.presentation!=='map' && mapView?.place){e.preventDefault();returnToMap();}
          else if(contextTrigger.current?.isConnected){e.preventDefault();contextTrigger.current.focus({preventScroll:true});}
        }
      }}>
      <div className="qr-reading-page-head">{header}</div>
      <div className="qr-editor-workspace" ref={split}>
      <div className="qr-editor-columns" data-daily={workDay&&!focusMode.writing||undefined}>
      <div className="qr-reading-main" ref={main} onInputCapture={()=>{caret.current=undefined;}} onClick={e=>{
        const el=e.target;
        if(el instanceof Element && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          const station=el.closest<HTMLElement>('[data-reading-stop]');
          const group=station?.closest<HTMLElement>('[data-reading-itinerary]');
          if(station && group) {
            const itinerary=parseItinerary(group.dataset.readingItinerary ?? '');
            const stopIndex=Number(station.dataset.readingStop);
            if(itinerary?.stops[stopIndex]){
              const location={place:itinerary.stops[stopIndex],itinerary,stopIndex};
              if(e.defaultPrevented)rememberReadingLocation(note.id,location);
              else {e.preventDefault();open({kind:'place',...location},station);}
              return;
            }
          }
          const link=el.closest<HTMLAnchorElement>('.qd-writer-content a[href]');
          const reference=link?.getAttribute('href');
          if(link && reference?.startsWith('#note-idea?')){
            e.preventDefault();
            const params=new URLSearchParams(reference.slice('#note-idea?'.length));
            const card=Array.from(main.current?.querySelectorAll<HTMLElement>('[data-idea-card]') ?? []).find(item=>item.dataset.ideaCard===params.get('card'));
            card?.scrollIntoView({block:'center'});
            const comment=params.get('comment');
            if(comment)open({kind:'work',id:comment},link);
            else card?.querySelector('textarea')?.focus({preventScroll:true});
            return;
          }
          const imported=link && linkedPlace(link.href,link.textContent?.trim());
          if(link && imported && !getSelection()?.toString()){
            if(e.defaultPrevented)rememberReadingLocation(note.id,{place:imported});
            else {e.preventDefault();open({kind:'place',place:imported},link);}
            return;
          }
        }
        if(el instanceof HTMLImageElement && el.dataset.noteImage && el.closest('.qd-writer-content') && !getSelection()?.toString())open({kind:'image',id:el.dataset.noteImage},el);
      }}>
        {workDay&&!note.coverId&&!focusMode.writing&&<DailyNoteHeading day={workDay} noteId={note.id} todos={work.todos}/>}
        <SplitRouteContext.Provider value={{
        openMap:(route,index)=>open({kind:'place',presentation:'map',readOnly:true,mapRoute:route,stopIndex:index,place:route.stops?.[index] ?? route.from}),
        openPlace:(place,mapRoute,index)=>open({kind:'place',presentation:'guide',readOnly:true,place,mapRoute,stopIndex:index})
      }}>{children}</SplitRouteContext.Provider><NoteTripGuides key={note.id} trips={trips}/></div>
      <ExperienceHint host={main} selector=".qd-writer-content" titleSelector=".qd-note-title" text={body} title={title} sourceId={note.id} disabled={isOpen}/>
      {indexed && <ReadingUpdateMarks host={main} body={body} updates={inlineEdits} openKey={isOpen && view.kind==='updates'?view.pin:undefined} open={(pin,el)=>open({kind:'updates',line:pin.line,pin:pin.key,updateIds:pin.ids},el)}/>}
      {!embedded?<aside ref={contextPane} className="qr-note-context" data-detail={tab==='work'&&hasDetail||undefined} data-context={tab} data-stays={!!stays || undefined} data-stay-open={!!stays && !!manualMapView?.stayList || undefined} data-guide={showingGuide || undefined} data-map-expanded={mapExpanded && tab==='map' || undefined} aria-label="笔记工作与地图">
        <ReadingDrawerResize layout={split} drawer={contextPane} kind="context"/>
        <div className="qr-context-bar">
          <div className="qr-context-switch" role="tablist" aria-label="笔记辅助内容">
            {contextTabs.map((which,index)=><button type="button" key={which} role="tab" id={id+'-tab-'+which}
              aria-selected={tab===which} aria-controls={id+'-'+which+'-panel'} tabIndex={tab===which?0:-1}
              onClick={()=>chooseContext(which)} onKeyDown={event=>{
                if(event.ctrlKey || event.metaKey || event.altKey)return;
                let next:typeof tab;
                switch(event.key){
                  case 'ArrowLeft':next=contextTabs[(index+contextTabs.length-1)%contextTabs.length];break;
                  case 'ArrowRight':next=contextTabs[(index+1)%contextTabs.length];break;
                  case 'Home':next=contextTabs[0];break;
                  case 'End':next=contextTabs[contextTabs.length-1];break;
                  default:return;
                }
                event.preventDefault();chooseContext(next);focusContext(next);
              }}>{contextLabels[which]}</button>)}
          </div>
          {tab==='story' && <div className="qr-story-controls" ref={setStoryControls}/>}
          {tab==='work'&&addAnnotation}
          {tab==='map' && !stays?.rooms && !showingGuide && (hasReceiptMap || mapRows.length>0 || !!focusRoute || (emptyMap && position.status==='ready')) && <button className="qr-map-expand" type="button" aria-label={mapExpanded?'退出全屏地图':'展开地图'}
            onClick={()=>setMapExpanded(!mapExpanded)}><Icon name={mapExpanded?'contract':'expand'} size={17}/></button>}
          {tab==='map' && showingGuide &&
            <button className="qr-context-back" type="button" onClick={returnToMap}><Icon name="chevron-left" size={14}/>返回地图</button>}
        </div>
        {workList}
        {mapPanel}
        <div className="qr-context-story" role="tabpanel" id={id+'-story-panel'} aria-labelledby={id+'-tab-story'} hidden={tab!=='story'}>
          <NoteStoryMap key={note.id} main={main} note={note} title={title} body={body} visible={tab==='story'}
            discussionProjectId={discussionProjectId} saveDraft={commitPlace} controls={storyControls}/>
        </div>
      </aside>:side?.host&&<>
        {side.actions&&createPortal(addAnnotation,side.actions)}
        {createPortal(<section ref={contextPane} className="qr-note-context" data-context="work" data-detail={hasDetail||undefined}>
          {workList}
        </section>,side.host)}
      </>}
      </div>
      </div>
      <ReadingDialogLayer>
      {embedded&&tab==='map'&&<NoteToolDialog caption="地点详情" calendar={false} trigger={contextTrigger.current}
        close={()=>{setTab('work');setMapView(undefined);setMapExpanded(false)}}>
        <div className="qr-note-context qds-place-detail" data-context="map" data-guide={showingGuide||undefined}
          data-stays={!!stays||undefined} data-stay-open={!!stays&&!!manualMapView?.stayList||undefined}>
          {showingGuide&&<div className="qr-context-bar"><button type="button" className="qr-context-back" onClick={returnToMap}>
            <Icon name="chevron-left" size={14}/>返回地图</button></div>}
          {mapPanel}
        </div>
      </NoteToolDialog>}
      {isOpen&&<NoteToolDialog key={view.kind} caption={view.kind==='calendar'?'笔记日历':view.kind==='messages'?'任务回执':labels[view.kind]}
        calendar={view.kind==='calendar'} close={close} trigger={trigger.current}>
        {view.kind==='updates' && <>
          {view.line!==undefined && <div className="qr-update-scope"><strong>第 {view.line+1} 行</strong><button type="button" onClick={()=>open({kind:'updates'})}>全部更新</button></div>}
          {!displayed.length && (view.line!==undefined?<p className="qr-reading-empty">这行还没有更新记录。</p>:<div className="qr-note-history"><h3>笔记动态</h3>{[['最近保存',note.updatedAt],['创建笔记',note.createdAt]].map(([label,at])=><div key={label}><Icon name={label==='最近保存'?'check-square':'pencil'} size={15}/><span>{label}</span><time dateTime={at}>{new Date(at).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></div>)}</div>)}
          <ol className="qr-reading-updates">{displayed.map(update=><ReadingUpdateEntry key={update.id} update={update} noteId={note.id} imageUrls={urls} files={files}/>)}</ol>
        </>}
        {view.kind==='messages' && <>
          {!visibleMessages.length && <p className="qr-reading-empty">还没有任务消息。</p>}
          <ol className="qr-message-list">{visibleMessages.map(update=>{
            const receipt=update.receipt;
            if (!receipt) return update.answer && <ReadingAnswerMessage onInsert={onInsertAnswer} key={update.id} answer={update.answer} noteId={note.id} imageUrls={urls} files={files}
              expanded={shownReceipt===update.id} onSelect={()=>setShownReceipt(current=>current===update.id?undefined:update.id)}/>;
            return <NoteReceiptDetails key={receipt.id} message row={receipt} expanded={shownReceipt===receipt.id}
            unread={isUnreadReceipt(receipt,note.readReceiptIds)} project={projects.find(p=>p.project.id===receipt.projectId)}
            onComment={isCommentReceipt(receipt) && index.byId.has('receipt:'+receipt.id) ? el=>{
              const key='receipt:'+receipt.id;
              open({kind:'work',id:key,exact:index.byId.get(key)?.latest.id!==key},el);
            } : undefined}
            onOpen={onOpenReceipt} onSelect={()=>selectReceipt(receipt)}/>;})}</ol>

        </>}
        {view.kind==='calendar' && <NoteCalendar key={note.id} trips={trips} projects={projects} note={note}/>}
        {view.kind==='image' && <ReadingPictures key={note.id} note={note} onUpload={onUploadPictures} onCite={onCitePicture} body={body} files={files} urls={urls}
          selectedId={view.id} select={id=>open({kind:'image',id})}/>}
        {view.kind==='files' && <>{files.length ? <div className="qr-reading-file-table"><table aria-label="笔记附件"><thead><tr><th scope="col">文件</th><th scope="col">大小</th></tr></thead><tbody>{files.map(f=><tr key={f.id} data-selected={file?.id===f.id}>
          <td><button type="button" aria-current={file?.id===f.id||undefined} onClick={()=>open({kind:'files',id:f.id})}><FormatGlyph format={attachmentFormat(f)}/>{f.name}</button></td><td>{fileSize(f.size)}</td>
          </tr>)}</tbody></table></div> : <p className="qr-reading-empty">尚未添加附件。</p>}
          {file && <FileView key={file.id} id={note.id} file={file} ready={view.preview}/>}</>}
      </NoteToolDialog>}
      </ReadingDialogLayer>
    </div>
    {placeEdit && <ReadingPlacePicker value={placeEdit.location.itinerary ?? (placeEdit.location.place ? {stops:[placeEdit.location.place],roadTrip:false} : undefined)}
      initialStop={placeEdit.location.stopIndex ?? 0}
      onConfirm={async itinerary=>{
        const route={...itinerary,id:placeEdit.id};
        await onSavePlace(placeEdit.location,route);
        const stopIndex=Math.min(placeEdit.location.stopIndex ?? 0,route.stops.length - 1);
        const selected={itinerary:route,place:route.stops[stopIndex],stopIndex};
        rememberReadingLocation(note.id,selected);
        // A header edit must return to writing. Only refresh a map already open.
        if(!embedded||tab==='map')open({kind:'place',...selected,presentation:'map'},placeEdit.source);
      }}
      onClose={()=>{setPlaceEdit(undefined);placeEdit.source.focus({preventScroll:true});}}/>}
    </ReadingDetailContext.Provider>;
}
