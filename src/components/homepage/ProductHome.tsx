import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Snapshot } from '../../data/types';
import { dateInZone } from '../../data/timeline';
import { Icon, type IconName } from '../ui/Icon';
import { useHomeKnowledge } from '../knowledge/KnowledgePages';
import { useScheduleClock } from '../schedule/useScheduleClock';
import { HomeDiscoveries } from './HomeDiscoveries';
import { legacyNoteSources } from '../../data/noteTaskSource';
import type { HomeTaskFocus } from './HomeBoard';
import { HomeProjects } from './HomeProjects';
import { HomeTaskDialog } from './HomeTaskDialog';
import { DailyRecap } from './DailyRecap';
import { useActivityArchive } from './ActivityReview';
import { HomeSchedule } from './HomeSchedule';
import { WorkReports } from './WorkReports';
import './product-home.css';
import './home-followup.css';
import './dashboard-layout.css';
import './home-records.css';

interface Props {
  reportOpen: boolean;
  onCloseReport: () => void;
  taskFocus?:HomeTaskFocus;
  taskListRequested: boolean;
  onTaskListOpened: () => void;
  initialSchedule?:{key:string;at:number;nonce:number};
  projects: Snapshot[];
  onOpenProject: (id: string) => void;
  onOpenIdea: (id: string, evidenceKey?: string) => void;
  onOpenNoteTodo: (noteId: string, todoId?: string, lineIndex?: number, quote?: string) => void;
  onOpenQuestion: (noteId:string,answerId:string)=>void;
  onOpenBoardTask: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
  onOpenMonitor: (id: string) => void;
  onCreateProject: () => void;
  onWriteNote: () => void;
}

type Section = 'insights' | 'projects' | 'schedule';
type Panel = { id: Section; label: string; icon: IconName; meta?: string; body: ReactNode };

