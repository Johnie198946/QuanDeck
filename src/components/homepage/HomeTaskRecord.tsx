import { createContext, memo, useContext } from 'react';
import { HomeCardButton } from './HomeCardButton';
import { boardDeletion } from '../../data/homeDeletion';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import { boardDate } from '../../../ui/workbench/boardDateData';
import { Icon } from '../ui/Icon';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { boardCardStatus, boardStates, cardTakeaway, matchingBoardSteps, reviewAction, type BoardCard } from '../../data/projections/homeBoardData';

const chevron=<Icon name="chevron-right" size={14} className="qh-record-chevron"/>;
export const BoardSearchActive = createContext(false);

function caption(text: string) {
  return text && <small className="qh-record-context" title={text}>{text}</small>;
}

// Only cards with a possible excerpt need to observe the search state.
function TaskContext({card, prefix}: {card:BoardCard; prefix:string}) {
  const update=useContext(BoardSearchActive) ? cardTakeaway(card)?.text : undefined;
  return caption(update ? [prefix, update].filter(Boolean).join(' · ') : prefix);
}

function renderTaskRecord({card, grouping, inLane = false, open}: {
  card: BoardCard;
  grouping?:string;
  inLane?: boolean;
  open: (card: BoardCard) => void;
}) {
  const day = boardDate(card);
  const hasExcerpt = inLane && (card.progress.length || card.results.length || card.noteResult?.text);
  const status=boardCardStatus(card);
  const context=[card.owners.includes('agent')&&card.ownerName,inLane&&(reviewAction(card)??(status!==grouping&&status)),card.subproject].filter(Boolean).join(' · ');
  const description = [status,card.ownerName, card.priority && '优先级 '+card.priority, card.project,card.subproject, day].filter(Boolean).join('，');
  return <HomeCardButton key={card.key} deletion={boardDeletion(card)} type="button" className="qh-record-row qh-task-record" data-home-card={card.key}
    aria-label={'查看任务 '+card.title} aria-description={description} aria-haspopup="dialog" title={card.title} onClick={()=>open(card)}>
    <span className="qh-record-title">{card.agentIds?.slice(0,3).map(id=><TaskOwnerMark key={id} id={id} size={15}/>)}{card.title}
      {hasExcerpt ? <TaskContext card={card} prefix={context}/> : caption(context)}</span>
    {card.priority && <TaskPriorityPill priority={card.priority}/>}
    {!inLane && <>
      {card.projectId && <span className="qh-record-meta qh-task-project" title={card.project}>{card.project}</span>}
      {day && <time className="qh-record-meta qh-task-date" dateTime={day}>{day.slice(5).replace('-','/')}</time>}
      <span className="qh-record-status" data-state={card.state}><i className={'qhb-dot '+card.state}/>{status}</span>
    </>}
    {chevron}
  </HomeCardButton>;
}

export type StepSearch = {
  words: string[];
  open: (projectId:string,taskId:string,itemId:string)=>void;
};

export function stepHits(card: BoardCard, stepSearch: StepSearch) {
  return matchingBoardSteps(card,stepSearch.words).map(step=>
    <button key={step.id} type="button" className="qh-record-row qh-step-hit" aria-haspopup="dialog"
      aria-label={'查看子任务 '+step.title} aria-description={card.title+'，'+card.project+'，'+step.state}
      onClick={()=>stepSearch.open(card.projectId!,card.taskId!,step.id)}>
      <span className="qh-record-title" title={step.title}>{step.title}</span>
      {chevron}
    </button>);
}

export const HomeTaskRecord = memo(function HomeTaskRecord({stepSearch,...props}:
  Parameters<typeof renderTaskRecord>[0] & {stepSearch?:StepSearch}) {
  return <>{renderTaskRecord(props)}{stepSearch&&stepHits(props.card,stepSearch)}</>;
});

// Filtering reuses the same elements. Removed rows have no mounted button or handlers.
export function boardRecords(cards: BoardCard[], open: (card: BoardCard) => void) {
  return new Map(cards.map(card => [card, renderTaskRecord({card, grouping: boardStates[card.state], inLane: true, open})]));
}
