import { useId, useState } from 'react';
import type { AgendaEntry } from '../../src/data/agendaSchedule';
import type { PlanItem } from '../../src/data/types';
import type { NoteTodo } from '../../src/data/noteTodos';
import type { OutcomeAction } from '../../src/components/homepage/ScheduleOutcomes';
import { Icon } from '../../src/components/ui/Icon';
import { OutcomeEditButton, OutcomeEditIcon } from './OutcomeEditButton';

type PlanEntry = Extract<AgendaEntry, { planId: string }>;
interface Props {
  entry: AgendaEntry; todo?: NoteTodo; plan?: PlanItem; record: OutcomeAction;
  openPlan: (entry: PlanEntry) => void;
  openResult: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
}

export function CompletedScheduleAction({ entry, todo, plan, record, openPlan, openResult }: Props) {
  if ('noteId' in entry) return todo && <OutcomeEditButton type="button" className="qr-result-action"
    onClick={() => record(entry.noteId, todo, 'record')}>编辑结果</OutcomeEditButton>;
  if (entry.taskUpdate && entry.taskId) {
    const taskId = entry.taskId, artifactId = entry.taskUpdate.artifactId;
    return <button type="button" className="qr-result-action" onClick={() => openResult(entry.projectId, taskId, undefined, artifactId)}>
      <Icon name={artifactId ? 'box' : 'external'} size={13}/>{artifactId ? '查看成果' : '查看任务'}</button>;
  }
  if (!plan || !plan.completedAt && !plan.outcomeText) return null;
  return <CompletedPlanAction plan={plan} open={() => openPlan(entry)}/>;
}

function CompletedPlanAction({ plan, open }: { plan: PlanItem; open: () => void }) {
  const [reading, setReading] = useState(false);
  const copyId = useId();
  const hasResult = !!plan.outcomeText;
  // Keep the same button mounted so the modal can restore focus after the first save.
  return <><button type="button" className={hasResult ? 'qr-result-action' : 'qr-outcome-edit qr-result-action'}
    aria-haspopup={hasResult ? undefined : 'dialog'} aria-expanded={hasResult ? reading : undefined}
    aria-controls={hasResult && reading ? copyId : undefined} onClick={hasResult ? () => setReading(!reading) : open}>
    {hasResult ? <Icon name="box" size={13}/> : <OutcomeEditIcon/>}{hasResult ? '查看结果' : '补录结果'}</button>
    {hasResult && reading && <p id={copyId} className="qr-saved-plan-result">{plan.outcomeText}</p>}</>;
}
