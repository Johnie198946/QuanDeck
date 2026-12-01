import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {CalendarEventDialog,type CalendarSlot} from './CalendarEventDialog';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {scheduleEntries,type AgendaEntry} from '../../src/data/agendaSchedule';
import {dateInZone,timeInZone} from '../../src/data/timeline';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import './collection-calendar.css';
import type {Snapshot} from '../../src/data/types';

const weekdays=['周日','周一','周二','周三','周四','周五','周六'];
const hours=Array.from({length:24},(_,index)=>index);
const dateFormat=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
const monthDayFormat = new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',timeZone:'UTC'});
const monthFormat = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',timeZone:'UTC'});
type View = 'week' | 'day' | 'month';
function changeMonth(day: string, delta: number) {
  const target = dateObject(day);
  const date = target.getUTCDate();
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + delta);
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth()+1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date, lastDay));
  return target.toISOString().slice(0,10);
}
const eventIcons = {
  task:'check-square', place:'pin', event:'calendar', 'all-day':'calendar', followup:'reply'
} as const satisfies Record<string,IconName>;
function eventKind(entry: AgendaEntry) {
  if (entry.dayEnd) return 'all-day';
  if (entry.followup) return 'followup';
  if (entry.calendarEvent?.place) return 'place';
  return entry.calendarEvent ? 'event' : 'task';
}

const hourLabel=(hour:number)=>String(hour).padStart(2,'0')+':00';
const dateObject=(day:string)=>new Date(day+'T00:00:00Z');
function shift(day:string,amount:number){
  const target=dateObject(day);
  target.setUTCDate(target.getUTCDate()+amount);
  return target.toISOString().slice(0,10);
}
function hourOf(at:number,zone:string){
  const [hours,minutes]=timeInZone(at,zone).split(':').map(Number);
  return (hours%24)*60+minutes;
}
function visibleEvents(entries:AgendaEntry[],day:string,zone:string){
  const spans=entries.filter(entry=>!entry.dayEnd && dateInZone(entry.at,zone)<=day &&
    (dateInZone(entry.at,zone)===day || !!entry.end && dateInZone(entry.end-1,zone)>=day)).map(entry=>{
    const start=dateInZone(entry.at,zone)===day?hourOf(entry.at,zone):0;
    const end=entry.end ? dateInZone(entry.end,zone)===day?hourOf(entry.end,zone):1440 : start+40;
    return {entry,start,end:Math.min(1440,Math.max(start+32,end))};
  }).filter(span=>span.start<span.end).sort((a,b)=>a.start-b.start || a.end-b.end);
  const placed: (typeof spans[number] & {lane:number; lanes:number})[] = [];
  let index=0;
  while (index<spans.length) {
    const first=index, laneEnds:number[]=[];
    let groupEnd=spans[index].end;
    do {
      const span=spans[index++];
      const free=laneEnds.findIndex(end=>end<=span.start);
      const lane=free<0?laneEnds.length:free;
      laneEnds[lane]=span.end;
      groupEnd=Math.max(groupEnd,span.end);
      placed.push({...span,lane,lanes:1});
    } while (index<spans.length && spans[index].start<groupEnd);
    for (let i=first;i<index;i++) placed[i].lanes=laneEnds.length;
  }
  return placed;
}

