import type {Snapshot} from '../../data/types';
import type {BoardCard} from '../../data/projections/homeBoardData';
import {TaskCardConfirmation} from '../ui/TaskCardConfirmation';

export function HomeCardQuestions({card,projects}:{card:BoardCard;projects:Snapshot[]}) {
  const snapshot=projects.find(project=>project.project.id===card.projectId);
  const taskId=card.taskId;
  if (!snapshot || !taskId || card.state==='done') return null;
  return <>
    <TaskCardConfirmation snapshot={snapshot} taskId={taskId}/>
    {card.steps.map(item=><TaskCardConfirmation key={item.id} snapshot={snapshot} taskId={taskId} itemId={item.id}/>)}
  </>;
}
