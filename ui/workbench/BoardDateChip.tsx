import {usePlanningReview} from './PlanningReview';
import { useRef, useState } from 'react';
import type { BoardCard } from '../../src/data/projections/homeBoardData';
import { Icon } from '../../src/components/ui/Icon';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { boardDate, boardDateEdit, type BoardDateEdit } from './boardDateData';
import { ReviewDatePicker } from './ReviewDatePicker';

export function BoardDateChip({ card }: {card: BoardCard}) {
  const {api, snap, projectSnapshots, refreshProjects} = useWorkdeck();
  const project = card.projectId === snap.project.id ? snap : projectSnapshots.find(s=>s.project.id===card.projectId);
  const dependent=usePlanningReview();
  const edit=boardDateEdit(card,project,api,false,dependent.review);
  const anchor = useRef<HTMLButtonElement>(null);
  const [opened,setOpened] = useState<BoardDateEdit>();
  const label = boardDate(card).slice(5).replace('-','/');
  const content = <><Icon name="calendar" size={11}/>{label}</>;
  if (!edit) return <small>{content}</small>;
  return <><button type="button" ref={anchor} className="qr-board-date" aria-haspopup="dialog" aria-expanded={!!opened}
    aria-label={'更改日期 '+card.title+' '+edit.value} onClick={()=>setOpened(edit)}>{content}</button>
    {dependent.dialog}
    {opened && anchor.current && <ReviewDatePicker anchor={anchor.current} title={card.title} value={opened.value} min={opened.min}
      applyLabel="更新" onApply={async date => { await opened.save(date); await refreshProjects(); }} onClose={()=>setOpened(undefined)}/>}
  </>;
}
