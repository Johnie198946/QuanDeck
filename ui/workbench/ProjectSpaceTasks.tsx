import {ParallelEntry} from '../../src/components/projects/TaskComposer';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import type {FollowUpDraft} from '../../src/components/projects/TaskFollowUpSource';
import {taskReplyHistory,type TaskReplyEdition} from '../../src/data/projections/taskReplyHistory';
import type {TaskLinkTarget} from '../../src/data/projections/taskConnections';
import {clearTaskInputDraft,type TaskInputDraft} from '../../src/data/taskInput';
import {TaskConnections} from './TaskConnections';
import {TaskRoundTrail,TaskRouteSummary} from './TaskRoundTrail';
import { DialogCloseButton, ModalDialog } from '../../src/components/ui/ModalDialog';
import {SavedTaskMaterialRow,SavedTaskMaterialPicker,type MaterialView} from './worknote/TaskMaterialPicker';
import {needsMaterialReview} from '../../src/data/taskMaterialDraft';
import {canPrepareMaterials} from '../../src/data/taskPreparation';
import {ParallelTaskPanel,ParallelTaskSetup} from '../../src/components/projects/ParallelTaskPanel';
import {newParallelPlan} from '../../src/components/projects/ParallelPlanEditor';
import {TaskHandoff} from '../../src/components/projects/TaskHandoff';
import {handoffFailure,quotaExhausted} from '../../src/data/relayHandoff';
import {useTaskAgents} from '../../src/components/projects/useTaskAgents';
import {parallelScope,parallelTaskIssue,type ParallelPlan} from '../../src/data/parallelTask';
import {needsSplitReview} from '../../src/data/splitReview';
import {pathLabel,taskScope} from '../../src/data/projections/projectProgress';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {SaveTaskToLibrary} from '../../src/components/settings/MarkdownVaultSettings';
import { DeleteWorkButton } from '../../src/components/projects/DeleteWorkButton';
import { ProjectSpacePlanning } from './ProjectSpacePlanning';
import { ProjectSpaceTaskStream, useTaskStream } from './ProjectSpaceTaskStream';
import {assignedAgent} from '../../src/data/projections/analysisTaskExecution';
import { rehypeReplyPhotos } from '../../src/components/results/rehypeReplyPhotos';
import {BriefAttachmentGallery, isBriefImage} from './BriefAttachmentGallery';
import {MaterialFileBody} from './MaterialPreview';
import type {MaterialFile} from '../../src/data/projections/outcomeMaterials';
import { confirmedDeliveryReply, currentRelayReply } from '../../src/data/relayReply';
import { canCompleteReply, interruptedDispatch, isDiscarded } from '../../src/data/taskClosure';
import {ReplyResourceImage, ReplyResourceLink, safeResourceUrl} from '../../src/components/results/ReplyResourcePreview';
import { ResultContent } from '../../src/components/results/ResultDocument';
import { NoteExcerpt } from '../../src/components/knowledge/NoteExcerpt';
import { HtmlAnnotationScope, resultAnnotationScope } from '../../src/components/runtime/HtmlAnnotationContext';
import { standaloneHtml } from '../../src/components/runtime/htmlAnnotation';
import { TaskResultRouteMap } from './TaskResultRouteMap';
import {TaskCardConfirmation} from '../../src/components/ui/TaskCardConfirmation';
import {plainDeliveryIssue, publicResearchStatus} from '../../src/data/publicResearch';
import { ActivityReply } from '../../src/components/deck/ActivityReply';
import { FigureCode } from '../../src/components/runtime/FigureCode';
import {PersonalProgress} from './ProjectProgress';
import { TaskDrawerResize, useTaskDrawerWidth } from './TaskDrawerResize';
import { projectSpaceExecutionState } from '../../src/data/projections/taskExecutionStream';
export { projectSpaceExecutionState };
import {TaskOutputButton} from '../../src/components/outputs/OutputDialog';
import type {taskReviewFollowUp} from '../../src/data/projections/projectTaskDeliveries';
import {TaskBriefCards,TaskReviewNotice} from './TaskBriefCards';
import {BriefChanges,useBriefGuard} from './TaskBriefGuard';
import { taskOutputMarkdown } from './taskOutputMarkdown';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatInboxTime, inboxPausedExecution } from '../../src/data/projections/agentInboxData';
import { pendingHandoffSubmission } from '../../src/data/reviewEvidence';
import { ReplyAgent,replyIdentity } from '../../src/components/ui/ReplyAgent';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { TaskPriorityStatus } from '../../src/components/ui/TaskPriorityStatus';
import { planningTask } from '../../src/data/projectPlanning';
import { taskDependencyReady, taskKey } from '../../src/data/collaboration';
import { TaskReplyActions } from '../../src/components/projects/TaskReplyActions';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { MediaRowButton } from '../../src/components/ui/MediaRowButton';
import { StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { downloadOutputFile } from '../../src/data/outputFiles';
import type { Agent, Snapshot } from '../../src/data/types';
import { projectSpaceTaskActivity, type TaskActivity, type TaskActivityKind } from '../../src/data/projections/projectSpaceTaskActivity';
import { sendProjectSpaceTaskInput } from '../../src/data/projectTaskInput';
import {useTaskQuestions} from '../../src/components/chat/useTaskQuestions';
import { ProjectSpaceTaskComposer,taskDraftKey } from './ProjectSpaceTaskComposer';
import { analysisAdmission, type AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';
import type { RuntimeCommands } from '../../src/data/runtimeContracts';
import { buildProjectBranches } from '../../src/data/projections/projectBranches';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { deliveryReview, directAcceptanceCommand, pendingReviewSubmission } from '../../src/data/deliveryReview';
import { projectSpaceTaskReports, selectedTaskReport } from './projectSpaceTaskReports';
import { ProjectSpaceTaskReport } from './ProjectSpaceTaskReport';
import { ProjectSpaceCriteria } from './ProjectSpaceCriteria';
import {insertProjectRouteInNote} from './projectNoteWriteback';
import './project-space-tasks.css';
import './task-rounds.css';
import './task-sheet.css';

interface Props {
  snapshot: Snapshot;
  onOpenWorkflow: (taskId: string, itemId?: string) => void;
}

function isProjectSpaceTaskRunning(branch: ProjectBranch) {
  return projectSpaceExecutionState(branch).running;
}

function taskOwner(branch: ProjectBranch) {
  const owner = branch.node.owner || branch.row.agent;
  if (branch.tone === 'done' || branch.task.manualClosure) {
    return !owner || owner.includes('待委派') || owner === '待分配' ? '未记录执行人' : owner;
  }
  return owner || '待分配';
}

export function ProjectSpaceTaskOwner({branch}:{branch:ProjectBranch}) {
  const {session,snapshot} = branch.row;
  const agentId = session?.agentId || branch.node.agentId || branch.item?.suggestedAgentId
    || (!branch.item && (branch.task.noteWork?.agentId || branch.task.scheduleDispatch?.agentId));
  const agent = snapshot.agents.find(candidate=>candidate.id===agentId);
  return <span className="qps-task-owner">
    {agent ? <AgentLogo size={18} agent={agent} tool={session?.runtime?.connection?.tool}/> : <Icon name="user" size={14}/>}
    <span>{agent?.name || taskOwner(branch)}</span>
  </span>;
}

function executionAgent(snapshot:Snapshot,branch:ProjectBranch) {
  return branch.row.session?.agentId || assignedAgent(snapshot,branch.taskId,branch.itemId);
}

function TaskAgentIcon({agent,tool}:{agent?:Agent;tool?:string}) {
  return agent ? <AgentLogo size={18} agent={agent} tool={tool}/> : <Icon name="user" size={16}/>;
}

function TaskAgentPicker({snapshot,branch,value,select,busy,edit,available}:{snapshot:Snapshot;available:ReadonlyMap<string,string>;branch:ProjectBranch;
  value:string;select:(agentId:string)=>void;busy:boolean;edit?:()=>void}) {
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const panelId=useId();
  const current=executionAgent(snapshot,branch);
  const action=taskExecutionAction(snapshot,branch);
  const starting=action?.kind==='start';
  const fixed=branch.task.scheduleDispatch||branch.task.noteWork||branch.task.plannedAgentId||branch.itemId;
  const effective=value || (starting && !fixed && !available.has(current) ? available.keys().next().value : current);
  const unavailable=!!value && !available.has(value);
  const agent=!unavailable && (!starting||available.has(effective??''))?snapshot.agents.find(candidate=>candidate.id===effective):undefined;
  const tool=agent && branch.row.session?.agentId===agent.id ? branch.row.session.runtime?.connection.tool : undefined;
  const label=available.get(effective??'') || agent?.name || (unavailable?'重新选择 Agent':'选择 Agent');
  if(starting && !available.size)return <span className="qps-task-owner">暂无可用 Agent</span>;
  if (!value && available.size===1 && agent && available.has(agent.id)) return <span className="qps-task-owner" aria-label="执行 Agent" title={label}><TaskAgentIcon agent={agent} tool={tool}/><span>{label}</span></span>;
  const canChange=action?.kind==='start' || !!taskHandoffAction(snapshot,branch);
  if (!snapshot.agents.length || (!agent && !canChange)) return <ProjectSpaceTaskOwner branch={branch}/>;
  const automatic=!!edit && !value;
  const hint=edit ? '自动判断是否分工，也可指定执行者' : canChange ? '选择后，点击播放执行' : '当前仅可查看执行者';
  return <div className="qps-agent-picker">
    <button type="button" className="qps-agent-trigger qps-task-owner" ref={trigger}
      aria-label={canChange ? "选择执行 Agent" : "查看执行 Agent"} aria-describedby={open&&!busy?panelId:undefined}
      aria-expanded={open&&!busy} disabled={busy} onClick={()=>setOpen(!open)}>
      {automatic ? <><Icon name="merge" size={15}/><span>自动安排</span></> : <><TaskAgentIcon agent={agent} tool={tool}/><span>{label}</span></>}<Icon name="chevron-down" size={12}/>
    </button>
    {open&&!busy && <div className="qps-agent-options">
      <p id={panelId}>{hint}</p>
      {edit && <>
        <button type="button" aria-pressed={automatic} onClick={()=>{select('');setOpen(false);trigger.current?.focus();}}>
          <Icon name="merge" size={16}/><span className="qps-agent-option-name">自动安排</span>{automatic && <Icon name="check" size={13}/>}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={()=>{setOpen(false);edit();}}>
          <Icon name="grip" size={16}/><span className="qps-agent-option-name">调整分工</span><Icon name="chevron-right" size={13}/>
        </button>
      </>}
      {Array.from(available,([id,name])=>{
        const candidate=snapshot.agents.find(row=>row.id===id);
        const selected=!automatic && id===effective;
        return <button type="button" key={id} aria-pressed={selected}
          disabled={!canChange} onClick={()=>{
          select(!edit && id===current?'':id);
          setOpen(false);
          trigger.current?.focus({preventScroll:true});
        }}>
          <TaskAgentIcon agent={candidate}/><span className="qps-agent-option-name">{name}</span>
          {selected && <Icon name="check" size={13}/>}
        </button>;
      })}
    </div>}
  </div>;
}

function TaskStatus({ branch }: { branch: ProjectBranch }) {
  const {label,running} = projectSpaceExecutionState(branch);
  const tone = isDiscarded(branch.task.manualClosure) ? 'neutral' : branch.tone === 'neutral' ? (running?'running':'pending') : branch.tone;
  return <span className="qps-task-status" role="status" data-tone={tone}>
    <i aria-hidden="true"/>{branch.taskStatus??(label==='未开始'?'待开始':label)}
  </span>;
}

function TaskOptions({children}:{children:ReactNode}) {
  // Close the popover before a confirmation takes focus. Its return target
  // must remain visible, even when the action lives in a collapsed menu.
  const trigger=useRef<HTMLElement>(null);
  return <details className="qps-task-options">
    <summary ref={trigger} aria-label="更多任务操作" title="更多任务操作">
      <span aria-hidden="true">•••</span>
    </summary>
    <div className="qps-task-options-panel" onClickCapture={event=>{
      if(!(event.target instanceof Element) || event.target.closest('button:enabled')?.parentElement!==event.currentTarget)return;
      event.currentTarget.closest('details')!.open=false;
      trigger.current?.focus({preventScroll:true});
    }}>{children}</div>
  </details>;
}

const activityLabels: Record<TaskActivityKind, { label: string; icon: IconName }> = {
  submission: { label: '提交任务', icon: 'send' },
  material: { label: '任务资料', icon: 'folder' },
  record: { label: '记录', icon: 'pencil' },
  reply: { label: '回复', icon: 'message' },
  delivery: { label: '成果', icon: 'box' },
  progress: { label: '进展', icon: 'chart' },
  receipt: { label: '回执', icon: 'inbox' },
  question: { label: '待回复', icon: 'help-circle' },
  failure: { label: '异常', icon: 'alert' },
  completion: { label: '完成', icon: 'check-circle' },
};

function ActivityHeading({ children }: { children?: ReactNode }) {
  return <h3><Icon name="list-bullets" size={14} />{children}</h3>;
}

const activityMarkdown: Components = {
  pre: FigureCode,
  h1: ActivityHeading, h2: ActivityHeading, h3: ActivityHeading,
  h4: ActivityHeading, h5: ActivityHeading, h6: ActivityHeading,
  p: ({children}) => <div className="qd-markdown-paragraph">{children}</div>,
  a: ReplyResourceLink,
  img: ({src,alt}) => typeof src==='string' && src ? <ReplyResourceImage src={src} alt={alt}/> : <>{alt}</>,
  table: ({ children }) => <div className="qps-reply-table" role="region" aria-label="任务成果表格" tabIndex={0}><table>{children}</table></div>,
};

function ActivityReplyBody({ text: raw }: { text: string }) {
  const text=taskOutputMarkdown(raw);
  // Older replies sometimes place several labelled options in a single paragraph.
  const alternatives = /(?<![^。！？；\n])[ \t]*(方案[ \t]*[A-Z0-9一二三四五六七八九十]+)[ \t]*[：:][ \t]*/gu;
  const options = [...text.matchAll(alternatives)];
  const markdown = options.length > 1 && !/^```|^~~~|^#{1,6} /m.test(text)
    ? text.replace(alternatives, '\n\n### $1\n\n')
    : text;
  return <div className="qps-reply-body"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeReplyPhotos]} components={activityMarkdown}
    urlTransform={safeResourceUrl}>{markdown}</ReactMarkdown></div>;
}

function ActivityList({snapshot,branch,events,prefix,openReport,cover,onMark,stream,part,replies,openReply,locate,clearLocate,recipient}:{
  recipient?:Agent;
  clearLocate:()=>void;
  replies:TaskReplyEdition[];openReply:(id:string)=>void;locate?:string;
  stream:ReturnType<typeof useTaskStream>;part?:'result'|'history';
  snapshot:Snapshot;branch:ProjectBranch;events:TaskActivity[];prefix:string;openReport:(id:string)=>void;cover?:string;onMark:(id:string)=>void
}) {
  const {api,refreshProjects}=useWorkdeck();
  const [busy,setBusy]=useState<string>(),[feedback,setFeedback]=useState('');
  const lock=useRef(false);
  const running=!part && stream.running;
  const [showPast,setShowPast]=useState(!!locate);
  const current=!part && replies.at(-1)?.current ? replies.at(-1) : undefined;
  const previous=part ? undefined : replies.at(current ? -2 : -1);
  const boundary=previous ? events.findIndex(event=>event.id===previous.activityId) : -1;
  const compact=!part && (running || !!current) && !showPast;
  const visible=compact ? events.filter((event,index)=>{
    if(event.retryable || event.status==='回执待核对')return true;
    if(index<=boundary || ['progress','receipt'].includes(event.kind))return false;
    if(event.kind==='reply' && event.relay)return event.id===current?.activityId;
    return event.id!=='brief' && !(event.kind==='material' && event.actor==='system');
  }) : events;
  const canExpand=!part && (running || !!current) && events.length>0;
  const feed=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const content=feed.current, panel=content?.parentElement;
    if (!content || !panel || part || showPast) return;
    if(!running && current && !locate) { panel.scrollTop=0; return; }
    let previousEnd = panel.scrollHeight - panel.clientHeight;
    // Keep the preceding answer fully visible on a short screen. Follow new
    // output when the user is already at the bottom.
    const keepSource=running && (!!previous || !!panel.querySelector('.qps-links'));
    panel.scrollTop = keepSource ? 0 : previousEnd;
    const observer = new ResizeObserver(() => {
      const end = panel.scrollHeight - panel.clientHeight;
      // Compare with the bottom before this resize. New messages already contribute to scrollHeight.
      if (panel.scrollTop >= Math.min(previousEnd, end) - 40 && (!keepSource || panel.scrollTop>0)) panel.scrollTop = end;
      previousEnd = end;
    });
    observer.observe(content);
    observer.observe(panel);
    return () => observer.disconnect();
  },[part,showPast,running,current?.id,previous?.id,locate]);
  useLayoutEffect(()=>{
    if(!locate || !showPast)return;
    const entry=document.getElementById(prefix+locate);
    entry?.focus({preventScroll:true});
    entry?.scrollIntoView({block:'center'});
  },[locate,prefix,showPast]);
  async function retry(inputId:string) {
    if(lock.current)return;
    lock.current=true;setBusy(inputId);setFeedback('');
    try {
      await sendProjectSpaceTaskInput(api,snapshot.project.id,branch.taskId,branch.itemId,inputId);
    }
    catch(error){setFeedback(error instanceof Error ? error.message : '发送未完成。');}
    finally{lock.current=false;setBusy(undefined);await refreshProjects().catch(()=>{});}
  }
  async function download(file:NonNullable<TaskActivity['files']>[number]){
    try{await downloadOutputFile(snapshot.project.id,file);}catch(error){setFeedback(error instanceof Error?error.message:'附件暂时无法下载。');}
  }
  return <div ref={feed} data-team-section={part}>
    {feedback&&<p role="status">{feedback}</p>}
    {canExpand && <div className="qps-round-index">
      <TaskRouteSummary branch={branch} replies={replies} open={openReply} running={running}/>
      <button type="button" className="qps-previous" aria-expanded={showPast} onClick={()=>{if(showPast)clearLocate();setShowPast(open=>!open)}}>
        <Icon name={showPast?'chevron-down':'chevron-right'} size={13}/>{showPast?'收起记录':'全部记录'} · {events.length}
      </button>
    </div>}
    {compact && previous && <TaskRoundTrail branch={branch} previous={previous} open={openReply}/>}
    {events.length ? !!visible.length && <ol className="qps-activity" aria-label={part==='history'?'此前的任务记录':'任务操作与结果'}>{visible.map(event=>{
      const agent=snapshot.agents.find(item=>item.id===event.agentId);
      const name=event.actor==='user'?'我':event.actor==='agent'?replyIdentity({agent,provider:event.tool})?.agent.name || event.tool || event.agentId || 'AI':'系统';
      const files=event.files??[];
      const {label,icon}=event.permission ? {label:'待授权',icon:'lock' as const} : activityLabels[event.kind];
      const showDetail=['progress','receipt','failure'].includes(event.kind);
      const edition=event.relay ? replies.find(r=>r.activityId===event.id) : undefined;
      const source=event.relay && !edition?.current ? undefined : event.replySource;
      const result=event.delivery?.result?.record;
      const imageFiles:MaterialFile[] = files.map(file=>({file,storage:snapshot.project.id,
        owner: result ? {kind:'result' as const,taskId:branch.taskId,itemId:branch.itemId,id:result.id}
          : {kind:'task' as const,taskId:branch.taskId,itemId:branch.itemId}})).filter(isBriefImage);
      const resultOutput=event.delivery?.artifact?.outputId || result?.outputId;
      const resultPictures=event.delivery?.artifact?.attachments || result?.attachments;
      const resultPicture=resultPictures?.find(file=>/\.(png|jpe?g|webp|gif)$/i.test(file.name));
      return <li key={event.id} id={prefix+event.id} data-kind={event.kind} tabIndex={-1}>
        <span className="qps-event-avatar" aria-hidden="true" data-actor={event.actor}>{event.actor==='agent'
          ? <ReplyAgent agent={agent} provider={event.tool} size={26}/>
          : event.actor==='user'?<Icon name={icon} size={14}/>:<Icon name="clock" size={14}/>}</span>
        <div className="qps-event-main"><header><strong>{name}</strong>{part==='result' ?
          <span className="qps-result-label">汇总结果</span> :
          !edition && <span className="qps-event-tag" data-kind={event.kind} title={event.title}><Icon name={icon} size={12}/>{label}</span>}
          {edition && <button type="button" className="qps-event-round" onClick={()=>openReply(edition.id)}>第 {edition.number} 轮回复<Icon name="chevron-right" size={12}/></button>}
          {event.at&&<time dateTime={event.at}>{formatInboxTime(event.at)||event.at}</time>}</header>
          {showDetail && event.title && <p className="qps-event-detail">{event.title}</p>}
          <div className="qps-event-content">
          <div className="qps-event-text">
          {event.body && (event.kind==='reply' || event.kind==='delivery'
            ? <><HtmlAnnotationScope scope={source && !branch.task.manualClosure ? resultAnnotationScope(snapshot.project.id,branch.taskId,branch.itemId,source.roundId) : undefined}
                source={source && {sessionId:source.sessionId,runId:source.runId}} onAdd={()=>onMark(event.id)}>
                {event.relay || standaloneHtml(event.body)!==undefined ? <ResultContent text={event.body} runId={event.runId}/> : <ActivityReplyBody text={event.body}/>}
                {event.relay && /<[a-z][^>]*>/i.test(event.body) && <details><summary>回复原文</summary><pre>{event.body}</pre></details>}
              </HtmlAnnotationScope>{event.kind==='delivery' && <TaskResultRouteMap text={event.body} links={result?.links}
              onInsert={routes=>insertProjectRouteInNote(snapshot,branch.taskId,branch.itemId,routes)}/>}</>
            : event.noteSource ? (event.body.length>360
              ? <details><summary>{resultExcerpt(event.body,105)}</summary><NoteExcerpt text={event.body} selection={event.noteSource.selection}/></details>
              : <NoteExcerpt text={event.body} selection={event.noteSource.selection}/>)
            : event.body.length>360
              ? <details><summary>{event.body.slice(0,105)}…</summary><p>{event.body}</p></details>
              : <p>{event.body}</p>)}
          </div>
          {event.status==='已收到回执' && <div className="qps-receipt-mark">
            <button type="button" aria-label="已收到回执" aria-describedby={prefix+event.id+'-receipt'} onClick={e=>e.currentTarget.focus()}><Icon name="check" size={13}/></button>
            <div className="qps-receipt-pop" role="tooltip" id={prefix+event.id+'-receipt'}><strong>已收到回执</strong>
              {event.receiptDetails?.map(({at,agentId,status},index)=><p key={index}>{snapshot.agents.find(row=>row.id===agentId)?.name || agentId} · {status}
                {at && <time dateTime={at}>{formatInboxTime(at)||at}</time>}</p>)}</div>
          </div>}
          </div>
          {!!imageFiles.length && <BriefAttachmentGallery files={imageFiles} renderFile={source=><MaterialFileBody source={source}/>}/>}
          {!!files.length&&<div className="qps-task-files">{files.map(file=><button type="button" key={file.id} onClick={()=>void download(file)}>
            <Icon name="attachment" size={14}/>{file.name}</button>)}</div>}
          {event.status && event.status!=='已收到回执' && <small className="qps-event-status">{event.status}</small>}
          {event.inputId&&event.retryable&&!branch.task.manualClosure&&!branch.task.completion&&branch.tone!=='done'&&
            <button type="button" className="qps-event-action" disabled={!!busy} onClick={()=>void retry(event.inputId!)}>{busy===event.inputId?'处理中…':'重新发送'}</button>}
          {event.delivery && (event.delivery.artifact || event.delivery.result?.record.outputId || event.delivery.result?.artifactId) &&
            <MediaRowButton className="qps-delivery-card" onClick={()=>openReport(event.delivery!.id)} aria-label={'查看任务成果：'+event.delivery.title}
              thumbnail={<span className="qps-delivery-thumb">{resultPicture && resultOutput ?
                <StoredPicture projectId={snapshot.project.id} outputId={resultOutput} file={resultPicture} alt="" thumbnailOnly/> :
                cover ? <img src={cover} alt=""/> : <Icon name="box" size={22}/>}</span>}
              trailing={<Icon name="chevron-right" size={15}/>}>
              <span className="qps-delivery-copy"><strong>{event.delivery.title}</strong>
                {(event.body || resultPictures?.length) ? <small>{event.body ? resultExcerpt(taskOutputMarkdown(event.body),90) : resultPictures!.length+' 个附件'}</small> : null}
              </span>
            </MediaRowButton>}
        </div>
      </li>;
    })}</ol>:!running && <p className="qps-task-empty">暂无任务操作记录。</p>}
    {running && <ProjectSpaceTaskStream key={stream.runId} branch={branch} stream={stream} recipient={recipient}/>}
  </div>;
}

function taskExecutionAction(snapshot: Snapshot, branch: ProjectBranch) {
  const {task,taskId,itemId,row}=branch;
  const session=row.session;
  if (isProjectSpaceTaskRunning(branch)) {
    const runtime=session?.runtime;
    return session?.status==='running' && runtime?.purpose==='execution' && runtime.projectId===snapshot.project.id &&
      runtime.taskId===taskId && runtime.workItemId===itemId && !session.linkedAsHistory
      ? {kind:'stop' as const,id:session.id} : undefined;
  }
  if (session && inboxPausedExecution(row)?.available) return {kind:'resume' as const,id:session.id};
  const admission=analysisAdmission(snapshot,task,row,itemId);
  if (admission.retrySession) return {kind:'retry' as const,id:admission.retrySession.id};
  const agentId=assignedAgent(snapshot,taskId,itemId);
  if (admission.mayStart) return {kind:'start' as const,id:agentId ?? ''};
}

function taskHandoffAction(snapshot:Snapshot,branch:ProjectBranch) {
  const {task,taskId,itemId,row}=branch;
  const session=row.session, runtime=session?.runtime;
  const unit=snapshot.collaboration?.tasks[taskKey(taskId,itemId)];
  if (!session || !runtime || session.origin!=='dispatch' || session.linkedAsHistory ||
      runtime.purpose!=='execution' || runtime.projectId!==snapshot.project.id ||
      runtime.taskId!==taskId || runtime.workItemId!==itemId || runtime.controlPending ||
      runtime.request || Object.keys(runtime.requests??{}).length ||
      !['acknowledged','rejected'].includes(session.dispatchPhase ?? '')) return;
  // A completed relay turn is still an open task. A real request must stay
  // with its source and cannot be treated as a completed response.
  if (session.status==='waiting_reply') {
    const reply=currentRelayReply(snapshot,taskId,itemId);
    if(reply?.session.id!==session.id || reply.confirmed)return;
  } else if(!['running','paused','failed','cancelled'].includes(session.status))return;
  const submissionId=pendingHandoffSubmission(snapshot,session);
  if (task.manualClosure || task.completion || unit?.archived ||
      ['done','cancelled'].includes(unit?.status ?? '') ||
      ((row.results.length>0 || unit?.status==='in_review') && !submissionId) ||
      unit?.dependencies.some(dependency=>!taskDependencyReady(snapshot,unit.key,dependency)) ||
      (runtime.handedOffTo && snapshot.sessions[runtime.handedOffTo]?.dispatchPhase!=='rejected')) return;
  return {kind:'handoff' as const,id:session.id,submissionId};
}

function selectedExecutionAction(snapshot:Snapshot,branch:ProjectBranch,agentChoice:string) {
  if (!agentChoice) return taskExecutionAction(snapshot,branch);
  const handoff=taskHandoffAction(snapshot,branch);
  if (handoff) return handoff;
  const action=taskExecutionAction(snapshot,branch);
  return action?.kind==='start' ? action : undefined;
}

function briefSetupPart(message:string) {
  return ['任务背景','验收方案','输出物'].find(label=>message.includes(label) && /^请先填写|中引用的成果/u.test(message));
}

function TaskExecutionButton({snapshot,branch,agentChoice,agents,onSetup,onExecuting,clearAgentChoice,editing}:{snapshot:Snapshot;agents:ReadonlyMap<string,string>;branch:ProjectBranch;editing:boolean;
  agentChoice:string;onExecuting:(busy:boolean)=>void;clearAgentChoice:()=>void;onSetup:(message:string,part?:string)=>void}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const command=api as typeof api & Partial<RuntimeCommands>;
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const [picking,pick]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const running=isProjectSpaceTaskRunning(branch);
  const action=selectedExecutionAction(snapshot,branch,agentChoice);
  const label=action?.kind==='handoff'?'使用新 Agent 执行':running?'暂停任务':action?.kind==='resume'?'恢复任务':action?.kind==='retry'?'重试任务':'启动任务';
  const recipient=action?.kind==='start' && !agentChoice && !agents.has(action.id) && !branch.task.scheduleDispatch &&
    !branch.task.noteWork && !branch.task.plannedAgentId && !branch.itemId ? agents.keys().next().value : action?.id;
  const available=api.mode==='live' && !!action && (!agentChoice || agents.has(agentChoice)) &&
    (action.kind!=='start'||agents.has(agentChoice||recipient||'')) &&
    (action.kind==='handoff' ? !!api.handoffSession : action.kind==='start' ? !!command.dispatchProjectTask : action.kind==='retry' ? !!api.retryDispatch : !!command.controlSession);
  async function run(confirmedScope?:string) {
    if (!available || pending.current || editing && !running) return;
    pending.current=true;
    setBusy(true);
    onExecuting(true);
    onSetup('');
    try {
      const fresh=(await api.listProjects()).find(project=>project.project.id===snapshot.project.id && !project.project.deletedAt);
      const current=fresh && buildProjectBranches(fresh).find(item=>item.taskId===branch.taskId && item.itemId===branch.itemId);
      const next=fresh && current && selectedExecutionAction(fresh,current,agentChoice);
      if (!next || next.kind!==action.kind || next.id!==action.id ||
          (next.kind==='handoff' && action.kind==='handoff' && next.submissionId!==action.submissionId))
        throw Error('任务或成果已更新，请重新选择执行 Agent。');
      if (agentChoice && !fresh.agents.some(agent=>agent.id===agentChoice))
        throw Error('所选 Agent 已移除，请重新选择。');
      if(next.kind==='start'&&!branch.itemId){
        if(parallelScope(fresh,current!.task)!==(confirmedScope??parallelScope(snapshot,branch.task)))
          throw Error('任务或素材已变化，请核对后再开始。');
        if(!confirmedScope&&await needsMaterialReview(fresh,current!.task)){
          pick(true);return;
        }
      }
      if (next.kind==='start' || next.kind==='retry') {
        if (next.kind==='start' && !recipient && !agentChoice) {
          onSetup('请选择执行 Agent。','agent');
          return;
        }
      }
      const result=next.kind==='handoff'
        ? await api.handoffSession(next.id,agentChoice,next.submissionId)
        : next.kind==='start'
        ? await command.dispatchProjectTask!(snapshot.project.id,branch.taskId,agentChoice || recipient!,branch.itemId,false,undefined,agentChoice?'single':'auto')
        : next.kind==='retry' ? await api.retryDispatch(next.id)
        : await command.controlSession!(next.id,next.kind);
      if (!result.ok) throw Error(result.message || '操作未成功。');
      clearAgentChoice();
      // The drawer already shows the current Agent and state. Keep any
      // separate notices (e.g. a reminder that could not be synced).
      if (!('dispatchReceipt' in result && result.dispatchReceipt)) {
        if (next.kind==='handoff' && result.message) onSetup(result.message);
        else if (result.message || next.kind==='stop') toast(result.message || '任务暂停请求已提交。');
      }
    } catch (cause) {
      const message=cause instanceof Error ? cause.message : '操作未成功。';
      onSetup(message,briefSetupPart(message));
    } finally {
      try { await refreshProjects(); } catch { toast('任务状态暂未刷新。','error'); }
      pending.current=false;
      setBusy(false);
      onExecuting(false);
    }
  }
  if(!action && branch.started && !busy && !picking)return null;
  const text=action?.kind==='handoff'?'转交并执行':action?.kind==='retry'?'重试任务':!branch.started&&action?.kind==='start'?'开始任务':undefined;
  return <><button ref={trigger} className="qps-task-execution" data-start={text?true:undefined} type="button" aria-label={label}
    title={available?label:api.mode!=='live'?'请在已连接 Agent 的桌面端操作':'当前状态下不可操作'}
    disabled={busy || !available || editing && !running} aria-busy={busy || undefined} onClick={()=>void run()}>
    <Icon name={running && action?.kind!=='handoff'?'pause':'play'} size={16}/>{text&&<span>{text}</span>}
  </button>
    {picking&&<SavedTaskMaterialPicker project={snapshot} task={branch.task} view="start" returnFocus={trigger} close={()=>pick(false)} after={scope=>void run(scope)}/>}
  </>;
}

function TaskAcceptanceButton({snapshot,branch,reportTab,reportId,selectedArtifact,onError,replyOnly}:{
  replyOnly?:boolean;
  snapshot:Snapshot;branch:ProjectBranch;reportTab:boolean;reportId?:string;selectedArtifact?:string;onError:(text:string)=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const key=taskKey(branch.taskId,branch.itemId);
  const ledger=snapshot.collaboration;
  const submission=ledger?.submissions.find(row=>row.key===key && row.id===ledger.tasks[key]?.latestSubmissionId);
  const report=useMemo(()=>reportTab ? selectedTaskReport(projectSpaceTaskReports(snapshot,branch.taskId,branch.itemId),reportId) : undefined,
    [reportTab,snapshot,branch.taskId,branch.itemId,reportId]);
  const artifactId=reportTab ? report?.record.artifactId ?? report?.delivery.artifact?.id : selectedArtifact ?? submission?.artifactId;
  const view=deliveryReview(snapshot,replyOnly?undefined:artifactId);
  const reply = !selectedArtifact && (!reportTab || !report) && (replyOnly || !view?.reviewable) && (replyOnly || branch.task.parallel || branch.node.query || branch.status==='回复待确认' || branch.status.startsWith('已确认回复')) ? currentRelayReply(snapshot,branch.taskId,branch.itemId) : undefined;
  if (isDiscarded(branch.task.manualClosure) || replyOnly && !reply) return null;
  const interrupted=!branch.itemId && !view?.reviewable && interruptedDispatch(snapshot,branch.taskId);
  if (interrupted) return <TaskReplyActions project={snapshot} taskId={branch.taskId} interrupted={interrupted} surface="task" onError={onError}/>;
  if (reply) return <TaskReplyActions project={snapshot} taskId={branch.taskId} itemId={branch.itemId}
    reply={reply} surface="task" onError={onError}/>;
  const disabled=busy || !!branch.task.manualClosure || !view?.reviewable;
  async function accept() {
    if (disabled || lock.current || !artifactId) return;
    lock.current=true;
    setBusy(true);
    onError('');
    try {
      const result = await api.collaborate(directAcceptanceCommand(snapshot,artifactId,'',[],true));
      if (!result.ok) throw Error(result.message || '确认未成功，请重试。');
      toast('已验收通过');
    } catch(cause) {
      onError(cause instanceof Error ? cause.message : '验收未成功，请重试。');
    } finally {
      await refreshProjects().catch(()=>toast('任务状态暂未刷新。','error'));
      lock.current=false;
      setBusy(false);
    }
  }
  return <button className="qps-task-accept" type="button" disabled={disabled} aria-busy={busy || undefined}
    title={branch.task.manualClosure?'任务已结束':view?.reason || (view?'验收当前成果 v'+view.artifact.version:'暂无待验收成果')}
    data-activity-control="action.accept" onClick={()=>void accept()}>
    <Icon name="check-circle" size={15}/>{busy?'验收中…':view?.accepted?'已验收':view?.reviewable && view.submission?.unresolved.length?'按现状验收':'验收'}
  </button>;
}

export function ProjectSpaceTaskDrawer({ snapshot, branch, run, onClose,ask:askProject,cover,notes,openNote,schedules=[],openSchedule,openGuide,decision,pendingReviewReply,initialTab=0,initialReportId,initialReplyId,openTask,back,recordActions,management,managementArtifact }: Pick<Props,'snapshot'> & {
  notes:Pick<import('../../src/data/knowledgeNotes').KnowledgeNote,'id'|'title'>[];openNote:(id:string,todoId?:string)=>void;
  schedules?:import('../../src/data/projections/taskSchedule').TaskSchedule[];openSchedule?:(key:string,at:number)=>void;
  openGuide?:(key:string)=>void;
  decision?:ReturnType<typeof taskReviewFollowUp>;
  pendingReviewReply?:boolean;
  initialReplyId?:string;openTask:(target:TaskLinkTarget,from:{tab:number;replyId?:string;resultId?:string})=>void;back?:()=>void;
  ask?:()=>void;
  management?:ReactNode; managementArtifact?:string; recordActions?: ReactNode; initialTab?:number; initialReportId?:string; branch: ProjectBranch; run?: AnalysisTaskRun; onClose: () => void; cover?:string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const labels = ['进展记录', '任务成果', '目标与验收', '任务处理'];
  const tabIcons:IconName[]=['chart','box','list-bullets','sliders'];
  const stream=useTaskStream(branch);
  const [selectedTab, setActive] = useState(()=>stream.running && !initialReportId && !initialReplyId && initialTab===1 ? 0 : initialTab);
  const replies=useMemo(()=>taskReplyHistory(snapshot,branch.taskId,branch.itemId),[snapshot,branch.taskId,branch.itemId]);
  const reports=useMemo(()=>projectSpaceTaskReports(snapshot,branch.taskId,branch.itemId),[snapshot,branch.taskId,branch.itemId]);
  const resultCount=replies.length+reports.length;
  const [replyId,selectReply]=useState(initialReplyId);
  const [locate,setLocate]=useState<string>();
  const [followUp,setFollowUp]=useState<FollowUpDraft>();
  function follow(reply?:TaskReplyEdition,draft?:TaskInputDraft,parallel?:boolean) {
    const source=schedules.find(s=>!s.inherited&&s.primary);
    setFollowUp({taskId:branch.taskId,itemId:branch.itemId,title:branch.title,subprojectId:branch.task.subprojectId,reply,draft,parallel,
      schedule:source?{when:source.when,inNote:!!source.slot.noteId}:undefined});
  }
  const failedDispatch=!branch.itemId&&interruptedDispatch(snapshot,branch.taskId);
  const started=branch.started||stream.running||!!initialReportId||!!failedDispatch||!!replies.length||!!reports.length||!!initialReplyId;
  const pinnedReply=!branch.itemId&&currentRelayReply(snapshot,branch.taskId);
  const hasDiscardAction=!!failedDispatch || (pinnedReply && !pinnedReply.confirmed);
  const tabs=[2,...(started?[0,1]:[]),...(management?[3]:[])];
  const active=tabs.includes(selectedTab)?selectedTab:started?0:2;
  // Once the reader opens a reply, a late receipt must not replace the
  // article or silently retarget the confirmation button under their pointer.
  useLayoutEffect(()=>{
    if(active===1 && !replyId && !reports.length && replies.length)selectReply(replies.at(-1)!.id);
  },[active,replies,reports.length,replyId]);
  const [setupMessage,setSetupMessage]=useState('');
  const edits=useBriefGuard();
  const dismiss=()=>edits.leave(onClose);
  const [agentChoice,setAgentChoice]=useState('');
  const [editingPlan,setEditingPlan]=useState(false);
  const [executing,setExecuting]=useState(false);
  const selectedAgent=agentChoice && branch.started && (agentChoice===executionAgent(snapshot,branch) ||
    !executing && !selectedExecutionAction(snapshot,branch,agentChoice)) ? '' : agentChoice;
  function setup(message:string,part?:string) {
    setSetupMessage(message);
    if (!part) return;
    if (part!=='agent') setActive(2);
    requestAnimationFrame(()=>{
      const label=part==='agent'?'选择执行 Agent':'编辑'+part;
      const control=dialog.current?.querySelector<HTMLElement>('[aria-label="'+label+'"]');
      control?.focus();
    });
  }
  const [reportId,setReportId]=useState(initialReportId);
  const openLinkedTask=(target:TaskLinkTarget)=>openTask(target,{
    tab:active,replyId:active===1 ? replyId:undefined,resultId:reportId,
  });
  const sizing=useTaskDrawerWidth();
  const recordModal=!!recordActions;
  const [wideRecord,setWideRecord]=useState(false);
  const expanded=recordModal ? wideRecord : sizing.width>sizing.defaultWidth;
  const prefix=title+'-activity-';
  const openReport=(id:string)=>{selectReply(undefined);setReportId(id);setActive(1);};
  const openReply=(id:string)=>{selectReply(id);setActive(1);requestAnimationFrame(()=>document.getElementById(title+'-panel')?.focus({preventScroll:true}));};
  const openRecord=(id:string)=>{setLocate(id);setActive(0);};
  const readingReply=active!==1 ? undefined : (replyId ? replies.find(reply=>reply.id===replyId) : !reports.length ? replies.at(-1) : undefined);
  const readOnlyReply=active===1 && (!!replyId || !reports.length && replies.length>0) && !readingReply?.current ||
    active===0 && !!locate && replies.some(r=>r.activityId===locate && !r.current);
  const { task, item, row } = branch;
  const action=!item&&task.brief?.outcomeAction;
  const {available,defaultId,runtime}=useTaskAgents(snapshot);
  const [plan,setPlan]=useState<ParallelPlan>();
  const [picking,pick]=useState<MaterialView>();
  const prepare=!item&&canPrepareMaterials(snapshot,task);
  function editParallel(){
    const lead=selectedAgent || executionAgent(snapshot,branch) || defaultId;
    setSetupMessage('');
    setPlan(newParallelPlan(available,lead));
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('.qd-parallel-edit .qf-agent')?.focus({preventScroll:true}));
  }
  const team=!item && task.parallel;
  const [moreTaskControls,setMoreTaskControls]=useState(false);
  const resultSession=team && team.merge && snapshot.sessions[team.merge.sessionId];
  const collecting=!!resultSession && ['pending','queued','running'].includes(resultSession.status) &&
    resultSession.dispatchPhase!=='unknown' && !resultSession.runtime?.disconnected;
  const teamResult=team && currentRelayReply(snapshot,task.id);
  const pendingTeam=team && (!team.merge || collecting) && !task.manualClosure && !task.completion;
  const mayPlan=(available.size>1 || !!plan) && !item && !team && !!runtime.runParallelTask && !needsSplitReview(snapshot,task) &&
    taskExecutionAction(snapshot,branch)?.kind==='start' && !parallelTaskIssue(snapshot,task,true);
  const editPlan=mayPlan && plan;
  const planEntry=useRef(false);
  const requestPlan=(direct=false)=>{
    planEntry.current=direct;
    void needsMaterialReview(snapshot,task).then(review=>review?pick('parallel'):editParallel(),
      ()=>setSetupMessage('读取素材失败，请重新核对。'));
  };
  const showProgress=()=>{
    setLocate(undefined);
    setActive(0);
    requestAnimationFrame(()=>document.getElementById(title+'-tab-0')?.focus());
  };
  const closePlan=()=>{
    setPlan(undefined);
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLButtonElement>(planEntry.current?'.qh-follow-team':'.qps-agent-trigger')?.focus());
  };
  const planning=planningTask(snapshot,task.id,item?.id), deadline=planning.end;
  const handoff=!team && taskHandoffAction(snapshot,branch);
  const canTransfer=handoff && row.session && !['running','waiting_reply'].includes(row.session.status) && Array.from(available.keys()).some(id=>id!==row.session!.agentId);
  const predecessor=row.session?.runtime?.predecessorSessionId;
  const tookOver=!team && row.session?.runtime?.automaticHandoff && row.session.dispatchPhase==='acknowledged' &&
    predecessor && snapshot.sessions[predecessor]?.runtime?.handedOffTo===row.session.id && snapshot.sessions[predecessor].agentId;
  const transferIssue=task.routing?.pause?.sessionId===row.session?.id && task.routing?.pause?.message;
  const takingOver=canTransfer && !transferIssue && task.routing?.pool.length && handoffFailure(row.session,task.routing);
  const switchTo=async(target:string)=>{
    if (!handoff || executing || !runtime.handoffSession) return;
    setExecuting(true);
    setSetupMessage('');
    try {
      const receipt=await runtime.handoffSession(handoff.id,target,handoff.submissionId);
      await refreshProjects();
      if(!receipt.ok) throw Error(receipt.message||'请核对接手状态。');
      setAgentChoice('');
      if (!receipt.dispatchReceipt && receipt.message) setSetupMessage(receipt.message);
      showProgress();
    } catch(error) {setSetupMessage(error instanceof Error?error.message:'请核对接手状态。');}
    finally {setExecuting(false);}
  };
  const scope=taskKey(task.id,item?.id);
  const activity=useMemo(()=>projectSpaceTaskActivity(snapshot,task.id,item?.id),[snapshot,task.id,item?.id]);
  const {events,ask}=useTaskQuestions(JSON.stringify([snapshot.project.id,branch.key]),activity);
  // Promote only the exact current public reply. Keep the original event
  // renderer and identities for annotations, resources and earlier rounds.
  const finalEvent=teamResult && events.find(event=>event.replySource?.sessionId===teamResult.session.id &&
    event.replySource.roundId===teamResult.round.id);
  const renderActivity=(rows:TaskActivity[],part?:'result'|'history')=><ActivityList stream={stream}
    recipient={available.has(selectedAgent) ? snapshot.agents.find(a=>a.id===selectedAgent) : undefined}
    key={branch.key} snapshot={snapshot} branch={branch} events={rows} prefix={prefix} onMark={setMarkedEvent}
    openReport={openReport} cover={cover} part={part} replies={replies} openReply={openReply} locate={locate} clearLocate={()=>setLocate(undefined)}/>;

  const [markedEvent,setMarkedEvent]=useState<string>();
  const annotatable=activity.filter(event=>event.replySource && (!event.relay || replies.some(r=>r.current && r.activityId===event.id)));
  const replySource = (annotatable.find(event=>event.id===markedEvent) ?? annotatable.at(-1))?.replySource;
  const composerScope = replySource && !branch.task.manualClosure ? resultAnnotationScope(snapshot.project.id,task.id,item?.id,replySource.roundId) : undefined;


  const {api,openSourceSession,refreshProjects} = useWorkdeck();
  const completesReply=pinnedReply && canCompleteReply(snapshot,task.id,pinnedReply,api.mode==='live');
  const ledgerTask=snapshot.collaboration?.tasks[taskKey(branch.taskId,branch.itemId)];
  const currentClaim = ledgerTask?.activeRunId ? snapshot.collaboration?.runs[ledgerTask.activeRunId] : undefined;
  const candidate = row.session?.runtime?.relay ? row.session : currentClaim ? (currentClaim.sessionId ? snapshot.sessions[currentClaim.sessionId] : undefined) : row.session;
  const requestSession = candidate && ['pending','queued','running','waiting_reply','waiting_permission'].includes(candidate.status) && !candidate.linkedAsHistory &&
    candidate.runtime?.runId && candidate.runtime.projectId === snapshot.project.id && candidate.runtime.taskId === branch.taskId &&
    candidate.runtime.workItemId === branch.itemId && (candidate.runtime.relay || !candidate.runtime.collaboration || candidate.runtime.collaboration.runId === ledgerTask?.activeRunId)
    ? candidate : undefined;
  const hasRequest=requestSession?.runtime?.requests ? Object.keys(requestSession.runtime.requests).length>0 : !!requestSession?.runtime?.request;
  const personal=!team&&!item&&!started&&task.owner==='me'&&!selectedAgent&&!executionAgent(snapshot,branch)&&
    !task.noteWork&&!task.sessionIds.length&&!branch.task.manualClosure&&branch.tone!=='done';
  const pendingReview=pendingReviewSubmission(snapshot,taskKey(branch.taskId,branch.itemId));
  const issue=row.session?.runtime?.relay ? row.session.failure : ledgerTask?.blockReason || branch.row.problem || (branch.tone==='interrupted' ? branch.detail : undefined);
  const needsAttention=!!issue && branch.tone!=='done' && !branch.task.manualClosure &&
    (ledgerTask?.status==='blocked' || branch.row.group==='attention' || branch.tone==='interrupted');
  const rejectedEvidence=issue?.includes('验收方案执行记录');
  const showingReturn=active===2 && decision?.kind==='returned' && row.attention?.returned &&
    row.attention.itemId===branch.itemId && !ledgerTask?.blockReason && !row.session?.failure;
  const showAttention=!showingReturn && !canTransfer && !pendingTeam && needsAttention && !pendingReview && !hasRequest && (active!==3 || rejectedEvidence);
  const duplicateIssue=showAttention && issue && plainDeliveryIssue(issue)===plainDeliveryIssue(setupMessage);
  const readyToSubmit=active===0 && pinnedReply && pinnedReply.confirmed && confirmedDeliveryReply(snapshot,branch.taskId);
  const submit=(active===2||active===1 && !readOnlyReply||readyToSubmit)&&!pendingTeam&&!task.manualClosure&&!task.completion&&!stream.running&&
    <TaskOutputButton taskId={branch.taskId} itemId={branch.itemId} projectId={snapshot.project.id} disabled={edits.blocked}
      reviewId={active===2&&decision&&decision.kind!=='accepted'&&decision.editable?decision.review.id:undefined}/>;
  const path=pathLabel(taskScope(snapshot,task))+(branch.parentTitle?' / '+branch.parentTitle:'');
  const teamContext=active===0 && (pendingTeam || !!finalEvent);
  const reviewNotice=active===2 && decision && !stream.running;
  const noteLinks=(!!notes.length||!!schedules.length) && <nav className="qnc-task-notes" aria-label="关联笔记">
    {openSchedule&&schedules.map(({slot,when,status,inherited})=><button type="button" key={slot.key}
      title={slot.title+' · '+status} onClick={()=>edits.leave(()=>openSchedule(slot.key,slot.at))}>
      <Icon name="calendar" size={14}/><span>{inherited?'前置日程':'日程'} · {when}</span>
    </button>)}
    {schedules.filter(s=>s.slot.noteId&&s.note!==undefined).map(({slot,note,inherited})=>
      <button type="button" key={'source:'+slot.key} title={note+' · '+slot.title}
        onClick={()=>edits.leave(()=>openNote(slot.noteId!,slot.todoId))}>
        <Icon name="document" size={14}/><span>帮你记 · {inherited?'前置任务原文':'日程原文'}</span>
      </button>)}
    {notes.filter(n=>!schedules.some(s=>s.slot.noteId===n.id)).map(n=><button key={n.id} type="button" title={n.title} onClick={()=>edits.leave(()=>openNote(n.id))}>
      <Icon name="document" size={14}/><span>关联笔记《{n.title||'未命名笔记'}》</span><Icon name="arrow-right" size={13}/>
    </button>)}
  </nav>;
  const utilities=<div className="qps-task-utilities">
    <SaveTaskToLibrary projectId={snapshot.project.id} taskId={task.id} itemId={item?.id}/>
    {!item && !personal && !completesReply && <TaskDispositionButton key={task.id} snapshot={snapshot} taskId={task.id}
      action={branch.tone==='done'?'reopen':'complete'} disabled={executing||edits.blocked}/>}
    <TaskOptions>
      {!item && branch.tone!=='done' && !hasDiscardAction && <TaskDispositionButton snapshot={snapshot} taskId={task.id}
        disabled={executing||edits.blocked} onSaved={onClose}/>}
      <DeleteWorkButton projectId={snapshot.project.id} taskId={task.id} workItemId={item?.id} title={branch.title} menuItem/>
    </TaskOptions>
  </div>;
  return createPortal(<><ModalDialog dialogRef={dialog} className="qps-task-drawer" data-parallel={editPlan?'edit':pendingTeam?'active':team?'merged':undefined} data-executing={stream.running || undefined} data-home-record-modal={recordModal || undefined} data-wide={recordModal && wideRecord || undefined} style={recordModal ? undefined : {width:sizing.width}} aria-labelledby={title}
    busy={!!editPlan && executing} dismissOnBackdrop onBackdropDismiss={editPlan ? closePlan : dismiss}
    onDismiss={()=>{
      if (editPlan) closePlan();
      else if (active !== 1 || !expanded) dismiss();
      else if (recordModal) setWideRecord(false);
      else sizing.setWidth(sizing.defaultWidth);
    }}>
    {editPlan ? <ParallelTaskSetup snapshot={snapshot} task={task} titleId={title} name={branch.title} agents={available}
      plan={editPlan} change={setPlan} busy={executing} setBusy={setExecuting} close={closePlan}
      started={()=>{setPlan(undefined);setAgentChoice('');showProgress();}}/> : <>
    {!recordModal && <TaskDrawerResize drawer={dialog} {...sizing} label="调整任务面板宽度"/>}
    <header className="qps-task-drawer-head" role="region" aria-label="任务详情">
      <div className="qps-task-location qd-detail-titlebar">
        <DialogCloseButton autoFocus label="关闭任务面板" onClick={dismiss}/>
        {back&&<button type="button" className="qps-go-back" aria-label="返回上一项任务" onClick={()=>edits.leave(back)}>
          <Icon name="chevron-left" size={14}/>返回</button>}
        <span className="qps-task-path" title={path}><Icon name="folder" size={15}/><span>{path}</span></span>
        {askProject&&<button type="button" className="qdt-ask-task" aria-label="问这项任务" title="问这项任务" onClick={()=>edits.leave(askProject)}>
          <Icon name="message" size={15}/><span>问这项任务</span>
        </button>}
        {!team && utilities}
        {team && <div className="qd-team-meta">
          <TaskStatus branch={branch}/>
          {active!==0 && <button type="button" onClick={showProgress} aria-label="查看并行分工"><Icon name="merge" size={15}/>{team.members.length} 份分工</button>}
          <button type="button" aria-label="任务设置" title="任务设置" aria-expanded={moreTaskControls}
            onClick={()=>setMoreTaskControls(value=>!value)}><Icon name="sliders" size={17}/></button>
        </div>}
      </div>
      <div className="qps-task-title-line">
        <h2 id={title} tabIndex={-1}>{branch.title}</h2>
        {started&&!pendingTeam&&!readOnlyReply&&(!teamResult||moreTaskControls)&&!(decision&&active===2)&&<TaskAcceptanceButton snapshot={snapshot} branch={branch} replyOnly={!!readingReply} reportTab={active===1 && !readingReply} reportId={reportId} selectedArtifact={active===3?managementArtifact:undefined} onError={setSetupMessage}/>}
        {personal&&<TaskDispositionButton snapshot={snapshot} taskId={task.id} action="complete" disabled={executing||edits.blocked}/>}
        {!personal&&(!pendingTeam||collecting) && !teamResult && !isDiscarded(task.manualClosure) && <TaskExecutionButton key={branch.key} agents={available} editing={edits.blocked} snapshot={snapshot} branch={branch} agentChoice={selectedAgent} onExecuting={setExecuting} clearAgentChoice={()=>setAgentChoice('')} onSetup={setup}/>}
      </div>
      {(!team || moreTaskControls) && <div className="qps-task-facts">
        {!team && <TaskStatus branch={branch}/>}
        <div className="qd-header-controls" role="group" aria-label="执行与排期">
          {!team && <TaskAgentPicker key={branch.key} available={available} snapshot={snapshot} branch={branch} value={selectedAgent}
            busy={executing||edits.blocked} select={next=>{setAgentChoice(next);setSetupMessage('');if(next && readOnlyReply)showProgress();}}
            edit={mayPlan?requestPlan:undefined}/>}
          {mayPlan&&<ParallelEntry agents={available} busy={executing||edits.blocked} open={()=>requestPlan(true)}/>}
          <button type="button" aria-label={'编辑排期：'+branch.title} onClick={()=>setEditingPlan(true)}>
            <Icon name="calendar" size={15}/>{deadline ? <time dateTime={deadline}>{deadline} 截止</time> : '排期'}
          </button>
        </div>
        <TaskPriorityStatus snapshot={snapshot} taskId={task.id} itemId={item?.id}/>
        {team && utilities}
      </div>}
      {teamContext && noteLinks}
    </header>
    {picking&&<SavedTaskMaterialPicker key={branch.key} project={snapshot} task={task} view={picking} close={()=>pick(undefined)}
      after={picking==='parallel'?editParallel:undefined}/>}
    {editingPlan && <ProjectSpacePlanning branch={branch} onClose={()=>setEditingPlan(false)}/>}
    {!hasRequest && !team && <TaskCardConfirmation snapshot={snapshot} taskId={task.id} itemId={item?.id}/>}
    {requestSession && active!==3 && <ActivityReply key={requestSession.runtime?.runId} requestsOnly projectDialog
      session={requestSession} snapshot={snapshot} onOpen={()=>openSourceSession(requestSession.id)}/>}
    {edits.notice}
    {setupMessage && !duplicateIssue && <p className="qps-task-issue" role="status">{plainDeliveryIssue(setupMessage)}</p>}
    {!!pendingReview?.unresolved.length && <details className="qps-task-issue qi-review-remaining" open>
      <summary>这版还缺什么 · {pendingReview.unresolved.length}</summary>
      <ul>{pendingReview.unresolved.map((item,i)=><li key={i}>{plainDeliveryIssue(item)}</li>)}</ul>
      {publicResearchStatus(snapshot,pendingReview) && <p>{publicResearchStatus(snapshot,pendingReview)}</p>}
    </details>}
    {tookOver && !transferIssue && !task.manualClosure && !task.completion && !row.session?.failure && active===0 &&
      <p className="qf-transfer-receipt" role="status"><Icon name="merge" size={14}/>
        {snapshot.agents.find(a=>a.id===tookOver)?.name||tookOver} {predecessor && quotaExhausted(snapshot.sessions[predecessor])?'额度用完':'执行中断'}，{snapshot.agents.find(a=>a.id===row.session?.agentId)?.name||'Agent'} 已自动接手
      </p>}
    {!!takingOver && !hasRequest && <p className="qps-task-issue" role="status">{quotaExhausted(row.session)?'额度已用完':'执行中断'}，正在核对进度并寻找可接手的 Agent…</p>}
    {canTransfer && !takingOver && row.session && !hasRequest && <section className="qf-takeover">
      <div><strong>{snapshot.agents.find(a=>a.id===row.session!.agentId)?.name||'Agent'} {quotaExhausted(row.session)?'额度已用完':'已中断'}</strong>
        <p>{transferIssue||'接手时会带上原任务、公开进展和项目记忆。'}</p></div>
      <TaskHandoff agents={available} identities={snapshot.agents} busy={executing||edits.blocked} session={row.session}
        value={selectedAgent} onChange={id=>{setAgentChoice(id);setSetupMessage('');}} transfer={id=>void switchTo(id)}/>
    </section>}
    {!canTransfer && transferIssue && !pendingTeam && <p role="status" className="qps-task-issue">{transferIssue}</p>}
    {showAttention && <section className="qps-task-issue" role="status" aria-label="任务遇阻提示">
      <strong>{rejectedEvidence?'成果未入库':'任务需要处理'}</strong>
      <p>{issue && plainDeliveryIssue(rejectedEvidence ? issue.replace(/^成果未入库[：:]\s*/,'') : issue)}</p>
      {rejectedEvidence && <button type="button" onClick={()=>setActive(2)}>查看验收标准 <Icon name="arrow-right" size={12}/></button>}
      {rejectedEvidence && <button type="button" onClick={()=>{
        setActive(0);
        requestAnimationFrame(()=>dialog.current?.querySelector('textarea')?.focus());
      }}>补充要求并发给 AI <Icon name="arrow-right" size={12}/></button>}
    </section>}
    <div className="qps-task-tabs" role="tablist" aria-label="任务详情" hidden={tabs.length===1}>
      {tabs.map((index,pos) => <button type="button" key={index} id={title+'-tab-'+index} role="tab"
        aria-selected={active===index} tabIndex={active===index?0:-1} aria-controls={title+'-panel'}
        aria-description={index===1 && resultCount ? replies.length+' 条回复，'+reports.length+' 份正式交付' : undefined}
        onClick={() => {if(index!==active)edits.leave(()=>{setLocate(undefined);setActive(index);})}} onKeyDown={event => {
          const next = {ArrowLeft:(pos+tabs.length-1)%tabs.length, ArrowRight:(pos+1)%tabs.length, Home:0, End:tabs.length-1};
          if (!(event.key in next) || event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          const nextIndex = tabs[next[event.key as keyof typeof next]];
          if(nextIndex!==active)edits.leave(()=>{
            setLocate(undefined);setActive(nextIndex);
            document.getElementById(title+'-tab-'+nextIndex)?.focus();
          });
        }}><Icon name={tabIcons[index]} size={16}/>{labels[index]}{index===1 && resultCount>0 && <span aria-hidden="true" className="qps-total" data-count={resultCount}/>}</button>)}
    </div>
    <div key={active} className="qps-task-drawer-body" data-team-progress={!!pendingTeam && active===0 || undefined} id={title+'-panel'} role="tabpanel" tabIndex={0} aria-label={tabs.length===1?labels[active]:undefined} aria-labelledby={tabs.length>1?title+'-tab-'+active:undefined}>
      <TaskConnections branch={branch} open={target=>edits.leave(()=>openLinkedTask(target))}/>
      {action&&(active===0||active===2)&&<details className="qoa-source">
        <summary>来自《{action.report}》 · {action.section}</summary>
        <blockquote>{action.quote}</blockquote>
        {openGuide&&<button type="button" onClick={()=>openGuide(action.key)}>定位到成果笔记 <Icon name="arrow-right" size={13}/></button>}
      </details>}
      {!teamContext && <div className="qps-task-context">
        {noteLinks}
        {recordActions}
        {!reviewNotice && submit}
      </div>}
      {reviewNotice
        ? <TaskReviewNotice key={decision.review.id} projectId={snapshot.project.id} decision={decision}
            pendingReply={pendingReviewReply}
            open={()=>edits.leave(()=>openReport(decision.artifact.id))}>
            {pendingReviewReply&&management&&decision.kind==='returned'&&!decision.supplement
              ? <button type="button" className="qd-btn" onClick={()=>edits.leave(()=>{
                  setActive(3);
                  requestAnimationFrame(()=>document.getElementById(title+'-tab-3')?.focus());
                })}>前往重试发送<Icon name="arrow-right" size={14}/></button>
              : submit}
          </TaskReviewNotice>
        : teamContext && submit}
      {active===3 && management}
      {active===0 && finalEvent && renderActivity([finalEvent],'result')}
      {active===0 && team && <ParallelTaskPanel snapshot={snapshot} task={task}
        history={finalEvent && events.length>1 ? renderActivity(events.filter(event=>event!==finalEvent),'history') : undefined}
        related={(pendingTeam || finalEvent) && recordActions} renderReply={text=><ActivityReplyBody text={text}/>}/>}
      {active===0 && !pendingTeam && !finalEvent && renderActivity(events)}
      {active===1 && <ProjectSpaceTaskReport branch={branch} reportId={reportId} select={setReportId}
        reports={reports} replies={replies} replyId={replyId} selectReply={selectReply}
        running={stream.running || !!pendingTeam} showProgress={showProgress} follow={reply=>follow(reply)} expanded={expanded} toggle={recordModal ? ()=>setWideRecord(wide=>!wide) : sizing.max>sizing.defaultWidth ? ()=>sizing.setWidth(expanded?sizing.defaultWidth:sizing.max) : undefined} openRecord={openRecord}/>}
      {active===2 && <article className="qps-report qps-criteria-report" aria-label="任务验收标准">
        <div className="qps-report-body">
          {personal&&<PersonalProgress key={JSON.stringify([snapshot.project.id,task.id])} snapshot={snapshot} task={task}/>}
          <BriefChanges.Provider value={edits.context}><TaskBriefCards drawer={{title:branch.title,started}} snapshot={snapshot} task={task} item={item} row={row} run={run} foldDefaults={personal}
            materials={!item&&(prepare||task.brief?.preparation)&&<SavedTaskMaterialRow
              project={snapshot} task={task} busy={executing} open={prepare?pick:undefined}/>}
            renderCriteria={criteria=><ProjectSpaceCriteria criteria={criteria} scope={scope} projectId={snapshot.project.id} projectName={snapshot.project.name}/>}/></BriefChanges.Provider>
        </div>
      </article>}
    </div>
    {active===0 && !pendingTeam && <HtmlAnnotationScope scope={composerScope} source={replySource && {sessionId:replySource.sessionId,runId:replySource.runId}}><ProjectSpaceTaskComposer key={branch.key} branch={branch} ask={ask}
      follow={(draft,parallel)=>follow(replies.at(-1),draft,parallel)} planAgents={runtime.runParallelTask ? available : undefined}
      hasReply={!!replies.length} running={stream.running} selectedAgent={available.has(selectedAgent) ? selectedAgent : undefined} pendingAgentChange={!!selectedAgent && !mayPlan || executing} onSetup={message=>{
      const part=briefSetupPart(message);
      if (part) setup(message,part);
    }}/></HtmlAnnotationScope>}
    </>}
  </ModalDialog>{edits.confirmation}
  {followUp && <HomeTaskDialog projects={[snapshot]} initialProject={snapshot.project.id} projectLocked followUp={followUp}
    initialTitle={followUp.draft?.text??''} onClose={()=>setFollowUp(undefined)}
    onCreated={id=>{
      if (followUp.draft) {
        try {clearTaskInputDraft(localStorage,taskDraftKey(branch),followUp.draft);} catch { /* Preserve newer drafts. */ }
      }
      openLinkedTask({taskId:id});
    }}/>}
  </>,document.body);
}
