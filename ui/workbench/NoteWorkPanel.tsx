import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {InlineAttachmentPreview} from '../../src/components/runtime/AttachmentPreview';
import {Icon} from '../../src/components/ui/Icon';
import type {NoteTaskSource} from '../../src/components/knowledge/NoteTaskDialog';
import type {OpenNoteReceipt} from '../../src/components/knowledge/NoteReceiptMarks';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {isUnreadReceipt,receiptSelection} from '../../src/data/noteReceipts';
import type {NoteTodo} from '../../src/data/noteTodos';
import {noteQuestionThreads} from '../../src/data/noteQuestionThreads';
import {materialTargets} from '../../src/data/projectTaskMaterials';
import {readWorkDocument} from '../../src/data/workDocument';
import {workTaskSource} from './workTaskSource';
import {workDocuments,samePassageResults,type WorkText,type NoteWorkGroup,type NoteWorkRow} from '../../src/data/projections/noteWork';
import type {ProjectCollectionItem} from '../../src/data/projections/projectSpaceCollection';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import type {Snapshot} from '../../src/data/types';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {NoteWorkAgenda,type AgendaActions} from './NoteWorkAgenda';
import {NoteWorkStart,type WorkActions} from './NoteWorkStart';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {writtenProgress} from '../../src/data/projections/projectProgress';
import {ProgressButton} from './ProjectProgress';
import {ProgressTrail} from './ProgressTrail';
import {useReadingDetail} from './ReadingDetailContext';
import './note-work.css';

export function DailyNoteHeading({day,noteId,todos}:{day:string;noteId:string;todos:NoteTodo[]}){
  const date=new Date(day+'T12:00:00');
  if(!Number.isFinite(date.getTime()))return null;
  return <header className="qn-day-heading">
    <h1><time dateTime={day}>{date.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}</time>
      <small>{date.toLocaleDateString('zh-CN',{weekday:'long'})}</small></h1>
    <ProgressTrail key={noteId} projectId={noteId} done={todos.filter(item=>item.completedAt).length} total={todos.length}/>
  </header>;
}

const WorkWebReport=lazy(()=>import('./WorkWebReport'));
export interface WorkPanelActions extends WorkActions,AgendaActions {
  dispatched?:{projectId:string;taskId:string};
  todos:NoteTodo[];
  onOpen:OpenNoteReceipt;
  onNew:(source:NoteTaskSource)=>void;
  prepare:()=>Promise<unknown>;
}
interface Props extends WorkPanelActions {
  note:KnowledgeNote;body:string;projects:Snapshot[];groups:NoteWorkGroup[];
}

