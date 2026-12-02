import { taskOutputMarkdown } from './taskOutputMarkdown';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { formatInboxTime } from '../../src/components/projects/agentInboxData';
import { AgentLogo } from '../../src/components/ui/AgentLogo';
import { Icon, type IconName } from '../../src/components/ui/Icon';
import { TaskPriorityPill } from '../../src/components/ui/TaskPriorityPill';
import { planningTask } from '../../src/data/projectPlanning';
import { taskKey } from '../../src/data/collaboration';
import { sessionView } from '../../src/data/derive';
import { useWorkdeck } from '../../src/state/WorkdeckContext';
import { StoredPicture } from '../../src/components/outputs/ArtifactThumbnail';
import { resultExcerpt } from '../../src/data/resultExcerpt';
import { downloadOutputFile } from '../../src/data/outputFiles';
import { noteTaskIntake } from '../../src/data/noteTaskIntake';
import type { Snapshot } from '../../src/data/types';
import { projectSpaceTaskActivity, type TaskActivity, type TaskActivityKind } from './projectSpaceTaskActivity';
import { sendProjectSpaceTaskInput } from './projectSpaceTaskSend';
import { ProjectSpaceTaskComposer } from './ProjectSpaceTaskComposer';
import type { AnalysisTaskRun } from './analysisTaskExecution';
import type { ProjectBranch } from './projectBranches';
import { ProjectSpaceTaskReport } from './ProjectSpaceTaskReport';
import { ProjectSpaceCriteria } from './ProjectSpaceCriteria';
import { inheritedBrief } from './taskBriefData';
import './project-space-tasks.css';

interface Props {
  snapshot: Snapshot;
  onOpenWorkflow: (taskId: string, itemId?: string) => void;
}

const tabs = ['进展记录', '任务成果', '验收标准'] as const;
export function projectSpaceExecutionState(branch: ProjectBranch) {
  const fallback = {running:false, label:branch.status};
  if (branch.task.manualClosure || branch.tone === 'done' || branch.tone === 'interrupted') return fallback;
  const ledger = branch.row.snapshot.collaboration;
  const key = taskKey(branch.taskId,branch.itemId);
  const owner = ledger?.tasks[key];
  const claim = owner?.activeRunId ? ledger?.runs[owner.activeRunId] : undefined;
  const current = claim?.key === key && claim.purpose === 'execution' ? claim : undefined;
  // The ledger's task state includes queued claims. Prefer the source's execution state.
  if (current) {
    const phases = {
      queued:'排队中',waiting_input:'待回复',waiting_permission:'待授权',paused:'已暂停',
      succeeded:'本轮已结束',failed:'执行失败',cancelled:'已取消',lost:'执行中断',
    };
    if (current.status !== 'running') return {running:false,label:phases[current.status]};
    if (current.sessionId !== branch.row.session?.id) return {running:true,label:'执行中'};
  }
  if (branch.row.session) {
    const session=branch.row.session;
    if(session.runtime?.disconnected)return {running:false,label:'执行中断'};
    if(session.runtime?.stoppedConfirmed && session.status==='running')return {running:false,label:'已暂停'};
    return {running:sessionView(session) === 'running',label:branch.status};
  }
  if (owner && ['paused','blocked','in_review','cancelled','done','failed'].includes(owner.status)) return fallback;
  const running = current?.status === 'running' || branch.status === '执行中' || branch.item?.status === 'running';
  return {running,label:running?'执行中':branch.status};
}

export function isProjectSpaceTaskRunning(branch: ProjectBranch) {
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
    {agent ? <AgentLogo size={18} agent={agent} tool={session?.runtime?.connection.tool}/> : <Icon name="user" size={14}/>}
    {agent?.name || taskOwner(branch)}
  </span>;
}

function TaskStatus({ branch }: { branch: ProjectBranch }) {
  const {label,running} = projectSpaceExecutionState(branch);
  const tone = branch.tone === 'neutral' ? (running?'running':'pending') : branch.tone;
  return <span className="qps-task-status" data-tone={tone}>
    <i aria-hidden="true"/>{label}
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
  h1: ActivityHeading, h2: ActivityHeading, h3: ActivityHeading,
  h4: ActivityHeading, h5: ActivityHeading, h6: ActivityHeading,
  a: ({ href, children }) => href
    ? <a href={href} target="_blank" rel="noopener noreferrer">{children}<Icon name="external" size={12}/></a>
    : <>{children}</>,
  img: ({ alt }) => alt ? <span>{alt}</span> : null,
  table: ({ children }) => <div className="qps-reply-table" tabIndex={0}><table>{children}</table></div>,
};

