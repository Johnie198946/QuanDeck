import type {GoogleNoteRoute} from '../../src/data/noteMap';
import {useWritingMode} from './useWritingMode';
import './note-writing.css';
import {latestStays,stayOverview} from '../../src/data/maps/stayOverview';
import {StayNavigation,StaySelectionPanel,type StaySelection} from './StaySelectionPanel';
import {useReadingRoute} from './map/useReadingRoute';
import {noteIdeaCards} from './NoteBlocks';
import { LoadingDots } from '../../src/components/ui/LoadingDots';
import { preferredReadingLocation, rememberReadingLocation } from './map/noteLocationSession';
import {cardText, readableNoteLines} from './libraryText';
import { FormatGlyph, attachmentFormat } from './collectionPresentation';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote, NoteChange, NoteSelection } from '../../src/data/knowledgeNotes';
import { KNOWLEDGE_FILES } from '../../src/data/knowledgeNotes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { readNoteFilePreview } from '../../src/data/noteFilePreview';
import { downloadOutputFile, fileSize } from '../../src/data/outputFiles';
import { isCommentReceipt, isUnreadReceipt, type ReceiptAnchor } from '../../src/data/noteReceipts';
import type { OutputAttachment, Snapshot } from '../../src/data/types';
import { Icon } from '../../src/components/ui/Icon';
import { notePassage } from '../../src/components/knowledge/noteSelectionRange';
import { PreviewBody } from '../../src/components/runtime/AttachmentPreview';
import {noteTaskProgress, NoteTaskProgress} from '../../src/components/knowledge/NoteTaskProgress';
import { NoteReceiptDetails } from '../../src/components/knowledge/NoteReceiptDetails';
import type { OpenNoteReceipt } from '../../src/components/knowledge/NoteReceiptMarks';
import type { ScheduleProgress } from '../../src/data/scheduleProgress';
import type { ProgressRow } from '../../src/components/knowledge/noteProgressRows';
import type { RuntimeAttachmentPreview } from '../../src/integration/desktop';
import type { PictureInfo } from '../../src/data/notePictureGallery';
import { DeferredNoteImage } from '../../src/components/knowledge/NoteThumbnail';
import { pictureGroups, ReadingPictures } from './ReadingPictures';
import {NoteTripGuides,useNoteTrips} from './NoteTripGuides';
import { ReadingDetailContext, type ReadingView } from './ReadingDetailContext';
import { ExperienceHint } from './ExperienceHint';
import { ReadingUpdateMarks } from './ReadingUpdateMarks';
import { ReadingAnswerMessage, ReadingUpdateEntry } from './ReadingUpdateEntry';
import { ReadingPlacePicker } from './ReadingPlacePicker';
import { ReadingPlacePanel } from './ReadingPlacePanel';
import {positionMessage, useNoteDeviceLocation} from './map/useNoteDeviceLocation';
import {DeviceLocationMap, deviceLocationLabel} from './map/DeviceLocationMap';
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

const labels={updates:'更新',messages:'消息',place:'地点',image:'图片',files:'附件',calendar:'日历'} as const;
const standardDetails = ['updates','messages','image','files'] as const;
type PlaceView = Extract<ReadingView,{kind:'place'}>;
type DetailView = Exclude<ReadingView,{kind:'place'|'comments'}>;
const contextTabs = ['story','comments','map'] as const;
const contextLabels = { comments:'批注', map:'地图', story:'叙事地图' };
const neverAnchors:ReceiptAnchor[]=[];
const noProjects:{events:ScheduleProgress[]}[]=[];
type Props={
  commentRequest?:{id?:string};discussionProjectId?:string;onInsertAnswer:(id:string)=>Promise<void>;onUploadPictures?:(files:File[])=>Promise<OutputAttachment[]>;onCitePicture?:(file:OutputAttachment,info?:PictureInfo)=>Promise<void>;children:ReactNode;header:ReactNode;note:KnowledgeNote;body:string;indexed:boolean;title:string;setTitle:(text:string)=>void;changes:NoteChange[];
  progress:ProgressRow[];projectMarks:{events:ScheduleProgress[]}[];anchors?:ReceiptAnchor[];files:OutputAttachment[];urls:ReadonlyMap<string,string>;projects:Snapshot[];onSavePlace:(previous:ReadingLocation,route:SavedItinerary)=>Promise<void>;stageRouteCard?:(id:string,card:import('../../src/data/maps/noteRouteCards').NoteRouteVersion)=>void;commitPlace:()=>Promise<unknown>;onOpenReceipt:OpenNoteReceipt};
