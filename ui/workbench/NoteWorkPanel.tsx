import {noteTaskStatus} from '../../src/data/projections/noteTaskProgress';
import {parallelAssignee} from '../../src/data/projections/subprojects';
import { LoadingState } from '../../src/components/ui/LoadingState';
import {lazy,Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {RemovedAnswers} from '../../src/components/knowledge/AnswerDelete';
import {NoteTaskProgress} from '../../src/components/knowledge/NoteTaskProgress';
import {NoteWorkResult} from '../../src/components/knowledge/NoteWorkResult';
import type {useNoteRevisionEdit} from '../../src/components/knowledge/useNoteRevisionEdit';
import {noteCommentIcon} from '../../src/components/knowledge/NoteCommentKind';
import {workTaskKey,type WorkThread} from '../../src/data/projections/noteWorkThreads';
import {replyHighlights} from '../../src/data/projections/replyHighlights';
import {WorkAnnotation} from './WorkAnnotation';
import {InlineAttachmentPreview} from '../../src/components/runtime/AttachmentPreview';
import {Icon} from '../../src/components/ui/Icon';
import type {NoteTaskSource} from '../../src/components/knowledge/NoteTaskDialog';
import type {OpenNoteReceipt} from '../../src/components/knowledge/NoteReceiptMarks';
import type {KnowledgeNote,NoteSelection,NoteExpansion} from '../../src/data/knowledgeNotes';
import {isUnreadReceipt,receiptSelection} from '../../src/data/noteReceipts';
import type {NoteTodo} from '../../src/data/noteTodos';
import {materialTargets} from '../../src/data/projectTaskMaterials';
import {readWorkDocument} from '../../src/data/workDocument';
import {workTaskSource} from './workTaskSource';
import {workDocuments,samePassageResults,type WorkText,type NoteWorkGroup,type NoteWorkRow} from '../../src/data/projections/noteWork';
import type {ProjectCollectionItem} from '../../src/data/projections/projectSpaceCollection';
import {resultExcerpt} from '../../src/data/resultExcerpt';
import {ProjectMaterialActions} from './ProjectMaterialActions';
import {WorkExcerptDialog} from './WorkExcerptDialog';
import {NoteWorkAgenda,type AgendaActions} from './NoteWorkAgenda';
import {NoteWorkStart,type WorkActions} from './NoteWorkStart';
import {TaskDispositionButton} from '../../src/components/projects/TaskDispositionButton';
import {ProgressButton} from './ProjectProgress';
import {ProjectScheduleButton} from './ScheduleTodoComposer';
import {ProgressTrail} from './ProgressTrail';
import {useReadingDetail} from './ReadingDetailContext';
import {EmptyAnnotations,useSidebar} from './studio/StudioInspector';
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
  answers:NoteExpansion[];
  selection?:NoteSelection;
  revisionEdit:ReturnType<typeof useNoteRevisionEdit>;
  ideaRuns:import('../../src/data/noteIdeaFlow').IdeaTaskRun[];
  renderIdeaSidebar:(selected:string|undefined,open:(id:string)=>void,grouped:ReadonlySet<string>,only?:string,inTask?:boolean)=>ReactNode;
  onOpenAnswer:(id:string)=>void;
  conversation:{
    start:(select:(id:string)=>void,source?:NoteSelection,label?:string)=>ReactNode;
    compose:(answer:NoteExpansion)=>ReactNode;
    renderAnswer:(answer:NoteExpansion,current:boolean)=>ReactNode;
    pending:{answerId:string;parentAnswerId?:string;question:string;status:ReactNode}[];
  };
  todos:NoteTodo[];targetTodo?:string;
  onOpen:OpenNoteReceipt;
  onNew:(source:NoteTaskSource)=>void;
  prepare:()=>Promise<unknown>;
}
interface Props extends WorkPanelActions {
  note:KnowledgeNote;body:string;
}

