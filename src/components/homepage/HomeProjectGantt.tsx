import { useSurfaceChange } from '../ui/surfaceMotion';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import {useContext} from 'react';
import {TaskProgressScope} from '../../../ui/workbench/taskProgressScope';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AgendaEntry } from '../../data/agendaSchedule';
import { dateDay, dayText, ganttColumns } from '../../data/projectPlanning';
import { DayAxisHeader, DayTrack, GanttBand, ganttDayAxis } from './HomeGanttDay';
import {chartRows,type Timing,type Row} from '../../data/projections/projectGantt';
import {ganttCalendarCards,projectAgenda,type ProjectAppointment} from '../../data/projections/projectAgenda';
import {ScheduleBar,Connections,type GanttPlanning} from '../../../ui/workbench/ProjectTimeline';
import { taskKey } from '../../data/collaboration';
import { scheduleDate, scheduleOccurrence, showsOriginalDayEnd } from '../../data/scheduleOccurrence';
import { dateInZone, dayBounds, timeInZone } from '../../data/timeline';
import { Icon } from '../ui/Icon';
import './home-gantt.css';
import type { BoardProps } from './HomeBoard';
import { agendaDisplayAt, boardCardStatus, boardStates, cardSource, type BoardCard } from '../../data/projections/homeBoardData';

const shortDate = (day: number) => dayText(day).slice(5).replace('-', '/');
function chartSlot(entry: AgendaEntry, today: string, zone: string, occurrence?: Row['occurrence']) {
  // An explicitly linked meeting keeps its original booking, including
  // completed meetings. Carrying overdue personal to-dos is a separate rule.
  if(entry.association)return {at:occurrence?.at??entry.at,until:occurrence?.until??entry.end,closed:false,dayEnd:!!entry.dayEnd};
  const [startOfToday] = dayBounds(today,zone);
  const completed = Date.parse(entry.completedAt ?? '');
  const occurrenceDate = occurrence?.dayEnd ? scheduleDate(entry,zone) : occurrence && dateInZone(occurrence.at,zone);
  const showCompletion = entry.done && Number.isFinite(completed) &&
    (!entry.end || occurrence && dateInZone(entry.at,zone) !== dateInZone(completed,zone)) &&
    (!occurrence || occurrenceDate === dateInZone(completed,zone));
  if (showCompletion) return {at:completed, until:undefined, closed:true,dayEnd:false};
  if (occurrence) return {at:occurrence.at, until:occurrence.until, closed:false,dayEnd:!!occurrence.dayEnd};
  // The original overnight booking is still in progress on its second date.
  const at = entry.at < startOfToday && entry.end !== undefined && entry.end > startOfToday
    ? entry.at : agendaDisplayAt(entry,today,zone);
  return {at, until:entry.end !== undefined ? at + entry.end - entry.at : undefined, closed:false,
    dayEnd:showsOriginalDayEnd(entry,at,today,zone)};
}

