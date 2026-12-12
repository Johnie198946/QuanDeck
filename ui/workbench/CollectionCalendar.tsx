import {useMemo,useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {CalendarEventDialog,type CalendarSlot} from './CalendarEventDialog';
import {CalendarGrid} from './CalendarGrid';
import {scheduleEntries} from '../../src/data/agendaSchedule';
import {dateInZone} from '../../src/data/timeline';
import type {Snapshot} from '../../src/data/types';

export function CollectionCalendar({snapshot,initialAt}:{snapshot:Snapshot;initialAt?:string}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const zone=snapshot.project.timeZone ?? 'Asia/Shanghai';
  const today=dateInZone(Date.now(),zone);
  const [day,setDay]=useState(()=>initialAt&&Number.isFinite(Date.parse(initialAt))?dateInZone(Date.parse(initialAt),zone):today);
  const [slot,setSlot]=useState<CalendarSlot>();
  const [added,setAdded]=useState<{id:string;title:string}>();
  const [undoing,setUndoing]=useState(false);
  const rows=useMemo(()=>scheduleEntries([],[snapshot]).filter(entry=>!entry.cancelled),[snapshot]);
  return <CalendarGrid zone={zone} label="项目日历" rows={rows} day={day} setDay={setDay} onSlot={setSlot}>
    {added&&<div className="qpa-cal-receipt"><span role="status">已添加「{added.title}」</span>
      <button type="button" disabled={undoing} onClick={async()=>{
        setUndoing(true);
        try {
          await api.removePlan(added.id,snapshot.project.id);
          setAdded(undefined);
          void refreshProjects().catch(()=>{});
        }catch{toast('未能撤销此事件，请重试。','error');}
        finally{setUndoing(false);}
      }}>撤销</button></div>}
    {slot&&<CalendarEventDialog slot={slot} zone={zone} onClose={()=>setSlot(undefined)}
      onSave={async({date,start,title,minutes,place})=>{
        const id=await api.addPlan({date,start,title,minutes,kind:'fixed',
          calendarEvent:{place:place?.label,address:place?.address,url:place?.url}},snapshot.project.id);
        setDay(date);
        setAdded({id,title});
        setSlot(undefined);
        void refreshProjects().catch(()=>{});
      }}/>}
  </CalendarGrid>;
}
