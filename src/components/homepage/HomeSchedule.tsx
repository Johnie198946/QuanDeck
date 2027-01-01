import {scheduleNotes} from '../../data/projections/noteConnections';
import { LoadingState } from '../ui/LoadingState';
import { useSurfaceChange } from '../ui/surfaceMotion';
import { HomeCardButton } from './HomeCardButton';
import { agendaDeletion, type HomeDeletion } from '../../data/homeDeletion';
import {ReviewDatePicker} from '../../../ui/workbench/ReviewDatePicker';
import { motion } from 'motion/react';
import { useHomeCompletion } from './HomeCompletion';
import { HomeTaskCheck, useCompletionOrder } from './HomeTaskCheck';
import {taskDeadline} from '../../data/agentScheduleTime';
import {scheduleNoteDate} from '../../data/projections/noteWork';
import {TaskDispositionButton} from '../projects/TaskDispositionButton';
import type {OpenCollectionNote} from '../../../ui/workbench/ProjectSpaceCollection';
import {OutlineInbox} from '../projects/OutlineReview';
import {ProjectDay} from '../../../ui/workbench/ProjectProgress';
import {agendaEntryResults} from '../../data/agendaEntryResults';
import {canCompleteReply} from '../../data/taskClosure';
import {confirmableNoteReply} from '../../data/noteReceipts';
import {receiptNarrative} from '../../data/receiptNarrative';
import {AgendaQuote, AgendaReplies} from './AgendaReading';
import {deferredView} from '../layout/PageRenderBoundary';
import {TaskCardConfirmation} from '../ui/TaskCardConfirmation';
import { ActivityMonth } from './ActivityReview';
import { HomePanelToolbar } from './HomePanelToolbar';
import {AgendaProgressDialog} from './AgendaProgressDialog';
import { HomeRecordDialog } from './HomeRecordDialog';
import type { ActivityReview } from '../../data/activityReview';
import { CompletedScheduleAction } from '../../../ui/workbench/CompletedScheduleAction';
import {WeekSchedule} from '../../../ui/workbench/WeekSchedule';
import { NewScheduleTodo, EditScheduleTodo } from '../../../ui/workbench/ScheduleTodoComposer';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import {recordProgress} from '../../data/progressCommands';
import {agendaPath,occurrenceResolver} from '../../data/projections/progressTargets';
import { dateInZone, dayBounds, nextDate, timeInZone } from '../../data/timeline';
import { useScheduleClock } from '../schedule/useScheduleClock';
import type { Snapshot } from '../../data/types';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';

import { agendaQuestionKey, liveAgendaQuestions, observeAgendaQuestions, projectAgendaQuestions, questionOnDay } from '../../data/agendaQuestions';
import { scheduleOutcomeGroups } from '../../data/scheduleOutcomeGroups';
import { hasOccurrence, occurrences, scheduleDate } from '../../data/scheduleOccurrence';
import { statusTone } from './statusTone';
import { agendaStatus, compareAgendaRows, overdueScheduleDays, scheduleEntries, type AgendaEntry } from '../../data/agendaSchedule';
import { ScheduleProgressLog, progressDraft } from './ScheduleProgressLog';
import { ScheduleOutcomes } from './ScheduleOutcomes';
import { hasOutcomeDraft } from '../../data/scheduleOutcomeDraft';
import { createMaterialRecall } from '../../data/materialRecall';
import { RelatedMaterials } from './RelatedMaterials';

import './schedule-followups.css';
import './daily-agenda.css';
import {ProjectMemoryButton} from '../projects/ProjectMemoryButton';
import {AgendaTaskAction} from './AgendaTaskAction';
import {agendaStartBranch} from '../../data/projections/taskExecutionActions';
import {scheduleFollowUps} from '../../data/projections/taskSchedule';
import './agenda-entry.css';
import './agenda-records.css';

import './agenda-reading.css';

const reminderLabels = {note:'原待办时间',deadline:'截止',manual:'提醒'} as const;

function AgendaStatus({label, id}: {label:string; id?:string}) {
  return <small id={id} className="qh-entry-status qh-record-status" data-tone={statusTone(label)}>{label}</small>;
}

