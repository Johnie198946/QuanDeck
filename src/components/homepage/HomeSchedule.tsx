import {ReviewDatePicker} from '../../../ui/workbench/ReviewDatePicker';
import {scheduleNoteDate} from '../../data/projections/noteWork';
import {TaskDispositionButton} from '../projects/TaskDispositionButton';
import type { OpenNoteSource } from '../projects/NoteDispatchTrail';
import {OutlineInbox} from '../projects/OutlineReview';
import {ProjectDay} from '../../../ui/workbench/ProjectProgress';
import {agendaEntryResults} from '../../data/agendaEntryResults';
import {AgendaQuote, AgendaReplies} from './AgendaReading';
import {AgendaAnswerPreview} from './AgendaResultPreview';
import {TaskCardConfirmation} from '../ui/TaskCardConfirmation';
import { TaskPriorityStatus } from '../ui/TaskPriorityStatus';
import { ActivityMonth } from './ActivityReview';
import { HomePanelToolbar } from './HomePanelToolbar';
import {AgendaProgressDialog} from './AgendaProgressDialog';
import { HomeRecordDialog } from './HomeRecordDialog';
import type { ActivityReview } from '../../data/activityReview';
import { CompletedScheduleAction } from '../../../ui/workbench/CompletedScheduleAction';
import {WeekSchedule} from '../../../ui/workbench/WeekSchedule';
import { NewScheduleTodo, EditScheduleTodo } from '../../../ui/workbench/ScheduleTodoComposer';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { addNoteTodoProgress, setNoteTodoCompleted } from '../../data/knowledgeStore';
import { dateInZone, dayBounds, nextDate, timeInZone } from '../../data/timeline';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import { NoteThumbnail } from '../knowledge/NoteThumbnail';
import { MaterialThumbnail, isBriefImage } from '../../../ui/workbench/BriefAttachmentGallery';

import { agendaQuestionKey, liveAgendaQuestions, observeAgendaQuestions, projectAgendaQuestions, questionOnDay } from '../../data/agendaQuestions';
import { scheduleOutcomeGroups } from '../../data/scheduleOutcomeGroups';
import { occurrences, scheduleDate } from '../../data/scheduleOccurrence';
import { overdueScheduleDays, scheduleEntries, type AgendaEntry } from '../../data/agendaSchedule';
import { ScheduleProgressLog, progressDraft } from './ScheduleProgressLog';
import { ScheduleOutcomes, type OutcomeAction } from './ScheduleOutcomes';
import { ScheduleOutcomeDialog } from './ScheduleOutcomeDialog';
import type { NoteTodo } from '../../data/noteTodos';
import { hasOutcomeDraft } from '../../data/scheduleOutcomeDraft';
import type { ClosingProgress } from '../../data/scheduleProgress';
import { createMaterialRecall } from '../../data/materialRecall';
import { RelatedMaterials } from './RelatedMaterials';

import './schedule-followups.css';
import './daily-agenda.css';
import './agenda-entry.css';
import './agenda-records.css';

import './agenda-reading.css';

const reminderLabels = {note:'原待办时间',deadline:'截止',manual:'提醒'} as const;

const statusTones: Record<string,string> = {
  '已完成':'success', '日程已完成':'success', '已记录完成':'success', '已验收':'success',
  '已回答':'answer', '等待回答':'waiting', '进行中':'active', '补齐中':'active',
  '受阻':'warning', '等待条件':'warning', '执行失败':'danger', '待返工':'warning', '待修改':'warning',
  '回复待确认':'review', '待验收':'review', '需复核':'review',
};

function AgendaStatus({label, id}: {label:string; id?:string}) {
  return <small id={id} className="qh-entry-status qh-record-status" data-tone={statusTones[label] ?? 'neutral'}>{label}</small>;
}

function entryStatus(entry: AgendaEntry) {
  return entry.splitStatus ?? entry.taskUpdate?.status ?? (entry.cancelled ? '已取消' : entry.done ? '已完成' : '待办');
}

