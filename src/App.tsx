import {OutlineCenter} from './components/projects/OutlineReview';
import {useExperienceLearning} from './state/useExperienceLearning';
import { readNoteAnswerHref } from './data/noteAnswerHref';
import { taskKey } from './data/collaboration';
import { resultReceiptId } from './data/noteReceipts';
import { selectResultReview, selectTaskResultReview, SelectedResultDialog, type ResultReviewSelection } from '../ui/workbench/ResultReviewEntry';
import { useActivityUsage } from './integration/activityUsage';
import { flushSync as flushPreviewNavigation } from 'react-dom';
import { ReviewRail } from '../ui/workbench/DrawerReview';
import { ExternalNoteCollect } from './components/knowledge/ExternalNoteCollect';
import {ProjectWorkingEditor} from './components/knowledge/NotesPage';
import {ProjectInboxIndex} from '../ui/workbench/ProjectInboxReview';
import {useProjectTransition} from '../ui/workbench/useProjectTransition';
import {ProjectSpace} from '../ui/workbench/ProjectSpace';
import { LinkedTaskDialog, type LinkedTask } from './components/projects/LinkedTaskDialog';
import {ProjectAnalysisWorkspace} from '../ui/workbench/ProjectAnalysisWorkspace';

import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WorkdeckDataSource } from './data/repository';
import { createDesktopDataSource } from './data/desktopRepository';
import { createHttpDataSource } from './data/httpRepository';
import { desktopHost } from './integration/desktop';
import { WorkdeckProvider, useWorkdeck } from './state/WorkdeckContext';
import { ProjectDialog } from './components/projects/ProjectDialog';
import { ProductNavigation, type MainPage } from './components/layout/ProductNavigation';
import { SettingsDialog } from './components/settings/SettingsDialog';
import { ResultsGallery } from './components/results/ResultsGallery';
import { ScheduleSheet } from './components/schedule/ScheduleSheet';
import { Journal } from './components/journal/Journal';
import { Icon } from './components/ui/Icon';
import { Toasts } from './components/ui/Toasts';
import { useSurfaceChange } from './components/ui/surfaceMotion';
import { MergeFxLayer } from './components/journal/MergeFx';
import { Workspace } from './components/workspace/Workspace';
import { LaunchScreen } from './components/ui/LaunchScreen';
import { switchMethodBoard } from './data/methodBoards';
import { markNoteReceiptsRead, mutateKnowledge } from './data/knowledgeStore';
import type { WorkspaceTarget } from './data/workspaceQuestion';
import type { NoteSelection } from './data/knowledgeNotes';
import { NotesPage, IdeasPage, SearchPage } from './components/knowledge/KnowledgePages';
import { inboxRows } from './data/projections/agentInboxData';
import type { OpenNoteReceipt } from './components/knowledge/NoteReceiptMarks';
import type { HomeTaskFocus } from './components/homepage/HomeBoard';
import { ProjectHub, ProjectCreatePage, type ProjectBoardEntry } from './components/projects/ProductProjects';
import { ProductMonitor, ProductDispatchDock, useProductAttention } from './components/deck/ProductExecution';
import { useOnline } from './components/layout/useOnline';
import { PageRenderBoundary } from './components/layout/PageRenderBoundary';
import {WorkspaceAssistantProvider} from './components/chat/WorkspaceAssistant';
import type {ToolCall} from './data/chat/catalog';
import { ProductHome } from './components/homepage/ProductHome';
import { deriveProjectActivity, needsAttention } from './data/projectActivity';
import { taskCloseouts } from './data/taskCloseout';
import { requiresProjectResponse } from './data/productAttention';
import { businessJournal } from './data/businessTasks';

function ProjectJournal({back,backLabel,onSchedule}:{back:()=>void;backLabel:string;onSchedule:()=>void}) {
  const { snap } = useWorkdeck();
  const closeouts = taskCloseouts(snap);
  const journal = businessJournal(snap, 'all', closeouts);
  const closed = journal.total > 0 && journal.completed === journal.total;
  const reviewOnly = !closed && journal.total > 0 && journal.blocks.every(block => {
    if (block.kind !== 'task') return true;
    const model = closeouts.get(block.taskId);
    return model?.done || model?.root.pending && model.children.every(child => child.pending || child.settled || child.label === '已取消');
  });
  const entries = deriveProjectActivity(snap).entries;
  return <Journal back={back} backLabel={backLabel} onSchedule={onSchedule} projection={{closeouts,journal,closed,reviewOnly}} attention={entries.filter(needsAttention)} running={entries.filter(entry => entry.state === 'running')} />;
}

