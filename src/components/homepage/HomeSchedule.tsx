import { planningTask } from '../../data/projectPlanning';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { ActivityMonth, ArchivedActivity, useActivityReview } from './ActivityReview';
import { CompletedScheduleAction } from '../../../ui/workbench/CompletedScheduleAction';
import { NewScheduleTodo, ScheduleTodoComposer } from '../../../ui/workbench/ScheduleTodoComposer';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { addNoteTodoProgress, editScheduleTodo, followNoteProgress, setNoteTodoCompleted } from '../../data/knowledgeStore';
import { dateInZone, dayBounds, instant, nextDate, timeInZone } from '../../data/timeline';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import { NoteThumbnail } from '../knowledge/NoteThumbnail';
import { MaterialThumbnail, isBriefImage } from '../../../ui/workbench/BriefAttachmentGallery';

import { scheduleOutcomeGroups } from '../../data/scheduleOutcomeGroups';
import { occurrences, scheduleDate } from '../../data/scheduleOccurrence';
import { overdueScheduleDays, scheduleEntries, type AgendaEntry } from '../../data/agendaSchedule';
import { ScheduleProgressLog, progressDraft } from './ScheduleProgressLog';
import { ScheduleOutcomes, type OutcomeAction } from './ScheduleOutcomes';
import { ScheduleOutcomeDialog, type OutcomeMode } from './ScheduleOutcomeDialog';
import type { NoteTodo } from '../../data/noteTodos';
import { hasOutcomeDraft } from '../../data/scheduleOutcomeDraft';
import type { ClosingProgress } from '../../data/scheduleProgress';
import { createMaterialRecall } from '../../data/materialRecall';
import { RelatedMaterials } from './RelatedMaterials';

import './schedule-followups.css';
import './daily-agenda.css';
import './agenda-entry.css';

const reminderLabels = {note:'原待办时间',deadline:'截止',default:'默认跟进',manual:'提醒'} as const;

function dueTime(entry: AgendaEntry, zone:string) {
  return entry.dayEnd && scheduleDate(entry,zone) !== dateInZone(entry.at,zone) ? '24:00' : timeInZone(entry.at,zone);
}

interface Props {
  showResults: boolean;
  setShowResults: (show: boolean) => void;
  inactive?: boolean;
  footer?: ReactNode;
  focusRequest?: {key: string; at: number; nonce: number};
  onScheduleFocused?: () => void;
  onOpenBoard?: (key: string) => void;
  notes: KnowledgeNote[];
  projects: Snapshot[];
  ready: boolean;
  error: string;
  now: number;
  onWriteNote: () => void;
  onOpenProject: (id: string) => void;
  onOpenResult: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
  onOpenNoteTodo: (noteId: string, todoId: string) => void;
}