function FileView({id,file,ready}:{id:string;file:OutputAttachment;ready?:RuntimeAttachmentPreview}) {
  const [data,setData]=useState(ready), [error,setError]=useState('');
  useEffect(()=>{let active=true;if(!ready)void readNoteFilePreview(id,file).then(x=>{if(active)setData(x);},e=>{if(active)setError(e instanceof Error?e.message:'附件暂时无法预览');});return()=>{active=false;};},[id,file.id,ready]);
  return <><p className="qr-file-meta">{fileSize(file.size)} <button type="button" onClick={()=>void downloadOutputFile(KNOWLEDGE_FILES,file).catch(()=>setError('下载失败，请重试。'))}>下载原件</button></p>
    {error && <p role="alert">{error}</p>}{data ? <div className="qr-reading-file"><PreviewBody data={data}/></div> : !error && <p role="status"><LoadingDots/>正在读取附件…</p>}</>;
}
export function NoteReading({commentRequest,discussionProjectId,onInsertAnswer,onUploadPictures,onCitePicture,children,header,note,body,indexed,title,setTitle,changes,progress,projectMarks=noProjects,anchors=neverAnchors,files,urls,projects,onSavePlace,stageRouteCard,commitPlace,onOpenReceipt}:Props){
  const trips=useNoteTrips(note,anchors,projects);
  const detailKinds=trips.length?[...standardDetails,'calendar' as const]:standardDetails;
  const layoutQuery='(max-width: 760px)';
  const [compact,setCompact]=useState(()=>matchMedia(layoutQuery).matches);
  const [panes,setPanes]=useState({wide:false,narrow:false});
  const isOpen=compact ? panes.narrow : panes.wide;
  const [visited,setVisited]=useState(!compact);
  const [view,setView]=useState<DetailView>({kind:'updates'});
  const [commentFilter,setCommentFilter]=useState<'all'|'ai'|'mine'>('all');
  const [annotation,setAnnotation]=useState<{selection?:NoteSelection; text:string}>();
  const [annotationError,setAnnotationError]=useState('');
  const [savingAnnotation,setSavingAnnotation]=useState(false);
  const [mapExpanded,setMapExpanded]=useState(false);
  const [commentRoutes,setCommentRoutes]=useState<DocumentMapRoute[]>([]);
  const [mapVisit,setMapVisit]=useState(0);
  const [cameraRevision,setCameraRevision]=useState(0);
  const [chosenTab,setTab]=useState<typeof contextTabs[number]>();
  const [manualMapView,setMapView]=useState<PlaceView>();
  const [dismissed,setDismissed]=useState<string>();
  const [commentTarget,setCommentTarget]=useState<{id:string;reveal?:boolean}>();
  const [commentHost,setCommentHost]=useState<HTMLDivElement|null>(null);
  const [storyControls,setStoryControls]=useState<HTMLDivElement|null>(null);
  const split=useRef<HTMLDivElement>(null), contextPane=useRef<HTMLElement>(null);
  const contextTrigger=useRef<HTMLElement|null>(null);
  const stayCommentTrigger=useRef<HTMLElement|null>(null);
  const [shownReceipt,setShownReceipt]=useState<string>();
  const main=useRef<HTMLDivElement>(null),root=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null),closeButton=useRef<HTMLButtonElement>(null);
  const focusMode=useWritingMode(main);
  const trigger=useRef<HTMLElement|null>(null);
  const focusPanel=useRef(false);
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
    if(!(target instanceof Element) || !target.closest('.qr-reading-toggle,.qr-detail-collapse,[data-reading-stop],.qd-writer-content a,.qr-note-when,.qr-change-pins,.qnr-pill,.qn-file-actions,.qn-inline-picture,img[data-note-image]'))return;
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
  const heroPicture=useMemo(()=>pictureGroups(body,files,urls).flat().find(picture=>picture.file)?.file,[body,files,urls]);
  const [placeEdit,setPlaceEdit]=useState<{location:ReadingLocation;id:string;source:HTMLElement}>();
  const location=useMemo(()=>preferredReadingLocation(note.id,body),[note.id,body,manualMapView,placeEdit]);
  function configurePlace(source:HTMLElement) {
    const target=contextPane.current?.contains(source) && mapView?.place ? mapView : location;
    setPlaceEdit({location:target,id:target.itinerary?.id ?? crypto.randomUUID(),source});
  }
  const textUpdates = useMemo(() => readingTextUpdates(note, changes), [note, changes]);
  const updates=useMemo(()=>readingUpdates(note,body,textUpdates,progress,anchors,projectMarks),[note,body,textUpdates,progress,anchors,projectMarks]);
  const file=view?.kind==='files' ? files.find(f=>f.id===view.id) : undefined;
  const id=useId();
  const routes=useMemo(()=>documentMapRoutes(body,note.expansions,note.routeCards),[body,note.expansions,note.routeCards]);
  const receiptMap=useMemo(()=>receiptMapData(anchors,location.place?.label,note.receiptEdits),[anchors,location.place?.label,note.receiptEdits]);
  const routeReader=useReadingRoute(main,note.id);
  const readingRoute=routeReader.active;
  const suggested=useMemo(()=>latestStays(anchors,note.expansions,note.receiptEdits),[anchors,note.expansions,note.receiptEdits]);
  const autoList=readingRoute?readingRoute.stays:suggested;
  const autoView=useMemo(()=>autoList?.length?stayOverview(autoList,location.place?.label):undefined,[autoList,location.place?.label]);
  const autoKey=autoView && mapRequest(autoView.mapRoute);
  const mapView:PlaceView|undefined=manualMapView ?? (dismissed===autoKey ? undefined : autoView);
  const hasReceiptMap=receiptMap.places.length>0 || receiptMap.routes.length>0;
  // Only newly arrived geographic content should take the user back from comments.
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
    if(focusMode.writing)return;
    if (previous?.noteId === note.id && (chosenTab === 'story' || chosenTab === 'comments' && !!commentRequest)) return;
    setTab('map');
    setDismissed(undefined);
    setMapView(undefined);
    setPanes(previous=>previous.narrow || previous.wide ? {wide:false,narrow:false} : previous);
  },[note.id,geography,chosenTab,commentRequest]);
  const selectedRoute=useMemo(()=>mapView?.mapRoute ?? (mapView && mapForLocation(mapView)),[mapView]);
  const sidebarRoutes=useMemo(()=>{
    if(mapView?.routeOnly && selectedRoute)return [{title:mapView.stayList?'推荐住宿':selectedRoute.from.label+' → '+selectedRoute.to?.label,route:selectedRoute}];
    if(selectedRoute || !commentRoutes.length)return routes;
    const byRoute=new Map(routes.map(row=>[mapRequest(row.route),row]));
    for(const row of commentRoutes){
      const key=mapRequest(row.route);
      const existing=byRoute.get(key);
      if(!existing || (row.variants?.length ?? 0)>(existing.variants?.length ?? 0))byRoute.set(key,row);
    }
    return [...byRoute.values()];
  },[routes,commentRoutes,selectedRoute,mapView?.routeOnly,mapView?.stayList]);
  const focusRoute=selectedRoute ?? readingRoute?.route ?? commentRoutes[0]?.route;
  const lastCard=useRef<string>(undefined);
  useLayoutEffect(()=>{
    if(!readingRoute)return;
    const prior=lastCard.current;
    lastCard.current=readingRoute.key;
    if(prior && prior!==readingRoute.key && !mapExpanded && !mapView?.stayList && mapView?.routeOnly &&
      mapView.presentation==='map' && selectedRoute && mapRequest(selectedRoute)!==readingRoute.key)setMapView(undefined);
  },[readingRoute,mapView,mapExpanded,selectedRoute]);
  const emptyMap=!sidebarRoutes.length && !focusRoute && !hasReceiptMap && !location.place;
  const {position,refresh:refreshLocation}=useNoteDeviceLocation(note.id,emptyMap);
  const currentLabel=useMemo(()=>position.status==='ready' ? deviceLocationLabel(position) : '',[position]);
  const mapRows=(!sidebarRoutes.length && !hasReceiptMap && location.place)
    ? [{title:location.place.label,route:{from:location.place,mode:'walking' as const}}] : sidebarRoutes;
  const headerRoute=routes[0];
  const headerPlace=location.place ? {
    label:location.place.label,editable:true,
    open:(source:HTMLElement)=>open({kind:'place',...location,presentation:'guide'},source),
  } : headerRoute ? {
    label:headerRoute.title,editable:false,
    open:(source:HTMLElement)=>open({kind:'place',presentation:'map',place:headerRoute.route.from,mapRoute:headerRoute.route,readOnly:true},source),
  } : emptyMap && currentLabel ? {
    label:'当前位置 · '+currentLabel,editable:false,
    open:(source:HTMLElement)=>showContext('map',source),
  } : undefined;
  const summary=useMemo(()=>cardText(readableNoteLines(body).join(' '),92),[body]);
  const showingGuide=!!mapView?.place && mapView.presentation!=='map';
  const runningTasks=useMemo(()=>noteTaskProgress(note.id,anchors,projects),[note.id,anchors,projects]);
  const taskProgress=runningTasks.length ? <NoteTaskProgress tasks={runningTasks} onOpen={onOpenReceipt}/> : undefined;
  const hasComments=runningTasks.length>0 || !!note.removedFollowUps?.length || !!note.annotations?.length || note.expansions?.some(answer=>answer.answer?.trim())
    || anchors.some(anchor=>anchor.receipts.some(isCommentReceipt));
  const tab=chosenTab ?? (!emptyMap ? 'map' : hasComments ? 'comments' : 'story');
  const stays:StaySelection|undefined=tab==='map' && mapView?.stayList?.length ? {
    fromComments:!!manualMapView && !!stayCommentTrigger.current,
    list:mapView.stayList,index:mapView.stopIndex,rooms:mapView.staySection==='rooms',
    choose(index,staySection){
      const place=mapView.mapRoute?.stops?.[index??0];
      if(!place)return;
      setMapView({...mapView,stopIndex:index,place,staySection});
      if(staySection==='map')setCameraRevision(n=>n+1);
    },
    close(){
      setMapExpanded(false);
      const source=manualMapView && stayCommentTrigger.current;
      stayCommentTrigger.current=null;
      setMapView(undefined);setDismissed(autoKey);
      if(source){
        setTab('comments');
        requestAnimationFrame(()=>source.isConnected?source.focus({preventScroll:true}):focusContext('comments'));
        return;
      }
      requestAnimationFrame(()=>contextTrigger.current?.isConnected?contextTrigger.current.focus({preventScroll:true}):focusContext('map'));
    },
  }:undefined;
  // Filters also apply to a manually focused map. Retain an open room
  // only when the same property survives the filter and renumber the pins.
  function filterStays(route:GoogleNoteRoute,list:NonNullable<PlaceView['stayList']>){
    if(!list.length || !manualMapView?.stayList || !stays || !selectedRoute || mapRequest(route)!==mapRequest(selectedRoute))return;
    const prior=stays.index===undefined?undefined:stays.list[stays.index];
    const index=prior?list.findIndex(p=>p.name===prior.name && p.address===prior.address && p.placeId===prior.placeId):-1;
    const next=stayOverview(list,location.place?.label);
    setMapView(index<0?next:{...next,stopIndex:index,staySection:manualMapView.staySection,place:next.mapRoute.stops![index]});
    setCameraRevision(n=>n+1);
  }
  function startAnnotation() {
    const editor=main.current?.querySelector<HTMLElement>('.qd-writer-content');
    const seed=main.current?.querySelector<HTMLElement>('[data-note-source]');
    const selection=window.getSelection();
    const range=selection?.rangeCount ? selection.getRangeAt(0) : undefined;
    const anchor=editor && seed && range && !range.collapsed && editor.contains(range.commonAncestorContainer)
      ? notePassage(editor,seed,body,range)?.selection : undefined;
    setAnnotation({selection:anchor,text:''});
    setAnnotationError('');
  }
  async function saveAnnotation() {
    if (!annotation?.text.trim() || savingAnnotation) return;
    setSavingAnnotation(true);
    setAnnotationError('');
    const item={id:crypto.randomUUID(),at:new Date().toISOString(),...annotation,text:annotation.text.trim()};
    try {
      await mutateKnowledge(library=>{
        const current=library.notes.find(n=>n.id===note.id);
        if (!current) throw Error('笔记已移除');
        current.annotations=[...(current.annotations ?? []),item];
      });
      setAnnotation(undefined);
      setCommentFilter('all');
      setCommentTarget({id:'manual:'+item.id});
    } catch { setAnnotationError('批注保存失败，请重试。'); }
    finally { setSavingAnnotation(false); }
  }
  function chooseContext(next:typeof tab) {
    if (next!=='map')setMapExpanded(false);
    else if(tab!=='map') {
      setMapView(undefined);
      stayCommentTrigger.current=null;
      setMapVisit(visit=>visit+1);
    }
    setTab(next);
  }
  function focusContext(which:typeof tab) {
    document.getElementById(id+'-tab-'+which)?.focus({preventScroll:true});
  }
  function showContext(which:typeof tab,source?:HTMLElement) {
    focusMode.exit();
    const fromDetails = source && panel.current?.contains(source);
    if (source && !fromDetails && !contextPane.current?.contains(source)) contextTrigger.current=source;
    if (isOpen) setPanes(previous=>({...previous,[compact?'narrow':'wide']:false}));
    setTab(which);
    if (source && !contextPane.current?.contains(source)) requestAnimationFrame(()=>focusContext(which));
  }
  function expand(source?:HTMLElement) {
    focusMode.exit();
    if(source && !panel.current?.contains(source)) trigger.current=source;
    if(!isOpen) {
      focusPanel.current=true;
      setPanes(prev=>({...prev,[compact?'narrow':'wide']:true}));
    }
  }
  useEffect(()=>{
    if(commentRequest)open({kind:'comments',id:commentRequest.id});
  },[commentRequest]);
  function open(next:ReadingView,source?:HTMLElement) {
    if(next.kind==='comments') {
      if(next.id){setCommentTarget({id:next.id,reveal:next.reveal});setCommentFilter(filter=>filter==='mine' && !next.id!.startsWith('manual:') ? 'all' : filter);}
      showContext('comments',source);
      return;
    }
    if(next.kind==='place') {
      const target=next.place ? next : {...next,...preferredReadingLocation(note.id,body)};
      if(!target.readOnly)rememberReadingLocation(note.id,target);
      stayCommentTrigger.current=target.stayList && source && commentHost?.contains(source)?source:null;
      if(target.routeOnly)setCameraRevision(revision=>revision+1);
      setMapView(target);
      showContext('map',source);
      return;
    }
    expand(source);
    setShownReceipt(next.kind === 'messages' ? next.receiptIds?.[0] : undefined);
    setView(next);
    if(isOpen && source && !panel.current?.contains(source) && next.kind!=='image')
      requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('[role=tab][aria-selected=true]')?.focus({preventScroll:true}));
  }
  const [receiptError,setReceiptError]=useState('');
  function selectReceipt(receipt:NonNullable<typeof updates[number]['receipt']>) {
    setShownReceipt(shownReceipt===receipt.id?undefined:receipt.id);
    if (isUnreadReceipt(receipt,note.readReceiptIds)) markReceiptRead(receipt.id);
  }
  function markReceiptRead(receiptId:string) {
    if (note.readReceiptIds?.includes(receiptId)) return;
    setReceiptError('');
    void mutateKnowledge(library=>{
      const saved=library.notes.find(n=>n.id===note.id);
      if(saved)saved.readReceiptIds=[...new Set([...(saved.readReceiptIds??[]),receiptId])];
    }).catch(()=>setReceiptError('已读标记未保存。'));
  }
  function close(fromToggle?:HTMLElement){
    const saved=fromToggle ? undefined : caret.current, previous=fromToggle??trigger.current;
    caret.current=undefined;trigger.current=null;
    setPanes(prev=>({...prev,[compact?'narrow':'wide']:false}));
    requestAnimationFrame(()=>{
      if(saved && saved.editor.contains(saved.range.commonAncestorContainer)){
        saved.editor.focus({preventScroll:true});
        const s=window.getSelection(),r=saved.range;
        if(saved.backward)s?.setBaseAndExtent(r.endContainer,r.endOffset,r.startContainer,r.startOffset);
        else s?.setBaseAndExtent(r.startContainer,r.startOffset,r.endContainer,r.endOffset);
        restoreScroll(saved.scroll);
      } else {
        const outside=previous?.isConnected ? previous.closest<HTMLElement>('button,a[href],input,textarea,[contenteditable=true]') : null;
        (outside??root.current?.querySelector<HTMLElement>('.qr-reading-toggle'))?.focus({preventScroll:true});
      }
    });
  }
  function returnToMap() {
    setMapView(previous=>previous && {...previous,presentation:'map'});
    setTab('map');
    requestAnimationFrame(()=>focusContext('map'));
  }
  useEffect(()=>{
    const media=matchMedia(layoutQuery);
    const refresh=()=>{
      const previousFocus=document.activeElement;
      const focusedPane=panel.current?.contains(previousFocus);
      const focusedMain=main.current?.contains(previousFocus) || contextPane.current?.contains(previousFocus);
      if(panel.current?.querySelector('.qpg-lightbox[open]')) {
        setPanes(previous=>({...previous,[media.matches?'narrow':'wide']:true}));
      }
      setCompact(media.matches);
      if(focusedPane || focusedMain)requestAnimationFrame(()=>{
        if(focusedPane && panel.current?.closest('[inert]'))root.current?.querySelector<HTMLElement>('.qr-reading-toggle')?.focus({preventScroll:true});
        if(focusedMain && main.current?.inert)closeButton.current?.focus({preventScroll:true});
      });
    };
    media.addEventListener('change',refresh);
    return()=>media.removeEventListener('change',refresh);
  },[]);
  useLayoutEffect(()=>{
    if(!isOpen)return;
    setVisited(true);
    if(focusPanel.current){focusPanel.current=false;closeButton.current?.focus({preventScroll:true});}
  },[isOpen]);
  useLayoutEffect(()=>{
    const el=root.current;if(!el)return;
    const size=new ResizeObserver(()=>{el.style.setProperty('--qr-note-left',el.getBoundingClientRect().left+'px');});size.observe(el);return()=>size.disconnect();
  },[]);
  const edits=useMemo(()=>updates.filter(update=>!update.receipt),[updates]);
  const inlineEdits=useMemo(()=>edits.filter(update=>!update.answer),[edits]);
  const displayed=edits.filter(u=>view.kind==='updates' && (view.updateIds ? view.updateIds.includes(u.id) : view.line===undefined||view.line===u.line));
  const messages=updates.filter(update=>update.receipt || update.answer);
  const inboxRows=useMemo(()=>{
    const read=new Set(note.readReceiptIds);
    const quotes=new Map<string,string>();
    for(const anchor of anchors)for(const receipt of anchor.receipts)quotes.set(receipt.id,anchor.quote);
    return updates.flatMap(({receipt,line})=>receipt?[{
      receipt,line,quote:quotes.get(receipt.id),unread:isUnreadReceipt(receipt,read)
    }]:[]);
  },[updates,note.readReceiptIds,anchors]);
  function locateReceipt(id:string,source:HTMLElement){
    const row=inboxRows.find(item=>item.receipt.id===id);
    if(!row)return;
    if(row.line!==undefined && isCommentReceipt(row.receipt)){
      open({kind:'comments',id:'receipt:'+id,reveal:true},source);
    }else open({kind:'messages',receiptIds:[id]},source);
    if(row.unread)markReceiptRead(id);
  }
  function openTaskReplies(source:HTMLElement) {
    open({kind:'messages',receiptIds:inboxRows.map(row=>row.receipt.id)},source);
    setShownReceipt(undefined);
  }
  const visibleMessages=view.kind==='messages' && view.receiptIds ? messages.filter(update=>view.receiptIds!.includes(update.receipt?.id ?? update.id)) : messages;
  return <ReadingDetailContext.Provider value={{open,writing:focusMode.writing,toggleWriting:()=>{
      if(isOpen)setPanes({wide:false,narrow:false});
      setMapExpanded(false);stopScrollRestore.current?.();focusMode.toggle();
    },filterStays,selectedStay:stays && stays.index!==undefined?stays.list[stays.index]?.name:undefined,routeReader,routeCards:note.routeCards,stageRouteCard,commentHost,commentFilter,taskProgress,insertCommentAnswer:onInsertAnswer,commentPanelId:id+'-comments-panel',commentsActive:tab==='comments',commentTarget,setCommentRoutes,cover,title,setTitle,configurePlace,commitPlace,updates:edits.length,taskReplies:{rows:inboxRows,locate:locateReceipt,open:openTaskReplies},headerPlace,files,current:isOpen?view:undefined,panelId:id+'-drawer',toggle:source=>isOpen?close(source):expand(source)}}>
    {receiptError && <p role="alert" className="qr-reply-error">{receiptError}</p>}
    <div ref={root} className="qr-reading-layout" data-writing={focusMode.writing||undefined} data-open={isOpen || undefined} data-cover={!!cover || undefined}
      onClickCapture={event=>{
        if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
        const link=event.target instanceof Element && event.target.closest<HTMLAnchorElement>('[data-note-result-tray] a[href], .qnr-records a[href], .qnr-content a[href], .qn-comment-body a[href], .qnr-travel-content a[href]');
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
      onPointerDownCapture={e=>{if(!panel.current?.contains(e.target as Node))caret.current=undefined;rememberPosition(e.target);}}
      onKeyDownCapture={e=>{if(e.key==='Enter' || e.key===' ')rememberPosition(e.target);}}
      onKeyDown={e=>{
        if(e.key!=='Escape' || e.defaultPrevented || e.nativeEvent.isComposing)return;
        if(focusMode.writing && !(e.target as Element).closest('dialog,[role=menu],.qd-writer-link')){
          e.stopPropagation();e.preventDefault();focusMode.toggle();return;
        }
        if(stays && contextPane.current?.contains(e.target as Node) && !mapExpanded){e.preventDefault();stays.close();return;}
        if(mapExpanded && contextPane.current?.contains(e.target as Node)){e.preventDefault();setMapExpanded(false);return;}
        if(isOpen && panel.current?.contains(e.target as Node)) {e.preventDefault();close();}
        else if(contextPane.current?.contains(e.target as Node)) {
          if(tab==='map' && mapView?.presentation!=='map' && mapView?.place){e.preventDefault();returnToMap();}
          else if(contextTrigger.current?.isConnected){e.preventDefault();contextTrigger.current.focus({preventScroll:true});}
        }
      }}>
      <div className="qr-reading-page-head">{header}</div>
      <div className="qr-editor-workspace" ref={split}>
      <div className="qr-editor-columns">
      <div className="qr-reading-main" ref={main} inert={isOpen && compact} onInputCapture={()=>{caret.current=undefined;}} onClick={e=>{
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
            if(comment)open({kind:'comments',id:comment},link);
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
      }}><SplitRouteContext.Provider value={{
        openMap:(route,index)=>open({kind:'place',presentation:'map',readOnly:true,mapRoute:route,stopIndex:index,place:route.stops?.[index] ?? route.from}),
        openPlace:(place,mapRoute,index)=>open({kind:'place',presentation:'guide',readOnly:true,place,mapRoute,stopIndex:index})
      }}>{children}</SplitRouteContext.Provider><NoteTripGuides key={note.id} trips={trips}/></div>
      <ExperienceHint host={main} selector=".qd-writer-content" titleSelector=".qd-note-title" text={body} title={title} sourceId={note.id} disabled={isOpen && compact}/>
      {indexed && <ReadingUpdateMarks host={main} body={body} updates={inlineEdits} openKey={isOpen && view.kind==='updates'?view.pin:undefined} open={(pin,el)=>open({kind:'updates',line:pin.line,pin:pin.key,updateIds:pin.ids},el)}/>}
      <aside ref={contextPane} className="qr-note-context" data-context={tab} data-stays={!!stays || undefined} data-stay-open={!!stays && !!manualMapView?.stayList || undefined} data-guide={showingGuide || undefined} data-map-expanded={mapExpanded && tab==='map' || undefined} aria-label="笔记地图与批注" inert={compact && isOpen}>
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
          {tab==='comments' && <div className="qr-comment-controls">
            <label className="qr-comment-filter"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 4h18l-7 8v6l-4 2v-8z"/></svg><select aria-label="筛选批注" value={commentFilter} onChange={event=>setCommentFilter(event.target.value as typeof commentFilter)}>
              <option value="all">全部</option><option value="ai">AI 与任务</option><option value="mine">我的批注</option>
            </select></label>
            <button type="button" onMouseDown={event=>event.preventDefault()} onClick={startAnnotation}><Icon name="plus" size={16}/>添加批注</button>
          </div>}
          {tab==='map' && !stays?.rooms && !showingGuide && (hasReceiptMap || mapRows.length>0 || !!focusRoute || (emptyMap && position.status==='ready')) && <button className="qr-map-expand" type="button" aria-label={mapExpanded?'退出全屏地图':'展开地图'}
            onClick={()=>setMapExpanded(!mapExpanded)}><Icon name={mapExpanded?'contract':'expand'} size={17}/></button>}
          {tab==='map' && showingGuide &&
            <button className="qr-context-back" type="button" onClick={returnToMap}><Icon name="chevron-left" size={14}/>返回地图</button>}
        </div>
        <div role="tabpanel" tabIndex={0} className="qr-context-map" id={id+'-map-panel'} aria-labelledby={id+'-tab-map'} hidden={tab!=='map'}>
          {stays && <StayNavigation {...stays}/>}
          {tab==='map' && <div className="qr-context-map-frame" data-room-view={stays?.rooms || undefined} data-with-guide={showingGuide || undefined}>
            {emptyMap ? position.status==='ready'
              ? <DeviceLocationMap fix={position} label={currentLabel} refresh={refreshLocation}/>
              : <p className="qr-reading-empty qr-location-status" role="status">{position.status==='locating' && <LoadingDots/>}{positionMessage(position)}
                {position.status!=='locating' && <button type="button" onClick={refreshLocation}>{position.status==='idle'?'使用当前位置':'重新定位'}</button>}
              </p>
              : <DocumentMap replyPlaces={mapView?.routeOnly ? undefined : receiptMap.places} replyRoutes={mapView?.routeOnly ? undefined : receiptMap.routes} noteId={note.id} key={mapVisit} routes={mapRows} readingKey={readingRoute?.key} focusRoute={focusRoute} focusStop={mapView?.stopIndex} cameraRevision={mapView?.routeOnly?cameraRevision:undefined}
              onPlace={(place,mapRoute,stopIndex,location)=>stays?stays.choose(stopIndex,'map'):open({kind:'place',place,mapRoute,stopIndex,presentation:'guide',
                itinerary:location?.itinerary,readOnly:!location,routeOnly:mapView?.routeOnly})}/>}
          </div>}
          {stays && <StaySelectionPanel {...stays}/>}
          {tab==='map' && showingGuide && mapView && <ReadingPlacePanel {...mapView}/>}
        </div>
        <div className="qr-context-story" role="tabpanel" id={id+'-story-panel'} aria-labelledby={id+'-tab-story'} hidden={tab!=='story'}>
          <NoteStoryMap key={note.id} main={main} note={note} title={title} body={body} visible={tab==='story'}
            discussionProjectId={discussionProjectId} saveDraft={commitPlace} controls={storyControls}/>
        </div>
        <div ref={setCommentHost} className="qn-comments-scroll" role="tabpanel" tabIndex={0} id={id+'-comments-panel'}
          aria-labelledby={id+'-tab-comments'} hidden={tab!=='comments'}>
          {annotation && <form className="qr-annotation-form" onSubmit={event=>{event.preventDefault();void saveAnnotation();}}>
            {annotation.selection && <blockquote>{annotation.selection.quote}</blockquote>}
            <textarea autoFocus aria-label="批注内容" placeholder="写下批注…" maxLength={6000} value={annotation.text}
              onChange={event=>setAnnotation({...annotation,text:event.target.value})}
              onKeyDown={event=>{if(event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing){event.preventDefault();void saveAnnotation();}}}/>
            <div><button type="button" onClick={()=>setAnnotation(undefined)}>取消</button><button type="submit" disabled={savingAnnotation || !annotation.text.trim()}>保存批注</button></div>
            {annotationError && <p role="alert">{annotationError}</p>}
          </form>}
          {!hasComments && !noteIdeaCards(body).size && <p className="qr-context-empty">这篇笔记还没有批注。</p>}
        </div>
      </aside>
      </div>
      </div>
      <div id={id+'-drawer'} className="qr-reading-aside-slot" hidden={!isOpen} inert={!isOpen}>
      {(isOpen || visited) && <aside ref={panel} className="qr-reading-aside" aria-label="笔记详情分栏">
        {!compact && <ReadingDrawerResize layout={root} drawer={panel} kind="details"/>}
        <div className="qr-detail-controls qr-note-overview"><header className="qr-drawer-bar"><Icon name="bookmark" size={15}/><span>{view.kind==='messages' && view.receiptIds ? '任务回执' : '笔记详情'}</span>
          {hasComments && <button type="button" className="qn-comments-open" onClick={e=>open({kind:'comments'},e.currentTarget)}><Icon name="message" size={14}/>批注</button>}
          <button data-qd-dismiss ref={closeButton} type="button" className="qr-detail-collapse" aria-label="收起右侧分栏" title="收起右侧分栏" onClick={()=>close()}><Icon name="close" size={16}/></button></header>
          <div className="qr-reading-drawer-title"><strong>{title || '未命名笔记'}</strong>{view.kind!=='messages' && <p>{summary}</p>}</div>
          {view.kind!=='messages' && (cover || heroPicture) && <div className="qr-overview-photo">{cover ? <img src={cover} alt=""/> : heroPicture && <DeferredNoteImage key={note.id+heroPicture.id} noteId={note.id} file={heroPicture} alt={heroPicture.name} thumbnail/>}</div>}
          <div className="qr-floating-tabs" role="tablist" aria-label="详情内容">{detailKinds.map((kind,index)=>
            <button key={kind} type="button" role="tab" id={id+'-'+kind} aria-selected={kind===view.kind}
              aria-controls={id} tabIndex={kind===view.kind?0:-1} onClick={event=>open({kind},event.currentTarget)}
              onKeyDown={event=>{
                const next={ArrowLeft:(index+detailKinds.length-1)%detailKinds.length, ArrowRight:(index+1)%detailKinds.length, Home:0, End:detailKinds.length-1};
                if (!(event.key in next) || event.altKey || event.metaKey || event.ctrlKey) return;
                event.preventDefault();
                const nextKind=detailKinds[next[event.key as keyof typeof next]];
                const target=document.getElementById(id+'-'+nextKind);
                if(target){open({kind:nextKind},target);target.focus({preventScroll:true});}
              }}>{labels[kind]}</button>)}</div>

        </div>
        <div id={id} role="tabpanel" tabIndex={0} aria-labelledby={id+'-'+view.kind} className="qr-reading-detail-content" key={view.kind}>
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
            onComment={isCommentReceipt(receipt) ? el=>{
              open({kind:'comments',id:'receipt:'+receipt.id,reveal:true},el);
              if(isUnreadReceipt(receipt,note.readReceiptIds))markReceiptRead(receipt.id);
            } : undefined}
            onOpen={onOpenReceipt} onSelect={()=>selectReceipt(receipt)}/>;})}</ol>

        </>}
        {isOpen && view.kind==='calendar' && <NoteTripGuides key={note.id} trips={trips} calendar/>}
        {view.kind==='image' && <ReadingPictures key={note.id} note={note} onUpload={onUploadPictures} onCite={onCitePicture} body={body} files={files} urls={urls}
          selectedId={view.id} select={id=>open({kind:'image',id})}/>}
        {view.kind==='files' && <>{files.length ? <div className="qr-reading-file-table"><table aria-label="笔记附件"><thead><tr><th scope="col">文件</th><th scope="col">大小</th></tr></thead><tbody>{files.map(f=><tr key={f.id} data-selected={file?.id===f.id}>
          <td><button type="button" aria-current={file?.id===f.id||undefined} onClick={()=>open({kind:'files',id:f.id})}><FormatGlyph format={attachmentFormat(f)}/>{f.name}</button></td><td>{fileSize(f.size)}</td>
          </tr>)}</tbody></table></div> : <p className="qr-reading-empty">尚未添加附件。</p>}
          {file && <FileView key={file.id} id={note.id} file={file} ready={view.preview}/>}</>}
        </div>
      </aside>}
      </div>
    </div>
    {placeEdit && <ReadingPlacePicker value={placeEdit.location.itinerary ?? (placeEdit.location.place ? {stops:[placeEdit.location.place],roadTrip:false} : undefined)}
      initialStop={placeEdit.location.stopIndex ?? 0}
      onConfirm={async itinerary=>{
        const route={...itinerary,id:placeEdit.id};
        await onSavePlace(placeEdit.location,route);
        const stopIndex=Math.min(placeEdit.location.stopIndex ?? 0,route.stops.length - 1);
        const selected={itinerary:route,place:route.stops[stopIndex],stopIndex};
        rememberReadingLocation(note.id,selected);
        open({kind:'place',...selected,presentation:'map'},placeEdit.source);
      }}
      onClose={()=>{setPlaceEdit(undefined);placeEdit.source.focus({preventScroll:true});}}/>}
    </ReadingDetailContext.Provider>;
}
