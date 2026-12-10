import { Icon } from '../ui/Icon';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { HomePanelToolbar } from './HomePanelToolbar';
import { HomeBoard, type BoardProps } from './HomeBoard';
import { homeBoardCards } from './homeBoardData';
import { HomeProjectGantt } from './HomeProjectGantt';
import './home-task-desk.css';
import './home-sections.css';

const views = [
  {value: 'board', label: '任务看板', compactLabel: '看板'},
  {value: 'list', label: '任务列表', compactLabel: '列表'},
  {value: 'gantt', label: '甘特图'},
] as const;
type View = typeof views[number]['value'];

export function HomeProjects({ heading, expandControl, initialView = 'board', ...props }: BoardProps & { heading?: ReactNode; expandControl?: ReactNode; initialView?: View }) {
  const { projects, notes, legacyNoteSources, today, focusAgenda, taskFocus } = props;
  const [mode, setMode] = useState<View>(initialView);
  useEffect(() => { if (focusAgenda || taskFocus) setMode('board'); }, [focusAgenda,taskFocus]);
  const cards = useMemo(() => homeBoardCards(projects, notes, legacyNoteSources, Date.now()), [projects, notes, legacyNoteSources, today]);
  return <div className="qhp-projects">
    <HomePanelToolbar heading={heading} views={views} label="任务管理视图" value={mode} select={setMode}
      add={document.documentElement.dataset.workbench === 'desktop' && <button type="button" className="qh-home-add"
        aria-label="新建任务" title="新建任务" aria-haspopup="dialog" onClick={() => props.onCreateTask()}>
        <Icon name="plus" size={16}/><span>新建任务</span>
      </button>} expand={expandControl}/>
    <div className="qh-panel-scroll" id="home-projects-content">
      {mode === 'gantt' ? <HomeProjectGantt {...props} cards={cards}/> : <HomeBoard {...props} cards={cards} mode={mode}/>}
    </div>
  </div>;
}