export function NoteWorkPanel({dispatched,note,body,todos,projects,groups,onOpen,onNew,onRecall,onEdit,onComplete,linked,prepare,onWrite,onDispatch,renderDiscussion}:Props){
  const [dispatchId,highlight]=useState('');
  const reading=useReadingDetail();
  const questions=useMemo(()=>noteQuestionThreads(note.expansions.filter(a=>a.answer.trim()))
    .sort((a,b)=>b.turns.at(-1)!.at.localeCompare(a.turns.at(-1)!.at)),[note.expansions]);
  const [showQuestions,moreQuestions]=useState(false);
  const [filter,filterBy]=useState<'all'|'attention'|'text'>('all');
  const tasks=groups.flatMap(group=>group.rows);
  const done=tasks.filter(row=>row.done).length,attention=tasks.filter(row=>row.attention).length;
  const completed=todos.filter(todo=>todo.completedAt).length;
  const visible=(row:NoteWorkRow)=>filter==='attention'?row.attention:filter==='text'?!!row.material:true;
  useEffect(()=>{
    if(!dispatched)return;
    filterBy('all');
    highlight(dispatched.taskId);
  },[dispatched]);
  const filterLabel={all:'全部任务',attention:'待处理 '+attention,text:'有结果'} as const;
  return <div className="qn-work-content">
    {!tasks.length&&!todos.length&&!questions.length&&<div className="qn-work-lead">
      <div><h2>{body.trim()?'接着这篇笔记':'先记下一个想法'}</h2>
        <p>{body.trim()?'选段提问，或直接发任务':'自由写，也可以从提纲开始'}</p>
      </div>
      <ProgressTrail key={note.id} done={0} total={0} projectId={note.id}/>
    </div>}
    <NoteWorkStart key={dispatchId} body={body} renderDiscussion={renderDiscussion} onWrite={onWrite} onRecall={onRecall} onDispatch={onDispatch}/>
    {!!questions.length&&<section aria-label="想法与回答">
      <div className="qn-work-heading"><h3>想法与回答</h3>
        {questions.length>2&&<button type="button" onClick={()=>moreQuestions(!showQuestions)}
          aria-expanded={showQuestions}>{showQuestions?'收起':'查看全部 · '+questions.length}</button>}
      </div>
      {questions.slice(0,showQuestions?undefined:2).map(({key,first,turns})=>{
        const latest=turns.at(-1)!;
        return <button key={key} type="button" className="qn-work-answer"
          onClick={e=>{
            onRecall(latest.selection);
            reading?.open({kind:'chat',id:'answer:'+latest.id},e.currentTarget);
          }}>
          <Icon name="message" size={18}/>
          <span><strong>{first.question}</strong><small>{resultExcerpt(latest.answer,100)}</small></span>
          <small>{turns.length>1?turns.length+' 轮':''}</small>
          <Icon name="chevron-right" size={15}/>
        </button>;
      })}
    </section>}
    {!!todos.length&&<NoteWorkAgenda note={note} body={body} todos={todos} projects={projects}
      onRecall={onRecall} onEdit={onEdit} onComplete={onComplete} linked={linked} prepare={prepare}
      collapse={completed>0&&!!tasks.length}/>}
    {!!tasks.length&&<section aria-label="本篇项目任务">
      <div className="qn-work-heading">
        <h3>项目任务<small>已完成 {done}/{tasks.length}</small></h3>
        {tasks.length>1&&<label className="qn-work-filter">
          {filterLabel[filter]}<Icon name="chevron-down" size={13}/>
          <select aria-label="筛选项目任务" value={filter} onChange={e=>filterBy(e.target.value as typeof filter)}>
            {(['all','attention','text'] as const).map(key=><option key={key} value={key}>{filterLabel[key]}</option>)}
          </select>
        </label>}
      </div>
      {!tasks.some(visible)&&<p className="qn-work-hint">{filter==='attention'?'没有待处理的任务':'还没有可用的文字结果'}</p>}
      {groups.map(group=><WorkProject key={group.snapshot.project.id} group={group} body={body}
        dispatched={dispatched} onOpen={onOpen} onNew={onNew} onRecall={onRecall} visible={visible} note={note} todos={todos} prepare={prepare}/>)}
    </section>}
  </div>;
}

