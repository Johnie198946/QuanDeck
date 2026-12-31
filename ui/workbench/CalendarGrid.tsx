import {useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import type {CalendarSlot} from './CalendarEventDialog';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import type {VisitCategory} from '../../src/data/tripPlan';
import type {AgendaEntry} from '../../src/data/agendaSchedule';
import {dateInZone,timeInZone,nextDate} from '../../src/data/timeline';
import {scheduleDate} from '../../src/data/scheduleOccurrence';
import {useSurfaceChange} from '../../src/components/ui/surfaceMotion';
import './collection-calendar.css';
import './trip-gestures.css';
export type CalendarEntry=Pick<AgendaEntry,'key'|'title'|'at'|'end'|'dayEnd'|'done'|'calendarEvent'> & {category?:VisitCategory;icon?:IconName};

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
const visitLabels={transport:'交通',activity:'游玩',food:'餐饮',stay:'住宿',other:'其他'} as const;
const eventIcons = {
  transport:'transit',activity:'star',food:'fork-knife',stay:'bed',other:'calendar',
  task:'check-square', place:'map-pin', event:'calendar', 'all-day':'calendar'
} as const satisfies Record<string,IconName>;
function eventKind(entry: CalendarEntry) {
  if (entry.dayEnd) return 'all-day';
  if (entry.category) return entry.category;
  if (entry.calendarEvent?.place) return 'place';
  return entry.calendarEvent ? 'event' : 'task';
}

const minuteLabel=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
const hourLabel=(hour:number)=>minuteLabel(hour*60);
const dateObject=(day:string)=>new Date(day+'T00:00:00Z');
function hourOf(at:number,zone:string){
  const [hours,minutes]=timeInZone(at,zone).split(':').map(Number);
  return (hours%24)*60+minutes;
}
function visibleEvents(entries:CalendarEntry[],day:string,zone:string,minSpan:number){
  const spans=entries.filter(entry=>!entry.dayEnd && dateInZone(entry.at,zone)<=day &&
    (dateInZone(entry.at,zone)===day || !!entry.end && dateInZone(entry.end-1,zone)>=day)).map(entry=>{
    const start=dateInZone(entry.at,zone)===day?hourOf(entry.at,zone):0;
    const end=entry.end ? dateInZone(entry.end,zone)===day?hourOf(entry.end,zone):1440 : start+40;
    return {entry,start,end:Math.min(1440,Math.max(start+minSpan,end))};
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


export function CalendarGrid({zone,rows,day,setDay,label,onSlot,onPick,available,children,selectRange=false,detailed=false,untimedLabel='全天',emptyText='所选日期暂无日程。'}:{
  zone:string; rows:CalendarEntry[]; day:string; setDay:(date:string)=>void; label:string;
  onSlot:(slot:CalendarSlot)=>void; onPick?:(item:CalendarEntry)=>void;
  available?:{first:string;last:string}; children?:ReactNode; selectRange?:boolean; detailed?:boolean; untimedLabel?:string; emptyText?:string;
}){
  const today=dateInZone(Date.now(),zone);
  const [view,setView]=useState<View>('week');
  const scroll=useRef<HTMLDivElement>(null);
  const gesture=useRef<{pointer:number; origin:number; hourHeight:number; date:string; start:number}>(undefined);
  const suppressClick=useRef(false);
  const [selection,setSelection]=useState<{date:string; start:number; end:number}>();
  function beginRange(event:PointerEvent<HTMLButtonElement>,date:string,hour:number) {
    if(!selectRange || event.button!==0 || event.pointerType==='touch')return;
    suppressClick.current=false;
    gesture.current={pointer:event.pointerId,origin:event.clientY,hourHeight:event.currentTarget.offsetHeight,date,start:hour*60};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function readRange(event:PointerEvent<HTMLButtonElement>) {
    const drag=gesture.current;
    if(!drag || drag.pointer!==event.pointerId || !drag.hourHeight)return;
    const shift=event.clientY-drag.origin;
    if(Math.abs(shift)<5)return;
    const step=Math.sign(shift)*Math.max(1,Math.round(Math.abs(shift)/drag.hourHeight*4))*15;
    const end=Math.min(1440,Math.max(0,drag.start+step));
    if(end===drag.start)return;
    return {date:drag.date,start:Math.min(end,drag.start),end:Math.max(end,drag.start)};
  }
  function cancelRange(){
    gesture.current=undefined;
    setSelection(undefined);
  }
  function finishRange(event:PointerEvent<HTMLButtonElement>) {
    if(gesture.current?.pointer!==event.pointerId)return;
    const range=readRange(event);
    cancelRange();
    if(!range)return;
    suppressClick.current=true;
    onSlot({date:range.date,start:minuteLabel(range.start),
      duration:range.end-range.start});
  }
  const canSchedule=(date:string)=>!available || date>=available.first && date<=available.last;
  const weekStart=nextDate(day,-dateObject(day).getUTCDay());
  const days=view==='day'?[day]:weekdays.map((_,offset)=>nextDate(weekStart,offset));
  const first=days[0],last=days.at(-1)!;
  const monthStart=day.slice(0,7)+'-01';
  const monthEnd=nextDate(changeMonth(monthStart,1),-1);
  const monthGridStart=nextDate(monthStart,-dateObject(monthStart).getUTCDay());
  const monthGridLength=Math.ceil((dateObject(monthStart).getUTCDay()+Number(monthEnd.slice(-2)))/7)*7;
  const rangeEnd=first.slice(0,7)===last.slice(0,7) ? Number(last.slice(-2))+'日'
    : (first.slice(0,4)===last.slice(0,4)?monthDayFormat:dateFormat).format(dateObject(last));
  const range=view==='month'?monthFormat.format(dateObject(day)):view==='day'?dateFormat.format(dateObject(day)):
    dateFormat.format(dateObject(first))+' – '+rangeEnd;
  const heading=useSurfaceChange<HTMLParagraphElement>(selectRange?(view==='month'?monthStart:first)+view:'','week');
  const columns={gridTemplateColumns:'var(--cal-time-width) repeat('+days.length+', minmax(0, 1fr))'};
  function step(direction:number) {
    setDay(view==='month'?changeMonth(day,direction):nextDate(day,direction*(view==='week'?7:1)));
  }
  function showDay(date:string) {setDay(date);setView('day');}
  useLayoutEffect(()=>{
    const calendar=scroll.current;
    if(calendar)calendar.scrollTop=(calendar.querySelector<HTMLElement>('.qpa-cal-hours')?.offsetHeight??0)/3;
  },[view,detailed]);
  const EventTag=onPick?'button':'article';
  const DayTag=onPick?'button':'span';
  return <section className="qpa-collection-calendar" data-trip-grid={selectRange||undefined} aria-label={label}>
    <div className="qpa-cal-toolbar">
      <h3><Icon name="calendar" size={16}/>日历</h3>
      {detailed && <div className="qpa-cal-legend" aria-label="行程分类">
        {Object.entries(visitLabels).map(([kind,label])=>rows.some(row=>row.category===kind)
          ? <span key={kind} data-kind={kind}>{label}</span> : null)}
      </div>}
      <div className="qpa-cal-controls"><span className="qpa-cal-zone">{zone}</span>
        <select aria-label="日历视图" value={view} onChange={event=>setView(event.target.value as View)}>
          <option value="week">周视图</option><option value="month">月视图</option><option value="day">日视图</option>
        </select>
      </div>
    </div>
    <div className="qpa-cal-range">
      <p ref={heading}>{range}</p>
      {day!==today && <button type="button" className="qpa-cal-today" onClick={()=>setDay(today)}>今天</button>}
      <button type="button" className="qpa-cal-add" aria-label="添加事件" title="添加事件" disabled={!canSchedule(day)} onClick={()=>onSlot({date:day,start:'09:00'})}><Icon name="plus" size={16}/></button>
      <button type="button" aria-label={view==='week'?'上一周':view==='month'?'上一月':'前一天'} onClick={()=>step(-1)}><Icon name="chevron-left" size={18}/></button>
      <button type="button" aria-label={view==='week'?'下一周':view==='month'?'下一月':'后一天'} onClick={()=>step(1)}><Icon name="chevron-right" size={18}/></button>
    </div>
    {view==='month'?<div className="qpa-cal-month" aria-label="月历">
      <div className="qpa-cal-month-week">{weekdays.map(name=><span key={name}>{name}</span>)}</div>
      <div className="qpa-cal-month-grid" style={{gridTemplateRows:'repeat('+monthGridLength/7+',minmax(58px,1fr))'}}>
        {Array.from({length:monthGridLength},(_,index)=>{
          const date=nextDate(monthGridStart,index);
          if(date<monthStart || date>monthEnd) return <div key={date}/>;
          const events=rows.filter(entry=>entry.dayEnd?scheduleDate(entry,zone)===date:
            dateInZone(entry.at,zone)<=date && dateInZone(entry.end?entry.end-1:entry.at,zone)>=date);
          return <button type="button" key={date} aria-label={date+'，查看当天'} aria-current={date===today?'date':undefined}
            onClick={()=>showDay(date)}>
            <time dateTime={date}>{Number(date.slice(-2))}</time>
            {events.slice(0,3).map(entry=><span className="qpa-cal-month-event" key={entry.key} data-kind={eventKind(entry)}>{entry.icon&&<Icon name={entry.icon} size={11}/>}{entry.title}</span>)}
            {events.length>3 && <small>另 {events.length-3} 项</small>}
          </button>;
        })}
      </div>
    </div>:<div className="qpa-cal-week" data-view={view}>
      <div className="qpa-cal-dates" style={columns}><div aria-hidden="true"/>
        {days.map(date=><button type="button" key={date} aria-label={date+'，查看当天'} aria-current={date===today?'date':undefined} onClick={()=>showDay(date)}>
          <span>{weekdays[dateObject(date).getUTCDay()]}</span><strong data-selected={date===day||undefined}>{Number(date.slice(-2))}</strong>
        </button>)}
      </div>
      <div className="qpa-cal-all-day" style={columns}><span>{untimedLabel}</span>
        {days.map(date=><div key={date}>{rows.filter(row=>row.dayEnd&&scheduleDate(row,zone)===date).map(row=>
          <DayTag type={onPick?'button':undefined} onClick={onPick?()=>onPick(row):undefined} className="qpa-cal-event" data-kind="all-day" key={row.key} title={row.title}><Icon name={row.icon??"calendar"} size={10}/>{row.title}</DayTag>)}</div>)}
      </div>
      <div className="qpa-cal-scroll" ref={scroll} tabIndex={0} aria-label="时段日程">
        <div className="qpa-cal-hours" data-detailed={detailed || undefined} style={columns}>
          <div className="qpa-cal-time">{hours.map(hour=><span key={hour}>{hourLabel(hour)}</span>)}</div>
          {days.map(date=><div key={date} className="qpa-cal-day" aria-label={date}>
              <div className="qpa-cal-slots" data-select-range={selectRange||undefined}>{hours.map(hour=><button type="button" tabIndex={-1} key={hour}
                aria-label={date+' '+hourLabel(hour)+' 添加事件'} disabled={!canSchedule(date)}
                onPointerDown={event=>beginRange(event,date,hour)}
                onPointerMove={event=>{
                  if(gesture.current?.pointer!==event.pointerId)return;
                  const next=readRange(event);
                  setSelection(prev=>prev?.start===next?.start&&prev?.end===next?.end?prev:next);
                }}
                onKeyDown={event=>{
                  if(event.key!=='Escape'||!gesture.current)return;
                  event.preventDefault();event.stopPropagation();
                  suppressClick.current=true;cancelRange();
                }}
                onPointerUp={finishRange} onLostPointerCapture={cancelRange} onPointerCancel={cancelRange}
                onClick={event=>{if(event.detail && suppressClick.current){suppressClick.current=false;return;}onSlot({date,start:hourLabel(hour)});}}>
                <Icon name="plus" size={13}/><span>{hourLabel(hour)}</span>
              </button>)}</div>
              {selection?.date===date && <div aria-hidden="true" className="qpa-cal-selection"
                style={{top:(selection.start/14.4)+'%',height:((selection.end-selection.start)/14.4)+'%'}}>
                <span data-duration={(selection.end-selection.start)+'′'}>{minuteLabel(selection.start)}–{minuteLabel(selection.end)}</span>
              </div>}
              {visibleEvents(rows,date,zone,detailed ? 16 : 32).map(({entry,start,end,lane,lanes})=>
              <EventTag type={onPick?'button':undefined} onClick={onPick?()=>onPick(entry):undefined} key={entry.key} className="qpa-cal-event" data-compact={selectRange && end-start<=(detailed ? 32 : 52) || undefined} data-done={entry.done||undefined} data-kind={eventKind(entry)}
                title={[entry.category && visitLabels[entry.category],entry.title,entry.calendarEvent?.address].filter(Boolean).join(' · ')} style={{top:(start/14.4)+'%',height:((end-start)/14.4)+'%',left:(lane/lanes*100)+'%',width:'calc('+(100/lanes)+'% - 3px)'}}>
                <time>{timeInZone(entry.at,zone)}{entry.end?' – '+timeInZone(entry.end,zone):''}</time>
                <div className="qpa-cal-event-title"><Icon name={entry.icon??eventIcons[eventKind(entry)]} size={10}/>{!onPick && entry.calendarEvent?.url?.startsWith('https://')?
                  <a href={entry.calendarEvent.url} target="_blank" rel="noreferrer">{entry.title}</a>:
                  <strong>{entry.title}</strong>}</div>
              </EventTag>)}
            </div>)}
        </div>
      </div>
    </div>}
    {!rows.some(row=>scheduleDate(row,zone)<=(view==='month'?monthEnd:last) && (row.dayEnd?scheduleDate(row,zone):dateInZone(row.end?row.end-1:row.at,zone))>=(view==='month'?monthStart:first))&&<p className="qpa-cal-empty">{emptyText}</p>}
    {children}
  </section>;
}
