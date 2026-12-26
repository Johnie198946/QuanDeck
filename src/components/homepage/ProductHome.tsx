import { HomeDeleteProvider } from './HomeCardButton';
import type {OpenCollectionNote} from '../../../ui/workbench/ProjectSpaceCollection';
import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../../data/types';
import {travelStage} from '../../data/travelStudio';
import { dateInZone } from '../../data/timeline';
import { useSurfaceChange } from '../ui/surfaceMotion';
import { Icon } from '../ui/Icon';
import { QuanDeckMark } from '../brand/QuanDeckLogo';
import { useConfiguredAgents } from '../../integration/configuredAgents';
import { useKnowledgeLibrary } from '../knowledge/useKnowledgeLibrary';
import { useScheduleClock } from '../schedule/useScheduleClock';
import type { HomeTaskFocus } from './HomeBoard';
import { HomeProjects, useTaskBoardData } from './HomeProjects';
import {HomeProjectOutcomes} from './HomeProjectOutcomes';
import { HomeTaskDialog } from './HomeTaskDialog';
import { DailyRecap } from './DailyRecap';
import { useActivityArchive } from './ActivityReview';
import { HomeSchedule } from './HomeSchedule';
import { HomeCompletionProvider } from './HomeCompletion';
import { WorkReports } from './WorkReports';
import {StudioStart} from '../../../ui/workbench/studio/StudioStart';
import './product-home.css';
import './home-followup.css';
import './dashboard-layout.css';
import './home-records.css';
import './day-desk.css';
import './home-start.css';

interface Props {
  onManageAgents: () => void;
  onProjects:()=>void;
  agendaVisit?:number;
  request?:import('../../data/chat/catalog').ToolCall;
  onOpenOutcome:(projectId:string)=>void;
  reportOpen: boolean;
  onCloseReport: () => void;
  taskFocus?:HomeTaskFocus;
  taskListRequested: boolean;
  onTaskListOpened: () => void;
  initialSchedule?:{key:string;at:number;nonce:number;detail?:boolean};
  projects: Snapshot[];
  onOpenProject: (id: string) => void;
  onOpenIdea: (id: string) => void;
  onOpenNoteTodo: OpenCollectionNote;
  onOpenQuestion: (noteId:string,answerId:string)=>void;
  onOpenBoardTask: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
  onOpenMonitor: (id: string) => void;
  onCreateProject: () => void;
  onWriteNote: () => void;
  onNotes: () => void;
}

type Section = 'projects' | 'schedule';

function HomeWelcome({ onManageAgents }: Pick<Props, 'onManageAgents'>) {
  const { configured } = useConfiguredAgents([]);
  return <div className="qh-welcome">
    <h1>今天想做点什么？</h1>
    <button type="button" onClick={onManageAgents} aria-haspopup="dialog">
      <Icon name="link" size={15}/>{configured.length ? '管理 Agent' : '连接 Agent'}<Icon name="diagonal-arrow" size={14}/>
    </button>
  </div>;
}