export function HomeSchedule({ showResults, setShowResults, inactive, footer, notes, projects, ready, error, now, onWriteNote, onOpenProject, onOpenNoteTodo, onOpenResult, focusRequest, onScheduleFocused, onOpenBoard }: Props) {
  const { api, refreshProjects, toast } = useWorkdeck();
  const [editing, setEditing] = useState<AgendaEntry>();
  const [dialog, setDialog] = useState<{noteId: string; todo: NoteTodo; mode: OutcomeMode}>();
  const [planDialog,setPlanDialog] = useState<Extract<AgendaEntry,{planId:string}>>();
  const savePlanResult = (entry: Extract<AgendaEntry,{planId:string}>) => async (result: string, progress?: ClosingProgress) => {
    await api.completePlanFollowup(entry.planId,true,entry.projectId,result,progress);
    await refreshProjects();
  };
  const record: OutcomeAction = (noteId, todo, mode) => setDialog({noteId, todo, mode});
  const [selected, setSelected] = useState<string>();
  const [collapsedAiDate, setCollapsedAiDate] = useState<string>();
  const [saving, setSaving] = useState<Map<string, boolean>>(() => new Map());
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dateInZone(now, zone);
  const date = selected ?? today;
  const isToday = date === today;
  const [start, end] = dayBounds(date, zone);
  const review = useActivityReview();
  const entries = useMemo(() => {
    const scheduled = scheduleEntries(notes, projects);
    const progress = new Map<string, NonNullable<AgendaEntry['progress']>>();
    for (const day of Object.values(review?.days ?? {})) for (const row of day.rows) {
      if (!row.target) continue;
      const records = progress.get(row.target) ?? [];
      records.push({ id: 'activity:' + day.date + ':' + row.id, text: row.details.join('\n'), at: row.at, source: 'activity' });
      progress.set(row.target, records);
    }
    return scheduled.map(entry => progress.has(entry.key) ? { ...entry,
      progress: [...entry.progress ?? [], ...progress.get(entry.key)!].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
    } : entry);
  }, [notes, projects, review]);
  const findMaterials = useMemo(() => createMaterialRecall(notes, projects.map(p => p.project)), [notes, projects]);
  const resultGroups = useMemo(() => scheduleOutcomeGroups(entries,notes,projects), [entries,notes,projects]);
  const resultCount = resultGroups.length;
  const panel = useRef<HTMLElement>(null);
  const [spot, setSpot] = useState<{key: string; nonce: number}>();
  const [moveFocus,setMoveFocus] = useState<{key:string; dueAt:number}>();
  const lastRequest = useRef<number | undefined>(undefined);
  function visit(entry: AgendaEntry, nonce = performance.now(), occurrenceAt?: number) {
    setShowResults(false);
    const scheduled = scheduleDate(entry, zone);
    const target = occurrenceAt === undefined
      ? (!entry.done && !entry.cancelled && scheduled <= today ? today : scheduled)
      : occurrenceAt === entry.at ? scheduled : dateInZone(occurrenceAt, zone);
    if (entry.taskUpdate) setCollapsedAiDate(undefined);
    setSelected(target === today ? undefined : target);
    setSpot({key: entry.key, nonce});
  }
  useEffect(() => {
    if (!focusRequest || lastRequest.current === focusRequest.nonce) return;
    const entry = entries.find(e => e.key === focusRequest.key);
    if (!entry) return;
    lastRequest.current = focusRequest.nonce;
    visit(entry, focusRequest.nonce, focusRequest.at);
    onScheduleFocused?.();
  }, [focusRequest, entries, today, onScheduleFocused]);
  useEffect(() => {
    if (!moveFocus) return;
    const moved = entries.find(entry => entry.key === moveFocus.key && (entry.end ?? entry.at) === moveFocus.dueAt);
    if (!moved) return;
    visit(moved,performance.now(),moved.at);
    const namedDate = scheduleDate(moved,zone);
    const message = moved.dayEnd && namedDate !== dateInZone(moved.at,zone)
      ? namedDate + ' 24:00' : new Date(moveFocus.dueAt).toLocaleString('zh-CN');
    toast('日程已改到 ' + message);
    setMoveFocus(undefined);
  },[moveFocus,entries,zone,today,toast]);
  useEffect(() => {
    if (!spot) return;
    const target = panel.current?.querySelector<HTMLElement>('[data-agenda-key="' + CSS.escape(spot.key) + '"]');
    if (!target) return;
    target.focus({preventScroll:true}); target.scrollIntoView({block:'nearest'});
    const timer = window.setTimeout(() => setSpot(undefined), 2600);
    return () => clearTimeout(timer);
  }, [spot, date]);
  const children = useMemo(() => {
    const grouped = new Map<string, AgendaEntry[]>();
    for (const item of entries) if (item.parentKey) {
      const related = grouped.get(item.parentKey) ?? [];
      related.push(item); grouped.set(item.parentKey, related);
    }
    return grouped;
  }, [entries]);
  const noteIndex = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes]);
  const todoIndex = useMemo(() => new Map(notes.flatMap(note => (note.todos ?? []).map(todo => [JSON.stringify([note.id,todo.id]),todo] as const))), [notes]);
  const days = useMemo(() => {
    // Use noon in UTC to calculate weekdays independently of the device's offset.
    const monday = nextDate(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));
    return Array.from({length: 7}, (_, index) => {
      const day = nextDate(monday, index);
      return { day, hasItems: occurrences(entries, day, today, zone).length > 0 || !!review?.days[day]?.rows.length ||
        review?.reports[day.slice(0, 7)]?.date === day };
    });
  }, [entries, date, today, zone, review]);
  const rows = useMemo(() => occurrences(entries, date, today, zone), [entries, date, today, zone]);
  const personalRows = rows.filter(({entry}) => !entry.taskUpdate);
  const aiRows = rows.filter(({entry}) => entry.taskUpdate);
  const select = (day: string) => setSelected(day === today ? undefined : day);
  const update = async (entry: AgendaEntry) => {
    if (!entry.done) {
      if ('noteId' in entry) {
        const todo = todoIndex.get(JSON.stringify([entry.noteId,entry.todoId]));
        if (todo) record(entry.noteId,todo,entry.followup && !entry.linkedId ? 'receive' : 'record');
      } else setPlanDialog(entry);
      return;
    }
    setSaving(current => new Map(current).set(entry.key, !entry.done));
    try {
      if ('noteId' in entry) await setNoteTodoCompleted(entry.noteId, entry.todoId, !entry.done);
      else { await api.completePlanFollowup(entry.planId, !entry.done, entry.projectId); await refreshProjects(); }

    }
    catch (error) { toast(error instanceof Error ? error.message : '更改未能保存，请重试', 'error'); }
    finally { setSaving(current => { const next = new Map(current); next.delete(entry.key); return next; }); }
  };
  const dayStart = new Date(start);
  const dateLabel = dayStart.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: zone });
  const weekday = dayStart.toLocaleDateString('zh-CN', { weekday: 'long', timeZone: zone });
  const rowKeys = new Set(rows.map(({entry}) => entry.key));
  const archived = review?.days[date]?.rows.filter(row => !row.target || !rowKeys.has(row.target)) ?? [];
  const reports = review?.reports ?? {};
  const monthReport = reports[date.slice(0, 7)] ?? (isToday ? Object.values(reports).sort((a,b)=>b.date.localeCompare(a.date))[0] : undefined);
  const otherDrafts = entries.filter(e => !rowKeys.has(e.key) && (progressDraft(e.key) || hasOutcomeDraft(e.key)));
  function renderEntry({entry, at, until, dayEnd}: (typeof rows)[number]) {
    const note = 'noteId' in entry;
    const todo = note ? todoIndex.get(JSON.stringify([entry.noteId,entry.todoId])) : undefined;
    const sourceNote = 'noteId' in entry ? noteIndex.get(entry.noteId) : undefined;
    const linked = new Set(sourceNote?.projectQuotes?.filter(q => q.lineIndex === todo?.lineIndex && q.text === todo?.text).map(q => q.projectId));
    const projectId = 'projectId' in entry ? entry.projectId : linked.size === 1 ? [...linked][0] : undefined;
    const project = 'projectId' in entry ? projects.find(p=>p.project.id===entry.projectId) : undefined;
    const plan = 'planId' in entry ? project?.plans.find(p=>p.id===entry.planId) : undefined;
    const task = plan?.taskId ? project?.tasks[plan.taskId] : undefined;
    const item = task && plan?.workItemId ? project?.orchestrations?.[task.id]?.items[plan.workItemId] : undefined;
    const owner = item ?? task;
    const picture = project && task && owner && [...owner.attachments??[],...(owner.inputs??[]).flatMap(input=>input.attachments??[])]
      .map(file=>({storage:project.project.id,file,owner:{kind:'task' as const,taskId:task.id,itemId:item?.id}})).find(isBriefImage);
    const glyph=<Icon name={entry.calendarEvent?.place ? 'pin' : entry.followup ? 'reply' : task ? 'check-square' : note ? 'pencil' : 'calendar'} size={22}/>;
    const canChangeCompletion = !entry.cancelled && (!entry.done || note || !!plan?.completedAt);
    const legacy = !!entry.followup && !entry.linkedId;
    const parent = entry.parentKey ? entries.find(e => e.key === entry.parentKey) : undefined;
    const target = 'noteId' in entry && !legacy ? {noteId:entry.noteId,todoId:entry.todoId} : undefined;
    const materials = !entry.done && !entry.cancelled && !legacy ? findMaterials({
      target,
      text: entry.title, projectId, projectName: projects.find(p => p.project.id === projectId)?.project.name,
      exclude: 'noteId' in entry ? {noteId: entry.noteId, todoId: entry.todoId} : undefined,
    }) : [];
    const overdue = isToday && !entry.done && !entry.cancelled && (entry.end ?? entry.at) <= now;
    const followupDue = entry.timeSource === 'default';
    const lateDays = overdue && !followupDue ? overdueScheduleDays(entry.end ?? entry.at, now, zone) : 0;
    return <li key={entry.key} data-delay={lateDays >= 3 ? "red" : lateDays >= 1 ? "orange" : undefined} data-agenda-key={entry.key} tabIndex={-1} data-located={spot?.key === entry.key || undefined} className={entry.done ? 'is-done' : undefined}>
      <div className="qh-entry-emblem" aria-hidden="true">
        {sourceNote ? <NoteThumbnail note={sourceNote}/> : picture ? <MaterialThumbnail source={picture} fallback={glyph}/> : glyph}
      </div>
      <div className="qh-entry-copy">{entry.cancelled ? <strong>{entry.title}</strong> :
        <button type="button" className="qh-entry-title" aria-label={'编辑日程「'+entry.title+'」'} aria-haspopup="dialog"
          title="编辑日程" onClick={() => setEditing(entry)}><strong>{entry.title}</strong></button>}
        <div className="qh-entry-meta"><div className="qh-entry-time">
          <TaskPriorityPill showUnset={!!(project && 'taskId' in entry && entry.taskId)} priority={project && 'taskId' in entry && entry.taskId ? planningTask(project,entry.taskId,plan?.workItemId).priority : undefined}/><Icon name="clock" size={13}/>
          <time dateTime={new Date(at).toISOString()}>{dayEnd ? '24:00' : timeInZone(at, zone)}</time>
          {entry.timing === 'immediate' && entry.timeSource && <small>{reminderLabels[entry.timeSource]}</small>}
          {until !== undefined && <small>至 {until >= end ? '24:00' : timeInZone(until, zone)}</small>}
          {overdue && <small className={'qh-delay ' + (lateDays >= 3 ? 'qh-delay-red' : lateDays >= 1 ? 'qh-delay-orange' : '')}
            title={'原定 ' + scheduleDate(entry, zone) + ' ' + dueTime(entry,zone)}>{followupDue ? '待跟进' : lateDays ? '逾期 ' + lateDays + ' 天' : '已到时间'}</small>}
        </div>
        <div className="qh-entry-origin"><button type="button" title={'打开' + (note ? '笔记' : 'taskId' in entry && entry.taskId ? '任务' : '项目') + '「' + entry.source + '」'}
          onClick={() => 'noteId' in entry ? onOpenNoteTodo(entry.noteId, entry.todoId) : entry.taskId ? onOpenResult(entry.projectId,entry.taskId,undefined,entry.taskUpdate?.artifactId) : onOpenProject(entry.projectId)}>
          <span><Icon name={note ? 'pencil' : 'folder'} size={12}/>{entry.source}<Icon name="arrow-right" size={12}/></span>
        </button>
        <div className="qh-schedule-links">
          {parent && <button type="button" onClick={() => visit(parent)} title={parent.title}>
            <Icon name="reply" size={12}/>原事项 · {parent.title}</button>}
          {onOpenBoard && <button type="button" aria-label={'在看板查看「'+entry.title+'」'} title="在看板查看"
            onClick={() => onOpenBoard(entry.key)}><Icon name="chart" size={12}/></button>}
        </div></div></div>
        {entry.taskUpdate && (entry.taskUpdate.status!=='待推进' || entry.taskUpdate.text) && <small className="qh-entry-status">{entry.taskUpdate.status}{entry.taskUpdate.text && ' · '+entry.taskUpdate.text}</small>}
        <RelatedMaterials materials={materials} onOpenNote={onOpenNoteTodo} target={target}/>
        {!entry.cancelled && <ScheduleProgressLog key={entry.key + (entry.done ? ':done' : ':open')} dueAt={entry.at} deadline={entry.end ?? entry.at} done={entry.done}
          markComplete={entry.taskUpdate && !entry.done ? <button type="button" onClick={()=>void update(entry)}><Icon name="check-circle" size={13}/>记录完成</button> : undefined}
          completedAction={document.documentElement.dataset.workbench === 'desktop' && entry.done ? <CompletedScheduleAction entry={entry} todo={todo} plan={plan}
            record={record} openPlan={setPlanDialog} openResult={onOpenResult}/> : undefined}
          renderResult={(close,finish) => note && todo && 'noteId' in entry
            ? <ScheduleOutcomeDialog noteId={entry.noteId} todo={todo} mode={legacy ? 'receive' : 'record'} now={now} zone={zone}
                projects={projects} inline onClose={close} onSaved={finish}/>
            : 'planId' in entry ? <ScheduleOutcomeDialog title={entry.title} entryKey={entry.key} currentResult={plan?.outcomeText ?? ""} completed={entry.done}
                now={now} zone={zone} projects={projects} inline onClose={close} onSaved={finish} submitPlan={savePlanResult(entry)}/> : null}
          entryKey={entry.key} date={date} records={entry.progress} children={children.get(entry.key) ?? []} open={visit}
          submit={async (id, text, move) => {
            if ('noteId' in entry) await addNoteTodoProgress(entry.noteId, entry.todoId, id, text, legacy, move);
            else { await api.addPlanProgress(entry.planId, id, text, entry.projectId, move); await refreshProjects(); }
            if (move) setMoveFocus({key:entry.key,dueAt:Date.parse(move.dueAt)});
          }} follow={async request => {
            if ('noteId' in entry) await followNoteProgress(entry.noteId, entry.todoId, request, legacy);
            else { await api.followPlanProgress(entry.planId, request, entry.projectId); await refreshProjects(); }
            const display = (ms: number) => new Date(ms).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
            const due = Date.parse(request.dueAt);
            toast('跟进 ' + display(due) + ' · 原事项 ' + display(due + 3600000));
          }}/>}
        {note && todo && !(document.documentElement.dataset.workbench === 'desktop' && entry.done) && (entry.done || legacy) && <div className="qh-outcome-actions">
          {legacy ? <button type="button" onClick={()=>record(entry.noteId,todo,'receive')}>记下收到的材料</button> :
            <button type="button" onClick={()=>record(entry.noteId,todo,'record')}>{todo.outcome ? '编辑结果' : '补上材料'}</button>}
        </div>}
      </div>
      {canChangeCompletion ? <input type="checkbox" checked={saving.get(entry.key) ?? entry.done} disabled={saving.has(entry.key)} onChange={() => void update(entry)}
        aria-label={(entry.done ? '重新打开' : '完成') + '「' + entry.title + '」'}/>
        : <Icon name={entry.done ? 'check-circle' : 'calendar'} size={17}/>}
    </li>;
  }

  return <section ref={panel} className={document.documentElement.dataset.workbench === 'desktop' ? 'qh-schedule qh-panel qr-agenda' : 'qh-schedule qh-panel'} aria-label="日程" data-empty={ready && !error && !showResults && !rows.length && !archived.length && !monthReport && !review?.retryReason && !otherDrafts.length || undefined} inert={inactive}>
    <header className="qh-schedule-heading">
      <div className="qh-agenda-title">
        <h1>{showResults ? '成果库' : isToday ? '今天的日程' : date === nextDate(today) ? '明天的日程' : '当天的日程'}</h1>

      </div>
      <div className="qh-schedule-views" data-segment-motion={document.documentElement.dataset.workbench === 'desktop' ? 'off' : undefined} role="group" aria-label="日程视图">
        <button type="button" aria-pressed={!showResults} onClick={()=>setShowResults(false)}>日程</button>
        <button type="button" aria-pressed={showResults} onClick={()=>setShowResults(true)}>成果库{resultCount > 0 && <small>{resultCount}</small>}</button>
      </div>
      {document.documentElement.dataset.workbench === 'desktop' ? <NewScheduleTodo date={date} zone={zone} onSaved={day=>{setShowResults(false);select(day);}}/> : !showResults && <button type="button" className="qh-write" onClick={onWriteNote}><Icon name="pencil" size={15}/>写笔记</button>}
    </header>
    <div className="qh-panel-scroll" id="home-schedule-content">
    {error && <p className="qh-schedule-error" role="alert">读取笔记待办失败。{error}</p>}
    {showResults ? <ScheduleOutcomes groups={resultGroups} notes={notes} projects={projects} zone={zone}
      onRecord={record} onOpenNote={onOpenNoteTodo} onOpenProject={onOpenProject} onOpenResult={onOpenResult}/> : <>
    <div className="qh-agenda-datebar">
      <div className="qh-agenda-week-heading">
        <div className="qh-agenda-date-label">
          <time dateTime={date}>{dateLabel} {weekday}</time>
          {!isToday && <button type="button" className="qh-agenda-today" onClick={() => setSelected(undefined)}>回到今天</button>}
        </div>
        <button type="button" className="qh-week-step" aria-label="上一周" onClick={() => select(nextDate(date, -7))}><Icon name="chevron-left" size={17}/></button>
        <button type="button" className="qh-week-step" aria-label="下一周" onClick={() => select(nextDate(date, 7))}><Icon name="chevron-right" size={17}/></button>
      </div>
      <div className="qh-week" role="group" aria-label="选择日程日期">
        {days.map(({day, hasItems}, i) => <button type="button" className="qh-week-day" key={day} aria-pressed={date === day} aria-current={day === today ? 'date' : undefined}
          aria-label={day + (day === today ? ' 今天' : '') + (hasItems ? '，有日程' : '')} onClick={() => select(day)}>
          <span>{day === today ? '今天' : '周' + '一二三四五六日'[i]}</span><strong>{Number(day.slice(-2))}</strong>
          <i className={hasItems ? 'has-entries' : undefined} aria-hidden="true"/>
        </button>)}
      </div>
      {rows.length > 0 && <div className="qh-schedule-summary"><span>{rows.filter(({ entry }) => !entry.done && !entry.cancelled).length} 项待办 · {rows.filter(({ entry }) => entry.done).length} 项已完成</span></div>}
    </div>
    {review?.retryReason && <p role="status">{review.retryReason}</p>}
    {monthReport && <ActivityMonth key={monthReport.month} report={monthReport}/>}
    <ArchivedActivity rows={archived}/>
    {otherDrafts.length > 0 && <div className="qh-other-drafts">
      {otherDrafts.map(e => <button type="button" key={e.key} onClick={() => visit(e)}><Icon name="pencil" size={12}/>续写草稿 · {e.title}</button>)}
    </div>}
    {rows.length ? <div className="qh-agenda-groups">
      {personalRows.length > 0 && <section className="qh-personal-schedule" aria-label="个人日程">
        {aiRows.length > 0 && <h2 className="qh-agenda-group-title">我的日程 <span>{personalRows.length}</span></h2>}
        <ul className="qh-schedule-list" aria-label="日程事项">{personalRows.map(renderEntry)}</ul>
      </section>}
      {aiRows.length > 0 && <section className="qh-ai-schedule" aria-label="AI 任务日程">
        <h2><button type="button" aria-expanded={collapsedAiDate !== date} onClick={() => setCollapsedAiDate(collapsedAiDate === date ? undefined : date)}>
          AI 任务 <span>{aiRows.length}</span><Icon name={collapsedAiDate === date ? 'chevron-right' : 'chevron-down'} size={14}/>
        </button></h2>
        {collapsedAiDate !== date && <ul className="qh-schedule-list" aria-label="AI 日程事项">{aiRows.map(renderEntry)}</ul>}
      </section>}
    </div> : !ready && <p role="status">正在读取日程…</p>}</>}
    {editing && <ScheduleTodoComposer date={scheduleDate(editing,zone)}
      initial={{title:editing.title, time:dueTime(editing,zone).replace('24:00','')}}
      allowAllDay={editing.end === undefined} close={() => setEditing(undefined)}
      onSave={async (title, day, time) => {
        const timeChanged = day !== scheduleDate(editing,zone) || (time || '24:00') !== dueTime(editing,zone);
        const at = timeChanged ? Date.parse(instant(time || '24:00', day, zone)) : editing.at;
        const edit = {title, at, dayEnd:!time, timeChanged, expectedAt:editing.at, expectedTitle:editing.title};
        if ('noteId' in editing) await editScheduleTodo(editing.noteId, editing.todoId, edit, !!editing.followup && !editing.linkedId);
        else { await api.editAgendaPlan(editing.planId, edit, editing.projectId); await refreshProjects(); }
        setEditing(undefined);
        if (timeChanged) select(day);
        toast('日程已保存');
      }}/>}
    {planDialog && <ScheduleOutcomeDialog title={planDialog.title} entryKey={planDialog.key} currentResult={projects.find(p=>p.project.id===planDialog.projectId)?.plans.find(p=>p.id===planDialog.planId)?.outcomeText ?? ""} completed={document.documentElement.dataset.workbench === 'desktop' && planDialog.done}
      projects={projects} now={now} zone={zone} submitPlan={savePlanResult(planDialog)} onClose={()=>setPlanDialog(undefined)}/>}
    {dialog && <ScheduleOutcomeDialog {...dialog} projects={projects} now={now} zone={zone} onClose={()=>setDialog(undefined)}/>}
    </div>
    {footer}
  </section>;
}
