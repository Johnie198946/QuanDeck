import { HomeCardButton } from './HomeCardButton';
import { boardDeletion } from '../../data/homeDeletion';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import { boardDate } from '../../../ui/workbench/boardDateData';
import { Icon } from '../ui/Icon';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { boardCardStatus, cardTakeaway, type BoardCard } from '../../data/projections/homeBoardData';

export function HomeTaskRecord({card, inLane = false, showContext, open}: {
  card: BoardCard;
  inLane?: boolean;
  showContext?: boolean;
  open: (card: BoardCard) => void;
}) {
  const day = boardDate(card);
  const update=showContext ? cardTakeaway(card) : undefined;
  const description = [boardCardStatus(card), card.priority && '优先级 '+card.priority, card.project,card.subproject, day].filter(Boolean).join('，');
  return <HomeCardButton deletion={boardDeletion(card)} type="button" className="qh-record-row qh-task-record" data-home-card={card.key}
    aria-label={'查看任务 '+card.title} aria-description={description} aria-haspopup="dialog" title={card.title} onClick={()=>open(card)}>
    <span className="qh-record-title">{card.agentIds?.slice(0,3).map(id=><TaskOwnerMark key={id} id={id} size={15}/>)}{card.title}
      {(card.subproject || update) && <small className="qh-record-context" title={update?.text}>
        {[card.subproject,update?.text].filter(Boolean).join(' · ')}
      </small>}</span>
    <TaskPriorityPill priority={card.priority}/>
    {!inLane && <>
      {card.projectId && <span className="qh-record-meta qh-task-project" title={card.project}>{card.project}</span>}
      {day && <time className="qh-record-meta qh-task-date" dateTime={day}>{day.slice(5).replace('-','/')}</time>}
      <span className="qh-record-status" data-state={card.state}><i className={'qhb-dot '+card.state}/>{boardCardStatus(card)}</span>
    </>}
    <Icon name="chevron-right" size={14} className="qh-record-chevron"/>
  </HomeCardButton>;
}
