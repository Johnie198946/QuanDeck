import { Icon } from '../ui/Icon';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { HomePanelToolbar } from './HomePanelToolbar';
import { HomeBoard, type BoardProps } from './HomeBoard';
import { legacyNoteSources } from '../../data/noteTaskSource';
import { homeBoardCards, type BoardCard } from '../../data/projections/homeBoardData';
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
  const cards = useMemo(() => {
    const all = homeBoardCards(projects, notes, sources, Date.now());
    return scopeProjectId ? all.filter(card => card.projectId === scopeProjectId) : all;
  }, [projects, notes, sources, today, scopeProjectId]);
  return {projects, notes, legacyNoteSources: sources, cards, today, scopeProjectId};
}

export function HomeProjects({ heading, expandControl, cards, initialView = 'board', ...props }: BoardProps & { cards: BoardCard[]; heading?: ReactNode; expandControl?: ReactNode; initialView?: View }) {
  const { focusAgenda, taskFocus } = props;
  const [mode, setMode] = useState<View>(initialView);
  const [project,setProject]=useState('');
  const selectedProject=mode!=='gantt' && props.projects.some(p=>!p.project.deletedAt && p.project.id===project) ? project : undefined;
  useEffect(() => { if (focusAgenda || taskFocus) setMode('board'); }, [focusAgenda,taskFocus]);
  return <div className="qhp-projects">
    <HomePanelToolbar heading={heading} views={views} label="任务管理视图" value={mode} select={setMode}
      add={(props.scopeProjectId || document.documentElement.dataset.workbench === 'desktop') && <button type="button" className="qh-home-add"
        aria-label="新建任务" title="新建任务" aria-haspopup="dialog" onClick={() => props.onCreateTask(props.scopeProjectId || selectedProject)}>
        <Icon name="plus" size={16}/><span>新建任务</span>
      </button>} expand={expandControl}/>
    <div className="qh-panel-scroll" id={props.scopeProjectId ? undefined : "home-projects-content"}>
      {mode === 'gantt' ? <HomeProjectGantt {...props} cards={cards}/> : <HomeBoard {...props} cards={cards} mode={mode} project={project} setProject={setProject}/>}
    </div>
  </div>;
}
