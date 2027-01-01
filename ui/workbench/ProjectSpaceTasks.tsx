import {TaskMemoryReceipt} from '../../src/components/projects/ProjectDispatchPreview';
import {HomeTaskDialog} from '../../src/components/homepage/HomeTaskDialog';
import {statusTone} from '../../src/components/homepage/statusTone';
import type {FollowUpDraft} from '../../src/components/projects/TaskFollowUpSource';
import {parallelReply,taskReplyHistory,type TaskReplyEdition} from '../../src/data/projections/taskReplyHistory';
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
import {AUTO_AGENT,TaskAgentPicker} from '../../src/components/projects/TaskAgentPicker';
import {useTaskAgents} from '../../src/components/projects/useTaskAgents';
import type {ParallelPlan} from '../../src/data/parallelTask';
import {pathLabel,taskScope} from '../../src/data/projections/projectProgress';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {SaveTaskToLibrary} from '../../src/components/settings/MarkdownVaultSettings';
import { DeleteWorkButton } from '../../src/components/projects/DeleteWorkButton';
import { ProjectSpacePlanning } from './ProjectSpacePlanning';
import { ProjectSpaceTaskStream, useTaskStream } from './ProjectSpaceTaskStream';
import {fixedTaskAgent} from '../../src/data/taskRouting';
import {assignedAgent} from '../../src/data/projections/analysisTaskExecution';
import { rehypeReplyPhotos } from '../../src/components/results/rehypeReplyPhotos';
import {BriefAttachmentGallery, isBriefImage} from './BriefAttachmentGallery';
import {MaterialFileBody} from './MaterialPreview';
import type {MaterialFile} from '../../src/data/projections/outcomeMaterials';
import { confirmedDeliveryReply, currentRelayReply, returnedRelayReply } from '../../src/data/relayReply';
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
import {TaskExecutionButton,briefSetupPart} from './TaskExecutionButton';
import {canPrepareTask,selectedExecutionAction,taskExecutionAction} from '../../src/data/projections/taskExecutionActions';
import {TaskOptions} from './TaskOptions';
import {TaskOutputButton} from '../../src/components/outputs/OutputDialog';
import type {taskReviewFollowUp} from '../../src/data/projections/projectTaskDeliveries';
import {TaskBriefCards,TaskReviewNotice} from './TaskBriefCards';
import {BriefChanges,useBriefGuard} from './TaskBriefGuard';
import { taskOutputMarkdown } from './taskOutputMarkdown';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatInboxTime } from '../../src/data/projections/agentInboxData';
import {ChatAgent,ChatAgentScope,taskRecipient} from '../../src/components/chat/ChatAgent';
import { ReplyAgent,replyIdentity } from '../../src/components/ui/ReplyAgent';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { TaskPriorityStatus } from '../../src/components/ui/TaskPriorityStatus';
import { planningTask } from '../../src/data/projectPlanning';
import { taskKey } from '../../src/data/collaboration';
import { TaskReplyActions } from '../../src/components/projects/TaskReplyActions';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { MediaRowButton } from '../../src/components/ui/MediaRowButton';
import { StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { inboxHeading } from '../../src/data/taskDisplayTitle';
import { downloadOutputFile } from '../../src/data/outputFiles';
import type { Agent, Snapshot } from '../../src/data/types';
import { projectSpaceTaskActivity, type TaskActivity, type TaskActivityKind } from '../../src/data/projections/projectSpaceTaskActivity';
import { sendProjectSpaceTaskInput,taskHandoffAction } from '../../src/data/projectTaskInput';
import {useTaskQuestions} from '../../src/components/chat/useTaskQuestions';
import { ProjectSpaceTaskComposer,taskDraftKey } from './ProjectSpaceTaskComposer';
import { type AnalysisTaskRun } from '../../src/data/projections/analysisTaskExecution';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { deliveryReview, directAcceptanceCommand, pendingReviewSubmission } from '../../src/data/deliveryReview';
import {workTaskKey} from '../../src/data/projections/noteWorkThreads';
import type {OpenCollectionNote} from './ProjectSpaceCollection';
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

function TaskRecipient({snapshot,branch,value,select,busy,edit,available,defaultId}:{
  snapshot:Snapshot;available:ReadonlyMap<string,string>;defaultId:string;branch:ProjectBranch;
  value:string;select:(agentId:string)=>void;busy:boolean;edit?:()=>void;
}) {
  const starting=taskExecutionAction(snapshot,branch)?.kind==='start';
  const current=executionAgent(snapshot,branch);
  if(!starting&&(!taskHandoffAction(snapshot,branch)||!Array.from(available.keys()).some(id=>id!==current)))
    return <ProjectSpaceTaskOwner branch={branch}/>;
  if(!available.size)return <span className="qps-task-owner">暂无可用 Agent</span>;
  return <>
    <TaskAgentPicker available={available} defaultId={starting?defaultId:undefined} busy={busy}
      label="选择执行 Agent" value={value||(starting?AUTO_AGENT:current??'')}
      change={id=>select(id===AUTO_AGENT||!starting&&id===current?'':id)}/>
    {edit&&<button type="button" aria-label="调整分工" title="调整分工" disabled={busy} onClick={edit}>
      <Icon name="merge" size={15}/></button>}
  </>;
}

function TaskStatus({ branch }: { branch: ProjectBranch }) {
  const status=branch.taskStatus;
  return <span className="qps-task-status" role="status" data-tone={statusTone(status)}>
    <i aria-hidden="true"/>{status}
  </span>;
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

function ActivityList({snapshot,branch,events,prefix,openReport,cover,onMark,stream,summaryId,replies,openReply,locate,clearLocate,recipient}:{
  recipient?:Agent;
  clearLocate:()=>void;
  replies:TaskReplyEdition[];openReply:(id:string)=>void;locate?:string;
  stream:ReturnType<typeof useTaskStream>;summaryId?:string;
  snapshot:Snapshot;branch:ProjectBranch;events:TaskActivity[];prefix:string;openReport:(id:string)=>void;cover?:string;onMark:(id:string)=>void
}) {
  const {api,refreshProjects}=useWorkdeck();
  const [busy,setBusy]=useState<string>(),[feedback,setFeedback]=useState('');
  const lock=useRef(false);
  const running=stream.running;
  const history=!!summaryId && !running && replies.at(-1)?.activityId===summaryId;
  const [showPast,setShowPast]=useState(!!locate);
  const current=!history && replies.at(-1)?.current ? replies.at(-1) : undefined;
  const previous=history ? undefined : replies.at(current ? -2 : -1);
  const boundary=previous ? events.findIndex(event=>event.id===previous.activityId) : -1;
  const compact=(running || !!current) && !showPast;
  const visible=compact ? events.filter((event,index)=>{
    if(event.retryable || event.status==='回执待核对')return true;
    if(index<=boundary || ['progress','receipt'].includes(event.kind))return false;
    if(event.kind==='reply' && event.relay)return event.id===current?.activityId;
    return event.id!=='brief' && !(event.kind==='material' && event.actor==='system');
  }) : events;
  const canExpand=(running || !!current) && events.length>0;
  const feed=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const content=feed.current, panel=content?.parentElement;
    if (!content || !panel || history || showPast) return;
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
  },[history,showPast,running,current?.id,previous?.id,locate]);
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
  return <div ref={feed} data-team-section={history?'history':undefined}>
    {feedback&&<p role="status">{feedback}</p>}
    {canExpand && <div className="qps-round-index">
      <TaskRouteSummary branch={branch} replies={replies} open={openReply} running={running}/>
      <button type="button" className="qps-previous" aria-expanded={showPast} onClick={()=>{if(showPast)clearLocate();setShowPast(open=>!open)}}>
        <Icon name={showPast?'chevron-down':'chevron-right'} size={13}/>{showPast?'收起记录':'全部记录'} · {events.length}
      </button>
    </div>}
    {compact && previous && <TaskRoundTrail branch={branch} previous={previous} open={openReply}/>}
    {events.length ? !!visible.length && <ol className="qps-activity" aria-label={history?'此前的任务记录':'任务操作与结果'}>{visible.map(event=>{
      const agent=snapshot.agents.find(item=>item.id===event.agentId);
      const name=event.actor==='user'?'我':event.actor==='agent'?replyIdentity({agent,provider:event.tool})?.agent.name || event.tool || event.agentId || 'AI':'系统';
      const files=event.files??[];
      const {label,icon}=event.permission ? {label:'待授权',icon:'lock' as const} : activityLabels[event.kind];
      const showDetail=['progress','receipt','failure'].includes(event.kind);
      const edition=event.relay ? replies.find(r=>r.activityId===event.id) : undefined;
      const summary=!!summaryId && event.id===summaryId;
      const source=event.relay && !edition?.current ? undefined : event.replySource;
      const result=event.delivery?.result?.record;
      const imageFiles:MaterialFile[] = files.map(file=>({file,storage:snapshot.project.id,
        owner: result ? {kind:'result' as const,taskId:branch.taskId,itemId:branch.itemId,id:result.id}
          : {kind:'task' as const,taskId:branch.taskId,itemId:branch.itemId}})).filter(isBriefImage);
      const resultOutput=event.delivery?.artifact?.outputId || result?.outputId;
      const resultTitle=event.delivery && (inboxHeading(event.delivery.title) ?? branch.title);
      const resultPictures=event.delivery?.artifact?.attachments || result?.attachments;
      const resultPicture=resultPictures?.find(file=>/\.(png|jpe?g|webp|gif)$/i.test(file.name));
      return <li key={event.id} id={prefix+event.id} data-kind={event.kind} tabIndex={-1}>
        <span className="qps-event-avatar" aria-hidden={event.actor==='agent'?undefined:true} data-actor={event.actor}>{event.actor==='agent'
          ? <ChatAgent author={name}><ReplyAgent agent={agent} provider={event.tool} size={26}/></ChatAgent>
          : event.actor==='user'?<Icon name={icon} size={14}/>:<Icon name="clock" size={14}/>}</span>
        <div className="qps-event-main"><header><strong>{name}</strong>{!edition && <span className="qps-event-tag" data-kind={event.kind} title={event.title}><Icon name={icon} size={12}/>{label}</span>}
          {edition && <button type="button" className="qps-event-round" onClick={()=>openReply(edition.id)}>
            {summary?'查看汇总':<>第 {edition.number} 轮回复</>}<Icon name="chevron-right" size={12}/></button>}
          {event.at&&<time dateTime={event.at}>{formatInboxTime(event.at)||event.at}</time>}</header>
          {showDetail && event.title && <p className="qps-event-detail">{event.title}</p>}
          <div className="qps-event-content">
          <div className="qps-event-text">
          {!summary && event.body && (event.kind==='reply' || event.kind==='delivery'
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
            <MediaRowButton className="qps-delivery-card" onClick={()=>openReport(event.delivery!.id)} aria-label={'查看任务成果：'+resultTitle}
              thumbnail={<span className="qps-delivery-thumb">{resultPicture && resultOutput ?
                <StoredPicture projectId={snapshot.project.id} outputId={resultOutput} file={resultPicture} alt="" thumbnailOnly/> :
                cover ? <img src={cover} alt=""/> : <Icon name="box" size={22}/>}</span>}
              trailing={<Icon name="chevron-right" size={15}/>}>
              <span className="qps-delivery-copy"><strong>{resultTitle}</strong>
                {(event.body || resultPictures?.length) ? <small>{event.body ? resultExcerpt(taskOutputMarkdown(event.body),90) : resultPictures!.length+' 个附件'}</small> : null}
              </span>
            </MediaRowButton>}
        </div>
      </li>;
    })}</ol>:!running && <p className="qps-task-empty">暂无任务操作记录。</p>}
    {running && <ProjectSpaceTaskStream key={stream.runId} branch={branch} stream={stream} recipient={recipient}/>}
  </div>;
}

function TaskAcceptanceButton({snapshot,branch,reportTab,reportId,selectedArtifact,onError,replyOnly,confirmOnly}:{
  replyOnly?:boolean;
  confirmOnly?:boolean;
  snapshot:Snapshot;branch:ProjectBranch;reportTab:boolean;reportId?:string;selectedArtifact?:string|null;onError:(text:string)=>void;
}) {
  const {api,refreshProjects,toast}=useWorkdeck();
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const key=taskKey(branch.taskId,branch.itemId);
  const ledger=snapshot.collaboration;
  const submission=ledger?.submissions.find(row=>row.key===key && row.id===ledger.tasks[key]?.latestSubmissionId);
  const report=useMemo(()=>reportTab ? selectedTaskReport(projectSpaceTaskReports(snapshot,branch.taskId,branch.itemId),reportId) : undefined,
    [reportTab,snapshot,branch.taskId,branch.itemId,reportId]);
  // A pinned record can disappear. Never let the header fall back to accepting
  // another submission while the unavailable-version message is visible.
  if (selectedArtifact===null) return null;
  const artifactId=reportTab ? report?.record.artifactId ?? report?.delivery.artifact?.id : selectedArtifact ?? submission?.artifactId;
  const view=deliveryReview(snapshot,replyOnly?undefined:artifactId);
  const reply = !selectedArtifact && (!reportTab || !report) && (replyOnly || !view?.reviewable) && (replyOnly || branch.task.parallel || branch.node.query || branch.status==='回复待确认' || branch.status==='已确认回复') ? currentRelayReply(snapshot,branch.taskId,branch.itemId) : undefined;
  if (isDiscarded(branch.task.manualClosure) || (replyOnly || confirmOnly) && !reply) return null;
  const interrupted=!branch.itemId && !view?.reviewable && interruptedDispatch(snapshot,branch.taskId);
  if (interrupted) return <TaskReplyActions project={snapshot} taskId={branch.taskId} interrupted={interrupted} surface="task" onError={onError}/>;
  if (reply) return <TaskReplyActions project={snapshot} taskId={branch.taskId} itemId={branch.itemId}
    reply={reply} surface="task" confirmOnly={!branch.task.parallel||confirmOnly} onError={onError}/>;
  if (!view) return null;
  // Keep a status in the same place while the original session revises
  // the submission. A reply or an interrupted dispatch still takes priority.
  if(!branch.task.manualClosure&&view.current&&!view.reviewable&&!view.accepted&&view.submission?.automaticRepair?.state==='sent'){
    return <button type="button" className="qps-task-accept" disabled title="已请求原会话补交，收到新版后可验收">
      <Icon name="clock" size={15}/>等待补交
    </button>;
  }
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

export function ProjectSpaceTaskDrawer({ snapshot, branch, run, onClose,ask:askProject,cover,notes,openNote,schedules=[],openSchedule,openGuide,decision,pendingReviewReply,initialTab=0,initialReportId,initialReplyId,initialMemberId,openTask,back,recordActions,management,managementArtifact }: Pick<Props,'snapshot'> & {
  notes:ReturnType<typeof import('../../src/data/projections/noteConnections').taskNotes>;openNote:OpenCollectionNote;
  schedules?:import('../../src/data/projections/taskSchedule').TaskSchedule[];openSchedule?:(key:string,at:number)=>void;
  openGuide?:(key:string)=>void;
  decision?:ReturnType<typeof taskReviewFollowUp>;
  pendingReviewReply?:boolean;
  initialReplyId?:string;openTask:(target:TaskLinkTarget,from:{tab:number;replyId?:string;resultId?:string;memberId?:string})=>void;back?:()=>void;
  ask?:()=>void;
  management?:ReactNode; managementArtifact?:string|null; recordActions?: ReactNode; initialTab?:number; initialReportId?:string; initialMemberId?:string; branch: ProjectBranch; run?: AnalysisTaskRun; onClose: () => void; cover?:string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const labels = ['进展记录', '任务成果', '目标与验收', '任务处理'];
  const tabIcons:IconName[]=['chart','box','list-bullets','sliders'];
  const stream=useTaskStream(branch);
  const [selectedTab, setActive] = useState(()=>stream.running && !initialReportId && !initialReplyId && initialTab===1 ? 0 : initialTab);
  const replies=useMemo(()=>taskReplyHistory(snapshot,branch.taskId,branch.itemId),[snapshot,branch.taskId,branch.itemId]);
  const merged=useMemo(()=>branch.itemId?undefined:parallelReply(snapshot,branch.taskId,replies),[snapshot,branch.taskId,branch.itemId,replies]);
  const [memberId,selectMember]=useState(initialMemberId);
  const reports=useMemo(()=>projectSpaceTaskReports(snapshot,branch.taskId,branch.itemId),[snapshot,branch.taskId,branch.itemId]);
  const resultCount=replies.length+reports.length;
  const [replyId,selectReply]=useState(initialReplyId);
  const [locate,setLocate]=useState<string>();
  const [followUp,setFollowUp]=useState<FollowUpDraft>();
  function follow(reply?:TaskReplyEdition,draft?:TaskInputDraft) {
    const source=schedules.find(s=>!s.inherited&&s.primary);
    setFollowUp({taskId:branch.taskId,itemId:branch.itemId,title:branch.title,subprojectId:branch.task.subprojectId,reply,draft,schedule:source?.when});
  }
  const failedDispatch=!branch.itemId&&interruptedDispatch(snapshot,branch.taskId);
  const started=branch.started||stream.running||!!initialReportId||!!failedDispatch||!!replies.length||!!reports.length||!!initialReplyId;
  const pinnedReply=!branch.itemId&&currentRelayReply(snapshot,branch.taskId);
  const awaitingReply=pinnedReply && !pinnedReply.confirmed;
  const tabs=[2,...(started?[0,1]:[]),...(management?[3]:[])];
  const active=tabs.includes(selectedTab)?selectedTab:started?0:2;
  const landed=useRef<string|undefined>(undefined);
  useLayoutEffect(()=>{
    // Land on a newly delivered answer once. Respect a deliberate return to
    // progress, an older edition, or a linked delivery that is already open.
    const latest=merged && replies.at(-1);
    if(!latest || landed.current===latest.id)return;
    const opening=!landed.current;
    landed.current=latest.id;
    if(active!==0 || !latest.current || opening && (locate || initialReportId || initialReplyId))return;
    if(!opening)selectMember(undefined);
    selectReply(latest.id);
    setActive(1);
  },[merged,replies,active,locate,initialReportId,initialReplyId]);
  // Once the reader opens a reply, a late receipt must not replace the
  // article or silently retarget the confirmation button under their pointer.
  useLayoutEffect(()=>{
    if(active===1 && !replyId && !reports.length && replies.length)selectReply(replies.at(-1)!.id);
  },[active,replies,reports.length,replyId]);
  const [setupMessage,setSetupMessage]=useState('');
  const edits=useBriefGuard();
  const dismiss=()=>edits.leave(onClose);
  const [agentChoice,setAgentChoice]=useState(()=>branch.started?'':branch.item?.suggestedAgentId||fixedTaskAgent(branch.task)||'');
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
    tab:active,replyId:active===1 ? replyId:undefined,resultId:reportId,memberId:readingMember?.member.id,
  });
  const sizing=useTaskDrawerWidth();
  const recordModal=!!recordActions;
  const [wideRecord,setWideRecord]=useState(false);
  const expanded=recordModal ? wideRecord : sizing.width>sizing.defaultWidth;
  const prefix=title+'-activity-';
  const openReport=(id:string)=>{selectReply(undefined);setReportId(id);setActive(1);};
  const openReply=(id:string,member?:string)=>{selectMember(member);selectReply(id);setActive(1);requestAnimationFrame(()=>document.getElementById(title+'-panel')?.focus({preventScroll:true}));};
  const openRecord=(id:string)=>{setLocate(id);setActive(0);};
  const readingReply=active!==1 ? undefined : (replyId ? replies.find(reply=>reply.id===replyId) : !reports.length ? replies.at(-1) : undefined);
  const readingTeam=merged && readingReply?.id===merged.reply.id ? merged : undefined;
  const teamArticle=!!(merged && readingReply);
  const readingMember=readingTeam?.view.rows.find(r=>r.member.id===memberId);
  const readOnlyReply=!!readingMember || active===1 && (!!replyId || !reports.length && replies.length>0) && !readingReply?.current ||
    active===0 && !!locate && replies.some(r=>r.activityId===locate && !r.current);
  const { task, item, row } = branch;
  const action=!item&&task.brief?.outcomeAction;
  const {available,defaultId,runtime}=useTaskAgents(snapshot);
  const [plan,setPlan]=useState<ParallelPlan>();
  const [picking,pick]=useState<MaterialView>();
  const prepare=!item&&canPrepareMaterials(snapshot,task);
  function editParallel(){
    const lead=selectedAgent || defaultId || executionAgent(snapshot,branch);
    setSetupMessage('');
    setPlan(newParallelPlan(available,lead));
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLElement>('.qd-parallel-edit .qf-agent')?.focus({preventScroll:true}));
  }
  const team=!item && task.parallel;
  const master=!item && task.routing?.master;
  const planningMaster=master && !master.delivered && (!team || !!master.issue);
  const [moreTaskControls,setMoreTaskControls]=useState(false);
  const resultSession=team && team.merge && snapshot.sessions[team.merge.sessionId];
  const collecting=!merged && !!resultSession && ['pending','queued','running'].includes(resultSession.status) &&
    resultSession.dispatchPhase!=='unknown' && !resultSession.runtime?.disconnected;
  const teamResult=team && currentRelayReply(snapshot,task.id);
  const pendingTeam=(planningMaster || team && (!team.merge || collecting)) && !task.manualClosure && !task.completion;
  const starting=taskExecutionAction(snapshot,branch)?.kind==='start';
  const mayPlan=(available.size>1 || !!plan) && !item && !team && !master && !!runtime.runParallelTask &&
    starting && canPrepareTask(snapshot,task);
  const editPlan=mayPlan && plan;
  const requestPlan=()=>{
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
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLSelectElement>('.qd-task-agent select')?.focus());
  };
  const planning=planningTask(snapshot,task.id,item?.id), deadline=planning.end;
  const handoff=!master && !team && taskHandoffAction(snapshot,branch);
  const returned=returnedRelayReply(snapshot,task.id,item?.id,row.session);
  const canTransfer=!returned && handoff && row.session && !['running','waiting_reply'].includes(row.session.status) && Array.from(available.keys()).some(id=>id!==row.session!.agentId);
  const predecessor=row.session?.runtime?.predecessorSessionId;
  const tookOver=!team && row.session?.runtime?.automaticHandoff && row.session.dispatchPhase==='acknowledged' &&
    predecessor && snapshot.sessions[predecessor]?.runtime?.handedOffTo===row.session.id && snapshot.sessions[predecessor].agentId;
  const transferIssue=!returned && task.routing?.pause?.sessionId===row.session?.id && task.routing?.pause?.message;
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
  const compactTeam=!!teamResult && !moreTaskControls;
  const showAcceptance=started && !pendingTeam && !readOnlyReply && !(decision && active===2) &&
    (!compactTeam || !!readingReply) && !(active===0 && merged?.reply.current);
  const acceptance=showAcceptance && !(active===3&&managementArtifact===null) && <TaskAcceptanceButton snapshot={snapshot} branch={branch} replyOnly={!!readingReply}
    confirmOnly={compactTeam} reportTab={active===1 && !readingReply} reportId={reportId}
    selectedArtifact={active===3?managementArtifact??undefined:undefined} onError={setSetupMessage}/>;
  const renderActivity=(rows:TaskActivity[],summaryId?:string)=><ActivityList stream={stream}
    recipient={available.has(selectedAgent) ? snapshot.agents.find(a=>a.id===selectedAgent) : undefined}
    key={branch.key} snapshot={snapshot} branch={branch} events={rows} prefix={prefix} onMark={setMarkedEvent}
    openReport={openReport} cover={cover} summaryId={summaryId} replies={replies} openReply={openReply} locate={locate} clearLocate={()=>setLocate(undefined)}/>;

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
  const submit=(active===2||active===1 && !readOnlyReply && !(teamArticle && awaitingReply)||readyToSubmit)&&!pendingTeam&&!task.manualClosure&&!task.completion&&!stream.running&&
    <TaskOutputButton taskId={branch.taskId} itemId={branch.itemId} projectId={snapshot.project.id} disabled={edits.blocked}
      reviewId={active===2&&decision&&decision.kind!=='accepted'&&decision.editable?decision.review.id:undefined}/>;
  const path=pathLabel(taskScope(snapshot,task))+(branch.parentTitle?' / '+branch.parentTitle:'');
  const teamContext=active===0 && (pendingTeam || !!merged);
  const afterMerge=merged && (stream.running || replies.at(-1)?.id!==merged.reply.id);
  const progress=active===0 && !pendingTeam && renderActivity(events,merged?.reply.activityId);
  const reviewNotice=active===2 && decision && !stream.running;
  const report=active===1&&!readingReply?selectedTaskReport(reports,reportId)?.record:undefined;
  const noteLinks=(!!notes.length||!!schedules.length) && <nav className="qnc-task-notes" aria-label="关联笔记">
    {notes.map(n=>{
      const slot=schedules.find(s=>s.slot.noteId===n.id)?.slot;
      const version=readingReply?n.results.find(r=>r.replyTurn?.sessionId===readingReply.sessionId&&
        r.replyTurn.runId===readingReply.runId&&r.replyTurn.roundId===readingReply.roundId):
        report&&n.results.find(r=>r.entry?.record.id===report.id&&r.at===report.at);
      const workId=version?'receipt:'+version.id:!readingReply&&!report&&n.results.length?workTaskKey(snapshot.project.id,task.id):undefined;
      return <button key={n.id} type="button" title={slot?n.title+' · '+slot.title:n.title}
        onClick={()=>edits.leave(()=>openNote(workId?{noteId:n.id,workId}:n.id,slot?.todoId))}>
        <Icon name="document" size={14}/><span>{workId?'回到笔记':'关联笔记'}《{n.title||'未命名笔记'}》</span><Icon name="arrow-right" size={13}/>
      </button>;
    })}
    {openSchedule&&schedules.map(({slot,when,status,inherited})=><button type="button" key={slot.key}
      title={slot.title+' · '+status} onClick={()=>edits.leave(()=>openSchedule(slot.key,slot.at))}>
      <Icon name="calendar" size={14}/><span>{inherited?'前置日程':'日程'} · {when}</span>
    </button>)}
    {schedules.filter(s=>s.slot.noteId&&s.note!==undefined&&!notes.some(n=>n.id===s.slot.noteId)).map(({slot,note,inherited})=>
      <button type="button" key={'source:'+slot.key} title={note+' · '+slot.title}
        onClick={()=>edits.leave(()=>openNote(slot.noteId!,slot.todoId))}>
        <Icon name="document" size={14}/><span>{inherited?'帮你记 · 前置任务原文':'帮你记 · 日程原文'}</span>
      </button>)}
  </nav>;
  const connections=<TaskConnections branch={branch} open={target=>edits.leave(()=>openLinkedTask(target))}/>;
  const context=!teamContext && !readingMember && <div className="qps-task-context">
    {noteLinks}
    {recordActions}
    {!reviewNotice && submit}
  </div>;
  const finish=!item&&!personal&&!completesReply&&<TaskDispositionButton key={task.id} snapshot={snapshot} taskId={task.id}
    action={branch.tone==='done'?'reopen':'complete'} disabled={executing||edits.blocked}/>;
  const utilities=<div className="qps-task-utilities">
    <SaveTaskToLibrary projectId={snapshot.project.id} taskId={task.id} itemId={item?.id}/>
    {!awaitingReply&&finish}
    <TaskOptions>
      {awaitingReply&&finish}
      {!item && branch.tone!=='done' && !failedDispatch && !(team&&awaitingReply) && <TaskDispositionButton snapshot={snapshot} taskId={task.id}
        disabled={executing||edits.blocked} onSaved={awaitingReply?undefined:onClose}/>}
      <DeleteWorkButton projectId={snapshot.project.id} taskId={task.id} workItemId={item?.id} title={branch.title} menuItem/>
    </TaskOptions>
  </div>;
  const chatTarget=!team&&!executing&&!edits.blocked&&handoff
    ? taskRecipient(snapshot,available,executionAgent(snapshot,branch),selectedAgent,id=>{
      setAgentChoice(id);setSetupMessage('');showProgress();
    }):undefined;
  return createPortal(<ChatAgentScope value={chatTarget}><ModalDialog dialogRef={dialog} className="qps-task-drawer" data-parallel={editPlan?'edit':pendingTeam?'active':team?'merged':undefined} data-executing={stream.running || undefined} data-home-record-modal={recordModal || undefined} data-wide={recordModal && wideRecord || undefined} style={recordModal ? undefined : {width:sizing.width}} aria-labelledby={title}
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
          {teamArticle && acceptance}
          {active!==0 && !merged && <button type="button" onClick={showProgress} aria-label="查看并行分工"><Icon name="merge" size={15}/>{team.members.length} 份分工</button>}
          <button type="button" aria-label="任务设置" title="任务设置" aria-expanded={moreTaskControls}
            onClick={()=>setMoreTaskControls(value=>!value)}><Icon name="sliders" size={17}/></button>
        </div>}
      </div>
      <div className="qps-task-title-line">
        <h2 id={title} tabIndex={-1}>{branch.title}</h2>
        {!teamArticle && acceptance}
        {personal&&<TaskDispositionButton snapshot={snapshot} taskId={task.id} action="complete" disabled={executing||edits.blocked}/>}
        {!personal&&(!pendingTeam||collecting) && !teamResult && !isDiscarded(task.manualClosure) && <TaskExecutionButton key={branch.key} agents={available} editing={edits.blocked} snapshot={snapshot} branch={branch} agentChoice={selectedAgent} onExecuting={setExecuting} clearAgentChoice={()=>setAgentChoice('')} onSetup={setup}/>}
      </div>
      {(!team || moreTaskControls) && <div className="qps-task-facts">
        {!team && <TaskStatus branch={branch}/>}
        <div className="qd-header-controls" role="group" aria-label="执行与排期">
          {!master && !team && <TaskRecipient key={branch.key} available={available} defaultId={defaultId} snapshot={snapshot} branch={branch} value={selectedAgent}
            busy={executing||edits.blocked} select={next=>{setAgentChoice(next);setSetupMessage('');if(next && readOnlyReply)showProgress();}}
            edit={mayPlan?requestPlan:undefined}/>}
          <button type="button" aria-label={'编辑排期：'+branch.title} onClick={()=>setEditingPlan(true)}>
            <Icon name="calendar" size={15}/>{deadline ? <time dateTime={deadline}>{deadline} 截止</time> : '排期'}
          </button>
        </div>
        <TaskPriorityStatus snapshot={snapshot} taskId={task.id} itemId={item?.id}/>
        {team && !readingMember && utilities}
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
    {!team && !task.completion && returned?.confirmed && row.session?.status==='paused' && !hasRequest &&
      <p className="qf-transfer-receipt" role="status">
        <span>{snapshot.agents.find(a=>a.id===returned.session.agentId)?.name||'Agent'} 已暂停</span>
        <span>回复已确认，可用于提交成果。</span>
      </p>}
    {!!takingOver && !hasRequest && <p className="qps-task-issue" role="status">{quotaExhausted(row.session)?'额度已用完':'执行中断'}，正在核对进度并寻找可接手的 Agent…</p>}
    {canTransfer && !takingOver && row.session && !hasRequest && <section className="qf-takeover">
      <div><strong>{snapshot.agents.find(a=>a.id===row.session!.agentId)?.name||'Agent'} {quotaExhausted(row.session)?'额度已用完':row.session.status==='paused'?'已暂停':'已中断'}</strong>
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
        }}><Icon name={tabIcons[index]} size={16}/>{labels[index]}{index===1 && resultCount>(merged?1:0) && <span aria-hidden="true" className="qps-total" data-count={resultCount}/>}</button>)}
    </div>
    <div key={active} className="qps-task-drawer-body" data-team-progress={!!pendingTeam && active===0 || undefined} id={title+'-panel'} role="tabpanel" tabIndex={0} aria-label={tabs.length===1?labels[active]:undefined} aria-labelledby={tabs.length>1?title+'-tab-'+active:undefined}>
      {!teamArticle && connections}
      {action&&(active===0||active===2)&&<details className="qoa-source">
        <summary>来自《{action.report}》 · {action.section}</summary>
        <blockquote>{action.quote}</blockquote>
        {openGuide&&<button type="button" onClick={()=>openGuide(action.key)}>定位到成果笔记 <Icon name="arrow-right" size={13}/></button>}
      </details>}
      {!teamArticle && context}
      {!teamContext&&(active===0||active===2)&&row.session&&<TaskMemoryReceipt key={row.session.id} snapshot={snapshot}
        taskId={task.id} itemId={item?.id} session={row.session}/>}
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
      {afterMerge && progress}
      {active===0 && (team||master) && !(afterMerge && stream.running) && <ParallelTaskPanel snapshot={snapshot} task={task} initialMemberId={initialMemberId}
        onRead={merged ? id=>openReply(merged.reply.id,id) : undefined}
        related={teamContext && recordActions}
        renderReply={(text,runId)=><HtmlAnnotationScope><ResultContent text={taskOutputMarkdown(text)} runId={runId}/></HtmlAnnotationScope>}/>}
      {!afterMerge && progress}
      {active===1 && <ProjectSpaceTaskReport branch={branch} reportId={reportId} select={setReportId}
        reports={reports} replies={replies} replyId={replyId} selectReply={id=>{selectMember(undefined);selectReply(id);}}
        team={readingTeam && {view:readingTeam.view,selected:readingMember,select:selectMember}}
        running={stream.running || !!pendingTeam} showProgress={showProgress} follow={reply=>follow(reply)} expanded={expanded} toggle={recordModal ? ()=>setWideRecord(wide=>!wide) : sizing.max>sizing.defaultWidth ? ()=>sizing.setWidth(expanded?sizing.defaultWidth:sizing.max) : undefined} openRecord={openRecord}/>}
      {teamArticle && <>{connections}{context}</>}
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
      follow={draft=>follow(replies.at(-1),draft)} planAgents={runtime.runParallelTask ? available : undefined}
      hasReply={!!replies.length} running={stream.running} selectedAgent={available.has(selectedAgent) ? selectedAgent : undefined}
      automaticAgent={starting&&!selectedAgent?defaultId:undefined}
      pendingAgentChange={!!selectedAgent && (!available.has(selectedAgent)||!starting&&!chatTarget) || executing} onSetup={message=>{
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
  </ChatAgentScope>,document.body);
}
