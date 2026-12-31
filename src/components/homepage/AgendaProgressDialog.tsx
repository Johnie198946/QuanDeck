import {useId,useRef,type ReactNode} from 'react';
import {ExperienceHint} from '../../../ui/workbench/ExperienceHint';
import {TaskOptions} from '../../../ui/workbench/TaskOptions';
import {WorkLinkPicker} from '../../../ui/workbench/WorkLinkPicker';
import {agendaStatus,type AgendaEntry} from '../../data/agendaSchedule';
import type {occurrences} from '../../data/scheduleOccurrence';
import {dateInZone,timeInZone} from '../../data/timeline';
import {ModalDialog,DialogCloseButton} from '../ui/ModalDialog';
import {Icon} from '../ui/Icon';
import './agenda-progress.css';

type Props={
  entry:AgendaEntry; rows:ReturnType<typeof occurrences>; date:string;zone:string;
  scope:string;fullPath:string;more?:ReactNode;
  select:(key:string)=>void;onClose:()=>void;children:ReactNode;
  experience?:{projectId?:string;sourceId?:string;text:string};
};

export function AgendaProgressDialog({entry,rows,date,zone,scope,fullPath,more,select,onClose,experience,children}:Props){
  const heading=useRef<HTMLDivElement>(null);
  const titleId=useId();
  const year=date.slice(0,4);
  const day=(year===dateInZone(Date.now(),zone).slice(0,4)?'':year+' 年 ')+Number(date.slice(5,7))+' 月 '+Number(date.slice(8))+' 日';
  // Keep the same order, time zone and identities as the day list, including
  // two reminders with identical titles and different owners.
  const items=rows.filter(row=>!row.entry.cancelled||row.entry.key===entry.key).map(({entry:row,at,dayEnd,created})=>({
    id:row.key,title:row.title,icon:row.done?'check-circle' as const:'clock' as const,
    detail:[created?'创建':dayEnd?'24:00':timeInZone(at,zone),row.source||'个人日程',agendaStatus(row)].join(' · '),
  }));
  return <ModalDialog className="q-work-progress-dialog qh-agenda-dialog qa-progress" aria-labelledby={titleId}
    fallbackFocus={'.qh-schedule:not([inert]) [data-agenda-key="'+CSS.escape(entry.key)+'"] .qh-record-row'}
    initialFocus="h2" onDismiss={onClose} dismissOnBackdrop>
    <div className="q-progress-page">
      <div className="qa-heading">
        {items.length>1 ? <WorkLinkPicker label="切换日程" icon="calendar" heading={<Icon name="calendar" size={15}/>} value={entry.key}
          selectedText={day+' · '+items.length+' 项'} placeholder={day} search="搜索当天日程" items={items} onChange={select}/>
          : <span className="qa-date"><Icon name="calendar" size={15}/>{day}</span>}
        <span className="qa-breadcrumb" aria-label="进展归属" title={fullPath}>{scope}</span>
        <span className="qa-current-title">{entry.title}</span>
        {more&&<TaskOptions key={entry.key} label="更多日程操作">{more}</TaskOptions>}
        <DialogCloseButton label="关闭详情" onClick={onClose}/>
      </div>
      <div className="q-progress-body" ref={heading} key={entry.key} onScroll={event=>{
        const body=event.currentTarget;
        body.toggleAttribute('data-reading',body.scrollTop > (body.firstElementChild?.clientHeight ?? 48) + 10);
      }}>
        <h2 id={titleId} tabIndex={-1}>{entry.title}</h2>
        {experience && <ExperienceHint host={heading} selector="h2" titleSelector="h2" title={entry.title} {...experience}/>}
        {children}
      </div>
    </div>
  </ModalDialog>;
}
