import {FollowCenter} from '../../../ui/workbench/worknote/NoteFollow';
import { Icon } from '../ui/Icon';
import { useSurfaceChange } from '../ui/surfaceMotion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { HomePanelToolbar } from './HomePanelToolbar';
import { HomeBoard, type BoardProps } from './HomeBoard';
import { legacyNoteSources } from '../../data/noteTaskSource';
import { homeBoardModel, type BoardCard } from '../../data/projections/homeBoardData';
import { briefHandoff } from '../../data/projections/projectBriefs';
import { HomeProjectGantt } from './HomeProjectGantt';
import './home-task-desk.css';
import './home-sections.css';

const views = [
  {value: 'board', label: '任务看板', compactLabel: '看板'},
  {value: 'list', label: '任务列表', compactLabel: '列表'},
  {value: 'gantt', label: '甘特图'},
] as const;
type View = typeof views[number]['value'];

export function useTaskBoardData(projects: BoardProps['projects'], notes: BoardProps['notes'], today?: string, scopeProjectId?: string) {
  const sources = useMemo(() => legacyNoteSources(projects, notes), [projects, notes]);
  const model = useMemo(() => homeBoardModel(projects,notes,sources,Date.now(),scopeProjectId),[projects, notes, sources, today,scopeProjectId]);
  const cards = useMemo(()=>scopeProjectId?model.cards.filter(card=>card.projectId===scopeProjectId):model.cards,[model,scopeProjectId]);
  return {projects, notes, legacyNoteSources: sources, cards, calendarEntries:model.entries, sharedAgenda:model.sharedAgenda, today};
}

export function HomeProjects({ heading, expandControl, cards, initialView = 'board', ...props }: BoardProps & { cards: BoardCard[]; heading?: ReactNode; expandControl?: ReactNode; initialView?: View }) {
  const { focusAgenda, taskFocus } = props;
  const digest=!props.expanded;
  const [filter,setFilter]=useState<'open'|'respond'|'done'>('open');
  // Personal to-dos already have their own agenda here. The expanded
  // board still includes them in the existing cross-project filters.
  const projectsOnly = useMemo(() => digest ? cards.filter(card => card.projectId) : [], [cards, digest]);
  const done = projectsOnly.filter(card => card.state === 'done').length;
  const responses = projectsOnly.filter(card => briefHandoff(card).needsMe).length;
  const [mode, setMode] = useState<View>(initialView);
  const results = useSurfaceChange<HTMLDivElement>(digest ? ['open','respond','done'].indexOf(filter) : views.findIndex(item => item.value === mode), 'panel');
  const [project,setProject]=useState('');
  const selectedProject=mode!=='gantt' && props.projects.some(p=>!p.project.deletedAt && p.project.id===project) ? project : undefined;
  useEffect(() => { if (focusAgenda || taskFocus) setMode('board'); }, [focusAgenda,taskFocus]);
  return <div className="qhp-projects">
    <HomePanelToolbar heading={heading} summary={digest?<nav className="qh-quick-state" aria-label="筛选任务状态">
      <button type="button" aria-pressed={filter==='open'} onClick={()=>setFilter('open')}>待处理 <small>{projectsOnly.length-done}</small></button>
      {(responses>0||filter==='respond')&&<button type="button" className="qh-respond" aria-pressed={filter==='respond'}
        onClick={()=>setFilter('respond')}>等我回应 <small>{responses}</small></button>}
      <button type="button" aria-pressed={filter==='done'} onClick={()=>setFilter('done')}>已完成 <small>{done}</small></button>
    </nav>:undefined} views={views} label="任务管理视图" value={mode} select={setMode}
      afterViews={<FollowCenter notes={props.notes} visit={props.onOpenNote}/>}
      add={<button type="button" className="qh-home-add"
        aria-label="新建任务" title="新建任务" aria-haspopup="dialog" onClick={() => props.onCreateTask(selectedProject)}>
        <Icon name="plus" size={16}/><span>新建任务</span>
      </button>} expand={expandControl}/>
    <div ref={results} className="qh-panel-scroll" id="home-projects-content">
      {digest?<HomeBoard {...props} cards={projectsOnly} mode="board" digest={filter} project="" setProject={setProject}/>:mode === 'gantt' ? <HomeProjectGantt {...props} cards={cards}/> : <HomeBoard {...props} cards={cards} mode={mode} project={project} setProject={setProject}/>}
    </div>
  </div>;
}
