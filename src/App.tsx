import {OutlineCenter} from './components/projects/OutlineReview';
import {ConversationAccess} from './components/chat/ConversationAccess';
import {projectEntry,type TemporaryEntry} from './data/temporaryConversation';
import {useExperienceLearning} from './state/useExperienceLearning';
import { readNoteAnswerHref } from './data/noteAnswerHref';
import { taskKey } from './data/collaboration';
import { resultReceiptId } from './data/noteReceipts';
import { selectResultReview, selectTaskResultReview, SelectedResultDialog, type ResultReviewSelection } from '../ui/workbench/ResultReviewEntry';
import { useActivityUsage } from './integration/activityUsage';
import { flushSync as flushPreviewNavigation } from 'react-dom';
import { ReviewRail } from '../ui/workbench/DrawerReview';
import { ExternalNoteCollect } from './components/knowledge/ExternalNoteCollect';
import { ProjectWorkingEditor } from './components/knowledge/DeferredNoteViews';
import type {NoteDestination} from './components/knowledge/NotesPage';
import {useProjectTransition} from '../ui/workbench/useProjectTransition';
import type { LinkedTask } from './components/projects/LinkedTaskDialog';

import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WorkdeckDataSource } from './data/repository';
import { createDesktopDataSource } from './data/desktopRepository';
import { createHttpDataSource } from './data/httpRepository';
import { desktopHost } from './integration/desktop';
import { WorkdeckProvider, useWorkdeck } from './state/WorkdeckContext';
import { ProductNavigation, type MainPage } from './components/layout/ProductNavigation';
import { AgentWelcomeOnLaunch } from './components/settings/AgentWelcomeOnLaunch';
import { AgentToolPrompts } from './components/settings/AgentToolkit';
import { ScheduleSheet } from './components/schedule/ScheduleSheet';
import { Toasts } from './components/ui/Toasts';
import { useSurfaceChange } from './components/ui/surfaceMotion';
import { MergeFxLayer } from './components/journal/MergeFx';
import { LaunchStatus } from './components/ui/LaunchBoundary';
import { switchMethodBoard } from './data/methodBoards';
import { markNoteReceiptsRead, mutateKnowledge } from './data/knowledgeStore';
import type { WorkspaceTarget } from './data/workspaceQuestion';
import type { NoteSelection } from './data/knowledgeNotes';
import { ProjectInboxIndex, ProjectSpace } from '../ui/workbench/DeferredProjects';
import { NotesPage, IdeasPage, SearchPage } from './components/knowledge/KnowledgePages';
import type { OpenNoteReceipt } from './components/knowledge/NoteReceiptMarks';
import { ProductDispatchDock, useProductAttention } from './components/deck/ProductExecution';
import { useOnline } from './components/layout/useOnline';
import { deferredDialog, deferredView, PageRenderBoundary } from './components/layout/PageRenderBoundary';
import {WorkspaceAssistantProvider} from './components/chat/WorkspaceAssistant';
import type {ToolCall} from './data/chat/catalog';
import { ProductHome } from './components/homepage/ProductHome';
import { requiresProjectResponse } from './data/productAttention';

const ProductMonitor = deferredView('帮你盯', () => import('./components/deck/ProductMonitor').then(m => m.ProductMonitor));
const ProjectCreatePage = deferredView('新建项目', () => import('./components/projects/ProjectCreatePage').then(m => m.ProjectCreatePage));
const ProjectDialog = deferredDialog('编辑项目', () => import('./components/projects/ProjectDialog').then(m => m.ProjectDialog));
const TemporaryConversation = deferredDialog('临时问问', () => import('../ui/workbench/studio/TemporaryConversation').then(m => m.TemporaryConversation));
const ProjectJournal = deferredView('项目任务', () => import('./components/journal/Journal').then(m => m.Journal));
const LinkedTaskDialog = deferredDialog('任务详情', () => import('./components/projects/LinkedTaskDialog').then(m => m.LinkedTaskDialog),
  () => 'resizable');
const SettingsDialog = deferredDialog('我的设置', () => import('./components/settings/SettingsDialog').then(m => m.SettingsDialog));
const ResultsGallery = deferredView('项目成果', () => import('./components/results/ResultsGallery').then(m => m.ResultsGallery));
const Workspace = deferredView('任务详情', () => import('./components/workspace/Workspace').then(m => m.Workspace));
const ProjectAnalysisWorkspace = deferredView('项目对话', () => import('../ui/workbench/ProjectAnalysisWorkspace').then(m => m.ProjectAnalysisWorkspace), 'panel');