function RecordButton({deletion, title, label, at, time, status, onClick, path, checkable, delay}: {
  deletion: HomeDeletion;
  checkable?: boolean;
  path?:string;
  delay?:string;
  title: string; label: string; at: number; time: string; status: string; onClick: () => void;
}) {
  const id = useId();
  return <HomeCardButton deletion={deletion} type="button" className="qh-record-row" title={title} aria-label={label + ' ' + title}
    aria-describedby={id + '-time ' + id + '-status' + (delay?' '+id+'-delay':'')} aria-haspopup="dialog" onClick={onClick}>
    <time id={id + '-time'} dateTime={new Date(at).toISOString()} className="qh-record-meta">{time}</time>
    <span className="qh-record-title"><span className="qh-agenda-title"><span className={checkable ? 'qh-check-title' : undefined}>{title}</span></span>
      {(path||delay) && <small className="q-work-progress-path">{delay&&<span id={id+'-delay'}>{delay}</span>}{delay&&path?' · ':''}{path}</small>}
    </span>
    <AgendaStatus label={status} id={id + '-status'}/>
    <Icon name="chevron-right" size={14} className="qh-record-chevron"/>
  </HomeCardButton>;
}

const AgendaAnswerPreview = deferredView('问答', () => import('./AgendaResultPreview').then(m => m.AgendaAnswerPreview), 'inline');

function dueTime(entry: AgendaEntry, zone:string) {
  return entry.dayEnd && scheduleDate(entry,zone) !== dateInZone(entry.at,zone) ? '24:00' : timeInZone(entry.at,zone);
}

interface Props {
  compact?:boolean;
  sharedAgenda?: AgendaEntry[];
  review?: ActivityReview;
  showResults: boolean;
  setShowResults: (show: boolean) => void;
  inactive?: boolean;
  expandControl?: ReactNode;
  focusRequest?: {key: string; at: number; nonce: number; detail?:boolean};
  onScheduleFocused?: () => void;
  onOpenBoard?: (key: string) => void;
  notes: KnowledgeNote[];
  projects: Snapshot[];
  ready: boolean;
  error: string;
  onOpenProject: (id: string) => void;
  onOpenResult: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
  onOpenNoteTodo: OpenCollectionNote;
}