function RecordButton({title, label, at, time, status, onClick, path}: {
  path?:string;
  title: string; label: string; at: number; time: string; status: string; onClick: () => void;
}) {
  const id = useId();
  return <button type="button" className="qh-record-row" title={title} aria-label={label + ' ' + title}
    aria-describedby={id + '-time ' + id + '-status'} aria-haspopup="dialog" onClick={onClick}>
    <span className="qh-record-mark" aria-hidden><Icon name="check" size={14}/></span>
    <time id={id + '-time'} dateTime={new Date(at).toISOString()} className="qh-record-meta">{time}</time>
    <span className="qh-record-title"><span>{title}</span>{path && <small className="q-work-progress-path">{path}</small>}</span>
    <AgendaStatus label={status} id={id + '-status'}/>
    <Icon name="chevron-right" size={14} className="qh-record-chevron"/>
  </button>;
}

function dueTime(entry: AgendaEntry, zone:string) {
  return entry.dayEnd && scheduleDate(entry,zone) !== dateInZone(entry.at,zone) ? '24:00' : timeInZone(entry.at,zone);
}

interface Props {
  compact?:boolean;
  expand?:()=>void;
  review?: ActivityReview;
  showResults: boolean;
  setShowResults: (show: boolean) => void;
  inactive?: boolean;
  expandControl?: ReactNode;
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
  onOpenNoteTodo: OpenNoteSource;
}