export function ProductHome({ reportOpen, onCloseReport, taskFocus, taskListRequested, onTaskListOpened, initialSchedule, projects, onOpenProject, onOpenIdea, onOpenNoteTodo, onOpenQuestion, onCreateProject, onWriteNote, onOpenBoardTask, onOpenMonitor }: Props) {
  const desktop = document.documentElement.dataset.workbench === 'desktop';
  const [taskDialog,setTaskDialog]=useState<{project?:string}>();
  const [selection, setSelection] = useState<Section | 'outcomes'>();
  const [taskListRevision, setTaskListRevision] = useState(0);
  const [showResults, changeResults] = useState(false);
  function setShowResults(show: boolean) {
    changeResults(show);
    if (desktop) setSelection(current => {
      if (show && !current) return 'outcomes';
      if (!show && current === 'outcomes') return undefined;
      return current;
    });
  }
  const { notes, discoveries, error, ready } = useHomeKnowledge();
  const legacySources = useMemo(() => legacyNoteSources(projects, notes), [projects, notes]);
  const {review, failed} = useActivityArchive();
  const clock = useScheduleClock();
  const today = dateInZone(clock, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const expanded = selection === 'outcomes' ? 'schedule' : selection === 'insights' && !discoveries.length ? undefined : selection;
  const requestSequence = useRef(0);
  const [focusRequest, setFocusRequest] = useState<{ key: string; at: number; nonce: number } | undefined>(initialSchedule);
  const [focusAgenda, setFocusAgenda] = useState<{ key: string; nonce: number }>();
  const openBoard = (key: string) => {
    if (expanded) setSelection('projects');
    setFocusAgenda({ key, nonce: ++requestSequence.current });
  };
  const openSchedule = (key: string, at: number) => {
    setSelection(undefined);
    setFocusRequest({ key, at, nonce: ++requestSequence.current });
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
    setTaskListRevision(revision => revision + 1);
    onTaskListOpened();
  }, [taskListRequested, onTaskListOpened]);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [expanded]);

  const panels: Panel[] = [
    { id: 'projects', label: '任务管理', icon: 'check-square',
      body: <HomeProjects key={taskListRevision} initialView={taskListRevision ? 'list' : 'board'}
        heading={desktop && <h2><button type="button" aria-expanded={expanded === 'projects'} onClick={() => toggle('projects')}>
          <Icon name="check-square" size={20}/>任务管理
        </button></h2>} expandControl={desktop && expandButton('projects', '任务管理')}
        onOpenMonitor={onOpenMonitor} taskFocus={taskFocus} focusAgenda={focusAgenda} onAgendaFocused={() => setFocusAgenda(undefined)} onOpenSchedule={openSchedule} projects={projects} notes={notes} legacyNoteSources={legacySources} onOpenNote={onOpenNoteTodo} onOpenBoardTask={onOpenBoardTask} onCreateTask={project=>setTaskDialog({project})} onOpenProject={onOpenProject} onCreateProject={onCreateProject} today={today} expanded={expanded === 'projects'}/> },
  ];
  if (discoveries.length) panels.push({
    id: 'insights', label: '待核对的资料关联', icon: 'link', meta: discoveries.length + ' 条',
    body: <HomeDiscoveries discoveries={discoveries} onOpenNote={onOpenIdea} expanded={expanded === 'insights'}/>,
  });

  const toggle = (section: Section) => setSelection(expanded === section ? undefined : section);
  function expandButton(section: 'projects' | 'schedule', label: string) {
    const open = expanded === section;
    const name = (open ? '收起' : '展开') + label;
    return <button type="button" className="qh-panel-toggle" aria-controls={'home-' + section + '-content'}
      aria-label={name} title={name} aria-expanded={open} onClick={() => toggle(section)}>
      <Icon name={open ? 'contract' : 'expand'} size={16}/>
    </button>;
  }
  function renderPanel(panel: Panel) {
    const open = expanded === panel.id;
    const togglePanel = () => toggle(panel.id);
    const collapsibleBody = desktop && panel.id === 'projects';
    return <section key={panel.id} className={'qh-panel qh-panel-' + panel.id} aria-label={panel.label}
      inert={desktop && !!expanded && expanded !== panel.id}>
      {!collapsibleBody && <header className="qh-panel-heading"><h2><button type="button" aria-expanded={open} onClick={togglePanel}>
        <Icon name={panel.icon} size={19}/>{panel.label}</button></h2>
        {panel.meta && <span className="qh-section-meta">{panel.meta}</span>}
        <button type="button" className="qh-section-more" aria-label={(open ? '收起' : '展开') + panel.label}
          onClick={togglePanel}>{open ? '收起' : '查看全部'}<Icon name={open ? 'contract' : 'chevron-right'} size={14}/></button>
      </header>}
      {(collapsibleBody || !desktop || open) && panel.body}
    </section>;
  }
  const recap = <DailyRecap today={today} review={review} failed={failed} notes={notes} projects={projects} ready={ready} error={error}
    onNote={onOpenNoteTodo} onTask={onOpenBoardTask} onProject={onOpenProject} onQuestion={onOpenQuestion}/>;
  const related = panels.find(panel => panel.id === 'insights');
  if (reportOpen) return <WorkReports initialDate={today} today={today} projects={projects} notes={notes}
    onBack={onCloseReport}
    onTask={onOpenBoardTask} onProject={onOpenProject} onNote={onOpenNoteTodo} onIdea={onOpenIdea}/>;
  return <main className="qd-product-home">
    <div className={'qh-workspace' + (expanded && !desktop ? ' is-focused' : '')}
      data-dashboard={desktop ? '' : undefined}
      onKeyDown={event => {
        if (desktop && expanded && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
          setSelection(undefined);
        }
      }}>
      {!desktop && !expanded && recap}
      <div className="qh-modules" data-panel-focus={desktop ? expanded ?? 'split' : undefined}>
        {(desktop || !expanded) && <HomeSchedule review={review} onOpenQuestion={onOpenQuestion} onOpenBoard={openBoard} focusRequest={focusRequest}
          showResults={showResults} setShowResults={setShowResults} inactive={desktop && !!expanded && expanded !== 'schedule'}
          expandControl={desktop && expandButton('schedule',showResults ? '成果库' : '日程')}
          onScheduleFocused={() => setFocusRequest(undefined)} notes={notes} projects={projects} ready={ready} error={error} now={clock}
          onWriteNote={onWriteNote} onOpenProject={onOpenProject} onOpenNoteTodo={onOpenNoteTodo} onOpenResult={onOpenBoardTask}/>}
        {panels.filter(panel => desktop ? panel.id === 'projects' : !expanded || expanded === panel.id).map(renderPanel)}
        {desktop && recap}
        {desktop && related && renderPanel(related)}
      </div>
      {!desktop && expanded && <nav className="qh-section-switch" aria-label="首页模块">
        <button type="button" onClick={() => setSelection(undefined)}><Icon name="chevron-left" size={16}/>返回首页</button>
        {panels.filter(panel => panel.id !== expanded).map(panel => <button key={panel.id} type="button" onClick={() => setSelection(panel.id)}><Icon name={panel.icon} size={16}/>{panel.label}</button>)}
      </nav>}
    </div>
    {taskDialog && <HomeTaskDialog projects={projects} initialProject={taskDialog.project} onClose={()=>setTaskDialog(undefined)}/>}
  </main>;
}