export function CollectionCalendar({snapshot,initialAt}:{snapshot:Snapshot;initialAt?:string}){
  const {api,refreshProjects,toast}=useWorkdeck();
  const zone=snapshot.project.timeZone ?? 'Asia/Shanghai';
  const today=dateInZone(Date.now(),zone);
  const [day,setDay]=useState(()=>initialAt&&Number.isFinite(Date.parse(initialAt))?dateInZone(Date.parse(initialAt),zone):today);
  const [view,setView]=useState<View>('week');
  const [slot,setSlot]=useState<CalendarSlot>();
  const [added,setAdded]=useState<{id:string;title:string}>();
  const [undoing,setUndoing]=useState(false);
  const scroll=useRef<HTMLDivElement>(null);
  const rows=useMemo(()=>scheduleEntries([],[snapshot]).filter(entry=>!entry.cancelled),[snapshot]);
  const weekStart=shift(day,-dateObject(day).getUTCDay());
  const days=view==='day'?[day]:weekdays.map((_,offset)=>shift(weekStart,offset));
  const first=days[0],last=days.at(-1)!;
  const monthStart=day.slice(0,7)+'-01';
  const monthEnd=shift(changeMonth(monthStart,1),-1);
  const monthGridStart=shift(monthStart,-dateObject(monthStart).getUTCDay());
  const monthGridLength=Math.ceil((dateObject(monthStart).getUTCDay()+Number(monthEnd.slice(-2)))/7)*7;
  const rangeEnd=first.slice(0,7)===last.slice(0,7) ? Number(last.slice(-2))+'日'
    : (first.slice(0,4)===last.slice(0,4)?monthDayFormat:dateFormat).format(dateObject(last));
  const range=view==='month'?monthFormat.format(dateObject(day)):view==='day'?dateFormat.format(dateObject(day)):
    dateFormat.format(dateObject(first))+' – '+rangeEnd;
  const columns={gridTemplateColumns:'var(--cal-time-width) repeat('+days.length+', minmax(0, 1fr))'};
  function step(direction:number) {
    setDay(view==='month'?changeMonth(day,direction):shift(day,direction*(view==='week'?7:1)));
  }
  function showDay(date:string) {setDay(date);setView('day');}
  useLayoutEffect(()=>{
    const calendar=scroll.current;
    if(calendar)calendar.scrollTop=(calendar.querySelector<HTMLElement>('.qpa-cal-hours')?.offsetHeight??0)/3;
  },[view]);
  return <section className="qpa-collection-calendar" aria-label="项目日历">
    <div className="qpa-cal-toolbar">
      <h3>日历 <span>{view==='month'?Number(monthEnd.slice(-2)):days.length} 天</span></h3>
      <div className="qpa-cal-controls"><span className="qpa-cal-zone">{zone}</span>
        <select aria-label="日历视图" value={view} onChange={event=>setView(event.target.value as View)}>
          <option value="week">周视图</option><option value="month">月视图</option><option value="day">日视图</option>
        </select>
      </div>
    </div>
    <div className="qpa-cal-range">
      <p>{range}</p>
      {day!==today && <button type="button" className="qpa-cal-today" onClick={()=>setDay(today)}>今天</button>}
      <button type="button" className="qpa-cal-add" aria-label="添加事件" title="添加事件" onClick={()=>setSlot({date:day,start:'09:00'})}><Icon name="plus" size={16}/></button>
      <button type="button" aria-label={view==='week'?'上一周':view==='month'?'上一月':'前一天'} onClick={()=>step(-1)}><Icon name="chevron-left" size={18}/></button>
      <button type="button" aria-label={view==='week'?'下一周':view==='month'?'下一月':'后一天'} onClick={()=>step(1)}><Icon name="chevron-right" size={18}/></button>
    </div>
    {view==='month'?<div className="qpa-cal-month" aria-label="月历">
      <div className="qpa-cal-month-week">{weekdays.map(name=><span key={name}>{name}</span>)}</div>
      <div className="qpa-cal-month-grid" style={{gridTemplateRows:'repeat('+monthGridLength/7+',minmax(58px,1fr))'}}>
        {Array.from({length:monthGridLength},(_,index)=>{
          const date=shift(monthGridStart,index);
          if(date<monthStart || date>monthEnd) return <div key={date}/>;
          const events=rows.filter(entry=>entry.dayEnd?scheduleDate(entry,zone)===date:
            dateInZone(entry.at,zone)<=date && dateInZone(entry.end?entry.end-1:entry.at,zone)>=date);
          return <button type="button" key={date} aria-label={date+'，查看当天'} aria-current={date===today?'date':undefined}
            onClick={()=>showDay(date)}>
            <time dateTime={date}>{Number(date.slice(-2))}</time>
            {events.slice(0,3).map(entry=><span className="qpa-cal-month-event" key={entry.key} data-kind={eventKind(entry)}>{entry.title}</span>)}
            {events.length>3 && <small>另 {events.length-3} 项</small>}
          </button>;
        })}
      </div>
    </div>:<div className="qpa-cal-week" data-view={view}>
      <div className="qpa-cal-dates" style={columns}><div aria-hidden="true"/>
        {days.map(date=><button type="button" key={date} aria-label={date+'，查看当天'} aria-current={date===today?'date':undefined} onClick={()=>showDay(date)}>
          <span>{weekdays[dateObject(date).getUTCDay()]}</span><strong>{Number(date.slice(-2))}</strong>
        </button>)}
      </div>
      <div className="qpa-cal-all-day" style={columns}><span>全天</span>
        {days.map(date=><div key={date}>{rows.filter(row=>row.dayEnd&&scheduleDate(row,zone)===date).map(row=>
          <span className="qpa-cal-event" data-kind="all-day" key={row.key} title={row.title}><Icon name="calendar" size={10}/>{row.title}</span>)}</div>)}
      </div>
      <div className="qpa-cal-scroll" ref={scroll} tabIndex={0} aria-label="时段日程">
        <div className="qpa-cal-hours" style={columns}>
          <div className="qpa-cal-time">{hours.map(hour=><span key={hour}>{hourLabel(hour)}</span>)}</div>
          {days.map(date=><div key={date} className="qpa-cal-day" aria-label={date}>
              <div className="qpa-cal-slots">{hours.map(hour=><button type="button" tabIndex={-1} key={hour}
                aria-label={date+' '+hourLabel(hour)+' 添加事件'} onClick={()=>setSlot({date,start:hourLabel(hour)})}>
                <Icon name="plus" size={13}/>
              </button>)}</div>
              {visibleEvents(rows,date,zone).map(({entry,start,end,lane,lanes})=>
              <article key={entry.key} className="qpa-cal-event" data-done={entry.done||undefined} data-kind={eventKind(entry)}
                title={[entry.title,entry.calendarEvent?.address].filter(Boolean).join(' · ')} style={{top:(start/14.4)+'%',height:((end-start)/14.4)+'%',left:(lane/lanes*100)+'%',width:'calc('+(100/lanes)+'% - 3px)'}}>
                <time>{timeInZone(entry.at,zone)}{entry.end?' – '+timeInZone(entry.end,zone):''}</time>
                <div className="qpa-cal-event-title"><Icon name={eventIcons[eventKind(entry)]} size={10}/>{entry.calendarEvent?.url?.startsWith('https://')?
                  <a href={entry.calendarEvent.url} target="_blank" rel="noreferrer">{entry.title}</a>:
                  <strong>{entry.title}</strong>}</div>
              </article>)}
            </div>)}
        </div>
      </div>
    </div>}
    {!rows.some(row=>scheduleDate(row,zone)<=(view==='month'?monthEnd:last) && (row.dayEnd?scheduleDate(row,zone):dateInZone(row.end?row.end-1:row.at,zone))>=(view==='month'?monthStart:first))&&<p className="qpa-cal-empty">所选日期暂无项目日程。</p>}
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
      onSave={async(time,title,minutes,place)=>{
        const id=await api.addPlan({...time,title,minutes,kind:'fixed',
          calendarEvent:{place:place?.label,address:place?.address,url:place?.url}},snapshot.project.id);
        setDay(time.date);
        setAdded({id,title});
        setSlot(undefined);
        void refreshProjects().catch(()=>{});
      }}/>}
  </section>;
}