export function ProductHome({ onManageAgents, onNotes, onProjects,agendaVisit,request, reportOpen, onCloseReport, taskFocus, taskListRequested, onTaskListOpened, initialSchedule, projects, onOpenProject, onOpenOutcome, onOpenIdea, onOpenNoteTodo, onOpenQuestion, onCreateProject, onWriteNote, onOpenBoardTask, onOpenMonitor }: Props) {
  const desktop = document.documentElement.dataset.workbench === 'desktop';
  const [showRecap,reviewDay]=useState(false);
  const [taskDialog,setTaskDialog]=useState<{project?:string;seed?:string}>();
  const [selection, setSelection] = useState<Section | 'outcomes'>();
  useEffect(()=>{if(agendaVisit){changeResults(false);setSelection('schedule')}},[agendaVisit]);
  const [taskListRevision, setTaskListRevision] = useState(0);
  const [taskView,setTaskView]=useState<'board'|'list'|'gantt'>('board');
  const [showResults, changeResults] = useState(false);
  const recapContainer=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(request?.tool==='schedule'){changeResults(false);setSelection('schedule')}
    if(request&&(request.tool==='gantt'||request.tool==='board'||request.tool==='tasks')){
      setFocusAgenda(undefined);
      setSelection('projects');
      setTaskView(request.tool==='tasks'?'list':request.tool);
      setTaskListRevision(n=>n+1);
    }
    if(request?.tool==='outcomes'){changeResults(true);setSelection('outcomes')}
    if(request?.tool==='recap'){
      changeResults(false);setSelection(undefined);reviewDay(true);
      const frame=requestAnimationFrame(()=>recapContainer.current?.scrollIntoView({block:'nearest'}));
      return ()=>cancelAnimationFrame(frame);
    }
  },[request]);
  function setShowResults(show: boolean) {
    changeResults(show);
    if (desktop) setSelection(current => {
      if (show && !current) return 'outcomes';
      if (!show && current === 'outcomes') return undefined;
      return current;
    });
  }
  const { library: { notes }, error, ready } = useKnowledgeLibrary();
  const welcome = ready && !error && !projects.length && !notes.some(note => !note.archivedAt);
  const {review, failed} = useActivityArchive();
  const clock = useScheduleClock();
  const today = dateInZone(clock, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const boardData = useTaskBoardData(projects, notes, today);
  const expanded = selection === 'outcomes' ? 'schedule' : selection;
  const modules = useSurfaceChange<HTMLDivElement>(expanded ?? 'split', 'page');
  const requestSequence = useRef(0);
  const [focusRequest, setFocusRequest] = useState<{ key: string; at: number; nonce: number; detail?:boolean } | undefined>(initialSchedule);
  const [focusAgenda, setFocusAgenda] = useState<{ key: string; nonce: number }>();
  const openBoard = (key: string) => {
    setSelection('projects');
    setFocusAgenda({ key, nonce: ++requestSequence.current });
  };
  const openSchedule = (key: string, at: number, detail=false) => {
    setSelection(undefined);
    setFocusRequest({ key, at, nonce: ++requestSequence.current,detail });
  };

  useEffect(() => {
    if (taskFocus) {
      setSelection('projects');
    }
  }, [taskFocus]);
  useEffect(() => {
    if (!taskListRequested) return;
    setFocusAgenda(undefined);
    setSelection('projects');
    setTaskView('list');
    setTaskListRevision(revision => revision + 1);
    onTaskListOpened();
  }, [taskListRequested, onTaskListOpened]);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [expanded]);

  const toggle = (section: Section) => setSelection(expanded === section ? undefined : section);
  function expandButton(section: 'projects' | 'schedule', label: string) {
    const open = expanded === section;
    const name = (open ? '收起' : '展开') + label;
    return <button type="button" className="qh-panel-toggle" aria-controls={'home-' + section + '-content'}
      aria-label={name} title={name} aria-expanded={open} onClick={() => toggle(section)}>
      <Icon name={open ? 'contract' : 'expand'} size={17}/>
    </button>;
  }
  const recap = <DailyRecap today={today} review={review} failed={failed} notes={notes} projects={projects} ready={ready} error={error}
    onNote={onOpenNoteTodo} onTask={onOpenBoardTask} onProject={onOpenProject} onQuestion={onOpenQuestion}/>;
  if (reportOpen) return <WorkReports key={request?.date+'-'+request?.period} chatDraft={request?.reportDraft} initialDate={request?.date||today} initialPeriod={request?.period} today={today} projects={projects} notes={notes}
    onBack={onCloseReport}
    onTask={onOpenBoardTask} onProject={onOpenProject} onNote={onOpenNoteTodo} onIdea={onOpenIdea}/>;
  return <main className="qd-product-home">
    <div className={'qh-workspace' + (expanded && !desktop ? ' is-focused' : '')}
      data-dashboard={desktop ? '' : undefined}
      data-welcome={desktop && !expanded && welcome ? '' : undefined}
      onKeyDown={event => {
        if (desktop && expanded && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
          setSelection(undefined);
        }
      }}>
      {desktop&&!expanded&&<div className="qh-start">
        {welcome && <div className="qh-start-art" aria-hidden="true"><QuanDeckMark size={30}/></div>}
        {welcome ? <HomeWelcome onManageAgents={onManageAgents}/> : <h1 className="qd-visually-hidden">首页</h1>}
        <StudioStart notes={notes} open={onOpenIdea} onNotes={onNotes} onAgenda={(key,at)=>openSchedule(key,at,true)} dispatch={(seed,project)=>setTaskDialog({seed,project})}/>
      </div>}
      {!desktop && !expanded && recap}
      <HomeDeleteProvider>
      <HomeCompletionProvider projects={projects} notes={notes} showBriefs={!expanded}>
      <div ref={modules} className="qh-modules" data-panel-focus={desktop ? expanded ?? 'split' : undefined}>
        {(desktop || !expanded) && <HomeSchedule compact={desktop&&!expanded} expand={()=>setSelection('schedule')} review={review} onOpenBoard={openBoard} focusRequest={focusRequest}
          showResults={showResults} setShowResults={setShowResults} inactive={desktop && !!expanded && expanded !== 'schedule'}
          expandControl={desktop && expandButton('schedule',showResults ? '成果库' : '日程')}
          onScheduleFocused={() => setFocusRequest(undefined)} notes={notes} projects={projects} ready={ready} error={error}
          onWriteNote={onWriteNote} onOpenProject={onOpenProject} onOpenNoteTodo={onOpenNoteTodo} onOpenResult={onOpenBoardTask}/>}
        {(desktop || !expanded || expanded === 'projects') && <section className="qh-panel qh-panel-projects" aria-label="任务管理"
          inert={desktop && !!expanded && expanded !== 'projects'}>
          {!desktop && <header className="qh-panel-heading">
            <h2><button type="button" aria-expanded={expanded === 'projects'} onClick={() => toggle('projects')}>
              <Icon name="check-square" size={19}/>任务管理
            </button></h2>
            <button type="button" className="qh-section-more" aria-label={expanded === 'projects' ? '收起任务管理' : '展开任务管理'} onClick={() => toggle('projects')}>
              {expanded === 'projects' ? '收起' : '查看全部'}<Icon name={expanded === 'projects' ? 'contract' : 'chevron-right'} size={14}/>
            </button>
          </header>}
          <HomeProjects key={taskListRevision} initialView={taskView}
            heading={desktop && <h2><button type="button" aria-expanded={expanded === 'projects'} onClick={() => toggle('projects')}>
              <Icon name="check-square" size={19}/>{expanded?'任务管理':'项目任务'}
            </button></h2>} expandControl={desktop && expandButton('projects', '任务管理')}
            onOpenMonitor={onOpenMonitor} taskFocus={taskFocus} focusAgenda={focusAgenda} onAgendaFocused={() => setFocusAgenda(undefined)} onOpenSchedule={openSchedule} {...boardData} onOpenNote={onOpenNoteTodo} onOpenBoardTask={onOpenBoardTask} onCreateTask={project=>setTaskDialog({project})} onOpenProject={onOpenProject} onCreateProject={onCreateProject} expanded={expanded === 'projects'}/>
        </section>}
        {desktop&&!expanded&&<HomeProjectOutcomes projects={projects} notes={notes} cards={boardData.cards} all={onProjects} onOpen={onOpenOutcome} onCreate={onCreateProject}/>}
      </div>
      </HomeCompletionProvider>
      </HomeDeleteProvider>
      {desktop&&!expanded&&<>
        <nav className="qh-resume" aria-label="继续上次工作">
          <button type="button" aria-expanded={showRecap} onClick={()=>reviewDay(v=>!v)}><i><Icon name="document" size={18}/></i><span><small>日程待办</small>昨日总结</span><Icon name={showRecap?'chevron-down':'chevron-right'} size={14}/></button>
          {notes.filter(n=>!n.archivedAt).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,2).map(n=>
            <button type="button" key={n.id} onClick={()=>onOpenIdea(n.id)}><i><Icon name={n.studio?.kind==='travel'?'map':'pencil'} size={17}/></i>
              <span><small>{travelStage(n)||n.studio?.format||'最近更新'}</small>{n.title||'无标题笔记'}</span><Icon name="chevron-right" size={14}/></button>)}
          {!notes.some(n=>!n.archivedAt)&&<button type="button" onClick={onWriteNote}><i><Icon name="pencil" size={17}/></i><span><small>帮你记</small>新建笔记</span><Icon name="chevron-right" size={14}/></button>}
        </nav>
        {showRecap&&<div ref={recapContainer} className="qh-return">{recap}</div>}
      </>}
      {!desktop && expanded && <nav className="qh-section-switch" aria-label="首页模块">
        <button type="button" onClick={() => setSelection(undefined)}><Icon name="chevron-left" size={16}/>返回首页</button>
        {expanded !== 'projects' && <button type="button" onClick={() => setSelection('projects')}><Icon name="check-square" size={16}/>任务管理</button>}
      </nav>}
    </div>
    {taskDialog && <HomeTaskDialog projects={projects} initialProject={taskDialog.project} initialTitle={taskDialog.seed?.split('\n')[0].slice(0,80)}
      initialPlan={taskDialog.seed} onOpenTask={onOpenBoardTask} onCreated={(id,project,executed)=>{if(executed)onOpenBoardTask(project,id);}} onClose={()=>setTaskDialog(undefined)}/>}
  </main>;
}