const host = desktopHost();
const dataSourcePromise: Promise<WorkdeckDataSource> = host
  ? Promise.resolve(createDesktopDataSource(host))
  : import.meta.env.VITE_WORKDECK_API
    ? Promise.resolve(createHttpDataSource(import.meta.env.VITE_WORKDECK_API))
    : import('./data/repository').then(module => module.localDataSource);

type ProjectView = 'space' | 'hub' | 'create' | 'journal' | 'results';

function Workbench({ offerAgentWelcome }: { offerAgentWelcome: boolean }) {
  const { snap, projectSnapshots, drag, setDrag, workspace, openWorkspace, closeWorkspace, switchProject, toast, permissionSettingsTarget } = useWorkdeck();

  const navigationId=useRef(0);
  const {moveProject, handlesPageChange} = useProjectTransition();
  const projectEnteredFromPage=useRef(false);
  const [page, setPage] = useState<MainPage>('home');
  type ReturnPoint = { page: MainPage; scroll: number; focus: HTMLElement | null };
  const [trail, setTrail] = useState<ReturnPoint[]>([]);
  const restoring = useRef<ReturnPoint | null>(null);
  const [resultReview,setResultReview]=useState<ResultReviewSelection>();

  const [linkedTask,setLinkedTask]=useState<LinkedTask>();
  const [inboxRequest, setInboxRequest] = useState<object>();
  const [noteDestination,showNotes]=useState<NoteDestination>({view:'start'});
  const [agendaVisit,visitAgenda]=useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [temporary,askTemporary]=useState<TemporaryEntry>();
  const [homeRequest,setHomeRequest]=useState<ToolCall>();
  const [askedTask,setAskedTask]=useState<LinkedTask>();
  const [spaceRequest,setSpaceRequest]=useState<{discussion?:boolean;view:'summary'|'guide'|'collection'|'overview'|'documents';actionKey?:string;itemId?:string;presentation?:boolean}>();
  const [homeRevision, setHomeRevision] = useState(0);
  const homeDraft = useRef<((text: string) => boolean) | null>(null);
  const [taskListRequested, setTaskListRequested] = useState(false);
  const taskListOpened = useCallback(() => setTaskListRequested(false), []);
  const [initialSubproject,setInitialSubproject]=useState<string>();
  const [projectView, setProjectView] = useState<ProjectView>('hub');
  const [editingProject, setEditingProject] = useState<string>();
  const [settingsSection,setSettingsSection]=useState("profile");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [permissionRunId, setPermissionRunId] = useState<string>();
  useEffect(() => {
    if (!permissionSettingsTarget) return;
    setPermissionRunId(permissionSettingsTarget.runId);
    setSettingsSection('permissions');
    setSettingsOpen(true);
  }, [permissionSettingsTarget]);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [runtimeOffline, setRuntimeOffline] = useState(false);
  const online = useOnline();
  const [selectedNote, setSelectedNote] = useState<{ id: string; arrival: number; tripSources?:boolean; progressId?: string; workId?: string; todoId?: string; lineIndex?: number; quote?: string; selection?: NoteSelection; answerId?: string }>();
  const [selectedIdea, setSelectedIdea] = useState<{ noteId: string; flow?:string; canvas?:"note"|"link"; boardId?:string; templateId?: string }>();
  const [selectedAttention, setSelectedAttention] = useState<string>();
  const [sourceSchedule,setSourceSchedule]=useState<{key:string;at:number;nonce:number;detail?:boolean}>();
  const [noteDraft, setNoteDraft] = useState<{text:string;files:File[]}>();
  const [search, setSearch] = useState({ query: '', revision: 0 });
  const projects = useMemo(() => {
    const list = projectSnapshots.filter(project => project.project.id !== snap.project.id && !project.project.deletedAt);
    return snap.project.id && !snap.project.deletedAt ? [snap, ...list] : list;
  }, [projectSnapshots, snap]);
  useExperienceLearning(projects);
  const seenDivision = useRef(new Map<string, string|null>());
  useEffect(() => {
    const announcements:string[]=[];
    for (const snapshot of projects) {
      const id=snapshot.project.id;
      const latest=snapshot.noteWorkChanges?.at(-1);
      const previous=seenDivision.current.get(id);
      seenDivision.current.set(id,latest?.id??null);
      if (previous===undefined || !latest || previous===latest.id) continue;
      // Direct sends already show their division receipt in the note. Background changes surface here.
      if (page==='notes' && latest.request.startsWith('send-')) continue;
      announcements.push(snapshot.project.name+' · '+latest.title);
    }
    if(announcements.length) toast(announcements.join(' / '),'info',7000);
  },[projects,page,toast]);
  const { visible: attention, now: attentionClock } = useProductAttention(projects);
  const projectReminders = useMemo(() => attention.filter(requiresProjectResponse), [attention]);

  const navigate = useCallback((next: MainPage) => {
    navigationId.current++;
    closeWorkspace();
    setTrail([]);
    restoring.current=null;
    setSourceSchedule(undefined);
    visitAgenda(0);
    setHomeRequest(undefined);
    setReportOpen(false);
    setInboxRequest(undefined);
    setPage(next);
    setProjectView('hub');
    if (next !== 'notes') setNoteDraft(undefined);
  }, [closeWorkspace]);

  // The same task may ask for references, routes and prices concurrently.
  const lastModelNotice = useRef<{message:string;at:number} | null>(null);
  useEffect(() => host?.onCodexModelNotice?.(message => {
    const previous = lastModelNotice.current;
    const at = Date.now();
    if (previous?.message === message && at - previous.at < 300_000) return;
    lastModelNotice.current = {message, at};
    toast(message, 'info', 7000);
  }), [toast]);

  useEffect(() => host?.onAgendaReminderClick?.(() => {
    setScheduleOpen(false);
    setSettingsOpen(false);
    setEditingProject(undefined);
    navigate('home');
    setHomeRevision(revision => revision + 1);
  }), [navigate]);

  const openSearch = useCallback((query: string) => {
    navigate('search');
    setSearch(previous => ({ query: query || (page === 'search' ? previous.query : ''), revision: previous.revision + 1 }));
  }, [navigate, page]);

  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      if (page === 'search' && !workspace && searchInput.current) {
        searchInput.current.focus();
        searchInput.current.select();
      } else openSearch('');
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [openSearch, page, workspace]);

  const selectNote = useCallback((id: Parameters<import('../ui/workbench/ProjectSpaceCollection').OpenCollectionNote>[0], todoId?: string, lineIndex?: number, quote?: string, selection?: NoteSelection, answerId?: string, tripSources?:boolean) => {
    setSelectedNote({ ...(typeof id==='string'?{id}:{id:id.noteId,progressId:id.progressId,workId:id.workId}), arrival: ++navigationId.current, todoId, lineIndex, quote, selection, answerId,tripSources });
    setNoteDraft(undefined);
  }, []);
  const openNote = useCallback((...args:Parameters<typeof selectNote>) => {
    selectNote(...args);
    navigate('notes');
  }, [navigate, selectNote]);

  useEffect(() => {
    const followNoteLink = () => {
      const link = readNoteAnswerHref(window.location.hash);
      if (link) openNote(link.noteId, undefined, undefined, undefined, undefined, link.answerId);
    };
    followNoteLink();
    window.addEventListener('hashchange', followNoteLink);
    return () => window.removeEventListener('hashchange', followNoteLink);
  }, [openNote]);

  const openMonitor = (id?: string) => {
    setSelectedAttention(id);
    navigate('monitor');
  };

  const drillInto = useCallback((next: MainPage) => {
    if (page === next) return;
    const origin = {page, scroll: window.scrollY, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null};
    setTrail(previous => {
      const existing = previous.findIndex(point=>point.page===next);
      return existing < 0 ? [...previous,origin] : previous.slice(0,existing);
    });
    closeWorkspace();
    setPage(next);
  }, [page,closeWorkspace]);
  function openSourceNote(...args:Parameters<typeof selectNote>) {
    selectNote(...args);
    drillInto('notes');
  }
  function goBack() {
    navigationId.current++;
    const origin=trail.at(-1);
    if (!origin) return;
    restoring.current=origin;
    setTrail(trail.slice(0,-1));
    closeWorkspace();
    setPage(origin.page);
  }
  const inspectReminder = (id:string) => {
    navigationId.current++;
    const alert=attention.find(item=>item.id===id);
    if((activePage==='home'||activePage==='projects') && alert?.kind==='review' && alert.taskId){
      const project=projects.find(item=>item.project.id===alert.projectId);
      const submission=project?.collaboration?.submissions.find(row=>row.id===project.collaboration?.tasks[taskKey(alert.taskId!,alert.itemId)]?.latestSubmissionId);
      if(submission){void openBoard(alert.projectId,alert.taskId,alert.itemId,submission.artifactId);return;}
    }
    setSelectedAttention(id);
    drillInto('monitor');
  };

  const openProject = async (projectId: string, view: 'space' | 'analysis' = 'space',groupId?:string,tab?:'guide'|'collection'|'overview'|'documents',target?:{actionKey?:string;itemId?:string;presentation?:boolean}) => {
    const request=++navigationId.current;
    if (projectId !== snap.project.id && !await switchProject(projectId)) return;
    if (request !== navigationId.current) return;
    const enter=()=>{
      if (request !== navigationId.current) return;
      closeWorkspace();
      projectEnteredFromPage.current=page!=='projects';
      setInboxRequest(undefined);
      drillInto('projects');
      setInitialSubproject(groupId);
      setAskedTask(undefined);
      setSpaceRequest(view==='analysis'?{view:'summary',discussion:true}:tab?{view:tab,...target}:undefined);
      setProjectView('space');
    };
    if(page==='projects'&&projectView==='hub'&&view==='space'&&!tab&&groupId===undefined)moveProject(projectId,enter);
    else enter();
  };

  // Keep the originating page mounted when opening a task or a document from search.
  const mapSource = useRef<typeof workspace>(null);
  const recordSource = useRef<ProjectView>('hub');
  const folderSource = useRef<string|undefined>(undefined);
  const openRecord = useCallback((view:'journal'|'results',folderProject?:string)=>{
    if(projectView!==view){
      recordSource.current=projectView;
      folderSource.current=folderProject;
    }
    mapSource.current=view==='results'?workspace:null;
    if(page==='projects')closeWorkspace();
    else drillInto('projects');
    setProjectView(view);
  },[page,projectView,workspace,closeWorkspace,drillInto]);

  useEffect(() => {
    const runtimeStatus = (event: Event) => setRuntimeOffline(!(event as CustomEvent<{connected:boolean}>).detail.connected);
    const showJournal = () => openRecord('journal');
    const showResults = () => openRecord('results');
    const showMonitor = () => navigate('monitor');
    const showSchedule = () => setScheduleOpen(true);
    const openNotes = (event: Event) => {
      setSelectedNote(undefined);
      setNoteDraft((event as CustomEvent<{text:string; files:File[]}>).detail);
      navigate('notes');
    };
    const events: [string, EventListener][] = [
      ['quandeck:runtime-status', runtimeStatus],
      ['quandeck:show-journal', showJournal],
      ['quandeck:show-results', showResults],
      ['quandeck:show-deck', showMonitor],
      ['quandeck:show-schedule', showSchedule],
      ['quandeck:show-notes', openNotes],
      ['quandeck:open-note-idea-flow', event => {
        const {noteId,cardId}=(event as CustomEvent<{noteId:string;cardId:string}>).detail;
        setSelectedIdea({noteId,flow:cardId});
        navigate('ideas');
      }],
    ];
    events.forEach(([name, handler]) => window.addEventListener(name, handler));
    return () => events.forEach(([name, handler]) => window.removeEventListener(name, handler));
  }, [openRecord, navigate]);

  useEffect(() => {
    if (!drag) return;
    const end = () => setDrag(null);
    window.addEventListener('dragend', end);
    window.addEventListener('drop', end);
    return () => {
      window.removeEventListener('dragend', end);
      window.removeEventListener('drop', end);
    };
  }, [drag, setDrag]);

  const activePage = workspace ? 'projects' : page;
  const route = workspace ? 'workspace'
    : activePage === 'projects' ? 'projects/' + projectView
    : activePage === 'home' && reportOpen ? 'report' : activePage;
  // A reminder can reopen the agenda without changing the route.
  const welcomeHome = route === 'home' && homeRevision === 0 && !taskListRequested &&
    !scheduleOpen && !settingsOpen && !linkedTask && !temporary;
  const content = useSurfaceChange<HTMLDivElement>(route, 'page', handlesPageChange);
  useActivityUsage(activePage);
  const [visitedNotes, setVisitedNotes] = useState(false);
  useEffect(() => { if (activePage === 'notes') setVisitedNotes(true); }, [activePage]);
  const previousPage = useRef({activePage, projectView});
  useLayoutEffect(() => {
    const previous = previousPage.current;
    previousPage.current = {activePage, projectView};
    const origin=restoring.current;
    restoring.current=null;
    if (!origin) {
      if (previous.activePage === activePage && previous.projectView === projectView) return;
      if (window.scrollY) window.scrollTo(0,0);
      return;
    }
    const frame=requestAnimationFrame(()=>{
      window.scrollTo(0,origin.scroll);
      if (origin.focus?.isConnected) origin.focus.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  }, [activePage, projectView]);
  const writeNote = useCallback(() => {
    setSelectedNote(undefined);
    setNoteDraft({ text: '', files: [] });
    navigate('notes');
  }, [navigate]);
  useEffect(() => host?.onTrayAction?.(action => {
    if (action === 'quick-note') writeNote();
    if (action === 'all-tasks') {
      navigate('home');
      setTaskListRequested(true);
    }
  }), [host, navigate, writeNote]);
  const openPage = (next: MainPage) => {
    if (next === 'search') return openSearch('');
    if (next === 'monitor') return openMonitor();
    navigate(next);
  };
  const returnFromProject = () => {
    if(projectEnteredFromPage.current && trail.length){
      projectEnteredFromPage.current=false;
      goBack();
      return;
    }
    const request=++navigationId.current;
    moveProject(snap.project.id,()=>{
      if (request!==navigationId.current) return;
      setInboxRequest(undefined);
      setProjectView('hub');
      requestAnimationFrame(() => {
        if (request!==navigationId.current) return;
        const row=document.querySelector<HTMLButtonElement>('.qdesk-name[data-project-id="'+CSS.escape(snap.project.id)+'"]');
        (row ?? document.querySelector<HTMLButtonElement>('.qdesk .qr-inbox-create'))?.focus({preventScroll:true});
      });
    });
  };
  const openBoard = (id?: string, taskId?: string, itemId?: string, resultId?: string, attentionId?:string, fromNote=false,originNoteId?:string) => {
    const projectId = id || projects[0]?.project.id;
    if (!projectId) { createProject(); return; }
    if (!taskId) return void openProject(projectId);
    const project=projects.find(snapshot=>snapshot.project.id===projectId && !snapshot.project.deletedAt);
    if (!fromNote && project && (activePage==='home'||activePage==='projects'&&resultId)) {
      const selection=selectTaskResultReview(project,taskId,itemId,resultId);
      if(selection){setResultReview(selection);return;}
      if(resultId){toast('这版成果已不可用。','info');return;}
    }
    setLinkedTask({projectId,taskId,itemId,resultId,attentionId,originNoteId});
  };
  const openMonitoredTask = (projectId:string,taskId:string,itemId?:string) => {
    setLinkedTask({projectId,taskId,itemId});
  };
  const openReceipt: OpenNoteReceipt = row => {
    if(row.openGroup){void openProject(row.projectId,'space','task:'+row.taskId);return;}
    const alert=row.attentionId && attention.find(item=>item.id===row.attentionId && item.projectId===row.projectId);
    if (alert && (alert.kind==='permission' || alert.kind==='decision')) {
      inspectReminder(alert.id);
      return;
    }
    if(row.reviewArtifact){
      const snapshot=projects.find(p=>p.project.id===row.projectId&&!p.project.deletedAt);
      const selection=snapshot&&selectResultReview({snapshot,taskId:row.taskId,artifactId:row.reviewArtifact});
      if(selection){
        setResultReview(selection);
        if(row.originNoteId&&row.entry?.artifactId===row.reviewArtifact){
          const id=resultReceiptId(row.projectId,row.taskId,row.entry.record);
          void markNoteReceiptsRead(row.originNoteId,[id]).catch(()=>toast('已读标记未保存。','error'));
        }
        return;
      }
      toast('这版成果已变化，请核对任务里的最新版本。','info');
    }
    const recordId=row.entry?.record.id;
    const version=recordId?.startsWith('artifact:') ? recordId : row.entry?.artifactId ?? recordId ?? row.resultId;
    void openBoard(row.projectId,row.taskId,row.itemId,version,row.attentionId,true,row.originNoteId);
  };
  const openWorkspaceSource = (target:WorkspaceTarget) => {
    switch(target.page){
      case 'notes': return openNote(target.id,target.todoId,undefined,undefined,target.selection && {...target.selection},target.answerId);
      case 'projects': return target.guide||target.documents?void openProject(target.id,'space',undefined,target.guide?'guide':'documents'):void openBoard(target.id,target.taskId,target.itemId);
      case 'search': return openSearch(target.query);
      case 'monitor': return openMonitor(target.id);
      case 'ideas': {
        if (!target.canvas && !target.templateId && !target.boardId) return openNote(target.id);
        const open = () => { setSelectedIdea({noteId:target.id,canvas:target.canvas,boardId:target.boardId,templateId:target.templateId}); navigate('ideas'); };
        if (target.boardId) {
          void mutateKnowledge(lib=>switchMethodBoard(lib,target.boardId!)).then(open).catch(error=>toast(error instanceof Error?error.message:'无法打开画布','error'));
        } else open();
        return;
      }
      case 'home': navigate('home');setSourceSchedule({key:target.key,at:target.at,nonce:performance.now(),detail:target.detail});
        setHomeRevision(revision=>revision+1);return;
    }
  };
  const openProjectSchedule = (key:string,at:number) => {
    openWorkspaceSource({page:'home',key,at,detail:true});
  };
  const createProject = () => {
    navigationId.current++;
    closeWorkspace();
    setPage('projects');
    setProjectView('create');
  };

  const pageNames:Record<MainPage,string>={home:'首页',notes:'笔记',monitor:'提醒',ideas:'帮你想',projects:'项目管理',search:'搜索结果'};
  const previous=trail.at(-1);
  const fromFolder=recordSource.current==='space' && folderSource.current===snap.project.id;
  const backLabel=projectView==='results' && mapSource.current?'返回任务成果':fromFolder?'返回项目概览':previous?'返回'+pageNames[previous.page]:'返回项目';
  function backFromRecord() {
    const source=projectView==='results'?mapSource.current:null;
    mapSource.current=null;
    if(fromFolder){
      setInitialSubproject(undefined);
      setSpaceRequest({view:'summary'});
      const id=snap.project.id;
      requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(
        '.qdesk-overview[data-project-id="'+CSS.escape(id)+'"] .qpf-trigger'
      )?.focus({preventScroll:true}));
    }else if(previous)goBack();
    folderSource.current=undefined;
    setProjectView(recordSource.current);
    recordSource.current='hub';
    if(source && (!source.projectId || source.projectId===snap.project.id))openWorkspace(source.taskId,source);
  }
  const keep=(view:MainPage)=>page===view || trail.some(point=>point.page===view);
  const mode=(view:MainPage)=>page===view ? 'visible' as const : 'hidden' as const;
  const sourceBack = previous && !workspace ? {
    label: previous.page==='projects' && projectView==='space' ? '返回项目' : '返回'+pageNames[previous.page],
    onClick: goBack,
  } : undefined;
  function openLibraryDestination(next: MainPage,index=false,experience=false) {
    if (next === 'notes') {
      showNotes({view:experience?'experience':index?'notes':'start'});
      setSelectedNote(undefined);
      setNoteDraft(undefined);
      openPage('notes');
    } else if(next==='ideas') {
      flushPreviewNavigation(()=>{setSelectedIdea(undefined);openPage('ideas');});
      window.dispatchEvent(new Event('quandeck:workbench-open-workflows'));
    } else {
      openPage(next);
    }
  }
  function openWorkReport() {
    navigate('home');
    setReportOpen(true);
  }
  function openChatTool(call:ToolCall){
    const {tool,projectId}=call;
    switch(tool){
      case 'home':navigate('home');setHomeRevision(n=>n+1);return;
      case 'schedule':case 'board':case 'gantt':case 'tasks':
      case 'recap':case 'outcomes':case 'reports':
        navigate('home');setHomeRequest({...call});setReportOpen(tool==='reports');return;
      case 'experiences':openLibraryDestination('notes',true,true);return;
      case 'notes':case 'projects':case 'ideas':openLibraryDestination(tool,true);return;
      case 'search':openSearch(call.text||'');return;
      case 'monitor':openMonitor();return;
      case 'inbox':navigate('projects');setInboxRequest({});return;
      case 'discussion':if(projectId)void openProject(projectId,'analysis');return;
      case 'outcome':case 'materials':case 'planning':
        if(projectId)void openProject(projectId,'space',undefined,tool==='outcome'?'guide':tool==='materials'?'collection':'overview');
        return;
    }
  }
  const reviewProject=resultReview && projects.find(p=>p.project.id===resultReview.projectId && !p.project.deletedAt);
  const manageAgents = () => { setSettingsSection('agents'); setSettingsOpen(true); };
  const navigation = <ProductNavigation actions={{
    project:createProject,note:writeNote,read:openNote,library:()=>openLibraryDestination('notes',true),
    schedule:()=>{navigate('home');visitAgenda(n=>n+1)},tasks:()=>{navigate('home');setTaskListRequested(true)}
  }} onOpenTask={setLinkedTask} page={activePage} reportOpen={activePage === 'home' && reportOpen} onOpenReport={openWorkReport} projectAttentionCount={projectReminders.length} projects={projects} offline={runtimeOffline} onNavigate={openLibraryDestination} onSettings={section=>{setSettingsSection(section || "profile");setSettingsOpen(true);}} />;
  const renderDiscussion=()=><ProjectAnalysisWorkspace key={snap.project.id} projectId={snap.project.id}
                onOpenWorkflow={boardId=>openWorkspaceSource({page:"ideas",id:boardId,boardId})}
                renderEditor={(note,library)=><ProjectWorkingEditor embedded key={note.id} note={note} isSaved library={library} projects={[snap]} onOpenReceipt={openReceipt} onOpenWorkspaceSource={openWorkspaceSource}/>}
                />;
  return <WorkspaceAssistantProvider projects={projects} openSource={openWorkspaceSource} navigate={openChatTool}>
    <ConversationAccess navigation={navigationId} temporary={entry=>askTemporary({
      ...activePage==='home'&&reportOpen&&{selected:'briefing'},
      ...activePage==='projects'&&projectView!=='hub'&&snap.project.id&&projectEntry(snap),...entry,
    })} start={()=>{
      if(activePage==='projects'&&snap.project.id&&(workspace||projectView==='journal'||projectView==='results')){
        void openProject(snap.project.id,'analysis');return 'discussion';
      }
      showNotes({view:'start'});
      setSelectedNote(undefined);setNoteDraft(undefined);
      drillInto('notes');
      return 'start';
    }}>
    <OutlineCenter group={(id,task)=>void openProject(id,'space',task?'task:'+task:'')}
    note={ref=>openNote(ref.noteId,ref.todoId,ref.lineIndex,ref.selection?.quote,ref.selection,ref.answerRef?.id)}>
    <div className={'qd-product-shell' + (activePage === 'home' ? ' qd-home-shell' : activePage === 'notes' ? ' qd-notes-shell' : activePage === 'projects' ? ' qd-projects-shell' : '')}>
    {host?.onExternalCollect && <ExternalNoteCollect projects={projects}
      onCollected={(id, selection) => openNote(id,undefined,undefined,undefined,selection,undefined,!selection)}/>}
    {linkedTask && <LinkedTaskDialog key={JSON.stringify(linkedTask)} target={linkedTask} projects={projects} onClose={()=>setLinkedTask(undefined)}
      onAsk={activePage==='projects'&&projectView==='space'&&linkedTask.projectId===snap.project.id ? target=>{setLinkedTask(undefined);setAskedTask(target)}:undefined}
      onOpenGuide={(id,key)=>void openProject(id,'space',undefined,'guide',{actionKey:key})}
      onOpenNote={openSourceNote} onOpenSchedule={openProjectSchedule} onAttention={inspectReminder}/>}
    {resultReview && reviewProject && <SelectedResultDialog snapshot={reviewProject} selection={resultReview} close={()=>setResultReview(undefined)}
      onOpenSource={()=>openMonitoredTask(resultReview.projectId,resultReview.taskId,resultReview.itemId)}/>}
    <a className="qd-skip-nav" href="#qd-page-content">跳到页面内容</a>
    <ReviewRail navigation={navigation} previousAction={
      activePage==='notes' || activePage==='monitor' ||
      (activePage==='projects' && (projectView==='journal' || projectView==='results' || (projectView==='space' && projectEnteredFromPage.current)))
        ? undefined : sourceBack
    }/>
    <div className="qd-product-main">
      <div ref={content} id="qd-page-content" tabIndex={-1}
        data-project-surface={activePage==='projects'&&!workspace&&(projectView==='space'||projectView==='hub')?projectView:undefined}>
        {!online ? <div className="qd-product-offline" role="status">当前离线，仍可在本机编辑和保存笔记、灵感及任务。</div>
          : runtimeOffline && <div className="qd-product-offline" role="status">执行连接暂不可用。这里显示最近一次记录。</div>}
        {(visitedNotes || activePage === 'notes') && <Activity mode={activePage === 'notes' ? 'visible' : 'hidden'}><PageRenderBoundary label="笔记" key={selectedNote?.arrival}><NotesPage backAction={activePage==='notes' ? sourceBack : undefined} tripSources={selectedNote?.tripSources} onDesk={view=>{if(view==='projects')openLibraryDestination('projects');else{navigate('home');visitAgenda(n=>n+1)}}} destination={noteDestination} onOpenWorkspaceSource={openWorkspaceSource} noteId={selectedNote?.id} progressId={selectedNote?.progressId} workId={selectedNote?.workId} answerId={selectedNote?.answerId} todoId={selectedNote?.todoId} lineIndex={selectedNote?.lineIndex} quote={selectedNote?.quote} selection={selectedNote?.selection} initialDraft={noteDraft} projects={projects} onOpenReceipt={openReceipt} /></PageRenderBoundary></Activity>}
        {keep('search') && <Activity mode={activePage === 'search' ? 'visible' : 'hidden'}>
          <SearchPage key={search.revision} initialQuery={search.query} inputRef={searchInput}
            onOpenTask={openMonitoredTask} onOpenNote={openSourceNote} onOpenProject={id => void openProject(id)}
            onMonitor={()=>drillInto('monitor')} attentionCount={attention.length}/>
        </Activity>}
        {workspace ? <Workspace /> : <>
          {keep('home') && <Activity mode={mode('home')}><PageRenderBoundary label="首页" key={homeRevision}><ProductHome homeDraft={homeDraft} request={homeRequest} onManageAgents={manageAgents} onNotes={()=>openLibraryDestination('notes')} onProjects={()=>openLibraryDestination('projects')} agendaVisit={agendaVisit} reportOpen={reportOpen} onCloseReport={() => {
            setReportOpen(false);
            document.querySelector<HTMLButtonElement>('[data-work-report-nav]')?.focus();
          }} taskListRequested={taskListRequested} onTaskListOpened={taskListOpened} initialSchedule={sourceSchedule} onOpenBoardTask={openBoard} projects={projects} onOpenNoteTodo={openNote} onOpenQuestion={(noteId,answerId)=>openNote(noteId,undefined,undefined,undefined,undefined,answerId)} onOpenProject={id => void openProject(id)} onOpenOutcome={(id,tab)=>void openProject(id,'space',undefined,tab)} onOpenIdea={id => openNote(id)} onOpenMonitor={id=>id ? inspectReminder(id) : openMonitor()} onCreateProject={()=>createProject()} onWriteNote={writeNote} /></PageRenderBoundary></Activity>}

          {keep('ideas') && <Activity mode={mode('ideas')}><IdeasPage flow={selectedIdea?.flow} boardId={selectedIdea?.boardId} templateId={selectedIdea?.templateId} canvas={selectedIdea?.canvas} noteId={selectedIdea?.noteId} onOpenNote={openNote} /></Activity>}
          {keep('monitor') && <Activity mode={mode('monitor')}><ProductMonitor back={activePage==='monitor'?sourceBack:undefined} onOpenSourceTask={openMonitoredTask} onOpenTask={openBoard} selectedAttentionId={selectedAttention} /></Activity>}
          {keep('projects') && <Activity mode={page==='projects' && projectView==='hub'?'visible':'hidden'}>
            <ProjectInboxIndex projects={projects} reminders={projectReminders} now={attentionClock} inboxRequest={inboxRequest}
              onOpen={(id,group,target)=>void openProject(id,'space',group,target?.view,target&&{itemId:target.itemId,presentation:target.presentation})} onTask={openBoard} onAttention={inspectReminder}
              onCreate={createProject} onEdit={setEditingProject} onNote={openSourceNote} onSchedule={openProjectSchedule}/>
          </Activity>}
          {keep('projects') && <Activity mode={mode('projects')}>{projectView === 'create'
            ? <ProjectCreatePage onCancel={() => setProjectView('hub')} onCreated={id => void openProject(id)} />
            : projectView === 'space' && snap.project.id ? <ProjectSpace askedTask={askedTask} requested={spaceRequest} renderDiscussion={renderDiscussion} initialSubproject={initialSubproject} key={snap.project.id} snapshot={snap}
                onBack={returnFromProject} onRecord={view=>openRecord(view,snap.project.id)} now={attentionClock} onEdit={()=>setEditingProject(snap.project.id)} reminders={projectReminders.filter(row=>row.projectId===snap.project.id)} onHandleReminder={inspectReminder}
                onOpenSchedule={openProjectSchedule} onOpenNote={openSourceNote} onOpenWorkflow={(taskId,itemId,resultId,attentionId)=>void openBoard(snap.project.id,taskId,itemId,resultId,attentionId)}/>
              : projectView === 'results' && snap.project.id
              ? <ResultsGallery key={snap.project.id} back={backFromRecord} backLabel={backLabel}/>
              : projectView === 'journal' && snap.project.id
                ? <ProjectJournal key={snap.project.id} back={backFromRecord} backLabel={backLabel} onSchedule={()=>setScheduleOpen(true)}/>
                : null}</Activity>}
        </>}
      </div>
    </div>
    <ProductDispatchDock onManage={manageAgents} />
    {editingProject && <ProjectDialog projectId={editingProject} onClose={() => setEditingProject(undefined)} onSaved={() => setEditingProject(undefined)} />}
    {settingsOpen && <SettingsDialog initialSection={settingsSection} permissionRunId={permissionRunId} onClose={() => { setSettingsOpen(false); setPermissionRunId(undefined); }} />}
    <ScheduleSheet key={snap.project.id} open={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    <MergeFxLayer />
    <AgentToolPrompts/>
    {temporary&&<TemporaryConversation entry={temporary} close={()=>askTemporary(undefined)}/>}
    {offerAgentWelcome && <AgentWelcomeOnLaunch homeDraft={homeDraft} atHome={welcomeHome}/>}
    <Toasts projectSpace={activePage==='projects' && projectView==='space'}/>
  </div></OutlineCenter></ConversationAccess></WorkspaceAssistantProvider>;
}

export default function App({ offerAgentWelcome = false }: { offerAgentWelcome?: boolean }) {
  const [dataSource, setDataSource] = useState<WorkdeckDataSource | null>(null);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    void dataSourcePromise.then(source => { if (active) setDataSource(source); }).catch(error => { if (active) setLoadError(error instanceof Error ? error.message : '数据读取失败'); });
    return () => { active = false; };
  }, []);
  if (loadError) return <LaunchStatus error={loadError} onRetry={() => location.reload()}/>;
  if (!dataSource) return <LaunchStatus/>;
  return <WorkdeckProvider source={dataSource} fallback={<LaunchStatus label="正在打开工作台"/>}>
    <Workbench offerAgentWelcome={offerAgentWelcome}/>
  </WorkdeckProvider>;
}