const host = desktopHost();
const dataSourcePromise: Promise<WorkdeckDataSource> = host
  ? Promise.resolve(createDesktopDataSource(host))
  : import.meta.env.VITE_WORKDECK_API
    ? Promise.resolve(createHttpDataSource(import.meta.env.VITE_WORKDECK_API))
    : import('./data/repository').then(module => module.localDataSource);

type ProjectView = 'space' | 'analysis' | 'hub' | 'tools' | 'create' | 'journal' | 'results';

function Workbench() {
  const { snap, projectSnapshots, drag, setDrag, workspace, openWorkspace, closeWorkspace, switchProject, toast, permissionSettingsTarget } = useWorkdeck();

  const navigationId=useRef(0);
  const moveProject=useProjectTransition();
  const toolsOrigin=useRef<string>(undefined);
  const projectEnteredFromPage=useRef(false);
  const [page, setPage] = useState<MainPage>('home');
  type ReturnPoint = { page: MainPage; scroll: number; focus: HTMLElement | null };
  const [trail, setTrail] = useState<ReturnPoint[]>([]);
  const restoring = useRef<ReturnPoint | null>(null);
  const [resultReview,setResultReview]=useState<ResultReviewSelection>();
  const [homeTask,setHomeTask] = useState<HomeTaskFocus>();

  const [linkedTask,setLinkedTask]=useState<LinkedTask>();
  const [boardEntry, setBoardEntry] = useState<ProjectBoardEntry>();
  const [noteIndex,showNoteIndex]=useState<boolean|'experience'>(false);
  const [agendaVisit,visitAgenda]=useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [homeRequest,setHomeRequest]=useState<ToolCall>();
  const [spaceRequest,setSpaceRequest]=useState<{view:'guide'|'collection'|'overview'|'documents'}>();
  const [homeRevision, setHomeRevision] = useState(0);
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
  const [selectedNote, setSelectedNote] = useState<{ id: string; arrival: number; tripSources?:boolean; progressId?: string; todoId?: string; lineIndex?: number; quote?: string; selection?: NoteSelection; answerId?: string }>();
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
    toolsOrigin.current=undefined;
    closeWorkspace();
    setTrail([]);
    setHomeTask(undefined);
    restoring.current=null;
    setSourceSchedule(undefined);
    visitAgenda(0);
    setHomeRequest(undefined);
    setReportOpen(false);
    setBoardEntry(undefined);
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

  const [externalExcerpt, setExternalExcerpt] = useState<import('./integration/desktop').ExternalCollectContent>();
  const selectNote = useCallback((id: string|{noteId:string;progressId:string}, todoId?: string, lineIndex?: number, quote?: string, selection?: NoteSelection, answerId?: string, tripSources?:boolean) => {
    setSelectedNote({ ...(typeof id==='string'?{id}:{id:id.noteId,progressId:id.progressId}), arrival: ++navigationId.current, todoId, lineIndex, quote, selection, answerId,tripSources });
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

  const openProject = async (projectId: string, view: ProjectView = 'hub',groupId?:string,tab?:'guide'|'collection'|'overview'|'documents') => {
    const request=++navigationId.current;
    if (document.documentElement.dataset.workbench === 'desktop' && (view==='hub' || view==='tools')) view='space';
    if (view === 'hub') {
      drillInto('projects');
      setBoardEntry({projectId,inbox:true});
      setProjectView('hub');
      return;
    }
    if (projectId !== snap.project.id && !await switchProject(projectId)) return;
    if (request !== navigationId.current) return;
    const enter=()=>{
      if (request !== navigationId.current) return;
      closeWorkspace();
      if(view==='analysis' || view==='space')projectEnteredFromPage.current=page!=='projects';
      if (view==='analysis') toolsOrigin.current=undefined;
      if (view!=='tools') setBoardEntry(undefined);
      drillInto('projects');
      setInitialSubproject(groupId);
      setSpaceRequest(tab?{view:tab}:undefined);
      setProjectView(view);
    };
    if(page==='projects'&&projectView==='hub'&&view==='space'&&!tab&&groupId===undefined)moveProject(projectId,enter);
    else enter();
  };

  function showTools(show:boolean, projectId?:string) {
    if (show) {
      toolsOrigin.current=projectId || snap.project.id;
      void openProject(toolsOrigin.current,'tools');
      return;
    }
    navigationId.current++;
    if (toolsOrigin.current && toolsOrigin.current !== snap.project.id) {
      setBoardEntry({projectId:snap.project.id,inbox:true});
    } else if (!boardEntry?.inbox) {
      setBoardEntry(undefined);
    }
    toolsOrigin.current=undefined;
    setProjectView('hub');
  }

  // Keep the originating page mounted when opening a task or a document from search.
  const mapSource = useRef<typeof workspace>(null);
  const recordSource = useRef<ProjectView>('hub');
  const openRecord = useCallback((view:'journal'|'results')=>{
    if(projectView!==view)recordSource.current=projectView;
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
  // The folder transition already captures both pages, so a second fade would dim its destination.
  const content = useSurfaceChange<HTMLDivElement>(route, 'page', document.documentElement.hasAttribute('data-project-motion'));
  useActivityUsage(activePage);
  const [visitedNotes, setVisitedNotes] = useState(false);
  useEffect(() => { if (activePage === 'notes') setVisitedNotes(true); }, [activePage]);
  useLayoutEffect(() => {
    const origin=restoring.current;
    restoring.current=null;
    if (!origin) {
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
  useEffect(() => host?.onExternalCollect?.(capture => {
    if ('error' in capture) toast(capture.error,'error');
    else setExternalExcerpt(current => current ?? capture);
  }), [toast]);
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
      setBoardEntry(undefined);
      setProjectView('hub');
      requestAnimationFrame(() => {
        if (request!==navigationId.current) return;
        const row=document.querySelector<HTMLButtonElement>('.qdesk-name[data-project-id="'+CSS.escape(snap.project.id)+'"]');
        (row ?? document.querySelector<HTMLButtonElement>('.qdesk .qr-inbox-create'))?.focus({preventScroll:true});
      });
    });
  };
  const openBoard = async (id?: string, taskId?: string, itemId?: string, resultId?: string, attentionId?:string, fromNote=false,originNoteId?:string) => {
    const request=++navigationId.current;
    const projectId = id || projects[0]?.project.id;
    if (!projectId) { createProject(); return; }
    if (!taskId) {
      if (document.documentElement.dataset.workbench === 'desktop') return openProject(projectId,'space');
      if (projectId !== snap.project.id && !await switchProject(projectId)) return;
      if (request!==navigationId.current) return;
      toolsOrigin.current=undefined;
      drillInto('projects');
      setProjectView('tools');
      setBoardEntry({projectId});
      return;
    }
    const project=projects.find(snapshot=>snapshot.project.id===projectId && !snapshot.project.deletedAt);
    if (!fromNote && project && (activePage==='home'||activePage==='projects'&&resultId)) {
      const selection=selectTaskResultReview(project,taskId,itemId,resultId);
      if(selection){setResultReview(selection);return;}
      if(resultId){toast('这版成果已不可用。','info');return;}
    }
    if (document.documentElement.dataset.workbench === 'desktop') {
      setLinkedTask({projectId,taskId,itemId,resultId,attentionId,originNoteId});
      return;
    }
    // Receipts may arrive before refreshProjects has delivered the new task to the list.
    const managed=fromNote || !!project && inboxRows([project]).some(row=>row.task.id===taskId);
    if (managed) {
      drillInto('projects');
      setProjectView('hub');
      setBoardEntry({projectId,taskId,itemId,resultId,attentionId,inbox:true});
    } else if (project?.tasks[taskId]) {
      drillInto('home');
      setReportOpen(false);
      setHomeTask({projectId,taskId,itemId,resultId,nonce:performance.now()});
    } else {
      toast('这项任务已不可用。','info');
    }
  };
  const openMonitoredTask = (projectId:string,taskId:string,itemId?:string) => {
    if (document.documentElement.dataset.workbench === 'desktop') return setLinkedTask({projectId,taskId,itemId});
    const monitorArrival=++navigationId.current;
    toolsOrigin.current=undefined;
    drillInto('projects');
    setBoardEntry({projectId,taskId,itemId,monitorArrival});
    setProjectView('tools');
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
      case 'projects': return target.documents?void openProject(target.id,'space',undefined,'documents'):void openBoard(target.id,target.taskId,target.itemId);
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
    openWorkspaceSource({page:'home',key,at});
  };
  const createProject = () => {
    navigationId.current++;
    closeWorkspace();
    setPage('projects');
    setProjectView('create');
  };

  const pageNames:Record<MainPage,string>={home:'首页',notes:'笔记',monitor:'提醒',ideas:'帮你想',projects:'项目管理',search:'搜索结果'};
  const previous=trail.at(-1);
  const backLabel=projectView==='results' && mapSource.current?'返回任务成果':previous?'返回'+pageNames[previous.page]:'返回项目';
  function backFromRecord() {
    const source=projectView==='results'?mapSource.current:null;
    mapSource.current=null;
    if(previous)goBack();
    setProjectView(recordSource.current);
    recordSource.current='hub';
    if(source && (!source.projectId || source.projectId===snap.project.id))openWorkspace(source.taskId,source);
  }
  const keep=(view:MainPage)=>page===view || trail.some(point=>point.page===view);
  const mode=(view:MainPage)=>page===view ? 'visible' as const : 'hidden' as const;
  const reviewDesign = document.documentElement.dataset.workbench === 'desktop';
  const sourceBack = previous && !workspace ? {
    label: previous.page==='projects' && projectView==='space' ? '返回项目' : '返回'+pageNames[previous.page],
    onClick: goBack,
  } : undefined;
  function openLibraryDestination(next: MainPage,index=false,experience=false) {
    if (reviewDesign && next === 'notes') {
      showNoteIndex(experience?'experience':index);
      flushPreviewNavigation(() => {
        setSelectedNote(undefined);
        setNoteDraft(undefined);
        openPage('notes');
      });
      window.dispatchEvent(experience?new CustomEvent('quandeck:workbench-open-library',{detail:{mode:'experience'}}):new Event('quandeck:workbench-open-library'));
    } else if(reviewDesign && next==='ideas') {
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
      case 'inbox':navigate('projects');setBoardEntry({projectId:projectId||snap.project.id,inbox:true});return;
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
  }} onOpenTask={openMonitoredTask} page={activePage} reportOpen={activePage === 'home' && reportOpen} onOpenReport={openWorkReport} projectAttentionCount={projectReminders.length} projects={projects} offline={runtimeOffline} onNavigate={openLibraryDestination} onSettings={section=>{setSettingsSection(section || "profile");setSettingsOpen(true);}} />;
  const renderDiscussion=(back:()=>void)=><ProjectAnalysisWorkspace key={snap.project.id} projectId={snap.project.id}
                onOpenWorkflow={boardId=>openWorkspaceSource({page:"ideas",id:boardId,boardId})}
                renderEditor={(note,library)=><ProjectWorkingEditor embedded key={note.id} note={note} isSaved library={library} projects={[snap]} onOpenReceipt={openReceipt} onOpenWorkspaceSource={openWorkspaceSource}/>}
                onBack={back}/>;
  return <WorkspaceAssistantProvider projects={projects} openSource={openWorkspaceSource} navigate={openChatTool}>
    <OutlineCenter group={(id,task)=>void openProject(id,'space',task?'task:'+task:'')}
    note={ref=>openNote(ref.noteId,ref.todoId,ref.lineIndex,ref.selection?.quote,ref.selection,ref.answerRef?.id)}>
    <div className={'qd-product-shell' + (activePage === 'home' ? ' qd-home-shell' : activePage === 'notes' ? ' qd-notes-shell' : activePage === 'projects' ? ' qd-projects-shell' : '')}>
    {externalExcerpt && <ExternalNoteCollect content={externalExcerpt} onClose={() => setExternalExcerpt(undefined)}
      onCollected={(id, selection) => {setExternalExcerpt(undefined); openNote(id,undefined,undefined,undefined,selection,undefined,!selection);}}/>}
    {linkedTask && <LinkedTaskDialog key={JSON.stringify(linkedTask)} target={linkedTask} projects={projects} onClose={()=>setLinkedTask(undefined)}
      onOpenNote={openSourceNote} onAttention={inspectReminder}/>}
    {resultReview && reviewProject && <SelectedResultDialog snapshot={reviewProject} selection={resultReview} close={()=>setResultReview(undefined)}/>}
    <a className="qd-skip-nav" href="#qd-page-content">跳到页面内容</a>
    {reviewDesign ? <ReviewRail navigation={navigation} previousAction={activePage === 'projects' && previous && !workspace && !(projectView==='space' && projectEnteredFromPage.current) && projectView !== 'journal' && projectView !== 'results' ? {label:'返回'+pageNames[previous.page], onClick:goBack} : undefined} /> : navigation}
    <div className="qd-product-main">
      <div ref={content} id="qd-page-content" tabIndex={-1}
        data-project-surface={reviewDesign&&activePage==='projects'&&!workspace&&(projectView==='space'||projectView==='hub')?projectView:undefined}>
        {!online ? <div className="qd-product-offline" role="status">当前离线，仍可在本机编辑和保存笔记、灵感及任务。</div>
          : runtimeOffline && <div className="qd-product-offline" role="status">执行连接暂不可用。这里显示最近一次记录。</div>}
        {previous && !workspace && !(reviewDesign && (activePage==='projects'||activePage==='monitor'||activePage==='notes')) && <div className="qd-product-legacy-bar"><button type="button" className="qd-link" onClick={goBack}><Icon name="chevron-left" size={14}/>返回{pageNames[previous.page]}</button></div>}
        {(visitedNotes || activePage === 'notes') && <Activity mode={activePage === 'notes' ? 'visible' : 'hidden'}><PageRenderBoundary label="笔记" key={selectedNote?.arrival}><NotesPage backAction={reviewDesign && activePage==='notes' ? sourceBack : undefined} tripSources={selectedNote?.tripSources} onDesk={view=>{if(view==='projects')openLibraryDestination('projects');else{navigate('home');visitAgenda(n=>n+1)}}} noteIndex={noteIndex} onOpenWorkspaceSource={openWorkspaceSource} noteId={selectedNote?.id} progressId={selectedNote?.progressId} answerId={selectedNote?.answerId} todoId={selectedNote?.todoId} lineIndex={selectedNote?.lineIndex} quote={selectedNote?.quote} selection={selectedNote?.selection} initialDraft={noteDraft} projects={projects} onOpenReceipt={openReceipt} /></PageRenderBoundary></Activity>}
        {keep('search') && <Activity mode={activePage === 'search' ? 'visible' : 'hidden'}>
          <SearchPage key={search.revision} initialQuery={search.query} inputRef={searchInput}
            onOpenTask={openMonitoredTask} onOpenNote={openSourceNote} onOpenProject={id => void openProject(id)}
            onMonitor={()=>drillInto('monitor')} attentionCount={attention.length}/>
        </Activity>}
        {workspace ? <Workspace /> : <>
          {keep('home') && <Activity mode={mode('home')}><PageRenderBoundary label="首页" key={homeRevision}><ProductHome request={homeRequest} onManageAgents={manageAgents} onNotes={()=>openLibraryDestination('notes')} onProjects={()=>openLibraryDestination('projects')} agendaVisit={agendaVisit} reportOpen={reportOpen} onCloseReport={() => {
            setReportOpen(false);
            document.querySelector<HTMLButtonElement>('[data-work-report-nav]')?.focus();
          }} taskFocus={homeTask} taskListRequested={taskListRequested} onTaskListOpened={taskListOpened} initialSchedule={sourceSchedule} onOpenBoardTask={openBoard} projects={projects} onOpenNoteTodo={openNote} onOpenQuestion={(noteId,answerId)=>openNote(noteId,undefined,undefined,undefined,undefined,answerId)} onOpenProject={id => void openProject(id)} onOpenOutcome={id=>void openProject(id,'space')} onOpenIdea={id => openNote(id)} onOpenMonitor={id=>id ? inspectReminder(id) : openMonitor()} onCreateProject={()=>createProject()} onWriteNote={writeNote} /></PageRenderBoundary></Activity>}

          {keep('ideas') && <Activity mode={mode('ideas')}><IdeasPage flow={selectedIdea?.flow} boardId={selectedIdea?.boardId} templateId={selectedIdea?.templateId} canvas={selectedIdea?.canvas} noteId={selectedIdea?.noteId} onOpenNote={openNote} /></Activity>}
          {keep('monitor') && <Activity mode={mode('monitor')}><ProductMonitor back={activePage==='monitor'?sourceBack:undefined} onOpenSourceTask={openMonitoredTask} onOpenTask={openBoard} selectedAttentionId={selectedAttention} /></Activity>}
          {reviewDesign && keep('projects') && <Activity mode={page==='projects' && projectView==='hub'?'visible':'hidden'}>
            <ProjectInboxIndex projects={projects} reminders={projectReminders} now={attentionClock} inboxRequest={boardEntry?.inbox?boardEntry:undefined}
              onOpen={(id,group)=>void openProject(id,'space',group)} onTask={openBoard} onAttention={inspectReminder}
              onCreate={createProject} onEdit={setEditingProject} onNote={openSourceNote} onSchedule={openProjectSchedule}/>
          </Activity>}
          {keep('projects') && <Activity mode={mode('projects')}>{projectView === 'create'
            ? <ProjectCreatePage onCancel={() => setProjectView('hub')} onCreated={id => void openProject(id,reviewDesign?'space':'hub')} />
            : projectView === 'space' && snap.project.id ? <ProjectSpace requested={spaceRequest} renderDiscussion={renderDiscussion} initialSubproject={initialSubproject} key={snap.project.id} snapshot={snap}
                onBack={returnFromProject} now={attentionClock} onEdit={()=>setEditingProject(snap.project.id)} reminders={projectReminders.filter(row=>row.projectId===snap.project.id)} onHandleReminder={inspectReminder}
                onOpenSchedule={openProjectSchedule} onOpenNote={openSourceNote} onOpenWorkflow={(taskId,itemId,resultId,attentionId)=>void openBoard(snap.project.id,taskId,itemId,resultId,attentionId)}/>
            : projectView === 'analysis' && snap.project.id ? renderDiscussion(returnFromProject)
              : projectView === 'results' && snap.project.id
              ? <ResultsGallery key={snap.project.id} back={backFromRecord} backLabel={backLabel}/>
              : projectView === 'journal' && snap.project.id
                ? <ProjectJournal key={snap.project.id} back={backFromRecord} backLabel={backLabel} onSchedule={()=>setScheduleOpen(true)}/>
                : reviewDesign ? null : <ProjectHub noteActions={{onOpenReceipt:openReceipt,onOpenWorkspaceSource:openWorkspaceSource}} onProjectSchedule={openProjectSchedule} initialProjectTools={projectView === 'tools'} onWriteNote={writeNote}
                    onShowTools={showTools} onOpenNote={openNote} onAttention={inspectReminder} boardEntry={boardEntry?.inbox || boardEntry?.projectId === snap.project.id ? boardEntry : undefined} onCreateProject={createProject} onEditProject={setEditingProject} onOpenJournal={()=>openRecord('journal')} />}</Activity>}
        </>}
      </div>
    </div>
    <ProductDispatchDock onManage={manageAgents} />
    {editingProject && <ProjectDialog projectId={editingProject} onClose={() => setEditingProject(undefined)} onSaved={() => setEditingProject(undefined)} />}
    {settingsOpen && <SettingsDialog initialSection={settingsSection} permissionRunId={permissionRunId} onClose={() => { setSettingsOpen(false); setPermissionRunId(undefined); }} />}
    <ScheduleSheet key={snap.project.id} open={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    <MergeFxLayer />
    <Toasts projectSpace={activePage==='projects' && projectView==='space'}/>
  </div></OutlineCenter></WorkspaceAssistantProvider>;
}

export default function App() {
  const [dataSource, setDataSource] = useState<WorkdeckDataSource | null>(null);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    void dataSourcePromise.then(source => { if (active) setDataSource(source); }).catch(error => { if (active) setLoadError(error instanceof Error ? error.message : '数据读取失败'); });
    return () => { active = false; };
  }, []);
  if (loadError) return <LaunchScreen error={loadError} onRetry={() => location.reload()}/>;
  if (!dataSource) return <LaunchScreen/>;
  return <WorkdeckProvider source={dataSource} fallback={<LaunchScreen label="正在打开工作台"/>}><Workbench /></WorkdeckProvider>;
}