export function NoteWorkPanel({compact=false}:{compact?:boolean}){
  const reading=useReadingDetail()!;
  const {work}=reading;
  const {target,index,note,body,projects,groups,todos,dispatched,onOpen,onNew,onRecall,onEdit,onComplete,linked,prepare}=work;
  const [dispatchId,highlight]=useState('');
  const root=useRef<HTMLDivElement>(null);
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
  const taskKeys=new Set(groups.flatMap(group=>group.rows.map(row=>workTaskKey(group.snapshot.project.id,row.taskId))));
  const extra=index.threads.filter(t=>t.kind==='task'&&!taskKeys.has(t.key));
  const questions=index.threads.filter(t=>t.kind==='question'||t.kind==='idea')
    .sort((a,b)=>b.latest.at.localeCompare(a.latest.at));
  const manual=index.threads.filter(t=>t.kind==='manual').sort((a,b)=>b.latest.at.localeCompare(a.latest.at));
  const grouped=new Set(index.taskIdeas.values());
  for(const thread of questions)if(thread.ideaId)grouped.add(thread.ideaId);
  const ask=(id:string)=>reading.open({kind:'work',id});
  const pending=work.conversation.pending.filter(item=>!item.parentAnswerId||!index.byId.has('answer:'+item.parentAnswerId));
  const revealAll=showQuestions||!!work.thread&&questions.indexOf(work.thread)>=2;
  const composing=target?.id==='new'||target?.id==='annotation';
  const currentKey=work.thread?.key;
  const lastRequest=useRef<typeof target>(undefined);
  // The same scroll surface owns both the list and the expanded document.
  // Reposition only on a deliberate choice, never as streamed text arrives.
  useLayoutEffect(()=>{
    if(!work.active)return;
    const requested=lastRequest.current;
    lastRequest.current=target;
    if(!target||!root.current)return;
    // A pending reply can resolve while the user has returned to writing.
    if(requested===target&&document.activeElement!==document.body&&!root.current.contains(document.activeElement))return;
    const row=root.current.querySelector<HTMLElement>('[data-work-current]');
    const panel=root.current.parentElement;
    if(!row||!panel)return;
    const bounds=panel.getBoundingClientRect(),rect=row.getBoundingClientRect();
    // The initial height can exclude images and document previews. Make room
    // on open, so a late load never has to pull the reader back to the top.
    if(rect.top<bounds.top||rect.bottom>bounds.bottom||composing||row.querySelector('.qn-work-result'))
      panel.scrollTop+=rect.top-bounds.top-3;
    if(!row.contains(document.activeElement)){
      const focus=row.querySelector<HTMLElement>(composing?'textarea':'[data-progress-id],.qn-work-open,summary')??row;
      focus.focus({preventScroll:true});
    }
  },[target,currentKey,work.active,composing]);
  // A newer version can replace a long result. Start at its heading, but
  // never move the editor caret or the scroll position of an explicit version.
  const lastVersion=useRef<{key:string;id:string}>(undefined);
  useLayoutEffect(()=>{
    const row=root.current?.querySelector<HTMLElement>('[data-work-current]');
    const pane=root.current?.parentElement,previous=lastVersion.current;
    const current=work.turn&&currentKey?{id:work.turn.id,key:currentKey}:undefined;
    lastVersion.current=current;
    if(!current||!previous||current.key!==previous.key||current.id===previous.id||target?.exact||
      !row||!pane||!work.active||!row.contains(document.activeElement))return;
    pane.scrollTop+=row.getBoundingClientRect().top-pane.getBoundingClientRect().top-3;
  },[work.turn?.id,currentKey,work.active,target?.exact]);
  const filterLabel={all:'全部任务',attention:'待处理 '+attention,text:'有结果'} as const;
  return <div className="qn-work-content" ref={root}>
    {!tasks.length&&!todos.length&&!questions.length&&!manual.length&&!pending.length&&!extra.length&&!composing&&(compact?
      <EmptyAnnotations/>:<div className="qn-work-lead">
      <div><h2>{body.trim()?'接着这篇笔记':'先记下一个想法'}</h2>
        <p>{body.trim()?'选段提问，或直接发任务':'自由写，也可以从提纲开始'}</p>
      </div>
      <ProgressTrail key={note.id} done={0} total={0} projectId={note.id}/>
    </div>)}
    {!compact&&<NoteWorkStart key={dispatchId} {...work}/>}
    {composing&&<div data-work-current="" className="qn-work-compose">
      {target.id==='annotation'?<WorkAnnotation key={JSON.stringify([target.selection,target.turnId,target.message])} message={target.message} selection={target.selection} turnId={target.turnId}/>:
        <div className="qn-work-ask" role="region" aria-label={target.selection?"就这段提问":"提出问题"}>
          <button type="button" className="qn-work-dismiss" aria-label="收起提问" onClick={()=>work.collapse()}><Icon name="close" size={16}/></button>
          {work.conversation.start(ask,target.selection,target.label)}
        </div>}
    </div>}
    {!!manual.length&&<WorkSection title="我的批注" items={manual}/>}
    {work.renderIdeaSidebar(target?.id,ask,grouped)}
    {(!!questions.length||!!pending.length)&&<section aria-label="想法与回答">
      <div className="qn-work-heading"><h3>想法与回答</h3>
        {questions.length>2&&<button type="button" onClick={()=>{
          if(revealAll&&work.thread&&questions.indexOf(work.thread)>=2)work.collapse(false);
          moreQuestions(!revealAll);
        }} aria-expanded={revealAll}>{revealAll?'收起':'查看全部 · '+questions.length}</button>}
      </div>
      {pending.map(p=><div key={p.answerId} tabIndex={-1} data-work-current={target?.id==='answer:'+p.answerId||undefined}
        className="qn-work-wait"><strong>{p.question}</strong>{p.status}</div>)}
      {questions.slice(0,revealAll?undefined:2).map(t=><WorkEntry key={t.key} thread={t}/>)}
    </section>}
    {!!todos.length&&<NoteWorkAgenda targetTodo={work.targetTodo} onOpen={onOpen} groups={groups} note={note} body={body} todos={todos} projects={projects}
      onRecall={onRecall} onEdit={onEdit} onComplete={onComplete} linked={linked} prepare={prepare}
      collapse={completed>0&&!!tasks.length}/>}
    {!!tasks.length&&<section className="qn-project-tasks" aria-label="本篇项目任务">
      <div className="qn-work-heading">
        <h3>项目任务<small data-complete={done===tasks.length||undefined}>已完成 {done}/{tasks.length}</small></h3>
        {tasks.length>1&&<label className="qn-work-filter">
          {filterLabel[filter]}<Icon name="chevron-down" size={13}/>
          <select aria-label="筛选项目任务" value={filter} onChange={e=>{work.collapse(false);filterBy(e.target.value as typeof filter);}}>
            {(['all','attention','text'] as const).map(key=><option key={key} value={key}>{filterLabel[key]}</option>)}
          </select>
        </label>}
      </div>
      {!tasks.some(visible)&&!work.thread&&<p className="qn-work-hint">{filter==='attention'?'没有待处理的任务':'还没有可用的文字结果'}</p>}
      {groups.map(group=><WorkProject key={group.snapshot.project.id} group={group} body={body}
        dispatched={dispatched} onOpen={onOpen} onNew={onNew} onRecall={onRecall} visible={visible} note={note} todos={todos} prepare={prepare}/>)}
    </section>}
    {!!extra.length&&<WorkSection title="其他结果" items={extra}/>}
    <RemovedAnswers note={note} onRestore={id=>ask('answer:'+id)}/>
  </div>;
}

