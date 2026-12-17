import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {DialogCloseButton,ModalDialog} from '../../src/components/ui/ModalDialog';
import {Icon} from '../../src/components/ui/Icon';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {scheduleEntries} from '../../src/data/agendaSchedule';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import {MonthGrid,localTime} from './MonthGrid';
import {NoteTripGuides,type useNoteTrips} from './NoteTripGuides';
import './note-tool-dialog.css';

export function NoteToolDialog({caption,calendar,trigger,close,children}:{
  caption:string;calendar:boolean;trigger:HTMLElement|null;close:()=>void;children:ReactNode;
}){
  const head=useRef<HTMLElement>(null);
  useEffect(()=>{
    const node=head.current?.closest('dialog');
    if(!calendar||!node||!trigger?.isConnected||matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.motion==='reduced')return;
    const origin=trigger.getBoundingClientRect(),frame=node.getBoundingClientRect();
    const x=origin.x+origin.width/2-frame.x-frame.width/2;
    const y=origin.y+origin.height/2-frame.y-frame.height/2;
    const flight=node.animate([{opacity:0,transform:'translate('+x+'px,'+y+'px) scale(.12)'},{opacity:1,transform:'translate(0,0) scale(1)'}],
      {duration:320,easing:'cubic-bezier(.18,.84,.26,1)'});
    return ()=>flight.cancel();
  },[calendar,trigger]);
  return <ModalDialog className={'qn-tool-modal'+(calendar?' is-calendar':'')} aria-label={caption}
    dismissOnBackdrop initialFocus="header button" onDismiss={close}>
    <header ref={head}>{calendar&&<Icon name="calendar" size={20}/>}<h2>{caption}</h2>
      <DialogCloseButton label={'关闭'+caption} onClick={close}/></header>
    <div className="qr-reading-detail-content">{children}</div>
  </ModalDialog>;
}

export function NoteCalendar({trips,note,projects}:{trips:ReturnType<typeof useNoteTrips>;note:KnowledgeNote;projects:Snapshot[]}){
  const [ordinary,showOrdinary]=useState(false);
  const entries=useMemo(()=>scheduleEntries([note],projects).filter(row=>!row.cancelled&&('noteId' in row ||
    row.taskId&&projects.find(p=>p.project.id===row.projectId)?.tasks[row.taskId]?.inputs?.some(i=>i.noteSource?.noteId===note.id))),[note,projects]);
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const marks=new Map<string,number>();
  for(const row of entries){
    const date=scheduleDate(row,zone);
    marks.set(date,(marks.get(date)??0)+1);
  }
  const [date,setDate]=useState(()=>[...marks.keys()].sort().find(key=>key>=localTime().slice(0,10))??localTime().slice(0,10));
  const day=entries.filter(row=>scheduleDate(row,zone)===date).sort((a,b)=>a.at-b.at);
  return <>
    {!!trips.length&&<div className="qn-cal-tabs" role="group" aria-label="日历范围">
      <button type="button" aria-pressed={!ordinary} onClick={()=>showOrdinary(false)}>行程日历</button>
      <button type="button" aria-pressed={ordinary} onClick={()=>showOrdinary(true)}>笔记日程</button>
    </div>}
    {trips.length&&!ordinary?<NoteTripGuides trips={trips} calendar/>:
      <div className="qn-note-days">
        <MonthGrid value={date+'T12:00'} marks={marks} onChange={value=>setDate(value.slice(0,10))}/>
        <section><h3>{Number(date.slice(5,7))} 月 {Number(date.slice(8))} 日</h3>
          <p>{note.title||'未命名笔记'}</p>
          {!day.length&&<p>这一天没有安排。</p>}
          {day.map(row=><div key={row.key} className="qn-calendar-entry">
            <time>{row.dayEnd?'24:00':localTime(new Date(row.at)).slice(11)}</time>
            <div><strong>{row.title}</strong><small>{row.done?'已完成':row.taskUpdate?.status??row.splitStatus??'待办'}</small></div>
          </div>)}
        </section>
      </div>}
  </>;
}