function ActivityReplyBody({ text: raw }: { text: string }) {
  const text=taskOutputMarkdown(raw);
  // Older replies sometimes place several labelled options in a single paragraph.
  const alternatives = /(?<![^。！？；\n])[ \t]*(方案[ \t]*[A-Z0-9一二三四五六七八九十]+)[ \t]*[：:][ \t]*/gu;
  const options = [...text.matchAll(alternatives)];
  const markdown = options.length > 1 && !/^```|^~~~|^#{1,6} /m.test(text)
    ? text.replace(alternatives, '\n\n### $1\n\n')
    : text;
  return <div className="qps-reply-body"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={activityMarkdown}
    urlTransform={url => /^https?:\/\//i.test(url) ? url : ''}>{markdown}</ReactMarkdown></div>;
}

function ActivityList({snapshot,branch,events,prefix,openReport,cover}:{
  snapshot:Snapshot;branch:ProjectBranch;events:TaskActivity[];prefix:string;openReport:(id:string)=>void;cover?:string
}) {
  const {api,refreshProjects}=useWorkdeck();
  const [busy,setBusy]=useState<string>(),[feedback,setFeedback]=useState('');
  const lock=useRef(false);
  async function retry(inputId:string) {
    if(lock.current)return;
    lock.current=true;setBusy(inputId);setFeedback('');
    try {await sendProjectSpaceTaskInput(api,snapshot.project.id,branch.taskId,branch.itemId,inputId);setFeedback('已收到执行回执。');}
    catch(error){setFeedback(error instanceof Error ? error.message : '发送未完成。');}
    finally{lock.current=false;setBusy(undefined);await refreshProjects().catch(()=>{});}
  }
  async function download(file:NonNullable<TaskActivity['files']>[number]){
    try{await downloadOutputFile(snapshot.project.id,file);}catch(error){setFeedback(error instanceof Error?error.message:'附件暂时无法下载。');}
  }
  return <>
    {feedback&&<p role="status">{feedback}</p>}
    {events.length ? <ol className="qps-activity" aria-label="任务操作与结果">{events.map(event=>{
      const agent=snapshot.agents.find(item=>item.id===event.agentId);
      const name=event.actor==='user'?'我':event.actor==='agent'?agent?.name || event.tool || event.agentId || 'AI':'系统';
      const files=event.files??[];
      const {label,icon}=activityLabels[event.kind];
      const showDetail=['progress','receipt','failure'].includes(event.kind);
      const result=event.delivery?.result?.record;
      const resultOutput=event.delivery?.artifact?.outputId || result?.outputId;
      const resultPictures=event.delivery?.artifact?.attachments || result?.attachments;
      const resultPicture=resultPictures?.find(file=>/\.(png|jpe?g|webp|gif)$/i.test(file.name));
      return <li key={event.id} id={prefix+event.id} tabIndex={-1}>
        <span className="qps-event-avatar" aria-hidden="true" data-actor={event.actor}>{event.actor==='agent'&&agent
          ? <AgentLogo agent={agent} tool={event.tool} size={26}/>
          : event.actor==='user'?'我':<Icon name={event.actor==='agent'?'flask':'clock'} size={14}/>}</span>
        <div className="qps-event-main"><header><strong>{name}</strong><span className="qps-event-tag" data-kind={event.kind} title={event.title}><Icon name={icon} size={12}/>{label}</span>
          {event.at&&<time dateTime={event.at}>{formatInboxTime(event.at)||event.at}</time>}</header>
          {showDetail && <p className="qps-event-detail">{event.title}</p>}
          <div className="qps-event-content">
          <div className="qps-event-text">
          {event.body && (event.kind==='reply' || event.kind==='delivery'
            ? <ActivityReplyBody text={event.body}/>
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
          {!!files.length&&<div className="qps-task-files">{files.map(file=><button type="button" key={file.id} onClick={()=>void download(file)}>
            <Icon name="attachment" size={14}/>{file.name}</button>)}</div>}
          {event.status && event.status!=='已收到回执' && <small className="qps-event-status">{event.status}</small>}
          {event.inputId&&event.retryable&&!branch.task.manualClosure&&!branch.task.completion&&branch.tone!=='done'&&
            <button type="button" className="qps-event-action" disabled={!!busy} onClick={()=>void retry(event.inputId!)}>{busy===event.inputId?'发送中…':'重新发送'}</button>}
          {event.delivery && (event.delivery.artifact || event.delivery.result?.record.outputId || event.delivery.result?.artifactId) &&
            <button type="button" className="qps-delivery-card" onClick={()=>openReport(event.delivery!.id)} aria-label={'查看任务成果：'+event.delivery.title}>
              <span className="qps-delivery-thumb">{resultPicture && resultOutput ?
                <StoredPicture projectId={snapshot.project.id} outputId={resultOutput} file={resultPicture} alt="" inline/> :
                cover ? <img src={cover} alt=""/> : <Icon name="box" size={22}/>}</span>
              <span className="qps-delivery-copy"><strong>{event.delivery.title}</strong>
                {(event.body || resultPictures?.length) ? <small>{event.body ? resultExcerpt(taskOutputMarkdown(event.body),90) : resultPictures!.length+' 个附件'}</small> : null}
              </span><Icon name="chevron-right" size={15}/>
            </button>}
        </div>
      </li>;
    })}</ol>:<p className="qps-task-empty">暂无任务操作记录。</p>}
  </>;
}

export function ProjectSpaceTaskDrawer({ snapshot, branch, run, onClose,cover,initialTab=0,initialReportId }: Pick<Props,'snapshot'> & {
  initialTab?:number; initialReportId?:string; branch: ProjectBranch; run?: AnalysisTaskRun; onClose: () => void; cover?:string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [active, setActive] = useState(initialTab);
  const [reportId,setReportId]=useState(initialReportId);
  const [expanded,setExpanded]=useState(false);
  const prefix=title+'-activity-';
  const openReport=(id:string)=>{setReportId(id);setActive(1);};
  const openRecord=(id:string)=>{
    setActive(0);
    requestAnimationFrame(()=>{
      const entry=document.getElementById(prefix+'result:'+id);
      entry?.focus({preventScroll:true});
      entry?.scrollIntoView({block:'center'});
    });
  };
  const { library, error: libraryError } = useKnowledgeLibrary();
  const { task, item, row } = branch;
  const planning=planningTask(snapshot,task.id,item?.id), deadline=planning.end;
  const intake = !item ? noteTaskIntake(library, snapshot.project.id, task.id) : undefined;
  const brief = inheritedBrief(snapshot, task, row, run, item, intake?.report);
  const scope = taskKey(task.id,item?.id);
  const specRevision = snapshot.collaboration?.tasks[scope]?.specRevision;
  const spec = snapshot.collaboration?.specs.find(entry=>entry.key===scope && entry.revision===specRevision);
  const seededSpec = spec?.revision===1 && ['existing-task-import','task-created'].includes(spec.reason);
  const recordedCriteria = [...(!item ? task.brief?.criteria ?? [] : []),...(intake?.report?.criteria ?? [])];
  // Initial collaboration records carry a service placeholder until the task gains its own criteria.
  const criteria = brief.criteria.filter(text=>text.trim() && (!seededSpec || text !== '交付内容满足任务目标，并由负责人核对。'
    || recordedCriteria.includes(text)));
  const events=useMemo(()=>projectSpaceTaskActivity(snapshot,task.id,item?.id),[snapshot,task.id,item?.id]);

  useLayoutEffect(() => {
    const node = dialog.current;
    const trigger = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(<dialog ref={dialog} className={'qps-task-drawer'+(expanded&&active===1?' is-reading-report':'')} aria-labelledby={title}
    onCancel={event => { if(event.target===event.currentTarget){event.preventDefault();onClose();} }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) onClose();
    }}>
    <header className="qps-task-drawer-head">
      <div className="qps-task-location qd-detail-titlebar">
        <button type="button" autoFocus onClick={onClose} aria-label="关闭任务面板"><Icon name="close" size={18}/></button>
        <span>{snapshot.project.name}{branch.parentTitle && ' / '+branch.parentTitle}</span>
      </div>
      <h2 id={title}>{branch.title}</h2>
      <div className="qps-task-facts qd-meta-segments"><TaskStatus branch={branch}/><ProjectSpaceTaskOwner branch={branch}/>
        {deadline && <span><Icon name="calendar" size={13}/>{deadline} 截止</span>}
        <TaskPriorityPill priority={planning.priority}/>
      </div>
    </header>
    <div className="qps-task-tabs" role="tablist" aria-label="任务详情">
      {tabs.map((label,index) => <button type="button" key={label} id={title+'-tab-'+index} role="tab"
        aria-selected={active===index} tabIndex={active===index?0:-1} aria-controls={title+'-panel'}
        onClick={() => setActive(index)} onKeyDown={event => {
          const next = {ArrowLeft:(index+tabs.length-1)%tabs.length, ArrowRight:(index+1)%tabs.length, Home:0, End:tabs.length-1};
          if (!(event.key in next) || event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          const nextIndex = next[event.key as keyof typeof next];
          setActive(nextIndex);
          document.getElementById(title+'-tab-'+nextIndex)?.focus();
        }}>{label}</button>)}
    </div>
    <div key={active} className="qps-task-drawer-body" id={title+'-panel'} role="tabpanel" tabIndex={0} aria-labelledby={title+'-tab-'+active}>
      {active===0 && <ActivityList key={branch.key} snapshot={snapshot} branch={branch} events={events} prefix={prefix} openReport={openReport} cover={cover}/>}
      {active===1 && <ProjectSpaceTaskReport branch={branch} reportId={reportId} select={setReportId} expanded={expanded} toggle={()=>setExpanded(value=>!value)} openRecord={openRecord}/>}
      {active===2 && <ProjectSpaceCriteria criteria={criteria} scope={scope} projectId={snapshot.project.id} projectName={snapshot.project.name} cover={cover}/>}
      {libraryError && active===2 && <p role="alert">{libraryError}</p>}
    </div>
    {active===0 && <ProjectSpaceTaskComposer key={branch.key} branch={branch}/>}
  </dialog>,document.body);
}