export function HomeSchedule({ compact,review, sharedAgenda, showResults, setShowResults, inactive, expandControl, notes, projects, ready, error, onOpenProject, onOpenNoteTodo, onOpenResult, focusRequest, onScheduleFocused, onOpenBoard }: Props) {
  const { api, refreshProjects, toast } = useWorkdeck();
  const [filter,selectFilter]=useState<'all'|'open'|'done'>('all');
  const [detailKey, setDetailKey] = useState<string>();
  const [editing, setEditing] = useState<AgendaEntry>();
  const {agenda, record, openPlan} = useHomeCompletion();
  const [selected, setSelected] = useState<string>();
  const [calendarAnchor,openCalendar]=useState<HTMLButtonElement>();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const scheduled = useMemo(() => sharedAgenda ?? scheduleEntries(notes, projects), [sharedAgenda, notes, projects]);
  const entries = useMemo(() => {
    const progress = new Map<string, NonNullable<AgendaEntry['progress']>>();
    for (const day of Object.values(review?.days ?? {})) for (const row of day.rows) {
      if (!row.target) continue;
      const records = progress.get(row.target) ?? [];
      records.push({ id: 'activity:' + day.date + ':' + row.id, text: row.details.join('\n'), at: row.at, source: 'activity' });
      progress.set(row.target, records);
    }
    if (!progress.size) return scheduled;
    return scheduled.map(entry => {
      const activity = progress.get(entry.key);
      const mirrored = entry.mirroredPlanKey ? progress.get(entry.mirroredPlanKey) : undefined;
      if (!activity && !mirrored) return entry;
      return { ...entry, progress: [...entry.progress ?? [], ...activity ?? [], ...mirrored ?? []]
        .sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)) };
    });
  }, [scheduled, review]);
  const deadlines = useMemo(() => entries.flatMap(row => row.done || row.cancelled ? [] : [row.end ?? row.at]), [entries]);
  const now = useScheduleClock(zone, deadlines);
  const today = dateInZone(now, zone);
  const date = selected ?? today;
  const isToday = date === today;
  const dailyNote=notes.find(note=>!note.archivedAt&&scheduleNoteDate(note.id)===date);
  const [start, end] = dayBounds(date, zone);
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
  // Replace the picker with the detail before the next paint. A second
  // click must not land on the action underneath the closed picker.
  useLayoutEffect(() => {
    if (!focusRequest || lastRequest.current === focusRequest.nonce) return;
    const entry = entries.find(e => e.key === focusRequest.key || e.mirroredPlanKey === focusRequest.key);
    if (!entry) return;
    lastRequest.current = focusRequest.nonce;
    visit(entry, focusRequest.nonce, focusRequest.at);
    if (focusRequest.detail) setDetailKey(entry.key);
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
  const resolve=useMemo(()=>occurrenceResolver(projects),[projects]);
  const noteIndex = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes]);
  const todoIndex = useMemo(() => new Map(notes.flatMap(note => (note.todos ?? []).map(todo => [JSON.stringify([note.id,todo.id]),todo] as const))), [notes]);
  const liveQuestions = useSyncExternalStore(observeAgendaQuestions, liveAgendaQuestions);
  const questions = useMemo(() => projectAgendaQuestions(notes,projects,liveQuestions), [notes,projects,liveQuestions]);
  const rows = useMemo(() => occurrences(entries, date, today, zone), [entries, date, today, zone]);
  const dayQuestions = useMemo(() => questions.flatMap(question => {
    const at = questionOnDay(question,date,zone);
    return at === undefined ? [] : [{kind:'question' as const, at, question, done:question.answeredAt !== undefined}];
  }), [questions, date, zone]);
  const total = rows.length + dayQuestions.length;
  const days = useMemo(() => {
    // Use noon in UTC to calculate weekdays independently of the device's offset.
    const monday = nextDate(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7));
    return Array.from({length: 7}, (_, index) => {
      const day = nextDate(monday, index);
      const hasItems = day === date ? total > 0 :
        hasOccurrence(entries, day, today, zone) || questions.some(row => questionOnDay(row,day,zone) !== undefined);
      return { day, hasItems: hasItems || review?.reports[day.slice(0, 7)]?.date === day };
    });
  }, [entries, date, today, zone, review, questions, total]);
  const schedulePane = useSurfaceChange<HTMLDivElement>(Number(showResults), 'panel');
  const weekStrip = useSurfaceChange<HTMLDivElement>(days[0].day, 'week');
  const agendaRows = [
    ...rows.map(row => ({kind:'entry' as const, key:row.entry.key, at:row.at, row, done:row.entry.done,
      action:agenda(row.entry), finishedAt:Date.parse(row.entry.completedAt ?? '') || row.at})),
    ...dayQuestions.map(row => ({...row, key:agendaQuestionKey(row.question), finishedAt:row.question.answeredAt ?? row.at})),
  ].sort(compareAgendaRows);
  const activeRow = detailKey ? rows.find(({entry}) => entry.key === detailKey) : undefined;
  const activeEntry = activeRow?.entry;
  const reading = useMemo(() => activeEntry ? agendaEntryResults(activeEntry, notes, projects) : undefined, [activeEntry, notes, projects]);
  const startBranch=useMemo(()=>{
    const link=activeEntry?.linkedTask;
    if(!link||activeEntry.done||activeEntry.cancelled||activeEntry.unavailable||activeEntry.taskUpdate?.artifactId)return;
    const project=projects.find(p=>p.project.id===link.project&&!p.project.deletedAt);
    const task=project?.tasks[link.task];
    if(project&&task)return agendaStartBranch(project,task,activeEntry.title);
  },[activeEntry,projects]);
  const activeQuestion = detailKey ? dayQuestions.find(({question}) => agendaQuestionKey(question) === detailKey) : undefined;
  const questionNote = activeQuestion ? noteIndex.get(activeQuestion.question.noteId) : undefined;
  const answer = activeQuestion ? questionNote?.expansions?.find(item => item.id === activeQuestion.question.answerId) : undefined;
  useEffect(() => {
    if (detailKey && ((!activeRow && !activeQuestion) || inactive || showResults)) setDetailKey(undefined);
  }, [detailKey, activeRow, activeQuestion, inactive, showResults]);

  const finished = rows.filter(({entry})=>entry.done).length + dayQuestions.filter(row=>row.done).length;
  const pending = rows.filter(({entry})=>!entry.done && !entry.cancelled).length + dayQuestions.filter(row=>!row.done).length;
  const view = compact ? filter : 'all';
  const agendaList = useSurfaceChange<HTMLUListElement>(date + view, 'page');
  const {visible: listed, rowMotion} = useCompletionOrder(agendaRows, showResults || inactive ? undefined : date + view, row =>
    view === 'all' || (view === 'done' ? row.done : !row.done && (row.kind === 'question' || !row.row.entry.cancelled)));
  const select = (day: string) => {selectFilter('all');setSelected(day === today ? undefined : day)};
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
    } else openPlan(entry);
  }
  function openSource(action: () => void) {
    setDetailKey(undefined);
    action();
  }
  function renderEntry(item: Extract<(typeof agendaRows)[number], {kind:'entry'}>) {
    const {entry, at, dayEnd, created} = item.row;
    const lateDays = isToday && !entry.cancelled && !entry.done && !(entry.timing === 'immediate' && !entry.timeSource)
      ? overdueScheduleDays(entry.end ?? entry.at, now, zone) : 0;
    const status = agendaStatus(entry);
    const delay=lateDays?'逾期 '+lateDays+' 天':undefined;
    const linked=!!entry.linkedTask;
    return <motion.li key={entry.key} {...rowMotion(item)} data-done={entry.done||undefined} data-agenda-key={entry.key} data-located={spot?.key === entry.key || undefined}
      data-linked={linked||undefined} data-delay={lateDays >= 3 ? 'red' : lateDays >= 1 ? 'orange' : undefined}>
      {item.action ? <HomeTaskCheck action={item.action} done={entry.done} title={entry.title} kind="日程"/>
        : <span className="qh-record-mark" aria-hidden><Icon name={entry.cancelled ? 'x-circle' : entry.done ? 'check-circle' : 'calendar'} size={17}/></span>}
      <RecordButton deletion={agendaDeletion(entry)} title={entry.title} label="查看日程" checkable={!!item.action} at={at} path={entry.association||entry.subproject||entry.linkedTask?agendaPath(resolve(entry)):undefined}
        time={created?'创建':entry.subproject && entry.timing==='immediate' && !entry.timeSource && !entry.done?'待安排':dayEnd ? '24:00' : timeInZone(at, zone)}
        status={!linked&&delay&&status==='待办'?delay:status} delay={linked?delay:undefined} onClick={() => setDetailKey(entry.key)}/>
    </motion.li>;
  }
  function renderAgendaRow(row: (typeof agendaRows)[number]) {
    if (row.kind === 'entry') return renderEntry(row);
    const q = row.question;
    const key = agendaQuestionKey(q);
    return <motion.li key={key} {...rowMotion(row)} data-done={row.done||undefined} data-agenda-question={q.answerId}>
      <span className="qh-record-mark" aria-hidden><Icon name="message-question" size={17}/></span>
      <RecordButton deletion={{kind:'question',title:q.question,question:q}} title={q.question} label="查看提问" at={row.at} time={timeInZone(row.at,zone)}
        status={row.done ? '已回答' : '等待回答'} onClick={() => setDetailKey(key)}/>
    </motion.li>;
  }
  function renderDetails({entry, at, until, dayEnd, created}: (typeof rows)[number]) {
    const occurrence=resolve(entry);
    const note = 'noteId' in entry;
    const todo = note ? todoIndex.get(JSON.stringify([entry.noteId,entry.todoId])) : undefined;
    const sourceNote = 'noteId' in entry ? noteIndex.get(entry.noteId) : undefined;
    const shortcuts=scheduleNotes(notes,occurrence);
    const linked = new Set(sourceNote?.projectQuotes?.filter(q => q.lineIndex === todo?.lineIndex && q.text === todo?.text).map(q => q.projectId));
    const projectId = occurrence.slot.projectId ?? (linked.size === 1 ? [...linked][0] : undefined);
    const project = occurrence.slot.projectId ? projects.find(p=>p.project.id===projectId) : undefined;
    const planId='planId' in entry?entry.planId:entry.linkedTask?.plan;
    const plan=planId?project?.plans.find(p=>p.id===planId):undefined;
    const taskId=occurrence.slot.taskId;
    const task = taskId ? project?.tasks[taskId] : undefined;
    const latest=reading?.replies[0];
    const edit=latest?.note?.receiptEdits?.[latest.receipt.id];
    const reply=latest && (edit===undefined || edit===receiptNarrative(latest.receipt.text).body)
      ? confirmableNoteReply(latest.project,latest.receipt) : undefined;
    const completesTask=reply && latest && latest.project.project.id===projectId && latest.receipt.taskId===taskId &&
      !latest.receipt.itemId && canCompleteReply(latest.project,latest.receipt.taskId,reply,api.mode==='live');
    const needsReply=!!reply&&(!reply.confirmed||!!completesTask);
    const completion = !entry.linkedTask && agenda(entry, true);
    const status = agendaStatus(entry);
    const completionControl = completion && <label className="qh-entry-completion">
      <input type="checkbox" checked={entry.done} disabled={completion.busy}
        onChange={completion.toggle} aria-label={(entry.done ? '重新打开' : '完成') + '「' + entry.title + '」'}/>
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
    const deadline=task&&project&&entry.timeSource!=='deadline'?taskDeadline(project,task):undefined;
    const completionDay = entry.done && at !== entry.at && at === Date.parse(entry.completedAt ?? '');
    const overdue = !createdOnly && isToday && !entry.done && !entry.cancelled && (entry.end ?? entry.at) <= now;
    const lateDays = overdue ? overdueScheduleDays(entry.end ?? entry.at, now, zone) : 0;
    const reviewArtifactId=task?entry.taskUpdate?.artifactId:undefined;
    const originalDay=scheduleDate(entry,zone);
    const originalTime=dueTime(entry,zone);
    const displayedTime=dayEnd?'24:00':timeInZone(at,zone);
    const carried=originalDay!==date&&!created&&!completionDay&&displayedTime===originalTime;
    const sameDeadline=deadline&&project?.project.timeZone===zone&&!created&&!completionDay&&(at===entry.at||carried)&&
      deadline.date===originalDay&&deadline.time===originalTime&&!until;
    const editable=!entry.cancelled&&!reviewArtifactId;
    const time=<><Icon name="clock" size={14}/>
      {carried&&<span>原定 {originalDay}</span>}
      <time dateTime={new Date(carried?entry.at:at).toISOString()}>{displayedTime}</time>
      {until!==undefined&&<span>至 {until>=end?'24:00':timeInZone(until,zone)}</span>}
      {sameDeadline&&<span>截止</span>}</>;
    const canOpen=project&&task&&entry.linkedTask&&!entry.cancelled&&!entry.unavailable;
    const openTask=()=>project&&task&&openSource(()=>onOpenResult(project.project.id,task.id,plan?.workItemId));
    const dispatch=canOpen&&!plan?.workItemId&&startBranch;
    const action=reviewArtifactId&&project&&task&&!entry.done&&!entry.cancelled
      ? <button type="button" className="qa-primary" aria-haspopup="dialog"
          onClick={()=>openSource(()=>onOpenResult(project.project.id,task.id,plan?.workItemId,reviewArtifactId))}>
          <Icon name="check-square" size={15}/>去验收</button>
      : dispatch&&project?<AgendaTaskAction key={taskId} snapshot={project} branch={dispatch} openTask={openTask} entryTitle={entry.title}/>
      : canOpen&&!entry.done&&!needsReply&&<button type="button" className="qa-primary" onClick={openTask}>
          打开任务 <Icon name="arrow-right" size={14}/></button>;
    const disposition=canOpen&&!reviewArtifactId&&!completesTask&&
      <TaskDispositionButton key={task.id} snapshot={project} taskId={task.id} action={entry.done?'reopen':'complete'}/>;
    const sources=reading?.sources.filter(source=>{
      if(source.note.id!==sourceNote?.id)return true;
      if(entry.sourceNoteId&&noteIndex.has(entry.sourceNoteId))return false;
      return !source.note.id.startsWith('schedule-note-')||source.quote!==entry.title||!!source.selection;
    });
    const original=sourceNote&&'noteId' in entry&&!entry.cancelled&&!entry.unavailable&&
      !sources?.some(s=>s.note.id===sourceNote.id&&s.todoId===entry.todoId);
    const menu=(canOpen||original||onOpenBoard||project&&task)&&<>
      {canOpen&&(dispatch||needsReply||reviewArtifactId||entry.done&&('noteId' in entry||!entry.taskUpdate||!!reading?.replies.length))&&
        <button type="button" onClick={openTask}><Icon name="external" size={15}/>打开任务</button>}
      {original&&<button type="button" title={'打开笔记「'+sourceNote.title+'」'}
        onClick={()=>openSource(()=>onOpenNoteTodo(entry.noteId,entry.todoId))}><Icon name="document" size={15}/>帮你记 · 日程原文</button>}
      {onOpenBoard&&<button type="button" aria-label={'在看板查看「'+entry.title+'」'}
        onClick={()=>openSource(()=>onOpenBoard(entry.key))}><Icon name="chart" size={15}/>在看板查看</button>}
      {project&&task&&<ProjectMemoryButton snapshot={project} taskId={task.id}/>}
      {!entry.done&&disposition}
    </>;
    const results=(write?:ReactNode)=><>
      {reading&&<AgendaReplies replies={reading.replies} reply={reply} write={write}/>}
      {!latest&&entry.taskUpdate?.text&&<p className="qh-entry-detail">{entry.taskUpdate.text}</p>}
    </>;
    const followUps=project&&!entry.cancelled&&!entry.unavailable?scheduleFollowUps(project,entry):[];
    return <AgendaProgressDialog entry={entry} rows={rows} scope={agendaPath(occurrence)} fullPath={occurrence.path}
      more={menu} select={setDetailKey} date={date} zone={zone} experience={entry.cancelled || entry.done?undefined:{projectId,sourceId:'noteId' in entry?entry.noteId:undefined,
      text:entry.progress?.at(-1)?.text ?? entry.taskUpdate?.text ?? ''}} onClose={() => setDetailKey(undefined)}>
      <div className="qh-agenda-detail">
        <div className="qh-agenda-facts">
          <AgendaStatus label={status}/>
          <div className="qh-entry-time">
            {editable?<button type="button" aria-label={'编辑日程「'+entry.title+'」'} title="编辑日程"
              aria-description={(carried?'原定 '+originalDay+' ':'')+displayedTime}
              aria-haspopup="dialog" onClick={()=>setEditing(entry)}>{time}<Icon name="pencil" size={12}/></button>:time}
            {completionDay?<small>完成</small>:createdOnly&&<small>创建</small>}
            {!completionDay&&entry.timing==='immediate'&&entry.timeSource&&<small>{created
              ? '创建 · '+reminderLabels[entry.timeSource]+' '+originalDay+' '+originalTime
              : reminderLabels[entry.timeSource]}</small>}
            {!!entry.reservedMinutes&&<small>预留 {entry.reservedMinutes} 分钟</small>}
            {deadline&&!sameDeadline&&<small>任务截止 {deadline.display}</small>}
            {originalDay!==date&&!created&&!carried&&<small>原定 {originalDay} {originalTime}</small>}
            {overdue&&<small className={'qh-delay '+(lateDays>=3?'qh-delay-red':lateDays>=1?'qh-delay-orange':'')}>
              {lateDays?'逾期 '+lateDays+' 天':'已到时间'}</small>}
            {entry.association?.taskId&&<small>仅完成本次安排</small>}
          </div>
          {!entry.cancelled&&!entry.done&&project&&task&&<TaskCardConfirmation snapshot={project} taskId={task.id} itemId={plan?.workItemId}/>}
        </div>
        <div className="qh-reading-tools">
          {entry.cancelled?results():<ScheduleProgressLog sourceNote={sourceNote} resolveNote={id=>noteIndex.get(id)}
            openNote={(noteId,progressId)=>openSource(()=>onOpenNoteTodo({noteId,progressId},'noteId' in entry&&entry.noteId===noteId?entry.todoId:undefined))}
            key={entry.key+(entry.done?':done':':open')} dueAt={entry.at} deadline={entry.end??entry.at} done={entry.done}
            taskAction={action} markComplete={entry.done&&disposition||completionControl}
            renderReading={results} writingInReply={needsReply&&!reviewArtifactId}
            completedAction={!(latest&&entry.taskUpdate)&&entry.done?<CompletedScheduleAction entry={entry} todo={todo} plan={plan}
              record={record} openPlan={openPlan} openResult={(...args)=>openSource(()=>onOpenResult(...args))}/>:undefined}
            experienceSource={{title:entry.title,projectId,...('noteId' in entry?{noteId:entry.noteId}:{projectId:entry.projectId,taskId:entry.taskId})}}
            entryKey={entry.key} date={date} records={entry.progress}
            submit={async (id, text, move) => {
              await recordProgress(api,{id,text,slot:occurrence.slot,move,origin:{kind:'home'}});
              if(occurrence.slot.projectId)await refreshProjects();
              if (move) setMoveFocus({key:entry.key,dueAt:Date.parse(move.dueAt)});
            }}/>}
          {entry.splitStatus&&<span className="qh-reading-project">已拆分为多项任务 · {entry.splitStatus}，可在看板逐项处理</span>}
        </div>
        <div className="qh-reading-main qh-reading-content">
          {project&&followUps.length>0&&<div className="qh-agenda-links">
            {followUps.map(row=><button type="button" key={row.id}
              onClick={()=>openSource(()=>onOpenResult(project.project.id,row.id))}>后续任务 · {row.title} {row.status}</button>)}
          </div>}
          {sources?.map(source => <AgendaQuote key={source.key} title={source.note.title} quote={source.quote} selection={source.selection}
            onOpen={() => openSource(() => onOpenNoteTodo(source.note.id,source.todoId,source.lineIndex,source.quote,source.selection))}/>)}
          {entry.sourceNoteId&&noteIndex.has(entry.sourceNoteId)&&!entry.progress?.some(p=>!p.source&&p.progressOrigin?.noteId===entry.sourceNoteId)&&<button type="button" className="qh-reading-project"
            onClick={()=>openSource(()=>onOpenNoteTodo(entry.sourceNoteId!))}><Icon name="document" size={14}/>来源笔记《{noteIndex.get(entry.sourceNoteId)?.title}》</button>}
          {shortcuts.filter(n=>!reading?.sources.some(s=>s.note.id===n.id)).map(n=><button key={n.id} type="button"
            className="qh-reading-project" onClick={()=>openSource(()=>onOpenNoteTodo(n.id))}>
            <Icon name="link" size={14}/>关联笔记《{n.title||'未命名笔记'}》</button>)}
          <RelatedMaterials materials={materials} onOpenNote={(id, todoId) => openSource(() => onOpenNoteTodo(id, todoId))} target={target}/>
          {parent && <div className="qh-reading-nav qh-schedule-links">
            <button type="button" onClick={() => openSource(() => visit(parent))} title={parent.title}>
              <Icon name="reply" size={12}/>原事项 · {parent.title}</button>
          </div>}
        </div>
      </div>
    </AgendaProgressDialog>;
  }

  const Heading = compact ? 'h2' : 'h1';
  return <section ref={panel} className='qh-schedule qh-panel qr-agenda' aria-label="日程" data-empty={ready && !error && !showResults && !total && !monthReport && !otherDrafts.length || undefined} inert={inactive}>
    <HomePanelToolbar heading={<Heading>
      <Icon name={showResults ? 'box' : 'calendar'} size={19}/>
      <span className={compact?'qd-ink-label':undefined}>{compact?'我的日程':showResults ? '成果库' : isToday ? '今天的日程' : date === nextDate(today) ? '明天的日程' : '当天的日程'}</span>
    </Heading>} label="日程视图"
      views={[{value:'agenda',label:'日程'}, {value:'results',label:'成果库',count:resultCount}]}
      value={showResults ? 'results' : 'agenda'} select={view => setShowResults(view === 'results')}
      add={<><WeekSchedule date={date} zone={zone} entries={entries} select={day=>{setShowResults(false);select(day)}} detail={entry=>{visit(entry,performance.now(),entry.at);setDetailKey(entry.key)}}/><NewScheduleTodo date={selected} zone={zone} onSaved={day=>{setShowResults(false);select(day);}}/></>}
      expand={expandControl}/>
    <div ref={schedulePane} className="qh-panel-scroll" id="home-schedule-content">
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
      <div ref={weekStrip} className="qh-week" role="group" aria-label="选择日程日期">
        {days.map(({day, hasItems}, i) => <button type="button" className="qh-week-day" key={day} aria-pressed={date === day} aria-current={day === today ? 'date' : undefined}
          aria-label={day + (day === today ? ' 今天' : '') + (hasItems ? '，有日程' : '')} onClick={() => select(day)}>
          <span>{day === today ? '今天' : '周' + '一二三四五六日'[i]}</span><strong>{Number(day.slice(-2))}</strong>
          <i className={hasItems ? 'has-entries' : undefined} aria-hidden="true"/>
        </button>)}
      </div>
      {compact?<div className="qh-filter-band"><nav className="qh-quick-state" aria-label="筛选日程">{([['all','全部',total],['open','待办',pending],['done','已完成',finished]] as const)
        .map(([k,label,count])=><button key={k} type="button" onClick={()=>selectFilter(k)} aria-pressed={filter===k}>{label} <small>{count}</small></button>)}</nav>
        <ProjectDay compact onOpenNote={onOpenNoteTodo} projects={projects} notes={notes} date={date} zone={zone}/>
      </div>:
       (total>0||dailyNote) && <div className="qh-schedule-summary"><span>{pending} 项待办 · {finished} 项已完成</span>
        {dailyNote&&<button type="button" className="qh-daily-note" onClick={()=>onOpenNoteTodo(dailyNote.id)}
          title={dailyNote.title}><Icon name="pencil" size={13}/>日程笔记<Icon name="chevron-right" size={12}/></button>}
      </div>}
    </div>
    <OutlineInbox projects={projects}/>
    {!compact&&<ProjectDay onOpenNote={onOpenNoteTodo} projects={projects} notes={notes} date={date} zone={zone}/>}
    {monthReport && <ActivityMonth key={monthReport.month} report={monthReport}/>}
    {otherDrafts.length > 0 && <div className="qh-other-drafts">
      {otherDrafts.map(e => <button type="button" key={e.key} onClick={() => resumeDraft(e)}><Icon name="pencil" size={12}/>续写草稿 · {e.title}</button>)}
    </div>}
    {listed.length ? <motion.ul ref={agendaList} layoutScroll className="qh-agenda-records" aria-label="日程事项">{listed.map(renderAgendaRow)}</motion.ul> : !ready ? <LoadingState>正在读取日程</LoadingState> : !error && <p className="qh-empty-day">{total?'没有符合条件的日程':'这一天没有日程'}</p>}
    {compact&&dailyNote&&<footer className="qh-schedule-foot">
      <button type="button" onClick={()=>onOpenNoteTodo(dailyNote.id)}><Icon name="document" size={15}/>查看日程原文 <Icon name="chevron-right" size={14}/></button>
    </footer>}</>}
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
    </div>
    </section>;
}
