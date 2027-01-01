import { TaskStatusList } from '../../../ui/workbench/TaskStatusList';
import type { StepSearch } from './HomeTaskRecord';
import { useState } from 'react';
import type { Snapshot } from '../../data/types';
import { Icon } from '../ui/Icon';
import type { BoardCard } from '../../data/projections/homeBoardData';

interface Props {
  stepSearch?: StepSearch;
  cards: BoardCard[];
  projects: Snapshot[];
  openCard: (card: BoardCard) => void;
  createProject?: () => void;
  openProject: (projectId: string) => void;
}

export function HomeWorkList({cards,projects,openCard,openProject,createProject,stepSearch}:Props) {
  const [closed,setClosed] = useState<string[]>([]);
  if (cards.length) return <TaskStatusList cards={cards} openCard={openCard} stepSearch={stepSearch}/>;
  const groups = projects.map(snapshot => snapshot.project).filter(group => group.id && !group.deletedAt);
  if (!groups.length) return <div className="qhb-empty"><span>暂无任务</span>
    {createProject && <button type="button" onClick={createProject}>新建项目</button>}
  </div>;
  return <div className="qhw-list" aria-label="全部工作">
    <div className="qhw-list-head" aria-hidden="true"><span>任务</span><span>状态</span><span>负责人</span><span>截止</span></div>
    {groups.map(group => {
      const open=!closed.includes(group.id);
      return <section key={group.id} aria-label={group.name} className="qhw-group">
        <div className="qhw-group-head">
          <button type="button" aria-expanded={open} onClick={()=>setClosed(open ? [...closed,group.id] : closed.filter(id=>id!==group.id))}>
            <Icon name={open?'chevron-down':'chevron-right'} size={14}/><Icon name="folder" size={15}/>
            <strong>{group.name}</strong><small>0/0 项完成</small>
          </button>
          <button type="button" className="qd-icon-btn" aria-label={'打开项目 '+group.name} onClick={()=>openProject(group.id)}><Icon name="external" size={14}/></button>
        </div>
        {open && <p className="qhw-empty">暂无任务</p>}
      </section>;
    })}
  </div>;
}