export function HomeProjectGantt({projects, notes, cards, today, planning, calendarEntries, appointments, onOpenBoardTask, onOpenProject, onOpenSchedule, onOpenNote}: BoardProps & {
  cards:BoardCard[];planning?:GanttPlanning;appointments?:ProjectAppointment[];
}) {
  const taskScope=useContext(TaskProgressScope);
  const [offset,setOffset] = useState(0);
  const [scale,setScale] = useState<'day'|'week'|'twoWeeks'|'sixWeeks'>('week');
  const [statusFilter,setStatusFilter] = useState('all');
  const [closed,setClosed] = useState<string[]>([]);
  const zone = (planning&&projects[0]?.project.timeZone)||Intl.DateTimeFormat().resolvedOptions().timeZone;
  const date = today ?? dateInZone(Date.now(),zone);
  const day = dateDay(date)!;
  const selectedDay = day + offset;
  const selectedDate = dayText(selectedDay);
  const daily = scale === 'day';
  const dayAxis = useMemo(() => ganttDayAxis(selectedDate,zone), [selectedDate,zone]);
  const now = Date.now();
  const monday = ganttColumns(day,'week')[0].start;
  const columns = scale === 'week'
    ? ganttColumns(monday + offset*7,'day').slice(0,7)
    : scale==='twoWeeks'?ganttColumns(day-3,'day',offset):ganttColumns(day-7,'week',offset);
  const first = columns[0].start, last = columns.at(-1)!.end;
  const position = (v: number) => (v-first)/(last-first)*100;
  // Only the creation time of the individual to-do can anchor its available window.
  const availableSince = useMemo(() => {
    const starts = new Map<string, number>();
    for (const note of notes) for (const todo of note.todos ?? []) {
      const at = Date.parse(todo.createdAt);
      if (Number.isFinite(at)) starts.set('note:'+note.id+':'+todo.id,at);
    }
    return starts;
  }, [notes]);
  const agenda=useMemo(()=>appointments??(calendarEntries?projectAgenda(projects,calendarEntries,zone):[]),[appointments,calendarEntries,projects,zone]);
  const groups = useMemo(() => {
    const grouped = new Map<string | undefined,BoardCard[]>();
    for (const card of cards) {
      const list = grouped.get(card.projectId) ?? [];
      list.push(card);
      grouped.set(card.projectId,list);
    }
    const group = (snapshot?: BoardProps['projects'][number]) => {
      const project = snapshot?.project;
      const own=grouped.get(project?.id)??[];
      const list=project&&!taskScope?[...own,...ganttCalendarCards(project,own,agenda)]:own;
      return { key:JSON.stringify(project?.id ?? null), title:project?.name ?? '个人日程', project,
        rows:chartRows(list,snapshot).filter(row=>!taskScope || !!row.card.taskId && taskScope.has(taskKey(row.card.taskId,row.itemId))) };
    };
    return [...(grouped.has(undefined) ? [group()] : []), ...projects.filter(p=>!p.project.deletedAt).map(group)];
  }, [cards,projects,taskScope,agenda]);
  const visibleGroups = useMemo(() => groups.flatMap(group => {
    let rows = group.rows;
    if (daily) {
      rows = rows.flatMap((row): Row[] => {
        const entry = row.appointment;
        const booked=entry?.association;
        const occurrence = entry && (booked?
          entry.dayEnd?entry.at===dayAxis.end?{entry,at:entry.at,until:undefined,dayEnd:true as const}:undefined:
          entry.at<dayAxis.end&&(entry.end??entry.at+1)>dayAxis.start?{entry,at:Math.max(entry.at,dayAxis.start),until:entry.end}:undefined
          :scheduleOccurrence(entry, selectedDate, date, zone));
        if (row.estimate && row.estimate.at < dayAxis.end && row.estimate.until >= dayAxis.start) return [{...row,occurrence}];
        if (occurrence) return [{...row, occurrence, estimate:undefined}];
        const {first,last,milestone,completedAt} = row.planned;
        if(completedAt!==undefined&&dateInZone(completedAt,zone)===selectedDate)
          return [{...row,appointment:undefined,estimate:undefined}];
        const to = last ?? first, from = milestone ? to : first ?? last;
        if (from !== undefined && to !== undefined && from <= selectedDay && selectedDay <= to)
          return [{...row, appointment:undefined}];
        const { startedAt } = row.planned;
        return startedAt !== undefined && dateInZone(startedAt,zone) === selectedDate
          ? [{...row, appointment:undefined, planned:{startedAt}}] : [];
      }).sort((a,b) => (a.occurrence?.at ?? Infinity) - (b.occurrence?.at ?? Infinity));
    }
    const tasks=rows.filter(row=>row.card.taskId&&!row.nested);
    const completed=tasks.filter(row=>row.state==='done').length;
    const count=tasks.length;
    const scheduled=rows.filter(row=>row.appointment&&(row.appointment.timing!=='immediate'||row.appointment.timeSource||row.appointment.reservedMinutes)).length;
    if (statusFilter !== 'all') rows = rows.filter(row => (row.state === 'done') === (statusFilter === 'done'));
    if (!rows.length && (daily || statusFilter !== 'all')) return [];
    return [{...group,rows,count,completed,scheduled}];
  }), [groups,daily,selectedDate,selectedDay,date,zone,statusFilter,dayAxis]);
  const scrollRegion = useRef<HTMLDivElement>(null);
  const grid = useSurfaceChange<HTMLDivElement>(scale + '/' + offset + '/' + statusFilter, 'page');
  useEffect(() => {
    const region = scrollRegion.current;
    if (!daily || !region) return;
    const header = region.querySelector<HTMLElement>('.qht-day-header');
    if (!header) return;
    const center = () => {
      if (region.scrollWidth <= region.clientWidth) return;
      const firstEvent = visibleGroups.flatMap(group => group.rows)
        .find(row => row.occurrence)?.occurrence?.at;
      const focus = selectedDate === date ? Date.now() : firstEvent ?? dayAxis.start;
      const labelWidth = header.previousElementSibling?.getBoundingClientRect().width ?? 0;
      region.scrollLeft = header.offsetWidth * dayAxis.position(focus)/100 - (region.clientWidth-labelWidth)/2;
    };
    const observer = new ResizeObserver(center);
    observer.observe(region);
    return () => observer.disconnect();
  }, [daily, dayAxis, selectedDate, date, visibleGroups]);
  // Focus the current column on compact layouts without taking over later user scrolling.
  useEffect(()=>{
    const region=scrollRegion.current;
    const header=region?.querySelector<HTMLElement>('.qr-period-axis');
    if(daily||!region||!header)return;
    const focus=()=>{
      const name=header.previousElementSibling?.getBoundingClientRect().width??0;
      const column=(day+0.5-first)/(last-first);
      region.scrollLeft=column>=0&&column<=1?header.offsetWidth*column-(region.clientWidth-name)/2:0;
    };
    const observer=new ResizeObserver(focus);
    observer.observe(region);
    return ()=>observer.disconnect();
  },[daily,day,first,last,scale]);
  const go=(target:number)=>setOffset(Math.floor((target-(scale==='week'?monday:scale==='twoWeeks'?day-3:monday-7))/(last-first)));
  const work=(row:Row)=>!row.nested?planning?.byCard.get(row.card.key):undefined;
  const inRange = first <= day && day < last;
  const todayLine = () => inRange && <i aria-hidden="true" className="qhg-today" style={{left:position(day+0.5)+'%'}}/>;
  function instantColumn(at: number) {
    const date = dateInZone(at,zone);
    const [from,to] = dayBounds(date,zone);
    return dateDay(date)! + (at-from)/(to-from);
  }

  function weekTrack(plan: Timing, state: Row['state'], fallback: string, appointment?: AgendaEntry, onOpen?: () => void, taskTitle?: string, row?:Row) {
    const item=row&&work(row);
    const from = plan.first ?? plan.last, to = plan.last ?? plan.first;
    const hasPlan = from !== undefined && to !== undefined;
    const planStart = plan.milestone ? to : from;
    const planVisible = planStart !== undefined && to !== undefined && planStart < last && to >= first;
    const label = hasPlan ? shortDate(from)+(from!==to ? ' – '+shortDate(to) : '') : '';
    const planType = plan.milestone ? '里程碑' : plan.first === undefined ? '截止日' : plan.last === undefined ? '开始日' : '计划';
    const estimate=row?.estimate;
    const slot = appointment && (!estimate || appointment.end) ? chartSlot(appointment,date,zone):undefined;
    const actual=!slot?plan.completedAt:undefined;
    const showPlan=!!item&&(hasPlan||item.active&&!appointment&&!estimate);
    const at = slot?.at??actual;
    const hasSpan = !!slot && slot.until !== undefined && slot.until > slot.at;
    const available = appointment && !appointment.association ? availableSince.get(appointment.key):undefined;
    const hasWindow = at !== undefined && !hasSpan && available !== undefined && available < at;
    const slotStart = appointment?.association&&slot?.dayEnd?dayBounds(scheduleDate(appointment,zone),zone)[0]:hasWindow ? available : at;
    const slotEnd = slot?.until ?? at;
    const a = slotStart !== undefined ? instantColumn(slotStart) : undefined;
    const b = slotEnd !== undefined ? instantColumn(slotEnd) : undefined;
    const slotVisible = a !== undefined && b !== undefined && a < last && (b>first || a===b && b===first);
    const time = (t:number) => slot?.dayEnd && t===at ? '24:00' : timeInZone(t,zone);
    const stamp = (t: number) => dateInZone(slot?.dayEnd && t===at ? t-1 : t,zone).slice(5).replace('-','/')+' '+time(t);
    const pointLabel=appointment?.association?'日程':appointment?.timing==='immediate' && !appointment.timeSource?'创建':appointment?.timeSource==='manual'?'提醒':appointment?.timing==='scheduled'?'开始':'截止';
    const slotLabel = at === undefined ? '' : appointment?.dayEnd?'全天':hasSpan
      ? timeInZone(at,zone)+' – '+timeInZone(slotEnd!,zone) : (slot?.closed ? '完成 ' : pointLabel+' ')+time(at);
    const estimated=estimate&&estimate.at<dayBounds(dayText(last-1),zone)[1]&&estimate.until>=dayBounds(dayText(first),zone)[0];
    return <span className="qhg-track qgt-period" data-stack={(planVisible||estimated) && slotVisible || undefined}>
      {todayLine()}
      {estimated&&<span className="qgt-lane"><GanttBand type="window" left={position(instantColumn(estimate.at))} right={position(instantColumn(estimate.until))}
        state={state} text="预计时段" description={taskTitle+' · 创建至预计结束'} onOpen={onOpen}/></span>}
      {planning&&showPlan&&item?<ScheduleBar item={item} actions={planning.actions} first={first} count={last-first} go={go}/>:
      planVisible && <span className="qgt-lane" data-task-caption={taskTitle && planType==='计划' ? true : undefined}><GanttBand type={planType==='计划'?'planned':'calendar'}
        left={position(planStart)} right={position(to+1)} state={state} text={taskTitle && planType==='计划' ? taskTitle : planType+' '+label}
        description={(taskTitle ? taskTitle+' · ' : '')+planType+' '+label+'（按日期排定）'} onOpen={onOpen}/></span>}
      {slotVisible && at !== undefined && appointment && <span className="qgt-lane"><GanttBand
        type={appointment.association&&slot?.dayEnd?'calendar':hasSpan?'planned':hasWindow?'window':'deadline'} left={position(a)} right={position(b)} state={state} text={slotLabel}
        action={'打开日程 '+appointment.title+' '+time(at)}
        description={appointment.title+' · '+(hasSpan?'已排时段':hasWindow?'可办窗口':pointLabel)+' · '+stamp(slotStart!)+(slotStart!==slotEnd?' – '+stamp(slotEnd!):'')}
        onOpen={()=>onOpenSchedule?.(appointment.key,slot?.dayEnd ? at-1 : at)}/></span>}
      {actual!==undefined&&slotVisible&&<span className="qgt-lane"><GanttBand type="deadline" state="done" left={position(a!)} right={position(a!)}
        description={taskTitle+' · 完成 '+stamp(actual)} text={'完成 '+time(actual)} onOpen={onOpen}/></span>}
      {!showPlan&&!planVisible&&!estimated&&!slotVisible&&(hasPlan||at!==undefined||estimate||fallback.trim())&&
        <small>{hasPlan||at!==undefined||estimate?'本期外 · '+(label||stamp(at??estimate!.at)):fallback}</small>}
    </span>;
  }
  return <div className="qhg">
    <div className="qhg-toolbar"><div className="qht-scales" role="group" aria-label="时间轴范围">
      <button type="button" aria-pressed={daily} onClick={()=>{setScale('day');setOffset(0);}}>日视图</button>
      <button type="button" aria-pressed={scale==='week'} onClick={()=>{setScale('week');setOffset(0);}}>一周</button>
      <button type="button" aria-pressed={scale==='twoWeeks'} onClick={()=>{setScale('twoWeeks');setOffset(0);}}>两周</button>
      <button type="button" aria-pressed={scale==='sixWeeks'} onClick={()=>{setScale('sixWeeks');setOffset(0);}}>六周</button>
    </div><select aria-label="甘特图完成状态" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
      <option value="all">全部状态</option><option value="open">未完成</option><option value="done">已完成</option>
    </select><span className="qht-range">{daily ? selectedDate : shortDate(first)+' – '+shortDate(last-1)}</span>
      <button type="button" aria-label="上一时段" onClick={()=>setOffset(value=>value-1)}><Icon name="chevron-left" size={15}/></button>
      <button type="button" disabled={!offset} onClick={()=>setOffset(0)}>{daily?'回到今天':'回到本周'}</button>
      <button type="button" aria-label="下一时段" onClick={()=>setOffset(value=>value+1)}><Icon name="chevron-right" size={15}/></button>
    </div>
    <div className="qgt-key"><span><i aria-hidden="true"/>已排时段</span><span title="从创建待办到截止；已完成事项止于实际完成时间"><i aria-hidden="true"/>待办窗口</span></div>
    {!visibleGroups.some(group=>group.rows.length) ? <p className="qhg-empty" role="status">{daily ? selectedDate+' 没有'+(statusFilter==='done'?'已完成的':statusFilter==='open'?'未完成的':'')+'任务或日程。' : '没有符合条件的任务或日程。'}</p> : <div ref={scrollRegion} className="qhg-scroll" role="region" aria-label="任务时间轴" tabIndex={0}>
      <div ref={grid} className="qhg-grid" data-scale={scale} style={daily ? {'--hour-count':dayAxis.hours.length} as CSSProperties : undefined}>
        <div className="qhg-line qhg-head"><span>任务与日程</span>{daily ? <DayAxisHeader axis={dayAxis} now={now}/> : <div className='qr-period-axis'><div className="qr-month-axis">{columns.map((c,index)=>{
          const month=dayText(c.start).slice(0,7);
          if (index && dayText(columns[index-1].start).startsWith(month)) return null;
          const boundary=columns.findIndex((next,at)=>at>index && !dayText(next.start).startsWith(month));
          return <span key={c.start} style={{gridColumn:(index+1)+' / '+(boundary<0 ? columns.length+1 : boundary+1)}}>{Number(month.slice(5))}月</span>;
        })}</div>{columns.map(c=><time key={c.start} dateTime={dayText(c.start)} aria-current={scale!=='sixWeeks'&&c.start===day?'date':undefined}>
            {scale==='sixWeeks'?shortDate(c.start):c.start===day?'今天':Number(dayText(c.start).slice(8))+'日'}</time>)}
          {todayLine()}{inRange && scale==='sixWeeks' && <span className="qhg-today-label" style={{left:position(day+0.5)+'%'}}>今天</span>}</div>}</div>
        {visibleGroups.map(({key,title,project,rows,count,completed,scheduled}) => {
          const open=!closed.includes(key);
          return <section key={key} aria-label={title}>
            <div className="qhg-line qhg-group"><div className="qhg-project-label">
              <button type="button" aria-expanded={open} onClick={()=>setClosed(open?[...closed,key]:closed.filter(k=>k!==key))}>
                <Icon name={open?'chevron-down':'chevron-right'} size={14}/><span><strong>{title}</strong><small>{[count?(daily?'当日完成 ':'任务完成 ')+completed+' / '+count:'',scheduled?'日程 '+scheduled+' 项':''].filter(Boolean).join(' · ')||'暂无安排'}</small></span>
              </button>
              {project && <button type="button" className="qd-link" aria-label={'打开项目 '+title} onClick={()=>onOpenProject(project.id)}><Icon name="external" size={13}/></button>}
            </div>{daily ? <DayTrack axis={dayAxis} now={now}/> : weekTrack({last:dateDay(project?.deadline)},'pending',project?'未设项目截止':' ')}</div>
            {open&&<div className="qhg-rows">
            {planning&&!daily&&<Connections rows={rows.map(work)} first={first} count={last-first}/>}
            {rows.map(row => {
              const {card,appointment} = row;
              const item=work(row);
              const completion=row.planned.completedAt;
              const finished=completion!==undefined&&completion>=dayAxis.start&&completion<dayAxis.end;
              const slot=row.estimate ? {...row.estimate,dayEnd:false,closed:false} : appointment ? chartSlot(appointment,date,zone,row.occurrence) :
                daily&&finished?{at:completion,closed:true,dayEnd:false,until:undefined}:undefined;
              const at=slot?.at;
              const stamp=at!==undefined ? dateInZone(slot?.dayEnd ? at-1 : at,zone).slice(5)+' '+(slot?.dayEnd ? '24:00' : timeInZone(at,zone)) : '';
              const source=appointment?.association?{kind:'agenda',label:appointment.association.taskId?'关联日程':'项目日程'}:
                row.nested && appointment && 'noteId' in appointment ? {kind:'agenda',label:'日程待办'} : cardSource(card);
              const started = row.planned.startedAt;
              const executionStamp = started !== undefined
                ? '开始执行 '+dateInZone(started,zone).slice(5)+' '+timeInZone(started,zone)
                : card.owners.includes('agent') && !row.nested ? '暂无执行开始记录' : '';
              const result = taskScope ? (row.key===(row.itemId ? JSON.stringify([card.key,row.itemId]) : card.key) && card.results.find(entry=>entry.itemId===row.itemId)) : !row.nested && card.results[0];
              function openRow() {
                if(item&&project&&card.taskId)return onOpenBoardTask(project.id,card.taskId,row.itemId);
                if (appointment && at!==undefined) {
                  const focus = row.estimate ? chartSlot(appointment,date,zone,row.occurrence) : slot!;
                  onOpenSchedule?.(appointment.key,focus.dayEnd ? focus.at-1 : focus.at);
                }
                else if (project && card.taskId) onOpenBoardTask(project.id,card.taskId,row.itemId);
                else if (card.noteId) onOpenNote(card.noteId,card.todoId);
                else if (project) onOpenProject(project.id);
              }
              return <div key={row.key} data-work-key={item?.key} className={'qhg-line qhg-task'+(row.nested?' qht-step':'')} data-kind={source.kind}>
                <div><button type="button" className="qht-row-action" data-open-work={!!item||undefined} onClick={openRow} title={item?row.title:appointment?'打开日程 '+stamp:row.title}>
                  <span className="qht-source" data-kind={source.kind}>{source.label}</span>
                  <span className="qht-row-copy" data-done={row.state==='done'||undefined}><strong>{row.title}</strong>
                    <small><span data-state={row.state}>{row.nested ? boardStates[row.state] : boardCardStatus(row.card)}</span><TaskPriorityPill priority={row.planned.priority}/>{stamp && (row.estimate ? ' · 创建 ' : executionStamp ? ' · 排期 ' : ' · ')+stamp}{executionStamp && ' · '+executionStamp}{appointment?.association?.taskId&&row.nested&&' · '+card.title}{card.subproject&&' · '+card.subproject}</small></span>
                </button>
                {item&&planning&&<button type="button" className="qpt-parent" data-warning={item.parents.some(p=>p.conflict||p.waiting)||undefined}
                  title={item.parents.map(p=>p.title).join(' · ')||'任务排期'} aria-label={(item.parents.length?'查看前置任务 · ':'任务排期 · ')+card.title}
                  onClick={()=>item.active?planning.actions.plan(item):planning.actions.open(item)}><Icon name={item.parents.length?'merge':'calendar'} size={15}/></button>}
                {result && project && card.taskId && <button type="button" className="qd-link" onClick={()=>onOpenBoardTask(project.id,card.taskId!,result.itemId,result.id)}>看成果</button>}
                </div>{daily ? <DayTrack axis={dayAxis} estimate={!!row.estimate}
                  booking={row.estimate&&appointment&&row.occurrence?.until?{start:row.occurrence.at,end:row.occurrence.until,
                    open:()=>onOpenSchedule?.(appointment.key,appointment.at)}:undefined} pointLabel={appointment?.association?'日程':appointment?.timing==='immediate' && !appointment.timeSource?'创建':appointment?.timeSource==='manual'?'提醒':appointment?.timing==='scheduled'?'开始':undefined} at={at} until={slot?.until} closed={slot?.closed} state={row.state}
                  availableAt={appointment&&!appointment.association?availableSince.get(appointment.key):undefined}
                  dateOnly={!appointment && !finished && (row.planned.first !== undefined || row.planned.last !== undefined) ? (row.planned.milestone ? '里程碑' : row.planned.first === undefined ? '截止日' : row.planned.last === undefined ? '开始日' : '日期计划')+' · 未定时' : undefined}
                  originalAt={!row.estimate && appointment ? at !== appointment.at && appointment.at < dayAxis.start && !appointment.end ? appointment.at : undefined : undefined}
                  now={now} onOpen={openRow} title={row.title}/> : weekTrack(row.planned,row.state,'未排期',appointment,openRow,row.title,row)}</div>;
            })}</div>}
            {open && !rows.length && <p className="qhg-empty">暂无任务</p>}
          </section>;
        })}
      </div>
    </div>}
  </div>;
}