export function HomeSchedule({ compact,expand,review, showResults, setShowResults, inactive, expandControl, notes, projects, ready, error, now, onWriteNote, onOpenProject, onOpenNoteTodo, onOpenResult, focusRequest, onScheduleFocused, onOpenBoard }: Props) {
  const { api, refreshProjects, toast } = useWorkdeck();
  const [filter,selectFilter]=useState<'all'|'open'|'done'>('all');
  const [detailKey, setDetailKey] = useState<string>();
  const [editing, setEditing] = useState<AgendaEntry>();
  const [dialog, setDialog] = useState<{noteId: string; todo: NoteTodo}>();
  const [planDialog,setPlanDialog] = useState<Extract<AgendaEntry,{planId:string}>>();
  const savePlanResult = (entry: Extract<AgendaEntry,{planId:string}>) => async (result: string, progress?: ClosingProgress) => {
    await api.completePlanFollowup(entry.planId,true,entry.projectId,result,progress);
    await refreshProjects();
  };
  const record: OutcomeAction = (noteId, todo) => setDialog({noteId, todo});
  const [selected, setSelected] = useState<string>();
  const [calendarAnchor,openCalendar]=useState<HTMLButtonElement>();
  const [saving, setSaving] = useState<Map<string, boolean>>(() => new Map());
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dateInZone(now, zone);
  const date = selected ?? today;
  const isToday = date === today;
  const dailyNote=notes.find(note=>!note.archivedAt&&scheduleNoteDate(note.id)===date);
  const [start, end] = dayBounds(date, zone);
  const entries = useMemo(() => {
    const scheduled = scheduleEntries(notes, projects);
    const progress = new Map<string, NonNullable<AgendaEntry['progress']>>();
    for (const day of Object.values(review?.days ?? {})) for (const row of day.rows) {
      if (!row.target) continue;
      const records = progress.get(row.target) ?? [];
      records.push({ id: 'activity:' + day.date + ':' + row.id, text: row.details.join('\n'), at: row.at, source: 'activity' });
      progress.set(row.target, records);
    }
    return scheduled.map(entry => {
      const activity = progress.get(entry.key);
      const mirrored = entry.mirroredPlanKey ? progress.get(entry.mirroredPlanKey) : undefined;
      if (!activity && !mirrored) return entry;
      return { ...entry, progress: [...entry.progress ?? [], ...activity ?? [], ...mirrored ?? []]
        .sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)) };
    });
  }, [notes, projects, review]);
  const readingDetail = detailKey !== undefined;
  const findMaterials = useMemo(() => readingDetail ? createMaterialRecall(notes, projects.map(p => p.project)) : undefined, [readingDetail, notes, projects]);
  const resultGroups = useMemo(() => scheduleOutcomeGroups(entries,notes,projects), [entries,notes,projects]);
  const resultCount = resultGroups.length;
  const panel = useRef<HTMLElement>(null);
  const [spot, setSpot] = useState<{key: string; nonce: number}>();
  const [moveFocus,setMoveFocus] = useState<{key:string; dueAt:number}>();
  const lastRequest = useRef<number | undefined>(undefined);
  function visit(entry: AgendaEntry, nonce = performance.now(), occurrenceAt?: number) {
    setShowResults(false);
    const scheduled = scheduleDate(entry, zone);
    const carryToToday = !entry.done && !entry.cancelled && !entry.followup && scheduled <= today &&
      !(entry.timing === 'immediate' && !entry.timeSource);
    const target = occurrenceAt === undefined
      ? (carryToToday ? today : scheduled)
      : occurrenceAt === entry.at ? scheduled : dateInZone(occurrenceAt, zone);
    setSelected(target === today ? undefined : target);
    setSpot({key: entry.key, nonce});
  }
  useEffect(() => {
    if (!focusRequest || lastRequest.current === focusRequest.nonce) return;
    const entry = entries.find(e => e.key === focusRequest.key || e.mirroredPlanKey === focusRequest.key);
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
    setDetailKey(moved.key);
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
    (target.querySelector<HTMLButtonElement>('.qh-record-row') ?? target).focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
    const timer = window.setTimeout(() => setSpot(undefined), 2600);
    return () => clearTimeout(timer);
  }, [spot, date]);
  const noteIndex = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes]);
  const todoIndex = useMemo(() => new Map(notes.flatMap(note => (note.todos ?? []).map(todo => [JSON.stringify([note.id,todo.id]),todo] as const))), [notes]);
  const liveQuestions = useSyncExternalStore(observeAgendaQuestions, liveAgendaQuestions);
  const questions = useMemo(() => projectAgendaQuestions(notes,projects,liveQuestions), [notes,projects,liveQuestions]);
  const days = useMemo(() => {
    // Use noon in UTC to calculate weekdays independently of the device's offset.
    const monday = nextDate(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));
    return Array.from({length: 7}, (_, index) => {
      const day = nextDate(monday, index);
      return { day, hasItems: questions.some(row => questionOnDay(row,day,zone) !== undefined) || occurrences(entries, day, today, zone).length > 0 ||
        review?.reports[day.slice(0, 7)]?.date === day };
    });
  }, [entries, date, today, zone, review, questions]);
  const rows = useMemo(() => occurrences(entries, date, today, zone), [entries, date, today, zone]);
  const dayQuestions = questions.flatMap(question => {
    const at = questionOnDay(question,date,zone);
    return at === undefined ? [] : [{kind:'question' as const, at, question, done:question.answeredAt !== undefined}];
  });
  const agendaRows = [
    ...rows.map(row => ({kind:'entry' as const, at:row.at, row, done:row.entry.done})),
    ...dayQuestions,
  ].sort((a,b) => Number(a.done) - Number(b.done) || a.at - b.at);
  const activeRow = detailKey ? rows.find(({entry}) => entry.key === detailKey) : undefined;
  const activeEntry = activeRow?.entry;
  const reading = useMemo(() => activeEntry ? agendaEntryResults(activeEntry, notes, projects) : undefined, [activeEntry, notes, projects]);
  const activeQuestion = detailKey ? dayQuestions.find(({question}) => agendaQuestionKey(question) === detailKey) : undefined;
  const questionNote = activeQuestion ? noteIndex.get(activeQuestion.question.noteId) : undefined;
  const answer = activeQuestion ? questionNote?.expansions?.find(item => item.id === activeQuestion.question.answerId) : undefined;
  useEffect(() => {
    if (detailKey && ((!activeRow && !activeQuestion) || inactive || showResults)) setDetailKey(undefined);
  }, [detailKey, activeRow, activeQuestion, inactive, showResults]);

  const total = rows.length + dayQuestions.length;
  const finished = rows.filter(({entry})=>entry.done).length + dayQuestions.filter(row=>row.done).length;
  const pending = rows.filter(({entry})=>!entry.done && !entry.cancelled).length + dayQuestions.filter(row=>!row.done).length;
  const listed=!compact||filter==='all'?agendaRows:agendaRows.filter(v=>filter==='done'?v.done:!v.done&&(v.kind==='question'||!v.row.entry.cancelled));
  const select = (day: string) => {selectFilter('all');setSelected(day === today ? undefined : day)};
  const update = async (entry: AgendaEntry) => {
    if (!entry.done) {
      if ('noteId' in entry) {
        const todo = todoIndex.get(JSON.stringify([entry.noteId,entry.todoId]));
        if (todo) record(entry.noteId,todo);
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
  const reports = review?.reports ?? {};
  const monthReport = reports[date.slice(0, 7)] ?? (isToday ? Object.values(reports).sort((a,b)=>b.date.localeCompare(a.date))[0] : undefined);
  const otherDrafts = entries.filter(e => !rowKeys.has(e.key) && (progressDraft(e.key) || hasOutcomeDraft(e.key)));
  function resumeDraft(entry: AgendaEntry) {
    visit(entry);
    setDetailKey(entry.key);
    if (!hasOutcomeDraft(entry.key)) return;
    if ('noteId' in entry) {
      const todo = todoIndex.get(JSON.stringify([entry.noteId, entry.todoId]));
      if (todo) record(entry.noteId, todo);
    } else setPlanDialog(entry);
  }
  function openSource(action: () => void) {
    setDetailKey(undefined);
    action();
  }
  function renderEntry({entry, at, dayEnd}: (typeof rows)[number]) {
    const lateDays = isToday && !entry.cancelled && !entry.done && !(entry.timing === 'immediate' && !entry.timeSource)
      ? overdueScheduleDays(entry.end ?? entry.at, now, zone) : 0;
    const status = entryStatus(entry);
    const label = status === '待办' && lateDays ? '逾期 ' + lateDays + ' 天' : status;
    return <li key={entry.key} data-done={entry.done||undefined} data-agenda-key={entry.key} data-located={spot?.key === entry.key || undefined}
      data-delay={lateDays >= 3 ? 'red' : lateDays >= 1 ? 'orange' : undefined}>
      <RecordButton title={entry.title} label="查看日程" at={at} path={entry.subproject?entry.source:undefined}
        time={entry.subproject && entry.timing==='immediate' && !entry.timeSource && !entry.done?'待安排':dayEnd ? '24:00' : timeInZone(at, zone)}
        status={label} onClick={() => setDetailKey(entry.key)}/>
    </li>;
  }
  function renderAgendaRow(row: (typeof agendaRows)[number]) {
    if (row.kind === 'entry') return renderEntry(row.row);
    const q = row.question;
    const key = agendaQuestionKey(q);
    return <li key={key} data-done={row.done||undefined} data-agenda-question={q.answerId}>
      <RecordButton title={q.question} label="查看提问" at={row.at} time={timeInZone(row.at,zone)}
        status={row.done ? '已回答' : '等待回答'} onClick={() => setDetailKey(key)}/>
    </li>;
  }
  function renderDetails({entry, at, until, dayEnd, created}: (typeof rows)[number]) {
    const note = 'noteId' in entry;
    const todo = note ? todoIndex.get(JSON.stringify([entry.noteId,entry.todoId])) : undefined;
    const sourceNote = 'noteId' in entry ? noteIndex.get(entry.noteId) : undefined;
    const linked = new Set(sourceNote?.projectQuotes?.filter(q => q.lineIndex === todo?.lineIndex && q.text === todo?.text).map(q => q.projectId));
    const projectId = 'projectId' in entry ? entry.projectId : entry.linkedTask?.project ?? (linked.size === 1 ? [...linked][0] : undefined);
    const project = 'projectId' in entry || entry.linkedTask ? projects.find(p=>p.project.id===projectId) : undefined;
    const planId='planId' in entry?entry.planId:entry.linkedTask?.plan;
    const plan=planId?project?.plans.find(p=>p.id===planId):undefined;
    const taskId=plan?.taskId??entry.linkedTask?.task;
    const task = taskId ? project?.tasks[taskId] : undefined;
    const item = task && plan?.workItemId ? project?.orchestrations?.[task.id]?.items[plan.workItemId] : undefined;
    const owner = item ?? task;
    const picture = project && task && owner && [...owner.attachments??[],...(owner.inputs??[]).flatMap(input=>input.attachments??[])]
      .map(file=>({storage:project.project.id,file,owner:{kind:'task' as const,taskId:task.id,itemId:item?.id}})).find(isBriefImage);
    const canChangeCompletion = !entry.cancelled && !entry.linkedTask && !entry.splitStatus && (!entry.done || note || !!plan?.completedAt);
    const status = entryStatus(entry);
    const completionControl = canChangeCompletion && (!entry.taskUpdate || entry.done) && <label className="qh-entry-completion">
      <input type="checkbox" checked={saving.get(entry.key) ?? entry.done} disabled={saving.has(entry.key)}
        onChange={() => void update(entry)} aria-label={(entry.done ? '重新打开' : '完成') + '「' + entry.title + '」'}/>
      {entry.done ? '重新打开' : '标为完成'}
    </label>;
    const parent = entry.parentKey ? entries.find(e => e.key === entry.parentKey) : undefined;
    const target = 'noteId' in entry ? {noteId:entry.noteId,todoId:entry.todoId} : undefined;
    const materials = !entry.done && !entry.cancelled && findMaterials ? findMaterials({
      target,
      text: entry.title, projectId, projectName: projects.find(p => p.project.id === projectId)?.project.name,
      exclude: 'noteId' in entry ? {noteId: entry.noteId, todoId: entry.todoId} : undefined,
    }) : [];
    const createdOnly = entry.timing === 'immediate' && !entry.timeSource;
    const completionDay = entry.done && at !== entry.at && at === Date.parse(entry.completedAt ?? '');
    const overdue = !createdOnly && isToday && !entry.done && !entry.cancelled && (entry.end ?? entry.at) <= now;
    const lateDays = overdue ? overdueScheduleDays(entry.end ?? entry.at, now, zone) : 0;
    const reviewArtifactId=task?entry.taskUpdate?.artifactId:undefined;
    return <AgendaProgressDialog entry={entry} rows={rows} project={project} select={setDetailKey} date={date} experience={entry.cancelled || entry.done?undefined:{projectId,sourceId:'noteId' in entry?entry.noteId:undefined,
      text:entry.progress?.at(-1)?.text ?? entry.taskUpdate?.text ?? ''}} onClose={() => setDetailKey(undefined)}>
      <div className="qh-agenda-detail">
        <div className="qh-reading-main">
          <div className="qh-agenda-facts">
            {(sourceNote || picture) && <div className="qh-entry-emblem" aria-hidden="true">
              {sourceNote ? <NoteThumbnail note={sourceNote}/> : picture && <MaterialThumbnail source={picture} fallback={<Icon name="picture" size={16}/>}/>}
            </div>}
            <AgendaStatus label={status}/>
            <div className="qh-entry-time">
              {project && task && <TaskPriorityStatus snapshot={project} taskId={task.id} itemId={plan?.workItemId}/>}
              <Icon name="clock" size={13}/>
              <time dateTime={new Date(at).toISOString()}>{dayEnd ? '24:00' : timeInZone(at, zone)}</time>
              {completionDay ? <small>完成</small> : createdOnly && <small>创建</small>}
              {!completionDay && entry.timing === 'immediate' && entry.timeSource && <small>{created
                ? '创建 · '+reminderLabels[entry.timeSource]+' '+scheduleDate(entry,zone)+' '+dueTime(entry,zone)
                : reminderLabels[entry.timeSource]}</small>}
              {until !== undefined && <small>至 {until >= end ? '24:00' : timeInZone(until, zone)}</small>}
              {overdue && <small className={'qh-delay ' + (lateDays >= 3 ? 'qh-delay-red' : lateDays >= 1 ? 'qh-delay-orange' : '')}
                title={'原定 ' + scheduleDate(entry, zone) + ' ' + dueTime(entry,zone)}>{lateDays ? '逾期 ' + lateDays + ' 天' : '已到时间'}</small>}
            </div>
            {!entry.cancelled && !entry.done && project && task && <TaskCardConfirmation snapshot={project} taskId={task.id} itemId={plan?.workItemId}/>}
            <div className="qh-reading-commands">
              {onOpenBoard && <button type="button" className="qh-reading-board" aria-label={'在看板查看「'+entry.title+'」'} title="在看板查看"
                onClick={() => openSource(() => onOpenBoard(entry.key))}><Icon name="chart" size={14}/></button>}
              {!entry.cancelled && !reviewArtifactId && <button type="button" className="qh-detail-action" aria-label={'编辑日程「'+entry.title+'」'}
                aria-haspopup="dialog" onClick={() => setEditing(entry)}><Icon name="pencil" size={13}/>编辑日程</button>}
            </div>
          </div>
        </div>
        <div className="qh-reading-tools">
          {!entry.done && !entry.cancelled && reviewArtifactId && project && task &&
            <button type="button" className="qr-result-action qh-pending-review" aria-haspopup="dialog"
              onClick={()=>openSource(() => onOpenResult(project.project.id,task.id,plan?.workItemId,reviewArtifactId))}>
              <Icon name="check-square" size={13}/>去验收</button>}
          {!entry.cancelled && <ScheduleProgressLog sourceNote={sourceNote} key={entry.key + (entry.done ? ':done' : ':open')} dueAt={entry.at} deadline={entry.end ?? entry.at} done={entry.done}
            markComplete={entry.linkedTask&&task&&project&&!reviewArtifactId
              ? <TaskDispositionButton key={task.id} snapshot={project} taskId={task.id} action={entry.done?'reopen':'complete'}/>
              : undefined}
            completedAction={!(reading?.replies.length && entry.taskUpdate) && document.documentElement.dataset.workbench === 'desktop' && entry.done ? <CompletedScheduleAction entry={entry} todo={todo} plan={plan}
              record={record} openPlan={setPlanDialog} openResult={(...args) => openSource(() => onOpenResult(...args))}/> : undefined}
            renderResult={(close,finish) => note && todo && 'noteId' in entry
              ? <ScheduleOutcomeDialog noteId={entry.noteId} todo={todo}
                  projects={projects} inline onClose={close} onSaved={finish}/>
              : 'planId' in entry ? <ScheduleOutcomeDialog title={entry.title} entryKey={entry.key} currentResult={plan?.outcomeText ?? ""} completed={entry.done}
                  projects={projects} inline onClose={close} onSaved={finish} submitPlan={savePlanResult(entry)}/> : null}
            experienceSource={{title:entry.title,projectId,...('noteId' in entry?{noteId:entry.noteId}:{projectId:entry.projectId,taskId:entry.taskId})}}
            entryKey={entry.key} date={date} records={entry.progress}
            submit={async (id, text, move) => {
              if (entry.linkedTask?.plan) {await api.addPlanProgress(entry.linkedTask.plan,id,text,entry.linkedTask.project,move);await refreshProjects();}
              else if ('noteId' in entry) await addNoteTodoProgress(entry.noteId, entry.todoId, id, text, move);
              else { await api.addPlanProgress(entry.planId, id, text, entry.projectId, move); await refreshProjects(); }
              if (move) setMoveFocus({key:entry.key,dueAt:Date.parse(move.dueAt)});
            }}/>}
          {note && todo && entry.done && document.documentElement.dataset.workbench !== 'desktop' && <div className="qh-outcome-actions">
            <button type="button" onClick={()=>record(entry.noteId,todo)}>{todo.outcome ? '编辑结果' : '补上材料'}</button>
          </div>}
          {completionControl}
          {entry.splitStatus&&<span className="qh-reading-project">已拆分为多项任务 · {entry.splitStatus}，可在看板逐项处理</span>}
        </div>
        <div className="qh-reading-main qh-reading-content">
          {reading && <AgendaReplies replies={reading.replies}/>}
          {!reading?.replies.length && entry.taskUpdate?.text && <p className="qh-entry-detail">{entry.taskUpdate.text}</p>}
          {reading?.sources.map(source => <AgendaQuote key={source.key} title={source.note.title} quote={source.quote} selection={source.selection}
            onOpen={() => openSource(() => onOpenNoteTodo(source.note.id,source.todoId,source.lineIndex,source.quote,source.selection))}/>)}
          {!reading?.sources.length && <div className="qh-reading-project"><Icon name="folder" size={13}/>{entry.source}</div>}
          <RelatedMaterials materials={materials} onOpenNote={(id, todoId) => openSource(() => onOpenNoteTodo(id, todoId))} target={target}/>
          {parent && <div className="qh-reading-nav qh-schedule-links">
            <button type="button" onClick={() => openSource(() => visit(parent))} title={parent.title}>
              <Icon name="reply" size={12}/>原事项 · {parent.title}</button>
          </div>}
        </div>
      </div>
    </AgendaProgressDialog>;
  }

  return <section ref={panel} className={document.documentElement.dataset.workbench === 'desktop' ? 'qh-schedule qh-panel qr-agenda' : 'qh-schedule qh-panel'} aria-label="日程" data-empty={ready && !error && !showResults && !total && !monthReport && !otherDrafts.length || undefined} inert={inactive}>
    <HomePanelToolbar heading={<h1>
      <Icon name={showResults ? 'box' : 'calendar'} size={19}/>
      <span>{compact?'我的日程':showResults ? '成果库' : isToday ? '今天的日程' : date === nextDate(today) ? '明天的日程' : '当天的日程'}</span>
    </h1>} label="日程视图"
      views={[{value:'agenda',label:'日程'}, {value:'results',label:'成果库',count:resultCount}]}
      value={showResults ? 'results' : 'agenda'} select={view => setShowResults(view === 'results')}
      add={document.documentElement.dataset.workbench === 'desktop'
        ? <><WeekSchedule date={date} zone={zone} entries={entries} now={now} select={day=>{setShowResults(false);select(day)}} detail={entry=>{visit(entry,performance.now(),entry.at);setDetailKey(entry.key)}}/><NewScheduleTodo date={selected} zone={zone} onSaved={day=>{setShowResults(false);select(day);}}/></>
        : !showResults && <button type="button" className="qh-write" onClick={onWriteNote}><Icon name="pencil" size={15}/>写笔记</button>}
      expand={expandControl}/>
    <div className="qh-panel-scroll" id="home-schedule-content">
    {error && <p className="qh-schedule-error" role="alert">读取笔记待办失败。{error}</p>}
    {showResults ? <ScheduleOutcomes groups={resultGroups} notes={notes} projects={projects} zone={zone}
      onRecord={record} onOpenNote={onOpenNoteTodo} onOpenProject={onOpenProject} onOpenResult={onOpenResult}/> : <>
    <div className="qh-agenda-datebar">
      <div className="qh-agenda-week-heading">
        <div className="qh-agenda-date-label">
          {compact?<button type="button" className="qh-choose-date" aria-haspopup="dialog" aria-expanded={!!calendarAnchor}
            title="选择日程日期" onClick={e=>openCalendar(e.currentTarget)}>
            <time dateTime={date}>{dateLabel} <small>{weekday.replace('星期','周')}</small></time><Icon name="chevron-down" size={13}/>
          </button>:<time dateTime={date}>{dateLabel} <small>{weekday}</small></time>}
          {calendarAnchor&&<ReviewDatePicker anchor={calendarAnchor} title="日程日期" today={today} value={date}
            onApply={select} onClose={()=>openCalendar(undefined)}/>}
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
      {compact?<div className="qh-filter-band"><nav className="qh-quick-state" aria-label="筛选日程">{([['all','全部',total],['open','待办',pending],['done','已完成',finished]] as const)
        .map(([k,label,count])=><button key={k} type="button" onClick={()=>selectFilter(k)} aria-pressed={filter===k}>{label} <small>{count}</small></button>)}</nav>
        <ProjectDay projects={projects} notes={notes} date={date} zone={zone}/>
      </div>:
       (total>0||dailyNote) && <div className="qh-schedule-summary"><span>{pending} 项待办 · {finished} 项已完成</span>
        {dailyNote&&<button type="button" className="qh-daily-note" onClick={()=>onOpenNoteTodo(dailyNote.id)}
          title={dailyNote.title}><Icon name="pencil" size={13}/>日程笔记<Icon name="chevron-right" size={12}/></button>}
      </div>}
    </div>
    <OutlineInbox projects={projects}/>
    {!compact&&<ProjectDay projects={projects} notes={notes} date={date} zone={zone}/>}
    {monthReport && <ActivityMonth key={monthReport.month} report={monthReport}/>}
    {otherDrafts.length > 0 && <div className="qh-other-drafts">
      {otherDrafts.map(e => <button type="button" key={e.key} onClick={() => resumeDraft(e)}><Icon name="pencil" size={12}/>续写草稿 · {e.title}</button>)}
    </div>}
    {listed.length ? <ul className="qh-agenda-records" aria-label="日程事项">{listed.map(renderAgendaRow)}</ul> : !ready ? <p role="status">正在读取日程…</p> : !error && <p className="qh-empty-day">{total?'没有符合条件的日程':'这一天没有日程'}</p>}
    {compact&&<footer className="qh-schedule-foot"><progress value={finished} max={total||1}/><span>{finished} / {total}</span>
      <button type="button" onClick={()=>dailyNote?onOpenNoteTodo(dailyNote.id):expand?.()}><Icon name="document" size={16}/>{dailyNote?'查看日程原文':'查看日程详情'} <Icon name="chevron-right" size={14}/></button></footer>}</>}
    {activeRow && renderDetails(activeRow)}
    {activeQuestion && <HomeRecordDialog key={activeQuestion.question.answerId} title={activeQuestion.question.question} className="qh-agenda-dialog" onClose={() => setDetailKey(undefined)}>
      <div className="qh-agenda-detail"><div className="qh-reading-main">
        <div className="qh-agenda-facts"><AgendaStatus label={activeQuestion.done ? '已回答' : '等待回答'}/>
          <time dateTime={new Date(activeQuestion.at).toISOString()}>{dateLabel} {timeInZone(activeQuestion.at,zone)}</time>
        </div>
        {answer && questionNote && <AgendaAnswerPreview note={questionNote} answer={answer}/>}
        {answer?.selection?.quote && questionNote && <AgendaQuote title={questionNote.title} quote={answer.selection.quote} selection={answer.selection}/>}
      </div></div>
    </HomeRecordDialog>}
    {editing && <EditScheduleTodo entry={editing} close={()=>setEditing(undefined)} onMove={select}/>}
    {planDialog && <ScheduleOutcomeDialog title={planDialog.title} entryKey={planDialog.key} currentResult={projects.find(p=>p.project.id===planDialog.projectId)?.plans.find(p=>p.id===planDialog.planId)?.outcomeText ?? ""} completed={document.documentElement.dataset.workbench === 'desktop' && planDialog.done}
      projects={projects} submitPlan={savePlanResult(planDialog)} onClose={()=>setPlanDialog(undefined)}/>}
    {dialog && <ScheduleOutcomeDialog {...dialog} projects={projects} onClose={()=>setDialog(undefined)}/>}
    </div>
    </section>;
}
