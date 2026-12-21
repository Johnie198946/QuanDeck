import {useId,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import {ActivityReply} from '../../../src/components/deck/ActivityReply';
import {ReceiptMessage} from '../../../src/components/knowledge/NoteReceiptDetails';
import {TaskReplyActions} from '../../../src/components/projects/TaskReplyActions';
import {confirmableNoteReply} from '../../../src/data/noteReceipts';
import {markNoteReceiptsRead} from '../../../src/data/knowledgeStore';
import {TaskOwnerMark} from '../../../src/components/projects/TaskOwnerMark';
import type {ChatTask} from '../../../src/data/projections/chatTasks';
import {taskKey} from '../../../src/data/workNote';
import {ProjectScheduleButton} from '../ScheduleTodoComposer';
import {ProgressButton} from '../ProjectProgress';
import {useSidebar} from './StudioInspector';
import './chat-tasks.css';

function TaskUpdate({row,hold,fold}:{row:ChatTask;hold:()=>void;fold:()=>void}){
  const {note,activity,openReceipt,prepare,sent,announce}=useSidebar()!;
  const [reading,read]=useState<string>();
  const [error,fail]=useState('');
  const expandButton=useRef<HTMLButtonElement>(null);
  const {snapshot,task,scope,title,latest,request,personal,attention,unread,live,done,preview}=row;
  const target={projectId:scope.project,taskId:task.id,originNoteId:note.id};
  const open=()=>openReceipt(target);
  const message=!live&&!request&&!row.review&&latest?.kind==='回复'?latest:undefined;
  const full=message&&message.id===reading?message:undefined;
  const confirm=full&&confirmableNoteReply(snapshot,full);
  const next=request?'处理请求':live?'查看进度':row.review?'去验收':message?full?'收起回复':'查看回复':
    latest?.kind==='成果'?'查看成果':attention?'去处理':'查看任务';
  function act(){
    if(!message){
      openReceipt({...target,...(request??(!live?latest:undefined)),reviewArtifact:!request&&!live?row.review:undefined});
      return;
    }
    fail('');
    read(full?undefined:message.id);
    if(!full&&unread)void markNoteReceiptsRead(note.id,[message.id]).catch(()=>fail('已读标记未保存。'));
    requestAnimationFrame(()=>expandButton.current?.closest('article')?.scrollIntoView({block:'nearest'}));
  }
  const agent=!!(live||task.noteWork?.agentId||task.plannedAgentId||task.scheduleDispatch||task.owner==='agent');
  const fresh=sent&&!sent.linked&&!done&&!attention&&!latest;
  const status=fresh&&!live?sent.message:row.status;
  const slots=activity?.appointments?.get(row.key);
  const progress=personal&&!done&&!attention&&!live&&!message;
  return <article onClickCapture={hold} className={'qd-chat-task'+(sent?' qd-note-send-receipt':'')} aria-label={'任务 · '+title}
    data-state={attention?'attention':done?'done':live?'active':'saved'}>
    <div className="qd-chat-task-meta">
      <span className="qd-chat-task-who">
        {personal||agent?<TaskOwnerMark snapshot={snapshot} task={task} id={live?.session.agentId} withName agent={agent} size={16}/>:<><Icon name="check-square" size={16}/>任务</>}
      </span>
      <span role="status" aria-atomic="true" className="qd-chat-task-state">
        {unread&&<i aria-label="有新回复"/>}{status}
      </span>
      <button type="button" aria-label={sent?'关闭发送回执':'收起任务摘要'} title={sent?'关闭发送回执':'收起任务摘要'} className="qd-chat-dismiss"
        onClick={e=>{
          if(!sent)return fold();
          e.currentTarget.closest('article')?.querySelector<HTMLButtonElement>('.qd-chat-task-title')?.focus({preventScroll:true});
          announce(undefined);
        }}>
        <Icon name={sent?'close':'chevron-down'} className={sent?undefined:'qd-chat-fold'} size={14}/></button>
    </div>
    <button type="button" className="qd-chat-task-title" onClick={open} title={title}
      aria-label={'打开任务继续反馈 · '+title} aria-haspopup="dialog">{title}</button>
    <button type="button" className="qd-chat-path" title={row.path} aria-label={(scope.subproject?'查看子项目 · ':'查看项目 · ')+row.path}
      onClick={()=>openReceipt({...target,openGroup:true})}>
      <Icon name="folder" size={14}/><span>{row.path}</span><Icon name="chevron-right" size={12}/>
    </button>
    {sent?.linked&&<span className="qd-chat-linked" role="status">{sent.message}</span>}
    {live?.pending?<ActivityReply key={live.key} session={live.session} snapshot={snapshot} projectDialog requestsOnly onOpen={open}/>:
      full?<div className="qd-chat-reply" tabIndex={0} role="region" aria-label="完整任务回复">
        {note.receiptEdits?.[full.id]!==undefined&&<small>以下是 Agent 的原始回复</small>}
        <ReceiptMessage row={full} project={snapshot}/>
      </div>:preview&&<p className="qd-chat-task-preview">{preview}</p>}
    {!full&&row.taskNext&&<p className="qd-chat-task-preview">下一步 · {row.taskNext}</p>}
    {error&&<small role="alert">{error}</small>}
    <div className="qd-chat-task-actions">
      {!done&&<ProjectScheduleButton project={snapshot} taskId={task.id} sourceNoteId={note.id} appointments={slots}/>}
      {!done&&row.deadline&&<span className="qd-chat-deadline">{row.deadline} 截止</span>}
      {progress?<ProgressButton projects={[snapshot]} initial={target} origin={{kind:'note',noteId:note.id}} prepare={prepare}/>:
        !live?.pending&&<button type="button" className="qd-chat-next" data-primary={attention&&!full||undefined}
          ref={expandButton} aria-expanded={message?!!full:undefined} onClick={act}>
          {next}<Icon name={message?'chevron-down':'arrow-right'} size={14}/></button>}
      {confirm&&!confirm.confirmed&&<TaskReplyActions project={snapshot} taskId={task.id} reply={confirm} surface="receipt" confirmOnly/>}
    </div>
  </article>;
}

/** One compact group at the end of the existing conversation. Extra tasks
 * are disclosed in place, without navigating or consuming their unread state. */
export function ChatTasks({latest}:{latest:()=>void}){
  const side=useSidebar();
  const sent=side?.sent;
  const rows=side?.activity?.rows??[];
  const [all,expand]=useState(false);
  const [held,hold]=useState<string>();
  const [folded,fold]=useState<{key:string;at:string;status:string;value:boolean}>();
  const more=useId();
  const toggle=useRef<HTMLButtonElement>(null);
  const summary=useRef<HTMLElement>(null);
  const key=sent&&taskKey(sent.projectId,sent.taskId);
  const selected=key?rows.find(row=>row.key===key):rows.find(row=>row.key===held)??rows[0];
  // Keep a dispatch selected after the short acknowledgement expires. In
  // particular, an open schedule/progress form must not switch its target.
  useLayoutEffect(()=>{
    if(sent){hold(key);expand(false);fold(undefined);latest()}
  },[sent,key,latest]);
  if(!side?.hasTasks)return null;
  // A successful command can precede the projects subscription. Keep its
  // precise acknowledgement and direct task link until the snapshot arrives.
  if(!selected)return sent?<div className="qd-chat-task qd-note-send-receipt qd-chat-ack">
    <span role="status">{sent.message}</span>
    <button type="button" onClick={()=>side.openReceipt({...sent,openGroup:false,originNoteId:side.note.id})}>打开任务继续反馈</button>
    <button type="button" aria-label="关闭发送回执" onClick={()=>side.announce(undefined)}><Icon name="close" size={14}/></button>
  </div>:null;
  const others=rows.filter(row=>row.key!==selected.key);
  const pending=others.filter(row=>row.attention).length;
  const laterTurn=(side.note.studio?.turns.at(-1)?.at??'')>selected.at;
  const {key:selectedKey,at,status}=selected;
  const compact=!sent&&(folded?.key===selected.key&&folded.at===at&&folded.status===status?
    folded.value:laterTurn&&!selected.attention&&!selected.unread&&!selected.live);
  function setCompact(value:boolean){
    fold({key:selectedKey,at,status,value});
    requestAnimationFrame(()=>summary.current?.querySelector<HTMLButtonElement>(value?'.qd-chat-compact':'.qd-chat-task-title')?.focus({preventScroll:true}));
  }
  return <section ref={summary} className="qd-chat-tasks" aria-label="本篇任务" onKeyDown={event=>{
    if(event.key==='Escape'&&all&&!event.defaultPrevented&&event.target instanceof Element&&!event.target.closest('dialog')){
      event.stopPropagation();expand(false);toggle.current?.focus({preventScroll:true});
    }
  }}>
    {!!others.length&&<>
      <button ref={toggle} type="button" className="qd-chat-more" aria-expanded={all} aria-controls={more}
        onClick={()=>expand(value=>!value)}>
        <Icon name="check-square" size={15}/>{all?'收起其他任务':'全部任务'} · {rows.length}
        {!!pending&&!all&&<span>另有 {pending} 项待处理</span>}<Icon name="chevron-down" size={13}/>
      </button>
      <div id={more} className="qd-chat-other" hidden={!all}>
        {all&&others.map(row=><button type="button" key={row.key} title={row.path+' / '+row.title}
          onClick={()=>{
            side.announce(undefined);hold(row.key);expand(false);
            fold({key:row.key,at:row.at,status:row.status,value:false});
            toggle.current?.focus({preventScroll:true});
          }}>
          <span>{row.title}<small>{row.path}</small></span><span data-attention={row.attention||undefined}>{row.status}</span>
        </button>)}
      </div>
    </>}
    {compact?<button type="button" className="qd-chat-more qd-chat-compact" onClick={()=>setCompact(false)}
      aria-label={'展开任务摘要 · '+selected.title+' · '+status}>
      <Icon name="check-square" size={15}/><b>{selected.title}</b>{status}<Icon name="chevron-down" size={13}/>
    </button>:<TaskUpdate key={selected.key} row={selected} hold={()=>hold(selected.key)} fold={()=>setCompact(true)}/>}
  </section>;
}