function WorkSection({title,items}:{title:string;items:WorkThread[]}){
  return <section aria-label={title}>
    <div className="qn-work-heading"><h3>{title}</h3></div>
    {items.map(thread=><WorkEntry key={thread.key} thread={thread}/>)}
  </section>;
}

function WorkEntry({thread}:{thread:WorkThread}){
  const reading=useReadingDetail()!;
  const side=useSidebar();
  const {work}=reading;
  const manual=thread.kind==='manual';
  const current=work.thread===thread;
  const {latest,title}=thread;
  const annotation=manual?work.note.annotations?.find(a=>'manual:'+a.id===latest.id):undefined;
  const [editing,edit]=useState(false);
  useEffect(()=>{if(!current)edit(false);},[current]);
  const description=manual?latest.selection?.quote:replyHighlights(latest.text)[0]||resultExcerpt(latest.text,100);
  const label=manual?'批注':latest.receipt?'结果':'回答';
  const pending=work.conversation.pending.filter(p=>p.parentAnswerId&&work.index.byId.get('answer:'+p.parentAnswerId)===thread);
  return <div data-work-thread={thread.key} className="qn-work-row" data-work-current={current||undefined} data-comment-kind={thread.kind}>
    <div className="qn-work-line">
      <button type="button" className="qn-work-open" aria-expanded={current}
        aria-label={(current?'收起':'查看')+label+' · '+title}
        onClick={e=>{
          if(current){edit(false);work.collapse();}
          else {edit(false);reading.open({kind:'work',id:latest.id},e.currentTarget);}
        }}>
        <span className="qn-work-icon" data-type={thread.kind}><Icon name={noteCommentIcon(thread.kind==='manual'?undefined:thread.kind)} size={17}/></span>
        <span className="qn-work-description"><strong className="qn-work-task">{manual&&current?
          annotation?.turnId?'来自对话':latest.selection?'选段批注':'整篇批注':title}</strong>
          {!current&&description&&<small>{description}</small>}</span>
        {!current&&!!pending.length&&<small>回答中</small>}
        {!current&&thread.turns.length>1&&<small>{thread.turns.length} 轮</small>}
        <Icon name="chevron-down" size={15}/>
      </button>
    </div>
    {current&&(manual?editing?<WorkAnnotation previous={latest} onDone={()=>edit(false)}/>:
      <div className="qn-work-manual">
        {annotation?.message&&<blockquote>{annotation.message.quote}</blockquote>}
        <p>{latest.text}</p>
        {latest.selection&&<blockquote>{latest.selection.quote}</blockquote>}
        {side&&annotation?.selection&&!latest.selection&&<small>原文已变化，带到对话时只引用批注。</small>}
        <div className="qn-work-actions-line">
          {side&&annotation&&<button type="button" className="qds-discuss" onClick={()=>side.cite({
            kind:'annotation',annotationId:annotation.id,text:latest.text,selection:latest.selection,message:annotation.message
          })}><Icon name="message" size={15}/>带到对话</button>}
          {side&&annotation?.turnId&&side.note.studio?.turns.some(turn=>turn.id===annotation.turnId)&&<button type="button" onClick={()=>side.locate(annotation.turnId!)}>
            <Icon name="reply" size={14}/>原对话</button>}
          <button type="button" onClick={()=>edit(true)}><Icon name="pencil" size={14}/>修改批注</button>
        </div>
      </div>:<>
        {thread.ideaId&&work.renderIdeaSidebar(work.target?.id,id=>reading.open({kind:'work',id}),new Set(),thread.ideaId)}
        <NoteWorkResult/>
      </>)}
  </div>;
}

