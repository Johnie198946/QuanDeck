import {ProgressButton} from '../../../ui/workbench/ProjectProgress';
import { buildProjectBranches } from '../../data/projections/projectBranches';
import { LinkedTaskDialog } from '../projects/LinkedTaskDialog';
import { TaskListDateChip } from '../../../ui/workbench/TaskListDateChip';
import { TaskCardConfirmation } from '../ui/TaskCardConfirmation';
import { TaskPriorityPill } from '../ui/TaskPriorityPill';
import { TaskDrawerFacts } from '../../../ui/workbench/TaskDrawerFacts';
import { useTaskDrawer } from '../../../ui/workbench/homeTaskMotion';
import { OutcomeEditButton } from '../../../ui/workbench/OutcomeEditButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { HomeTaskFocus } from './HomeBoard';
import { createPortal } from 'react-dom';
import type { KnowledgeNote } from '../../data/knowledgeNotes';
import { setNoteTodoCompleted } from '../../data/knowledgeStore';
import { resultExcerpt } from '../../data/resultExcerpt';
import type { NoteTaskSource } from '../knowledge/NoteTaskDialog';
import { Icon } from '../ui/Icon';
import type { Snapshot } from '../../data/types';
import { materialTargetKey } from '../../data/materialUse';
import { createMaterialRecall } from '../../data/materialRecall';
import { MaterialFiles } from './MaterialActions';
import { ScheduleOutcomeDialog } from './ScheduleOutcomeDialog';
import { useProductAttention } from '../deck/ProductExecution';
import { InboxTaskDetail, InboxTaskHistory } from '../projects/InboxTaskDetail';
import { inboxRows, inboxRowStatus } from '../../data/projections/agentInboxData';
import type { OpenNoteSource } from '../projects/NoteDispatchTrail';
import { TaskBrief } from './TaskBrief';
import { RelatedMaterials } from './RelatedMaterials';
import { scheduleDate, showsOriginalDayEnd } from '../../data/scheduleOccurrence';
import { dateInZone } from '../../data/timeline';
import { agendaDisplayAt, boardCardStatus, type BoardCard } from '../../data/projections/homeBoardData';

export interface BoardNavigation {
  onOpenSchedule?: (key: string, at: number) => void;
  onOpenNote: OpenNoteSource;
  onOpenMonitor: (id: string) => void;
  onOpenBoardTask: (projectId: string, taskId: string, itemId?: string, resultId?: string) => void;
  onOpenProject: (projectId: string) => void;
}
const stamp = (at: string) => {
  const d = new Date(at);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '';
};
interface Props extends BoardNavigation {
  recordModal?: boolean;
  origin?: HTMLElement;
  focusScope?:HomeTaskFocus;
  focusKey?: string; card: BoardCard; notes: KnowledgeNote[]; projects: Snapshot[]; onClose: () => void;
  onSend: (source: NoteTaskSource) => void;
}

export function HomeBoardDetail(props:Props) {
  const project=props.projects.find(snapshot=>snapshot.project.id===props.card.projectId);
  const branch=useMemo(()=>project && props.card.taskId
    ? buildProjectBranches(project).find(row=>row.taskId===props.card.taskId && row.itemId===props.focusScope?.itemId)
    : undefined,[project,props.card.taskId,props.focusScope?.itemId]);
  if(project && branch) return <LinkedTaskDialog key={JSON.stringify([project.project.id,branch.key,props.focusScope?.resultId])}
    projects={props.projects} target={{projectId:project.project.id,taskId:branch.taskId,itemId:branch.itemId,resultId:props.focusScope?.resultId}}
    onOpenNote={props.onOpenNote} onAttention={props.onOpenMonitor} onClose={props.onClose}
    recordActions={props.recordModal && <details className="qh-task-record-actions">
      <summary>关联信息</summary>
      <div className="qh-task-links">
        <button type="button" onClick={()=>{props.onClose();props.onOpenProject(project.project.id);}}>{project.project.name}<Icon name="external" size={13}/></button>
        {props.card.taskId && <ProgressButton projects={[project]} notes={props.notes} initial={{projectId:project.project.id,taskId:props.card.taskId}} origin={{kind:'home'}}/>}
        <TaskListDateChip card={props.card}/>
      </div>
      {props.card.sources.filter(source=>source.noteId).map((source,index)=><blockquote key={source.id??index}>
        <p>{resultExcerpt(source.text,160)}</p>
        <footer><span>{source.title} · {stamp(source.at)}</span>
          <button type="button" onClick={()=>{
            props.onClose();
            props.onOpenNote(source.noteId!,source.todoId,source.lineIndex,source.selection?.quote||source.text,source.selection);
          }}>打开原笔记 <Icon name="external" size={13}/></button>
        </footer>
      </blockquote>)}
      {!!props.card.progress.length && <ol className="qhb-log">{[...props.card.progress].reverse().map(entry=>
        <li key={entry.id}><time dateTime={entry.at}>{stamp(entry.at)}</time><p>{entry.text}</p></li>)}</ol>}
      {!!props.card.steps.length && <ul aria-label="子任务">{props.card.steps.map(step=><li key={step.id}>
        <button type="button" onClick={()=>{props.onClose();props.onOpenBoardTask(project.project.id,branch.taskId,step.id);}}>
          {step.title}<TaskPriorityPill priority={step.priority}/><small>{step.state}</small><Icon name="chevron-right" size={14}/>
        </button>
        {step.id!==branch.itemId && <TaskCardConfirmation snapshot={project} taskId={branch.taskId} itemId={step.id}/>}
      </li>)}</ul>}
    </details>}
    initialTab={props.focusScope?.resultId || props.focusKey || props.card.results.length ? 1 : 0}/>;
  return <AgendaCardDetail {...props}/>;
}