function WorkProject({group:{snapshot,rows},dispatched,note,body,onOpen,onNew,onRecall,visible,todos,prepare}:
  Pick<Props,'dispatched'|'body'|'note'|'onOpen'|'onNew'|'onRecall'|'todos'|'prepare'>&{group:NoteWorkGroup;visible:(row:NoteWorkRow)=>boolean}){
  const {id:projectId,name}=snapshot.project;
  const reading=useReadingDetail();
  const project=useMemo(()=>[snapshot],[snapshot]);
  const [picks,pick]=useState<WorkText[]>([]);
  const [loading,load]=useState(''),[error,fail]=useState('');
  const request=useRef(0);
  const [report,preview]=useState<ProjectCollectionItem[]>();
  const [selecting,select]=useState(false);
  const [details,reveal]=useState('');
  const [destination,target]=useState<string>();
  const targets=useMemo(()=>new Set(rows.some(row=>row.attention)?materialTargets(snapshot).map(t=>t.id):[]),[snapshot,rows]);
  const recipient=rows.find(row=>row.taskId===destination);
  const scoped=rows.filter(visible);
  const recent=dispatched?.projectId===projectId&&scoped.some(row=>row.taskId===dispatched.taskId)?dispatched.taskId:undefined;
  const recentRow=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(recent)recentRow.current?.scrollIntoView({block:'nearest'});
  },[recent]);
  const current=new Set(rows.flatMap(row=>row.material?[row.material.id,...workDocuments(row).map(file=>file.id)]:[]));
  const stale=picks.some(item=>!current.has(item.id))||!!destination&&!targets.has(destination);
  const selected=stale?[]:picks;
  function clear(){request.current++;load('');fail('');pick([]);target(undefined);}
  const cancel=()=>{clear();select(false);};
  function choose(item:WorkText,checked:boolean){
    fail('');
    pick(before=>{
      const others=before.filter(entry=>entry.taskId!==item.taskId);
      if(!checked)return others;
      return others.length===before.length?[...others,item]:before.map(entry=>entry.taskId===item.taskId?item:entry);
    });
  }
  async function chooseFile(item:WorkText){
    if(!item.document||loading)return;
    const token=++request.current;
    load(item.id);fail('');
    try{
      const text=await readWorkDocument(item.document);
      if(token===request.current)choose({...item,text},true);
    }catch(reason){
      if(token===request.current)fail(reason instanceof Error?reason.message:'暂时无法读取原件。');
    }finally{
      if(token===request.current)load('');
    }
  }
  function createFromNote(items:WorkText[],plan?:string){
    if(stale){fail('所选结果已更新，请重新选择。');return;}
    const source=workTaskSource(note,body,projectId,rows,items,cancel,plan);
    if(source)onNew(source);
    else fail('原文位置已改变。请在正文另选一段发任务，勾选「引用本篇结果」。');
  }
  const task=(taskId:string)=>onOpen({projectId,taskId,originNoteId:note.id});
  return <article className="qn-work-project" aria-label={name} hidden={!scoped.length&&!selecting}>
    <header><h4>{name}</h4>
      {(selecting||scoped.some(row=>row.material))&&<button type="button" aria-pressed={selecting}
        onClick={()=>selecting?cancel():select(true)}><Icon name={selecting?'close':'check-square'} size={14}/>{selecting?'取消':'选用结果'}</button>}
    </header>
    {(selecting?rows:scoped).map(row=>{
      const {taskId,title,latest,material}=row;
      const source=receiptSelection(row.anchor,body);
      const runs=reading?.runningTasks?.filter(item=>item.taskId===taskId&&item.project.project.id===projectId);
      const live=runs?.find(item=>item.pending)??runs?.at(-1);
      const alert=row.request;
      const progress=writtenProgress(snapshot.tasks[taskId]).sort((a,b)=>b.at.localeCompare(a.at))[0];
      const edited=latest&&note.receiptEdits?.[latest.id]!==undefined;
      const unread=latest&&isUnreadReceipt(latest,note.readReceiptIds);
      const chosen=picks.find(item=>item.taskId===taskId);
      const originals=selecting&&recipient!==row?workDocuments(row):[];
      const peers=!selecting&&source&&targets.has(taskId)?samePassageResults(rows,row):[];
      const locked=!!loading||stale||picks.length>=20&&!chosen;
      const expanded=!selecting&&details===taskId;
      const canPick=!!(selecting&&material&&recipient!==row);
      const openLive=(trigger:HTMLElement)=>live?
        reading?.open({kind:'comments',id:'progress:'+live.key},trigger):
        alert?reading?.readReceipt?.(alert,trigger):task(taskId);
      const state=live?.progress.label??row.status;
      const excerpt=material?resultExcerpt(material.text,100):!row.done&&!live&&!alert&&
        (snapshot.tasks[taskId].sessionIds.length?'暂无回复':'尚未派发');
      const preview=expanded||selecting?excerpt:progress?.nextStep?'下一步 · '+progress.nextStep:progress?.text||excerpt;
      const document=!selecting&&row.files?.length===1?row.files[0]:undefined;
      const label=canPick?'选用结果':latest?'查看'+latest.kind:'打开任务';
      return <div className="qn-work-row" key={taskId} ref={recent===taskId?recentRow:undefined}
        data-recent={recent===taskId||undefined} data-state={row.attention?'attention':row.done?'done':'open'}
        data-picked={!!chosen||undefined} data-expanded={expanded||undefined}>
        <div className="qn-work-line">
          {canPick&&<input type="checkbox" checked={!!chosen} aria-label={'选用 · '+title}
            disabled={locked} onChange={e=>choose(material!,e.target.checked)}/>}
          {document&&<span className="qn-work-icon qn-work-preview" data-type="file">
            <InlineAttachmentPreview runId={document.runId} attachment={document} compact/>
            {unread&&<i aria-label="有新回复"/>}
          </span>}
          <button type="button" className="qn-work-open" aria-label={label+' · '+title}
            disabled={canPick&&locked} onClick={e=>{
              if(canPick){choose(material!,!chosen);return;}
              if(!latest){openLive(e.currentTarget);return;}
              onRecall(source);
              reading?.readReceipt?.(latest,e.currentTarget,'chat');
            }}>
            {!canPick&&!document&&<span className="qn-work-icon" data-type={row.attention?'question':row.files?.length?'file':latest?'text':'task'}>
              <Icon name={row.attention?'message-question':row.files?.length?'attachment':latest?'list-bullets':'check-square'} size={19}/>
              {unread&&<i aria-label="有新回复"/>}
            </span>}
            <span className="qn-work-description">
              <strong className="qn-work-task">{title}</strong>
              {preview&&<small>{(!progress||expanded||selecting)&&edited&&<b>已编辑 · </b>}{preview}</small>}
            </span>
            {!selecting&&<span className="qn-work-status" title={state}>{row.done?<><Icon name="check" size={16}/><span className="qd-visually-hidden">{state}</span></>:state}</span>}
          </button>
          {!selecting&&<button type="button" className="qn-work-more" aria-expanded={expanded}
            aria-label={'更多操作 · '+title} title="更多操作" onClick={()=>reveal(expanded?'':taskId)}>
            <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true" fill="currentColor">
              <circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/><circle cx="15" cy="8" r="1.4"/>
            </svg>
          </button>}
        </div>
        {!selecting&&(live||alert)&&<button type="button" className="qn-work-running" onClick={e=>openLive(e.currentTarget)}>
          {live?.pending?'处理请求':live?live.progress.amount||'查看执行进度':alert?.blockedSessionId?'查看待补充内容':'处理请求'}
          <Icon name="arrow-right" size={13}/>
        </button>}
        {expanded&&progress&&<div className="qn-work-progress">
          <p><strong>进展</strong>{progress.text}</p>
          {progress.nextStep&&<p><strong>下一步</strong>{progress.nextStep}</p>}
        </div>}
        {peers.length>0&&peers.length<=20&&<button className="qn-work-peers" type="button"
          title="选用同一段原文派出的已完成结果，核对后补充到这个任务" onClick={()=>{
            target(taskId);pick(peers);select(true);
          }}><Icon name="reply" size={14}/>补充同段结果 · {peers.length}</button>}
        {(selecting||expanded&&!document)&&!!row.files?.length&&<div className="qn-work-files">{row.files.map(file=>
          <span key={file.runId+':'+file.path}>
            <InlineAttachmentPreview runId={file.runId} attachment={file}/>
            {originals.filter(item=>item.document===file).map(item=>
              <button type="button" className="qn-work-document" key={item.id} disabled={locked}
                aria-label={(chosen?.id===item.id?'改用回执 · ':'选用全文 · ')+file.name}
                onClick={()=>chosen?.id===item.id&&material?choose(material,true):void chooseFile(item)}>
                {loading===item.id?'读取中…':chosen?.id===item.id?'已用全文 · 改用回执':'选用全文'}
              </button>)}
          </span>)}</div>}
        {expanded&&<div className="qn-work-actions" role="group" aria-label={title+' · 操作'}>
          {source?<button type="button" onClick={()=>onRecall(source)} aria-label={'定位原文 · '+title}>
            <Icon name="marquee" size={14}/>原文</button>:<small title={row.anchor.quote}>原文已变</small>}
          <button type="button" onClick={()=>task(taskId)}>任务详情</button>
          {latest&&<button type="button" onClick={e=>reading?.readReceipt?.(latest,e.currentTarget)}>查看回执</button>}
          {row.done&&material&&edited&&<button type="button" onClick={()=>createFromNote([material])}
            title="用你的修改版新建任务，原任务保持完成">用这版再做</button>}
          {!row.done&&<TaskDispositionButton action="complete" snapshot={snapshot} taskId={taskId}/>}
          <ProgressButton projects={project} origin={{kind:'note',noteId:note.id}} initial={{projectId,taskId}} prepare={prepare}/>
        </div>}
      </div>;
    })}
    {selecting&&<div className="qn-work-pick">
      {recipient&&<p className="qn-work-recipient">补充给「{recipient.title}」</p>}
      {error&&<p role="alert">{error}</p>}
      {stale?<p role="alert">结果已更新，请重新选择。<button type="button" onClick={clear}>清空</button></p>:
        !selected.length?<p>勾选回复或成果正文。Markdown 和纯文本附件可点「选用全文」替换回执。</p>:
        <span role="status">已选 {selected.length} 份正文{selected.some(item=>item.document)&&' · 含原件全文'}</span>}
      <ProjectMaterialActions snapshot={snapshot} items={loading?[]:selected} initialTaskId={destination} compact onTask={task} onCreateFromNote={createFromNote} onDone={cancel}/>
      {selected.length>0&&<button type="button" disabled={!!loading} className="qr-primary-action" onClick={()=>preview(selected)}>整理成网页<Icon name="arrow-right" size={14}/></button>}
    </div>}
    {report&&<Suspense fallback={<p role="status">正在排版…</p>}><WorkWebReport name={name} projectId={projectId} noteId={note.id} todos={todos} prepare={prepare} items={report} onClose={()=>preview(undefined)}/></Suspense>}
  </article>;
}