function WorkProject({group:{snapshot,rows},dispatched,note,body,onOpen,onNew,onRecall,visible,todos,prepare}:
  Pick<Props,'dispatched'|'body'|'note'|'onOpen'|'onNew'|'onRecall'|'todos'|'prepare'>&{group:NoteWorkGroup;visible:(row:NoteWorkRow)=>boolean}){
  const {id:projectId,name}=snapshot.project;
  const reading=useReadingDetail()!;
  const {work}=reading;
  const [editHost,attach]=useState<HTMLSpanElement|null>(null);
  const [picks,pick]=useState<WorkText[]>([]);
  const [loading,load]=useState(''),[error,fail]=useState('');
  const request=useRef(0);
  const [report,preview]=useState<ProjectCollectionItem[]>();
  const [excerpts,openExcerpts]=useState<WorkText[]>();
  const [selecting,select]=useState(false);
  const [details,reveal]=useState('');
  const [destination,target]=useState<string>();
  const targets=useMemo(()=>new Set(rows.some(row=>row.attention)?materialTargets(snapshot).map(t=>t.id):[]),[snapshot,rows]);
  const recipient=rows.find(row=>row.taskId===destination);
  const fromIdea=(key:string)=>work.index.taskIdeas.has(key)&&work.target?.id==='idea:'+work.index.taskIdeas.get(key);
  const scoped=rows.filter(row=>{
    const key=workTaskKey(projectId,row.taskId);
    return visible(row)||work.thread?.key===key||fromIdea(key);
  });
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
  const appendButton=(items:WorkText[])=><button type="button" disabled={!!loading||stale} className="qn-work-excerpt"
    aria-haspopup="dialog" onClick={()=>openExcerpts(items)}><Icon name="marquee" size={15}/>选段加回笔记</button>;
  return <article className="qn-work-project" aria-label={name} hidden={!scoped.length&&!selecting&&!excerpts} data-selecting={selecting||undefined}>
    <header><h4><Icon name="folder" size={15}/><span title={name}>{name}</span></h4>
      {(selecting||scoped.some(row=>row.material))&&<button type="button" aria-pressed={selecting}
        onClick={()=>{work.collapse(false);selecting?cancel():select(true);}}><Icon name={selecting?'close':'check-square'} size={14}/>{selecting?'取消':'选用结果'}</button>}
    </header>
    {(selecting?rows:scoped).map(row=>{
      const {taskId,latest,material}=row;
      const title=row.heading??row.title;
      const key=workTaskKey(projectId,taskId);
      const liveRows=reading.runningTasks?.filter(r=>r.taskId===taskId&&r.project.project.id===projectId)??[];
      const card=work.index.taskIdeas.get(key);
      const current=!selecting&&(fromIdea(key)||work.thread?.key===key||work.target?.id===key||liveRows.some(t=>work.target?.id==='progress:'+t.key));
      const source=receiptSelection(row.anchor,body);
      const live=liveRows.find(item=>item.pending)??liveRows.at(-1);
      const hasResult=current&&!!work.turn;
      const alert=row.request;
      const progress=row.progress;
      const edited=latest&&note.receiptEdits?.[latest.id]!==undefined;
      const unread=latest&&isUnreadReceipt(latest,note.readReceiptIds);
      const chosen=picks.find(item=>item.taskId===taskId);
      const originals=selecting&&recipient!==row?workDocuments(row):[];
      const peers=!selecting&&source&&targets.has(taskId)?samePassageResults(rows,row):[];
      const locked=!!loading||stale||picks.length>=20&&!chosen;
      const expanded=!selecting&&!current&&details===taskId;
      const canPick=!!(selecting&&material&&recipient!==row);
      const openLive=(trigger:HTMLElement)=>live?
        reading.open({kind:'work',id:key},trigger):
        alert?reading.readReceipt?.(alert,trigger):task(taskId);
      const team=snapshot.tasks[taskId].parallel;
      const contributors=team && !team.merge && !row.done && parallelAssignee(snapshot,snapshot.tasks[taskId],false);
      const state=noteTaskStatus(live,row.status);
      const excerpt=material?resultExcerpt(material.text,100):contributors || !row.done&&!live&&!alert&&
        (row.personal?(progress?'我跟进':'我跟进 · 暂无进展'):snapshot.tasks[taskId].sessionIds.length?'暂无回复':'尚未派发');
      const preview=expanded||selecting?excerpt:progress?.nextStep?'下一步 · '+progress.nextStep:progress?.text||excerpt;
      const label=canPick?'选用结果':latest?'查看'+latest.kind:contributors?'查看并行分工':'打开任务';
      const status=<span className="qn-work-status">
        {row.done&&<Icon name="check-circle" size={14}/>}{state}
      </span>;
      return <div className="qn-work-row" data-comment-kind="task" data-work-current={current||undefined} key={taskId} ref={recent===taskId?recentRow:undefined}
        data-recent={recent===taskId||undefined} data-state={row.attention?'attention':row.done?'done':'open'}
        data-picked={!!chosen||undefined} data-expanded={expanded||undefined}>
        <div className="qn-work-line">
          {canPick&&<input type="checkbox" checked={!!chosen} aria-label={'选用 · '+title}
            disabled={locked} onChange={e=>choose(material!,e.target.checked)}/>}
          <button type="button" className="qn-work-open" aria-label={(current?'收起结果':label)+' · '+title}
            title={title}
            aria-expanded={!selecting&&(latest||live||current)?current:undefined}
            disabled={canPick&&locked} onClick={e=>{
              if(canPick){choose(material!,!chosen);return;}
              reveal('');
              if(current){work.collapse();return;}
              if(!latest){openLive(e.currentTarget);return;}
              reading.open({kind:'work',id:'receipt:'+latest.id},e.currentTarget);
            }}>
            {!canPick&&<span className="qn-work-icon" data-type={row.attention?'question':row.files?.length?'file':latest?'text':'task'}>
              <Icon name={row.attention?'message-question':latest?.kind==='回复'?'message':latest?'document':'check-square'} size={19}/>
              {unread&&<i aria-label="有新回复"/>}
            </span>}
            <span className="qn-work-description">
              <strong className="qn-work-task">{title}</strong>
              {!current&&preview&&<small>{(!progress||expanded||selecting)&&edited&&<b>已编辑 · </b>}{preview}</small>}
            </span>
            {!current&&(!material||selecting)&&status}
          </button>
          {current&&<>
            <span ref={attach} className="qn-work-edit"/>
            <button type="button" className="qn-work-more" aria-label="收起结果" title="收起结果" onClick={()=>work.collapse()}>
              <Icon name="chevron-down" size={16}/>
            </button>
          </>}
          {!selecting&&!current&&<button type="button" className="qn-work-more" aria-expanded={expanded}
            aria-label={'更多操作 · '+title} title="更多操作" onClick={()=>reveal(expanded?'':taskId)}>
            <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true" fill="currentColor">
              <circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/><circle cx="15" cy="8" r="1.4"/>
            </svg>
          </button>}
        </div>
        {current&&!!liveRows.length&&<NoteTaskProgress tasks={liveRows} onOpen={onOpen}/>}
        {hasResult&&material&&work.turn?.receipt?.id===latest?.id&&<div className="qn-work-quick">
          {appendButton([material])}<span>也可直接划选文字</span>
        </div>}
        {card&&(expanded||current&&fromIdea(key))&&work.renderIdeaSidebar(work.target?.id,
          id=>reading.open({kind:'work',id}),new Set(),card,true)}
        {hasResult&&<NoteWorkResult row={row} editHost={editHost}/>}
        {!selecting&&(!current||!live)&&(live||alert)&&<button type="button" className="qn-work-running" onClick={e=>openLive(e.currentTarget)}>
          {live?.pending?'处理请求':live?(!team&&live.progress.amount)||'查看执行进度':alert?.blockedSessionId?'查看待补充内容':'处理请求'}
          <Icon name="arrow-right" size={13}/>
        </button>}
        {expanded&&progress&&<div className="qn-work-progress">
          <p><strong>进展</strong>{progress.text}</p>
          {progress.nextStep&&<p><strong>下一步</strong>{progress.nextStep}</p>}
          {!row.done&&row.taskNext&&<p><strong>任务下一步</strong>{row.taskNext.nextStep}</p>}
        </div>}
        {!current&&peers.length>0&&peers.length<=20&&<button className="qn-work-peers" type="button"
          title="选用同一段原文派出的已完成结果，核对后补充到这个任务" onClick={()=>{
            work.collapse(false);target(taskId);pick(peers);select(true);
          }}><Icon name="reply" size={14}/>补充同段结果 · {peers.length}</button>}
        {!current&&!!row.files?.length&&<div className="qn-work-files">{row.files.map(file=>
          <span key={file.runId+':'+file.path} title={file.name}>
            <Icon name="attachment" size={15}/>
            <InlineAttachmentPreview runId={file.runId} attachment={file}/>
            {originals.filter(item=>item.document===file).map(item=>
              <button type="button" className="qn-work-document" key={item.id} disabled={locked}
                aria-label={(chosen?.id===item.id?'改用回执 · ':'选用全文 · ')+file.name}
                onClick={()=>chosen?.id===item.id&&material?choose(material,true):void chooseFile(item)}>
                {loading===item.id?'读取中…':chosen?.id===item.id?'已用全文 · 改用回执':'选用全文'}
              </button>)}
          </span>)}</div>}
        {!current&&!selecting&&material&&<div className="qn-work-quick">
          {status}
          <button type="button" className="qn-work-read" onClick={e=>reading.open({kind:'work',id:'receipt:'+material.sourceId},e.currentTarget)}>
            查看{latest?.kind??'结果'}<Icon name="chevron-down" size={13}/>
          </button>
          {appendButton([material])}
        </div>}
        {(expanded||current&&!hasResult&&!live&&fromIdea(key))&&<div className="qn-work-actions" role="group" aria-label={title+' · 操作'}>
          {source?<button type="button" onClick={()=>onRecall(source)} aria-label={'定位原文 · '+title}>
            <Icon name="marquee" size={14}/>原文</button>:<small title={row.anchor.quote}>{row.anchor.prepared?'笔记任务':row.anchor.arrangement?'工作分工':'原文已变'}</small>}
          <button type="button" onClick={()=>task(taskId)}>任务详情</button>
          {latest&&<button type="button" onClick={e=>reading?.readReceipt?.(latest,e.currentTarget)}>查看回执</button>}
          {row.done&&material&&edited&&<button type="button" onClick={()=>createFromNote([material])}
            title="用你的修改版新建任务，原任务保持完成">用这版再做</button>}
          {!row.done&&<TaskDispositionButton action="complete" snapshot={snapshot} taskId={taskId}/>}
          {!row.done&&<ProjectScheduleButton project={snapshot} taskId={taskId} sourceNoteId={note.id}/>}
          <ProgressButton projects={work.projects} origin={{kind:'note',noteId:note.id}} initial={{projectId,taskId}} prepare={prepare}/>
        </div>}
      </div>;
    })}
    {selecting&&<div className="qn-work-pick">
      {recipient&&<p className="qn-work-recipient">补充给「{recipient.title}」</p>}
      {error&&<p role="alert">{error}</p>}
      {stale?<p role="alert">结果已更新，请重新选择。<button type="button" onClick={clear}>清空</button></p>:
        !selected.length?<p>勾选任务结果后，可选段加回笔记或继续使用整份结果。</p>:
        <div className="qn-work-selection">
          <span role="status">已选 {selected.length} 份正文{selected.some(item=>item.document)&&' · 含原件全文'}</span>
          {appendButton(selected)}
        </div>}
      <div className="qn-work-batch">
        <ProjectMaterialActions snapshot={snapshot} items={loading?[]:selected} initialTaskId={destination} compact onTask={task} onCreateFromNote={createFromNote} onDone={cancel}/>
        {selected.length>0&&<button type="button" disabled={!!loading} onClick={()=>preview(selected)}><Icon name="document" size={14}/>整理成网页</button>}
      </div>
    </div>}
    {excerpts&&<WorkExcerptDialog projectId={projectId} items={excerpts} rows={rows} onClose={()=>openExcerpts(undefined)}/>}
    {report&&<Suspense fallback={<LoadingState size="inline">正在排版网页</LoadingState>}><WorkWebReport name={name} projectId={projectId} noteId={note.id} todos={todos} prepare={prepare} items={report} onClose={()=>preview(undefined)}/></Suspense>}
  </article>;
}
