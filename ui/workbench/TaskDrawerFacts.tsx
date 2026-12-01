import { Icon } from '../../src/components/ui/Icon';
import type { BoardCard } from '../../src/components/homepage/homeBoardData';
import type { Snapshot } from '../../src/data/types';
import { planningTask } from '../../src/data/projectPlanning';
import { TaskListDateChip } from './TaskListDateChip';

export function TaskDrawerFacts({card,project}:{card:BoardCard;project?:Snapshot}) {
  const fields=project && card.taskId ? planningTask(project,card.taskId) : undefined;
  const record=card.taskId && project?.collaboration?.tasks[card.taskId];
  const goal=record && project?.collaboration?.specs.find(spec=>spec.key===record.key && spec.revision===record.specRevision)?.goal;
  const description=fields?.information || (goal && goal!==card.title ? goal : '');
  const completed=card.steps.filter(step=>step.bucket==='done').length;
  return <><section className="qr-task-facts" aria-label="任务信息">
    {description && <p>{description}</p>}
    <dl><div><dt>截止日期</dt><dd><TaskListDateChip card={card}/></dd></div>
      <div><dt>负责人</dt><dd><Icon name={card.owners.includes('agent')?'flask':'user'} size={14}/>{card.ownerName}</dd></div>
      {fields?.deliverable && <div><dt>交付要求</dt><dd>{fields.deliverable}</dd></div>}
      {fields?.conclusion && <div><dt>研究结论</dt><dd>{fields.conclusion}</dd></div>}
    </dl>
  </section>
  {!card.progress.length && <section className="qr-drawer-progress" aria-label="进展记录">
    <h3>进展记录</h3><p>暂无进展记录</p>
  </section>}
  {!card.steps.length ? <section className="qr-drawer-subtasks" aria-label="子任务">
    <h3>子任务</h3><p>暂无子任务</p>
  </section> : <section className="qr-drawer-progress" aria-label="子任务完成进度">
    <h3>子任务进度<span>{completed} / {card.steps.length}</span></h3>
    <progress max={card.steps.length} value={completed} aria-label="已完成子任务"/>
  </section>}
  </>;
}
