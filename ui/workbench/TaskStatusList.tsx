import { TaskPriorityPill } from '../../src/components/ui/TaskPriorityPill';
import { TaskListDateChip } from './TaskListDateChip';
import { useState } from 'react';
import { boardStates, cardSource, type BoardCard } from '../../src/components/homepage/homeBoardData';
import { Icon } from '../../src/components/ui/Icon';

interface Props {
  cards: BoardCard[];
  openCard: (card: BoardCard) => void;
  openProject: (projectId: string) => void;
  openStep: (projectId: string, taskId: string, stepId: string) => void;
  dateLabel: (value?: string) => string;
}

export function TaskStatusList({ cards, openCard, openProject, openStep, dateLabel }: Props) {
  const [closed, setClosed] = useState<BoardCard['state'][]>([]);
  return <div className="qr-work-list" aria-label="全部工作">
    {(Object.keys(boardStates) as BoardCard['state'][]).map(state => {
      const rows = cards.filter(card => card.state === state);
      if (!rows.length) return null;
      const expanded = !closed.includes(state);
      return <section key={state} aria-label={boardStates[state]}>
        <button type="button" className="qr-work-heading" data-state={state} aria-expanded={expanded}
          onClick={() => setClosed(previous => previous.includes(state) ? previous.filter(item => item !== state) : [...previous, state])}>
          <span className={'qhb-dot '+state}/><strong>{boardStates[state]}</strong><small>{rows.length}</small>
          <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={13}/>
        </button>
        {expanded && rows.map(card => {
          const source = cardSource(card);
          return <div className="qr-work-item" key={card.key}>
            <div className="qr-work-line" data-home-card={card.key}>
              {card.projectId
                ? <button type="button" className="qr-work-project" title={card.project} aria-label={'打开项目 '+card.project}
                    onClick={() => openProject(card.projectId!)}>{card.project}</button>
                : <span className="qr-work-project">{source.label}</span>}
              <button type="button" className="qr-work-row" onClick={() => openCard(card)} aria-label={'查看任务 '+card.title}>
                <strong>{card.title}</strong>
                <span className="qr-work-meta">
                  <TaskPriorityPill priority={card.priority}/>
                  <span className="qr-work-chip" data-state={state}><i className={'qhb-dot '+state}/>{boardStates[state]}</span>
                  <span className="qr-work-chip" title={source.label}><Icon name={card.owners.includes('agent') ? 'flask' : 'user'} size={11}/>{card.ownerName}</span>
                </span>
              </button>
              <TaskListDateChip card={card} dateLabel={dateLabel}/>
            </div>
            {card.steps.length > 0 && card.projectId && card.taskId && <details className="qhw-steps">
              <summary>{card.steps.length} 项子任务</summary>
              {card.steps.map(step => <button type="button" key={step.id} onClick={() => openStep(card.projectId!, card.taskId!, step.id)}>
                <span>{step.title}</span><TaskPriorityPill priority={step.priority}/><small data-state={step.bucket}>{step.state}</small><Icon name="chevron-right" size={12}/>
              </button>)}
            </details>}
          </div>;
        })}
      </section>;
    })}
  </div>;
}
