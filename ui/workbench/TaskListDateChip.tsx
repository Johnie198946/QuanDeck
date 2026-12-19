import {usePlanningReview} from './PlanningReview';
import { useRef, useState } from 'react';
import type { BoardCard } from '../../src/data/projections/homeBoardData';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { Icon } from '../../src/components/ui/Icon';
import { boardDate, boardDateEdit, type BoardDateEdit } from './boardDateData';
import { ReviewDatePicker } from './ReviewDatePicker';

export function TaskListDateChip({card,dateLabel}:{card:BoardCard;dateLabel?:(date?:string)=>string}) {
  const {api,snap,projectSnapshots,refreshProjects}=useWorkdeck();
  const project=card.projectId===snap.project.id ? snap : projectSnapshots.find(item=>item.project.id===card.projectId);
  const dependent=usePlanningReview();
  const edit=boardDateEdit(card,project,api,true,dependent.review);
  const [opened,setOpened]=useState<BoardDateEdit>();
  const anchor=useRef<HTMLButtonElement>(null);
  const date=boardDate(card);
  const label=date ? date.slice(5).replace('-','/')+(edit?.time ? ' '+edit.time : '') : dateLabel?.(card.due) || '未定';
  const content=<><Icon name="calendar" size={12}/>{label}</>;
  if (!edit) return <span className="qr-work-chip">{content}</span>;
  return <><button type="button" className="qr-work-chip qr-list-date" ref={anchor} aria-haspopup="dialog" aria-expanded={!!opened}
    aria-label={'设置日期和时间 '+card.title+' '+label} onClick={()=>setOpened(edit)}>{content}</button>
    {dependent.dialog}
    {opened && anchor.current && <ReviewDatePicker time={opened.time} timeRequired={opened.timeRequired} title={card.title}
      value={opened.value} min={opened.min} initiallyUnset={!date} anchor={anchor.current} applyLabel="保存"
      onApply={async(day,time)=>{await opened.save(day,time);await refreshProjects();}} onClose={()=>setOpened(undefined)}/>}
  </>;
}