function AgendaCardDetail({origin,recordModal,card,focusKey,focusScope,notes,projects,onClose,onSend,onOpenNote,onOpenBoardTask,onOpenProject,onOpenSchedule,onOpenMonitor}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const review=document.documentElement.dataset.workbench === 'desktop';
  const drawer=useTaskDrawer(dialog,origin);
  const [headingHost,setHeadingHost] = useState<HTMLDivElement|null>(null);
  const [actionFooter,setActionFooter] = useState<HTMLElement|null>(null);
  const [scope,setScope] = useState<Pick<HomeTaskFocus,'itemId'|'resultId'> | undefined>(focusScope);
  const project = projects.find(snapshot => snapshot.project.id === card.projectId);
  const selectedProjects = useMemo(() => project ? [project] : [], [project]);
  const {state: reminders, now} = useProductAttention(selectedProjects);
  const row = useMemo(() => {
    if (!project || !card.taskId) return undefined;
    const target = {projectId:project.project.id, taskId:card.taskId, itemId:scope?.itemId};
    return inboxRows(selectedProjects,target,reminders,now).find(entry => entry.task.id === card.taskId);
  }, [project,card.taskId,selectedProjects,scope?.itemId,reminders,now]);
  const openNote: OpenNoteSource = (...args) => { onClose(); onOpenNote(...args); };
  const [evidenceOpen,setEvidenceOpen] = useState(!!focusKey);
  const [recording,setRecording] = useState(false);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const note = notes.find(n => n.id === card.noteId);
  const todo = note?.todos?.find(t => t.id === card.todoId);
  const findMaterials = useMemo(() => createMaterialRecall(notes, projects.map(p => p.project)), [notes, projects]);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = dateInZone(Date.now(),zone);
  const target = useMemo(() => card.projectId && card.taskId ? {projectId:card.projectId,taskId:card.taskId}
    : card.noteId && card.todoId ? {noteId:card.noteId,todoId:card.todoId} : undefined, [card]);
  const materials = useMemo(() => {
    const matches = findMaterials({text:card.title, projectId:card.projectId,
      projectName:card.projectId ? card.project : undefined, target,
      exclude:card.noteId && card.todoId ? {noteId:card.noteId,todoId:card.todoId} : undefined});
    if (card.state !== 'done') return matches;
    return matches.filter(m => target && m.usedBy?.some(use => materialTargetKey(use)===materialTargetKey(target)));
  }, [card,findMaterials,target]);
  const toggle = async () => {
    if (!card.noteId || !todo || busy) return;
    if (!todo.completedAt) {setRecording(true); return;}
    setBusy(true);setError('');
    try { await setNoteTodoCompleted(card.noteId,todo.id,!todo.completedAt); }
    catch(cause) {setError(cause instanceof Error ? cause.message : '更新失败，请重试');}
    finally {setBusy(false);}
  };
  const focusedResult=scope?.resultId && card.results.find(result=>result.id===scope.resultId && (!scope.itemId || result.itemId===scope.itemId));
  const focusedStep=scope?.itemId && card.steps.find(step=>step.id===scope.itemId);
  const section=useRef<HTMLElement>(null);
  useEffect(()=>{
    if (scope?.itemId || scope?.resultId) section.current?.focus();
  },[scope]);
  const openTask = card.projectId && !(focusScope && card.taskId===focusScope.taskId) && <button type="button" className={row ? 'qi-link' : 'qp-btn primary'}
    onClick={()=>{
      if (review && card.taskId && !recordModal) { drawer.open(); return; }
      if (recordModal) onClose();
      if (card.taskId) onOpenBoardTask(card.projectId!,card.taskId);
      else onOpenProject(card.projectId!);
    }}>{card.taskId?'打开任务':'打开项目'}<Icon name="arrow-right" size={15}/></button>;
  const brief = <TaskBrief card={card} notes={notes} snapshot={project}/>;
  const renderEvidence=()=><>      {row && <InboxTaskHistory row={row} onOpenNote={openNote}/>}
      {!review && row && openTask}
      {!review && row && evidenceOpen && brief}
      <RelatedMaterials target={target} materials={materials} onOpenNote={openNote}/>
      {!!card.schedule?.length && onOpenSchedule && <section><h3><Icon name="calendar" size={16}/>关联日程</h3>
        <ul className="qht-appointments">{card.schedule.map(entry=>{
          const at=agendaDisplayAt(entry,today,zone);
          const iso=new Date(at).toISOString();
          const dayEnd=showsOriginalDayEnd(entry,at,today,zone);
          return <li key={entry.key} className={focusKey===entry.key ? 'is-target' : undefined}><button type="button" onClick={()=>{onClose();onOpenSchedule(entry.key,dayEnd ? at-1 : at);}}>
            <time dateTime={iso}>{dayEnd ? scheduleDate(entry,zone).slice(5)+' 24:00' : stamp(iso)}</time><span>{entry.title}</span><Icon name="arrow-right" size={14}/>
          </button></li>;
        })}</ul>
      </section>}
      {todo && note && <section><h3><Icon name="box" size={16}/>日程成果</h3>
        {todo.outcome && <div className="qht-receipt">
          {todo.outcome.text && <p>{todo.outcome.text}</p>}
          {todo.outcome.url && <a href={todo.outcome.url} target="_blank" rel="noreferrer">打开材料<Icon name="external" size={12}/></a>}
          <MaterialFiles noteId={note.id} files={todo.outcome.files}/>
        </div>}
        <OutcomeEditButton type="button" className="qd-link" onClick={()=>setRecording(true)}>{todo.outcome?'编辑结果':'记录结果'}</OutcomeEditButton>
      </section>}
      {!!card.results.length && <section><h3><Icon name="box" size={16}/>交回的成果</h3>
        {card.results.map(result=><button className="qhb-result" type="button" key={result.id} onClick={()=>onOpenBoardTask(card.projectId!,card.taskId!,result.itemId,result.id)}>
          <div><small>{result.ai?'AI 提交':'任务成果'} · {result.status} · {stamp(result.at)}</small><strong>{result.title}</strong>
          {result.text && <p>{resultExcerpt(result.text,140)}</p>}</div><Icon name="chevron-right" size={16}/>
        </button>)}</section>}
      {!!card.progress.length && <section><h3><Icon name="clock" size={16}/>进展记录</h3>
        <ol className="qhb-log">{[...card.progress].reverse().map(entry=><li key={entry.id}><time dateTime={entry.at}>{stamp(entry.at)}</time><p>{entry.text}</p></li>)}</ol>
      </section>}
      {!!card.steps.length && <section><h3><Icon name="list-bullets" size={16}/>子任务</h3>
        {card.steps.map(step=><button key={step.id} type="button" className="qhb-child" onClick={()=>onOpenBoardTask(card.projectId!,card.taskId!,step.id)}>
          <span>{step.title}</span><small>{step.owner && step.owner+' · '}{step.state}</small><Icon name="chevron-right" size={14}/></button>)}</section>}
      <section><h3><Icon name="pencil" size={16}/>最初的想法与补充</h3>
        {card.sources.map((source,i)=><blockquote key={i}>
          <p>{source.text}</p>
          <footer><span>{source.title} · {stamp(source.at)}</span>
          {source.noteId && <button type="button" onClick={()=>openNote(source.noteId!,source.todoId,source.lineIndex,source.selection?.quote||source.text,source.selection)}>打开原笔记 <Icon name="external" size={13}/></button>}</footer>
        </blockquote>)}</section>
</>;
  function titleBlock(title: string, versionLabel?: string) {
    const status = card.queryLabel ?? (row ? inboxRowStatus(row) : boardCardStatus(card));
    // A returned or running task also carries delivery history. Keep the current task state visible.
    const historical = versionLabel && !['已收结果','待验收','已验收'].includes(status) && !versionLabel.endsWith(status);
    return <><p className="qhb-dialog-meta"><span className="qhb-context"><Icon name={card.projectId?'folder':'check-square'} size={14}/>{card.project}</span>
      <span>·</span><span>{row?.agent ?? card.ownerName}</span><span>·</span>
      <span className="qhb-review-state"><span className={'qhb-dot '+card.state}/>{versionLabel || status}{historical && ' · '+status}</span>
      {!row && card.reason && <><span>·</span>{card.reason}</>}</p><h2 id="home-board-detail-title">{title}</h2></>;
  }
  return createPortal(<dialog ref={dialog} data-home-record-modal={recordModal || undefined} aria-labelledby="home-board-detail-title" className={drawer.expanded ? "qhb-dialog qr-task-drawer" : "qhb-dialog"} onCancel={event=>{if(event.target===dialog.current)onClose();}}
    onClick={event=>{if(event.target === dialog.current){const b=dialog.current.getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)onClose();}}}>
    {drawer.expanded && <p className="qr-task-crumb">{card.project}<span>/</span>{card.title}</p>}
    <header><div ref={setHeadingHost}>{!row && titleBlock(card.title)}</div><button data-qd-dismiss className="qd-icon-btn" type="button" aria-label="关闭任务详情" onClick={onClose} autoFocus><Icon name="close" size={17}/></button></header>
    <div className="qhb-detail-body">
      {(drawer.expanded || recordModal) && <TaskDrawerFacts card={card} project={project}/>}
      {row && <section ref={section} tabIndex={-1} aria-label={scope?.resultId ? '所选成果' : scope?.itemId ? '所选子任务' : undefined}>
        <InboxTaskDetail key={JSON.stringify([row.key,scope?.itemId,scope?.resultId])} row={row} itemId={scope?.itemId} resultId={scope?.resultId}
          actionFooter={actionFooter} renderHeading={(title,version)=>headingHost && createPortal(titleBlock(title,version),headingHost)} showHistory={false} onShowTask={()=>setScope(undefined)} onOpenNote={openNote} onAttention={id=>{onClose();onOpenMonitor(id);}} inlinePermissions/>
      </section>}
      {!row && (scope?.itemId || scope?.resultId) && <section ref={section} tabIndex={-1} aria-label={scope.resultId ? '所选成果' : '所选子任务'}>
        {scope.resultId ? (focusedResult ? <><h3>{focusedResult.title}</h3><small>{focusedResult.status} · {stamp(focusedResult.at)}</small><p>{focusedResult.text}</p></> : <p>这版成果已不可用。</p>)
          : focusedStep ? <><h3>{focusedStep.title}</h3><small>{[focusedStep.owner,focusedStep.state].filter(Boolean).join(' · ')}</small></> : <p>这项子任务已不可用。</p>}
      </section>}
      {!review && !row && brief}
      {review ? (recordModal || drawer.expanded || !card.taskId || !!focusScope) && <div className="qr-drawer-sections">{renderEvidence()}</div> :
      <details className="qhb-evidence" open={focusKey ? true : undefined} onToggle={event=>setEvidenceOpen(event.currentTarget.open)}>
        <summary>查看原文与记录</summary>{renderEvidence()}
      </details>}
    </div>
    {error && <p className="qhb-error" role="alert">{error}</p>}
    <footer ref={setActionFooter} className="qhb-detail-actions">
      {todo && note && <><button type="button" className="qp-btn" onClick={()=>onSend({noteId:note.id,noteTitle:note.title,todoId:todo.id,lineIndex:todo.lineIndex,text:todo.text})}>加入项目</button>
        <button type="button" className="qp-btn primary" disabled={busy} onClick={()=>void toggle()}>{todo.completedAt?'重新打开待办':'完成待办'}</button></>}
      {(!row || review) && !drawer.expanded && openTask}
    </footer>
    {recording && note && todo && <ScheduleOutcomeDialog noteId={note.id} todo={todo}
      projects={projects} onClose={()=>setRecording(false)}/>}
  </dialog>, document.body);
}
