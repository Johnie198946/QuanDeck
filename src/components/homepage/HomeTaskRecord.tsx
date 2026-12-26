import { briefHandoff } from '../../data/projections/projectBriefs';
import { HomeCardButton } from './HomeCardButton';
import { boardDeletion } from '../../data/homeDeletion';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import { boardDate } from '../../../ui/workbench/boardDateData';
import { Icon } from '../ui/Icon';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { boardCardStatus, cardTakeaway, type BoardCard } from '../../data/projections/homeBoardData';

export function HomeTaskRecord({card, scoped, grouping, inLane = false, showContext, open}: {
  card: BoardCard;
  scoped?: boolean;
  grouping?:string;
  inLane?: boolean;
  showContext?: boolean;
  open: (card: BoardCard) => void;
}) {
  const day = boardDate(card);
  const update=showContext ? cardTakeaway(card) : undefined;
  const handoff=briefHandoff(card);
  const status=handoff.needsMe?handoff.label:boardCardStatus(card);
  const context=[card.owners.includes('agent')&&card.ownerName,inLane&&handoff.needsMe&&status,card.subproject,update?.text].filter(Boolean).join(' · ');
  const description = [status,card.ownerName, card.priority && '优先级 '+card.priority, card.project,card.subproject, day].filter(Boolean).join('，');
  return <HomeCardButton deletion={boardDeletion(card)} type="button" className="qh-record-row qh-task-record" data-home-card={card.key}
    aria-label={'查看任务 '+card.title} aria-description={description} aria-haspopup="dialog" title={card.title} onClick={()=>open(card)}>
    <span className="qh-record-title">{card.agentIds?.slice(0,3).map(id=><TaskOwnerMark key={id} id={id} size={15}/>)}{card.title}
      {context&&<small className="qh-record-context" title={context}>{context}</small>}</span>
    {(!scoped||card.state!=='done')&&<TaskPriorityPill priority={card.priority}/>}
    {scoped&&!card.owners.includes('agent')&&card.ownerName&&card.ownerName!=='我'&&<span className="qh-record-meta">{card.ownerName}</span>}
    {!inLane && <>
      {!scoped&&card.projectId && <span className="qh-record-meta qh-task-project" title={card.project}>{card.project}</span>}
      {day && <time className="qh-record-meta qh-task-date" dateTime={day}>{day.slice(5).replace('-','/')}</time>}
      {(!scoped||status!==grouping)&&<span className="qh-record-status" data-state={card.state}><i className={'qhb-dot '+card.state}/>{status}</span>}
    </>}
    <Icon name="chevron-right" size={14} className="qh-record-chevron"/>
  </HomeCardButton>;
}
