import {ProjectLinkButton} from '../../../src/components/ui/ProjectLinkButton';
import {LivePlaces} from './GooglePlaces';
import {tripPictureScope} from '../../../src/data/tripPictureScope';
import {placeIcon} from '../../../src/data/maps/placeSymbol';
import {ChatAgentScope,useStudioRecipient} from '../../../src/components/chat/ChatAgent';
import {useConversationEntry} from '../../../src/components/chat/ConversationAccess';
import {useSurfaceChange} from '../../../src/components/ui/surfaceMotion';
import {useWritingMode} from '../useWritingMode';
import {currentVenues} from '../../../src/data/venueUpdate';
import {DocumentImpact} from '../DocumentImpact';
import {detachedTime} from '../../../src/data/guideRecovery';
import {ReconcileGuide} from './ReconcileGuide';
import {MapSyncState} from './MapSyncState';
import {useCallback,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {DocumentContents} from '../DocumentContents';
import {BackButton} from '../../../src/components/ui/BackButton';
import {Icon,type IconName} from '../../../src/components/ui/Icon';
import {ReceiptNote} from '../../../src/components/results/receiptMarkdownSections';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeLibrary,KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {saveDiscovery} from '../../../src/data/discoveryStore';
import {noteEntry} from '../../../src/data/temporaryConversation';
import type {TripItem} from '../../../src/data/tripPlan';
import {planResult,studioPlaces,type StudioMode,type StudioPlace,type StudioTurn} from '../../../src/data/travelStudio';
import {previousAdjustment} from '../../../src/data/dayReflow';
import {withLiveCovers} from '../../../src/data/placePreview';
import {createCardCovers} from '../../../src/data/tripCardCovers';
import {useSavedTripCards} from './useSavedTripCards';
import {tripBrief,tripWindow} from '../../../src/data/tripBrief';
import {
  acknowledgeStudioTurn,submitStudio,linkedGuide,updateBrief,linkStudioProject,undoFilledItinerary,
  undoScheduleEdit,watchStudio,studioJob,studioJobs,studioReturns,undoDraft,canSync,fillingItinerary,type StudioSubmission,
} from '../../../src/data/studioStore';
import {pendingItinerary} from '../../../src/data/projections/pendingItinerary';
import {byItem,tripRows} from '../../../src/data/studioTable';
import {StudioContext,useStudio,tabs,type Tab,type MapRouteTarget,message} from './context';
import type {MapPageProps} from './MapPage';
import {useTripPace} from './TripPace';
import {withServiceNotices} from '../../../src/data/tripPace';
import {useTripServices} from './useTripServices';
import {Explore,Inspiration,PlaceSheet,type ExploreState} from './Explore';
import {Transit} from './Journey';
import {Schedule,Calendar} from './Schedule';
import {Budget} from './Budget';
import {PlaceCaptureDialog,type PlaceEditor} from './PlaceCapture';
import {FollowContext} from '../worknote/FollowContext';
import {FollowStatus,useFollowPanel} from '../worknote/NoteFollow';
import {PrepareTask} from '../worknote/PrepareTask';
import { Organize, TripSetup, WorkArrangementDialog } from './DeferredStudioDialogs';
import {requestWork} from '../../../src/data/workRequest';
import {channelEdition} from '../../../src/data/chat/channels';
import {writingDirectory,workScopePath} from '../../../src/data/projections/workWriting';
import {scheduleConversation,scheduleNoteProjects} from '../../../src/data/projections/scheduleNoteProjects';
import {StudioChat,Draft} from './StudioChat';
import {NoteSidebar,useNoteSidebar} from './StudioInspector';
import {Attach,Choices,ComposeAs,History,Mark} from './StudioTools';
import {FormatPane,type FormatSource} from './FormatPane';
import {Projects} from '../worknote/Projects';
import {Ideas,FinishGuide} from './Planning';
import {Bookings,type BookingView} from './Bookings';
import {TripMedia} from './TripMedia';
import { deferredDialog, deferredView } from '../../../src/components/layout/PageRenderBoundary';
import {DayPreview} from './TripChoices';
import {EditionReader} from './EditionReader';
import {Document,Sources,ExportDocument,TextEditor} from './Document';
import type { OutputType } from '../worknote/Organize';
import {PageBookContext,useNotePages} from './useNotePages';
import {PageSurface} from './NotePages';
import {PageDialogs} from './PageDialogs';
import {WorkWorkspace} from '../worknote/WorkWorkspace';
import {TripInbox} from './TripInbox';
import {currentUpdate} from '../../../src/data/projections/tripUpdates';
import {turnFocus} from '../../../src/data/tripRecheck';
import type {ReceiptAnchor} from '../../../src/data/noteReceipts';
import './studio.css';
// Shared by an existing itinerary and the setup dialog. Either can open first.
import './planning.css';
import './workspace.css';
import './itinerary.css';
import './trip-choices.css';
import './stop-edit.css';
import './trip-postcards.css';
import './day-journal.css';
import './travel-motion.css';

const glyph:Record<Tab,IconName>={edition:'box',ideas:'bulb',bookings:'bed',media:'picture',body:'document',traffic:'transit',guide:'bookmark',schedule:'list-bullets',explore:'map-pin',
  saved:'star',calendar:'calendar',map:'map',inspire:'picture',sources:'link'};
const DeferredMap = deferredView('旅行地图', () => import('./MapPage').then(m => m.MapPage), 'panel');

// The conversation stays usable while the map loads. Capture its starting
// point when this map opens so questions sent during the import still count.
function MapPage(props:MapPageProps){
  const {studio}=useStudio();
  const [seenOnOpen]=useState(()=>{
    const last=studio.turns.at(-1);
    return props.located||props.subset||last?.updateView!=='map'?last?.id:undefined;
  });
  return <DeferredMap {...props} seenOnOpen={seenOnOpen}/>;
}
const PlanEditor = deferredDialog('编辑行程', () => import('./PlanEditor').then(m => m.PlanEditor));

const travelTabs:Tab[]=['ideas','explore','schedule','map','calendar','bookings','sources'];
const secondary:Tab[]=['saved','traffic','inspire','media','guide'];
const plain:Tab[]=['body','sources','edition'];
type Tools={discovery?:boolean;backLabel?:string;tripReceipts?:ReceiptAnchor[];tripSources?:boolean;openNote:(id:string)=>void;progressId?:string;note:KnowledgeNote;back:()=>void;formatting:FormatSource};

export function StudioWorkspace(props:Tools&{library:KnowledgeLibrary}){
  const {showNoteToasts}=useWorkdeck();
  useLayoutEffect(()=>showNoteToasts(props.note.id),[showNoteToasts,props.note.id]);
  useLayoutEffect(()=>acknowledgeStudioTurn(props.note),[props.note]);
  if(props.note.studio?.kind==='note'&&props.note.studio.work)return <WorkWorkspace {...props} notes={props.library.notes}/>;
  return <StudioContent {...props}/>;
}
function StudioContent({note,library,back,backLabel,formatting,openNote,tripSources,tripReceipts,discovery}:Tools&{library:KnowledgeLibrary}){
  const {notes}=library;
  const [saving,setSaving]=useState(false);
  const [output,chooseOutput]=useState<{kind?:OutputType;text?:string;sent?:()=>void}>();
  const jobs=useSyncExternalStore(watchStudio,()=>studioJobs(note.id));
  const job=studioJob(note.id);
  const studio=useSavedTripCards(note.studio!,note.id,!!jobs?.length),plan=note.projectTripPlan;
  const travel=studio.kind==='travel',result=planResult(studio);
  const [hiddenDraft,hideDraft]=useState<string>();
  const availableDraft=useMemo(()=>pendingItinerary(note),[note]);
  const proposal=availableDraft?.turn.id===hiddenDraft?undefined:availableDraft;
  const visiblePlan=proposal?.plan??plan;
  const {toast,projectSnapshots,snap}=useWorkdeck();
  const calendar=useMemo(()=>scheduleNoteProjects(note,projectSnapshots),[note,projectSnapshots]);
  const recipient=useStudioRecipient(note.id,scheduleConversation(studio,calendar?.binding),snap.defaultAgent);
  const [arrangement,setArrangement]=useState<{request:string;source:KnowledgeNote}>();
  function manage(request:string){
    void (async()=>{const source=format?await formatting.flush():note;if(source)setArrangement({request,source})})().catch(e=>notice(message(e),true));
  }
  const [projects,chooseProject]=useState(false);
  const owner=studio.work?.owner;
  const project=workScopePath(projectSnapshots,owner);
  const [format,formattingOpen]=useState(!travel&&(formatting.preferred||!!studio.fromExisting||formatting.hasWork));
  const following=useFollowPanel(note,format?formatting.flush:async()=>note,!!job);
  const [formatAt,locateFormat]=useState<{line:number}>();
  const [returning]=useState(()=>{
    const last=studio.turns.at(-1);
    return travel&&!tripSources&&last&&last.id===studioReturns().get(note.id)&&currentUpdate(note,last)?last:undefined;
  });
  const scope=turnFocus(returning)?.scope;
  const [tab,show]=useState<Tab>(()=>{
    if(travel&&tripSources)return 'sources';
    if(returning?.updateView)return scope==='saved'?'saved':returning.originalId?'ideas':returning.updateView;
    return travel&&!linkedGuide(note)&&(!studio.generated||studio.planning)?visiblePlan?.days.some(d=>d.items.length)?'schedule':'ideas':'body';
  });
  const [trip,configure]=useState<KnowledgeNote>(),[finishing,prepare]=useState(false);
  const [inSession,restore]=useState<KnowledgeNote>();
  const before=inSession?.projectTripPlan&&inSession.projectTripPlan.revision+1===plan?.revision?
    inSession:previousAdjustment(note);
  const completed=linkedGuide(note);
  const diff=travel&&!completed?detachedTime(note):undefined;
  const canUndo=!!before?.projectTripPlan&&before.projectTripPlan.revision+1===plan?.revision&&before.studio?.activePlanId===studio.activePlanId;
  const scheduled=!!plan?.days.some(d=>d.items.length);
  const canFinish=scheduled&&!fillingItinerary(note);
  const finish=()=>{if(completed)go('body');else if(!scheduled)go('schedule');else prepare(true)};
  const [current,setDay]=useState(returning?.bookingFor?.day??(returning?.operation?.day??1)-1);
  const filters=useRef<{explore:ExploreState;saved:ExploreState}>({explore:{},saved:{}});
  const ideaFilter=useRef<{key?:string;term?:string}>({});
  const savedPositions=useRef<Partial<Record<Tab,number>>>({});
  const keyboardDestination=useRef<Tab|undefined>(undefined);
  const previousDay=useRef<Partial<Record<Tab,number>>>({});
  const [legId,setLeg]=useState<string>();
  const [closedDays,setClosedDays]=useState<Set<string>>(()=>new Set());
  const foldDay=useCallback((key:string,closed:boolean)=>{
    setClosedDays(prev=>{
      if(prev.has(key)===closed)return prev;
      const next=new Set(prev);
      if(closed)next.add(key);else next.delete(key);
      return next;
    });
  },[]);
  const selectDay=useCallback((index:number)=>{
    setDay(index);setLeg(undefined);
    savedPositions.current.traffic=0;
  },[]);
  const range=useMemo(()=>tripWindow(studio,visiblePlan),[studio,visiblePlan]);
  const day=Math.max(0,Math.min(current,(range.days??1)-1));
  const [collapsed,hide]=useState(false);
  const panel=useRef<HTMLElement>(null);
  const {writing:focus,toggle:toggleFocus,exit:exitFocus}=useWritingMode(panel,'.qr-reading-main');
  const nav=useRef<HTMLElement>(null);
  const [compact,setCompact]=useState(false);
  const [width,resize]=useState(37);
  const [past,history]=useState(false),[viewing,viewDraft]=useState<StudioTurn>();
  const [costs,estimate]=useState(false);
  const [material,adding]=useState<{initial?:string;saved?:()=>void}>();
  const manualCollapse=useRef(false);
  const narrowRef=useRef(false);
  useLayoutEffect(()=>{
    const root=panel.current;
    if(!root)return;
    // Resizing an open sheet must not hide its opener behind the chat.
    // Remember the pane before the dialog takes focus, including nested sheets.
    let paper=false;
    const rememberPane=(event:Event)=>{
      const target=event.target;
      if(target instanceof Element&&!target.closest('dialog'))paper=!!target.closest('.qds-paper');
    };
    root.addEventListener('focusin',rememberPane,true);
    root.addEventListener('pointerdown',rememberPane,true);
    const measure=(width:number)=>{
      if(width<=0)return;
      const narrow=width<=840;
      if(narrow&&nav.current&&nav.current.scrollWidth>nav.current.clientWidth){
        nav.current.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'center'});
      }
      if(narrow===narrowRef.current)return;
      narrowRef.current=narrow;setCompact(narrow);
      // A modal in a hidden column still blocks the page. Keep its owner
      // visible, and keep an active answer in view when the columns collapse.
      const modal=root.querySelector('dialog[open]');
      if(modal){
        if(modal.closest('.qds-paper')||paper)hide(narrow || manualCollapse.current);
        return;
      }
      if(!narrow){hide(manualCollapse.current);return;}
      const reading=root.querySelector('.qn-work [data-work-current]');
      const editing=root.querySelector('.qds-paper:focus-within');
      hide(!studioJob(note.id) && (!!editing || !reading?.getClientRects().length));
    };
    measure(root.clientWidth);
    const watcher=new ResizeObserver(([entry])=>measure(entry.contentRect.width));
    watcher.observe(root);
    return ()=>{
      watcher.disconnect();
      root.removeEventListener('focusin',rememberPane,true);
      root.removeEventListener('pointerdown',rememberPane,true);
    };
  },[note.id]);
  const [edit,editing]=useState<boolean|string>(false),[download,saveAs]=useState(false);
  const openEdit=()=>{if(!travel){go('body');formattingOpen(true)}else editing(true)};
  const [sheet,view]=useState<{p:StudioPlace;photo?:string;session:number}>();
  const [placeEditor,capturePlace]=useState<PlaceEditor>();
  const [located,locate]=useState<StudioPlace>();
  const [routeTarget,showRoute]=useState<MapRouteTarget>();
  const [mapKeys,setMapKeys]=useState<string[]>();
  const bookingView=useRef<BookingView>({service:returning?.bookingFor?.category??(scope==='stay'||scope==='food'?scope:
    scope==='transport'||scope==='flights'?'transport':undefined),slot:returning?.bookingFor?.item});
  const [mapOrigin,remember]=useState<Tab>('schedule'),[single,mapScope]=useState<boolean|'overview'>(returning?.updateView==='map');
  const [picker,arrange]=useState<{item?:TripItem;day?:number;slot?:string;prefill?:import('../../../src/data/tripOperations').TimeDraft;selection?:StudioPlace}>();
  const [jump,requestJump]=useState<{index:number}>();
  const [dayPreview,previewDay]=useState<{id:string;index:number}>();
  const [quote,setQuote]=useState('');
  const main=useRef<HTMLDivElement>(null);
  const pending=useRef(job?.id);
  const folded=collapsed||focus;
  const compactTrip=travel&&compact,chatting=compactTrip&&!folded;
  const chatSwitch=useRef<HTMLButtonElement>(null);
  const desk=useSurfaceChange<HTMLDivElement>(focus?'focus':folded?'paper':'split','page');
  const notice=useCallback((s:string,error=false)=>toast(s,error?'error':undefined),[toast]);
  const [tripUpdate,tripChange]=useState('');
  useLayoutEffect(()=>{
    if(!tripUpdate)return;
    const timer=setTimeout(()=>tripChange(''),2800);
    return ()=>clearTimeout(timer);
  },[tripUpdate]);
  const savePosition=useCallback(()=>{
    if(!main.current||main.current.closest('[hidden]'))return;
    savedPositions.current[tab]=main.current.scrollTop;
    previousDay.current[tab]=day;
  },[tab,day]);
  const go=useCallback((next:Tab)=>{
    savePosition();
    // The keyboard shortcut in the panel (e.g. 探索 → 想去) unmounts
    // together with that panel. Do not leave the next Tab on the page body.
    const active=document.activeElement;
    keyboardDestination.current=next!==tab&&active?.matches('button:focus-visible')&&main.current?.contains(active)?next:undefined;
    if(next!=='map'){showRoute(undefined);locate(undefined);mapScope(false);setMapKeys(undefined)}else if(tab!=='map')remember(tab);
    show(next);
    hide(compact||manualCollapse.current);
  },[tab,compact,savePosition]);
  const openChat=()=>{if(compactTrip)savePosition();manualCollapse.current=false;exitFocus();hide(false)};
  const wasTravel=useRef(travel);
  useLayoutEffect(()=>{
    // A new capture can become a trip when its first cards arrive. Leave
    // existing documents, plans and later navigation alone.
    const first=studio.turns[0];
    if(travel&&!wasTravel.current&&tab==='body'&&!edit&&!plan&&!studio.fromExisting&&
      studio.turns.length===1&&first?.mode==='ideas'&&note.body===studio.seed&&
      (first.candidates||first.result)?.shape.places.length)go('ideas');
    wasTravel.current=travel;
  },[travel,studio,tab,edit,plan,note.body,go]);
  const side=useNoteSidebar({formatting,note,editing:format&&tab==='body',folded,reveal:openChat,
    edit:onReady=>{
      if(!onReady)return openEdit();
      savePosition();show('body');formattingOpen(true);onReady();
    },
    restoreView:()=>{formattingOpen(format);show(tab);hide(collapsed)},
    impact:travel?undefined:{busy:!!job,flush:format?formatting.flush:async()=>note,
      locate:line=>{openEdit();locateFormat({line:line-1})}},
    revealEditor:compact?()=>hide(true):undefined,
    empty:!formatting.hasWork&&tab==='body',startInChat:!!job||travel||!formatting.hasWork});
  const book=useNotePages(note,{enabled:!travel&&!discovery,flushMain:format?formatting.flush:async()=>note,
    showBody:page=>{if(page&&side.selected)side.chat();if(tab!=='body')show('body');if(compact)hide(true)}});
  useConversationEntry('note',panel,side.chat,side.field,()=>discovery?undefined:noteEntry(note,recipient.connection));
  const ask=(mode:StudioMode,q:string,pics?:string[],submission?:StudioSubmission)=>{
    if(!submission?.impact&&(recipient.connection||recipient.reset))
      submission={...submission,agentConnectionId:recipient.connection,agentAutomatic:recipient.reset};
    if(!submission?.updateView)side.chat();
    void (async()=>{
      const target=format?await formatting.flush():note;
      if(!target)throw Error('请先写下一句话。');
      const outputKind=channelEdition(submission?.channel);
      const edition=!travel&&mode==='write'&&(outputKind==='study'||/html|markdown|\.md\b|网页演示|离线网页/iu.test(q))&&
        !submission?.interpret&&!submission?.workspace&&!submission?.reference&&outputKind;
      if(edition&&!pics?.length){chooseOutput({kind:edition,text:q,sent:submission?.onSaved});return}
      if(edition){
        const linked=await linkStudioProject(target,{refs:[]});
        const input=requestWork(linked,writingDirectory(projectSnapshots,[]),q,edition);
        await submitStudio(linked,'note',q,pics,input,submission);
      }else{
        if(calendar?.binding&&!submission?.direct&&!submission?.impact)
          submission={...submission,calendar:{binding:calendar.binding,projects:projectSnapshots}};
        await submitStudio(target,mode,q,pics,undefined,submission);
      }
    })().catch(e=>notice(message(e),true));
  };
  const resolved=useMemo(()=>currentVenues(note.projectTripPlan,studioPlaces(studio),studio.favorites),[studio,note.projectTripPlan]);
  const cardCovers=useMemo(createCardCovers,[note.id,studio.briefRevision,studio.membershipRevision,studio.turns.at(-1)?.id]);
  const localPace=useTripPace(note.id,studio,plan,resolved,range.days);
  const services=useTripServices(note.id,studio,plan,resolved,travel&&['schedule','traffic','calendar'].includes(tab),day);
  const pace=useMemo(()=>plan&&localPace?withServiceNotices(localPace,plan,services):localPace,[localPace,plan,services]);
  const places=useMemo(()=>jobs?.reduce((list,j)=>withLiveCovers(studio,list,j.id,j.progress.covers),resolved)??resolved,
    [studio,resolved,jobs]);
  // Restore the reader's own scroll position, including when following a pin
  // from a location sheet. A background lookup never changes an unrelated tab.
  useLayoutEffect(()=>{
    // Schedule positions itself at the requested day/leg during mount. A
    // scroll offset left over from another day would erase that selection.
    const changedDay=previousDay.current[tab]!==day;
    const positioned=tab==='schedule'&&!!visiblePlan?.days[day]&&(!!legId||changedDay&&day>0);
    if(main.current&&!positioned){
      main.current.scrollTop=changedDay&&['calendar','schedule'].includes(tab)?0:savedPositions.current[tab]||0;
    }
  },[tab,format]);
  useLayoutEffect(()=>{
    const selected=nav.current?.querySelector<HTMLButtonElement>('[aria-selected=true]');
    if(keyboardDestination.current===tab&&document.activeElement===document.body)selected?.focus({preventScroll:true});
    keyboardDestination.current=undefined;
    selected?.scrollIntoView({block:'nearest',inline:'center'});
    const strip=nav.current;
    if(!selected||!strip||!compactTrip)return;
    // A count can grow while the same tab stays selected. Reveal only
    // the clipped edge inside the tab strip, without scrolling the page.
    const resize=new ResizeObserver(()=>{
      const button=selected.getBoundingClientRect(),box=strip.getBoundingClientRect();
      if(button.right>box.right)strip.scrollLeft+=Math.ceil(button.right-box.right);
      else if(button.left<box.left)strip.scrollLeft-=Math.ceil(box.left-button.left);
    });
    resize.observe(selected);
    resize.observe(strip);
    return ()=>resize.disconnect();
  },[tab,compactTrip,chatting]);
  useLayoutEffect(()=>{
    if(job){pending.current=job.id;return}
    if(!pending.current)return;
    const done=studio.turns.find(t=>t.id===pending.current);
    // Late discovery pictures must not switch the reader out of another tab.
    if(jobs?.some(j=>j.id===pending.current&&j.background)){pending.current=undefined;return}
    if(!done?.result&&!done?.error)return;
    pending.current=undefined;
    if(!done.result)return;
    if(done.originalId&&done.result.shape.places.length&&tab==='sources'){
      savedPositions.current.ideas=0;
      go('ideas');
    }else if(done.applied&&done.mode!=='plan'){
      savedPositions.current.body=0;
      if(compact)hide(true);
      if(tab==='body')main.current?.scrollTo(0,0);
      else if(!edit)go('body');
      selectDay(0);
    }else if(done.mode==='explore'&&!done.updateView&&done.result.shape.places.length&&['body','inspire','explore'].includes(tab))go('explore');
  },[job,jobs,studio,go,edit,tab,compact,selectDay]);
  const filled=studio.turns.find(t=>t.id===studio.activePlanId&&t.applied&&t.fillItinerary);
  const undoFill=filled&&studio.planning&&!studio.generated&&filled.planRevision===plan?.revision&&
    filled.basedOnBrief===(studio.briefRevision??0);
  const latestPlan=studio.activePlanId??proposal?.turn.id;
  const seenPlan=useRef(latestPlan);
  useLayoutEffect(()=>{
    if(seenPlan.current===latestPlan)return;
    seenPlan.current=latestPlan;
    if(!filled&&!proposal)return;
    if(filled)notice('已写入行程，可在行程页撤销');
    if(['ideas','explore','saved','schedule'].includes(tab)&&!edit&&!picker&&!sheet){
      selectDay(((filled??proposal?.turn)?.planSection?.first??1)-1);go('schedule');
    }
  },[latestPlan,proposal,filled,notice,tab,edit,picker,sheet,selectDay,go]);
  const name=note.title||'未命名笔记';
  const latest=[...studio.turns].reverse().find(t=>t.applied);
  const items=travel?[...travelTabs,...(completed||studio.generated||studio.fromExisting||tab==='body'?['body' as const]:[]),
    'edition' as const,...secondary.includes(tab)?[tab]:[]]:plain;
  const reversible=!!latest?.previous&&canSync(note)&&(latest.mode!=='plan'||latest.planRevision===plan?.revision);
  const toggleChat=()=>{
    if(folded){openChat();return}
    if(!compact)manualCollapse.current=true;
    hide(true);
    chatSwitch.current?.focus({preventScroll:true});
  };
  const activate=(t:Tab)=>{
    if(chatting&&t===tab){hide(true);return}
    if(book.page&&t!=='body'){
      void book.flush().then(()=>{book.display();go(t)},book.fail);return;
    }
    if(t==='edition'&&format&&tab==='body'){
      void formatting.flush().then(()=>go(t),e=>notice(message(e),true));return;
    }
    if(t==='map'){locate(undefined);mapScope(proposal?'overview':scheduled&&['schedule','body','calendar','traffic','guide'].includes(tab))}
    go(t);
  };
  const undo=reversible?()=>void undoDraft(note).then(()=>{go('body');notice('已撤销成稿，回复仍在对话中')},e=>notice(message(e),true)):undefined;
  const adjust=(value:number)=>resize(Math.min(60,Math.max(25,value)));
  // An opener can be used again during the previous sheet's exit.
  const enter=(p:StudioPlace,photo?:string)=>view(prev=>({p,photo,session:(prev?.session??0)+1}));
  const showDay=(index:number)=>{
    selectDay(index);
    if(plan?.days[index])foldDay('schedule/'+plan.days[index].id,false);
    go('schedule');
    requestJump({index});
  };
  useLayoutEffect(()=>{
    if(!jump||tab!=='schedule'||chatting)return;
    const row=main.current?.querySelectorAll<HTMLElement>('.qds-agenda-day')[jump.index];
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'start'});
    requestJump(undefined);
  },[jump,tab,chatting]);
  const chooseLeg=(id:string,index:number)=>{
    setDay(index);setLeg(id);savedPositions.current.traffic=0;
    if(plan?.days[index])foldDay('schedule/'+plan.days[index].id,false);
    if(tab==='traffic')savedPositions.current.schedule=0;
    else go('traffic');
  };
  const table=useMemo(()=>tripRows(note),[note]);
  const agenda=useMemo(()=>proposal&&(tab==='calendar'||tab==='schedule')?
    tripRows({...note,projectTripPlan:proposal.plan},proposal.result):table,[table,proposal,note,tab]);
  const entries=useMemo(()=>byItem(agenda),[agenda]);
  const pictureScope=useMemo(()=>tripPictureScope(studio,note.projectTripPlan,places),[studio.seed,studio.turns,note.projectTripPlan,places]);
  const tools={proposal,pictureScope,toggleProposal:availableDraft?(show:boolean)=>hideDraft(show?undefined:availableDraft.turn.id):undefined,
    cardCovers,scheduleBinding:calendar?.binding,travelPrompt:travel&&!folded&&!side.selected,note,studio,library,range,closedDays,foldDay,plan,result,places,pace,services,entries,ledger:table.ledger,go,tab,day,selectDay,legId,chooseLeg,busy:!!job,job,jobs,ask,
    showMapRoute:(target:MapRouteTarget)=>{
      showRoute(target);setMapKeys(undefined);locate(undefined);mapScope(false);go('map');
    },
    capturePlace,mapPlaces:(group:StudioPlace[])=>{setMapKeys(group.map(p=>p.key));locate(undefined);mapScope(false);go('map')},
    organize:(text?:string,sent?:()=>void)=>chooseOutput({text,sent}),
    brief:()=>configure(note),canFinish,finish,preview:viewDraft,budget:()=>estimate(true),addMaterial:()=>adding({}),
    collectText:(initial:string,saved?:()=>void)=>adding({initial,saved}),
    mapOverview:()=>{showRoute(undefined);setMapKeys(undefined);locate(undefined);mapScope('overview');go('map')},
    mapDay:(i:number)=>{showRoute(undefined);setMapKeys(undefined);locate(undefined);selectDay(i);mapScope(true);go('map')},open:enter,locate:(p:StudioPlace)=>{locate(p);go('map')},
    previewDay:(id:string,index:number)=>previewDay({id,index}),
    showDay,arrange:(item:TripItem,day?:number,slot?:string,prefill?:import('../../../src/data/tripOperations').TimeDraft,selection?:StudioPlace)=>arrange({item,day,slot,prefill,selection}),dates:()=>arrange({}),notify:notice,tripChange};
  const eventCount=travel?visiblePlan?.days.reduce((sum,d)=>sum+d.items.length,0)??0:0;
  const destination=travel?tripBrief(studio,plan).destination||'':'';
  const totals:Partial<Record<Tab,number>>={schedule:eventCount,calendar:eventCount,sources:studio.collected?.filter(c=>!c.archived).length};
  const toolbar=<div className="qds-toolbar">
      {compactTrip&&!focus&&<button className="qds-text qds-trip-chat" type="button" ref={chatSwitch} aria-label="对话"
        aria-pressed={chatting} title={chatting?'返回上一个旅行视图':'打开对话'} onClick={toggleChat}>
        <Icon name="message" size={15}/><span>对话</span></button>}
      {folded&&!compact&&<button className={travel?'qds-icon':'qds-action'} type="button" aria-label={travel?'展开一起梳理':'展开批注与对话'}
        onClick={toggleChat}><Icon name="message" size={16}/>{!travel&&'批注与对话'}</button>}
      <nav className="qds-tabs" aria-label="笔记视图" role="tablist" ref={nav} onKeyDown={e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        const i=e.key==='Home'?0:e.key==='End'?items.length-1:(items.indexOf(tab)+(e.key==='ArrowLeft'?-1:1)+items.length)%items.length;
        e.preventDefault();activate(items[i]);nav.current?.querySelectorAll('button')[i]?.focus();
      }}>
        {items.map(t=><button type="button" key={t} role="tab" aria-selected={!chatting&&tab===t}
          aria-label={travel&&t==='edition'?'旅行手记':undefined} data-journal={travel&&t==='edition'||undefined} data-review={t==='schedule'&&pace&&pace.first>=0||undefined}
          title={t==='schedule'&&pace&&pace.first>=0?'第 '+(pace.first+1)+' 天 · '+pace.days[pace.first].notice?.reason:undefined}
          id={'qds-tab-'+t} aria-controls="qds-article" tabIndex={t===tab?0:-1}
          onClick={()=>activate(t)}>{travel&&t==='edition'?<Mark name="guide" size={15}/>:t==='body'||t==='guide'||t==='saved'||t==='inspire'?<Mark name={t==='inspire'?'guide':t} size={14}/>:<Icon name={glyph[t]} size={14}/>}{travel&&t==='edition'?<span><span className="qds-journal-prefix">旅行</span>手记</span>:travel&&t==='sources'?'素材':tabs[t]}{t==='saved'&&studio.favorites.length>0&&' '+studio.favorites.length}
          {travel&&!!totals[t]&&<small aria-hidden="true" className="qds-tab-total">{totals[t]}</small>}</button>)}
      </nav>
      {!chatting&&(tab==='body'||tab==='guide')&&<DocumentContents key={note.id+'-'+tab} reader={main} plan={plan}
        visitDay={i=>{if(tab==='guide'&&plan?.days[i])foldDay('guide/'+plan.days[i].id,false);selectDay(i)}}/>}
      {travel?<Choices name="其他旅行视图" trigger={<Mark name="more" size={18}/>} button="qds-icon" options={[
        ...secondary.map(t=>({icon:glyph[t],name:tabs[t],run:()=>go(t)})),
        {icon:'calendar',name:'旅行条件',run:()=>configure(note)},{icon:'grid',name:'费用',run:()=>estimate(true)},
        ...(canFinish?[{icon:'document' as const,name:completed?'查看文档':'生成文档',run:finish}]:[])
      ]}/>:folded&&<ComposeAs/>}
    </div>;
  return <ReceiptNote.Provider value={note}><StudioContext.Provider value={tools}><LivePlaces><NoteSidebar.Provider value={side}><PageBookContext.Provider value={book}><PageDialogs/><FollowContext value={travel?undefined:following.controls}>{!travel&&following.dialog}
    {output&&<Organize kind={output.kind||'study'} note={note} text={output.text} close={()=>chooseOutput(undefined)} openNote={openNote} sent={output.sent}
      flush={format?async()=>(await formatting.flush())||note:undefined}/>}
    <section ref={panel} className="qds-work" data-travel={travel||undefined} aria-label="一起梳理与笔记" data-focus={focus||undefined} data-folded={folded||undefined} data-compact={compact||undefined}
      onKeyDown={e=>{
        if(e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing&&e.keyCode!==229&&!document.querySelector('dialog[open],.qd-popover')){
          if(focus)toggleFocus();
          else if(compact&&!folded)toggleChat();
        }
      }}>
      <header className="qds-header">
        {backLabel?<BackButton label={backLabel} onClick={back}/>:<><button className="qds-text qds-note-back" type="button" aria-label="返回笔记库 · 帮你记" title="返回笔记库" onClick={back}>
          <Icon name="chevron-left" size={16}/><span>帮你记</span></button>
          <Icon name="chevron-right" size={12}/></>}
        <button className="qds-name" type="button" onClick={()=>travel&&!completed?configure(note):openEdit()} title={name}>{name}<Icon name="chevron-down" size={12}/></button>
        <ProjectLinkButton className="qds-trip-owner" project={project} calendar={calendar} missing={!!owner&&!project}
          open={projects} disabled={!travel&&!!job} onClick={()=>chooseProject(true)}/>
        {!travel&&<FollowStatus note={note} open={following.controls.manage}/>}
        {!travel&&<PrepareTask notes={notes} disabled={!!job} flush={format?formatting.flush:async()=>note}/>}
        {!travel&&<DocumentImpact check={side.check} editing={side.editing}/>}
        {discovery?<><span className="qds-state">临时探索</span>
          <button className="qds-action" type="button" disabled={saving} title="离开后清空，收藏地点或继续规划会保存为笔记"
            onClick={async()=>{
              setSaving(true);
              try{await saveDiscovery(note.id)}
              catch(e){notice(message(e),true)}
              finally{setSaving(false)}
            }}>{saving?'正在保存':'保存为笔记'}</button></>:
          travel&&!job?<MapSyncState key={note.id} id={note.id}/>:
          job&&<span className="qds-state"><Icon name="check" size={13}/>已保存提问</span>}
        {travel&&<TripInbox anchors={tripReceipts} open={formatting.openReceipt}/>}
        <button className="qds-icon" type="button" onClick={toggleFocus} aria-pressed={focus}
          onMouseDown={event=>{
            const editor=document.activeElement;
            if(editor instanceof HTMLElement&&editor.isContentEditable&&main.current?.contains(editor))event.preventDefault();
          }}
          aria-label={focus?'退出专注':'专注'} title={focus?'退出专注':'专注'}><Icon name={focus?'contract':'expand'} size={17}/></button>
        <Choices name="更多" button="qds-icon" noteTools={!travel&&side.editing?side.options:undefined} trigger={<Mark name="more" size={17}/>} options={[
          ...travel?[{icon:'map-pin' as const,name:'调整旅行条件',run:()=>configure(note)}]:[],
          ...(travel&&!completed&&!studio.generated?[]:[{icon:'pencil' as const,name:'编辑正文',run:openEdit}]),
          {icon:'clock',name:'成稿记录',run:()=>history(true)},
          {icon:'box',name:'导出笔记',run:()=>saveAs(true)},
          {icon:'link',name:'来源与素材',run:()=>go('sources')},
          {icon:'message',name:travel?folded?'一起梳理':'收起对话':folded?'展开批注与对话':'收起侧栏',run:toggleChat}
        ]}/>
      </header>
      {compactTrip&&<div className="qds-trip-nav">{toolbar}</div>}
      {compact&&!travel&&!focus&&<div className="qds-mobile" role="group" aria-label="切换工作区">
        <button type="button" aria-pressed={!folded} onClick={openChat}><Icon name="message" size={14}/>批注与对话</button>
        <button type="button" aria-pressed={folded} onClick={()=>hide(true)}><Mark name="body" size={14}/>{tabs[tab]}</button>
      </div>}
      <div ref={desk} className="qds-desk" style={{'--qds-part':width+'%'} as React.CSSProperties}>
        <ChatAgentScope value={recipient}><StudioChat openNote={(id,guide)=>guide?formatting.openDestination?.({page:'projects',id:guide,guide:true}):openNote(id)} flush={format?formatting.flush:async()=>note} manage={manage} notes={notes} hidden={folded} job={job} close={toggleChat} quote={quote} clear={()=>setQuote('')}/></ChatAgentScope>
        {!compact&&!folded&&<div className="qds-resize" role="separator" aria-label="调整对话宽度" title="拖动调整宽度，双击恢复"
          aria-orientation="vertical" aria-valuemin={25} aria-valuemax={60} aria-valuenow={Math.round(width)} tabIndex={0}
          onKeyDown={e=>{
            if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;
            e.preventDefault();adjust(e.key==='Home'?25:e.key==='End'?60:e.key==='Enter'?37:width+(e.key==='ArrowRight'?2:-2));
          }} onDoubleClick={()=>resize(37)} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId)}}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
            const area=panel.current!.getBoundingClientRect();
            adjust((e.clientX-area.left)*100/area.width);
          }}/>}
        <div className="qds-paper" hidden={compact&&!folded&&!side.textDrop} data-text-drop={compact&&!folded&&side.textDrop||undefined}>
          {!compactTrip&&(!book.page||folded&&!compact)&&toolbar}
          {travel&&(tab==='schedule'||tab==='calendar'||tab==='guide'||tab==='body'&&(!completed||canUndo))&&<div className="qds-plan-actions">
            <button type="button" className="qds-text" onClick={()=>configure(note)}><Icon name={placeIcon(undefined,destination)} size={14}/>{destination||'旅行条件'}</button>
            <span role="status" className="qds-trip-update" aria-atomic="true">{tripUpdate&&<span key={tripUpdate}>{tripUpdate}</span>}</span>
            {undoFill&&<button type="button" className="qds-text" onClick={()=>void undoFilledItinerary(note).then(()=>{selectDay(0);go('ideas');notice('已撤销填入，收藏和建议仍在')},e=>notice(message(e),true))}>撤销填入</button>}
            {canUndo&&before&&<button type="button" className="qds-text" onClick={()=>void undoScheduleEdit(note,before).then(()=>{restore(undefined);tripChange('已恢复调整前的行程')},e=>notice(message(e),true))}>撤销调整</button>}
            {canFinish&&!(completed&&tab==='body')&&<button type="button" className="qr-primary-action" onClick={finish}><Mark name="body" size={14}/>{completed?'查看文档':diff?'同步时间':studio.generated?'更新文档':'生成文档'}</button>}
          </div>}
          <PageSurface inactive={tab!=='body'}><div className="qds-scroll" data-view={tab} ref={main} id="qds-article" role="tabpanel" aria-labelledby={'qds-tab-'+tab}>
            {diff&&['body','schedule','calendar'].includes(tab)&&<div className="qds-reconnect">
              <span><b>{diff.item.title}</b> 的时间在正文改成了 {diff.to}，行程仍为 {diff.from}。</span>
              <button type="button" className="qds-action" onClick={finish}>查看影响</button>
            </div>}
            {tab==='edition'?<EditionReader note={note} project={project} onEdit={()=>go(travel&&!studio.generated&&!studio.fromExisting?'schedule':'body')} onExport={()=>saveAs(true)}/>:tab==='body'&&format&&!travel?<FormatPane source={formatting} at={formatAt} done={()=>{locateFormat(undefined);formattingOpen(false)}}/>:tab==='ideas'?<Ideas/>:tab==='media'?<TripMedia/>:tab==='bookings'?<Bookings memory={bookingView.current}/>:tab==='body'||tab==='guide'?<Document key={tab} job={job} undo={undo} edit={part=>part?editing(part):openEdit()}
              quote={v=>{setQuote(v);side.chat()}}/>:tab==='explore'||tab==='saved'?<Explore key={tab} memory={filters.current[tab]} saved={tab==='saved'}/>:
              tab==='inspire'?<Inspiration memory={ideaFilter.current}/>:tab==='calendar'?<Calendar/>:tab==='traffic'?<Transit/>:
              tab==='schedule'?<Schedule/>:tab==='map'?<MapPage routeTarget={routeTarget}
                key={typeof routeTarget==='object'?routeTarget.route.checkedAt:routeTarget||located?.key||JSON.stringify(mapKeys)||String(single)}
                located={located} origin={mapOrigin} single={single} subset={!!mapKeys} keys={mapKeys??(mapOrigin==='explore'||mapOrigin==='saved'?filters.current[mapOrigin].keys:undefined)}/>:<Sources append={value=>editing('\n\n'+value)}/>}
          </div></PageSurface>
        </div>
      </div>
      {arrangement&&<WorkArrangementDialog notes={notes} request={arrangement.request} existing={arrangement.source}
        close={()=>setArrangement(undefined)} opened={()=>setArrangement(undefined)}/>}
      {projects&&<div className="qd-writing"><Projects current={studio.work||{refs:[]}} conversation={studio} skip={note.id}
        source={discovery?undefined:note} navigate={target=>{
          void (async()=>{if(format)await formatting.flush();formatting.openDestination?.(target)})().catch(e=>notice(message(e),true));
        }} close={()=>chooseProject(false)} save={async (scope,links)=>{
          const source=format?await formatting.flush():note;
          if(!source)throw Error('请先写下笔记。');
          await linkStudioProject(source,scope,studio,links);
          notice(links?'已保存笔记关联':'已保存项目与参考资料');
        }}/></div>}
      {trip&&<TripSetup editing openDestination={tab==='map'} membership={trip.studio!.work} noteId={trip.id} seed={trip.studio!.seed} initial={tripBrief(trip.studio!,trip.projectTripPlan)} close={()=>configure(undefined)}
        save={async (value,scope)=>{await updateBrief(trip,value,scope);notice('已保存旅行条件，后续建议会沿用')}}/>}
      {finishing&&(diff?<ReconcileGuide remember={restore} close={()=>prepare(false)}/>:<FinishGuide close={()=>prepare(false)}/>)}
      {costs&&<Budget close={()=>estimate(false)}/>}
      {material&&<Attach {...material} close={()=>adding(undefined)}/>}
      {past&&<History choose={t=>{history(false);viewDraft(t)}} close={()=>history(false)}/>}
      {viewing&&<Draft turn={viewing} close={()=>viewDraft(undefined)}/>}
      {edit&&<TextEditor append={typeof edit==='string'?edit:undefined} close={()=>editing(false)}/>}
      {dayPreview&&<DayPreview {...dayPreview} close={()=>previewDay(undefined)}/>}
      {download&&<ExportDocument close={()=>saveAs(false)}/>}
      {sheet&&<PlaceSheet key={sheet.session} initial={sheet.p} photo={sheet.photo} close={()=>view(undefined)}/>}
      {placeEditor&&<PlaceCaptureDialog editor={placeEditor} close={()=>capturePlace(undefined)}/>}
      {picker&&<PlanEditor item={picker.item} initialDay={picker.day} slot={picker.slot} prefill={picker.prefill} initialPlace={picker.selection}
        close={()=>arrange(undefined)} applied={(previous,destination)=>{
          restore(previous);arrange(undefined);view(undefined);
          if(destination!=null&&['ideas','schedule','sources','saved','explore'].includes(tab))showDay(destination);
          else if(!picker.item||picker.prefill||tab==='ideas')go('schedule');
        }}/>}
    </section>
  </FollowContext></PageBookContext.Provider></NoteSidebar.Provider></LivePlaces></StudioContext.Provider></ReceiptNote.Provider>;
}
