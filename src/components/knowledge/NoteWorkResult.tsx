import {useFigureMemory,useFigureValue,type FigureMemory} from '../../../ui/workbench/studio/useFigureValue';
import {TaskFigure} from '../../../ui/workbench/studio/TaskFigure';
import {receiptPreview} from '../../data/projections/taskPreview';
import {noteResultFiles} from '../../data/projections/noteResultFiles';
import {AttachmentActions} from '../runtime/AttachmentActions';
import {ReplyFiles,ResultActions} from '../../../ui/workbench/studio/ResultActions';
import type {TaskDraftFocus} from '../../../ui/workbench/ProjectSpaceTaskComposer';
import {ChatAgentScope,useChatRecipient} from '../chat/ChatAgent';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useSurfaceChange} from '../ui/surfaceMotion';
import {effectsReduced} from '../ui/useReducedEffects';
import {createPortal} from 'react-dom';
import {confirmableNoteReply,isUnreadReceipt} from '../../data/noteReceipts';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {canCompleteReply} from '../../data/taskClosure';
import {TaskReplyActions} from '../projects/TaskReplyActions';
import {deliveryReview} from '../../data/deliveryReview';
import {ResultReviewEntry} from '../../../ui/workbench/ResultReviewEntry';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import {HtmlAnnotationScope,useHtmlAnnotations,answerAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import {Icon} from '../ui/Icon';
import {DialogCloseButton,ModalDialog} from '../ui/ModalDialog';
import {useReadingDetail} from '../../../ui/workbench/ReadingDetailContext';
import {AnswerInsert} from '../../../ui/workbench/ReadingUpdateEntry';
import {TaskDispositionButton} from '../projects/TaskDispositionButton';
import {receiptNarrative} from '../../data/receiptNarrative';
import {CaptureReceiptSections} from '../results/receiptMarkdownSections';
import {NoteDelivery,ReceiptMessage} from './NoteReceiptDetails';
import {ReceiptTextEdit} from './ReceiptTextEdit';
import {TaskCommentConversation,TaskRequestMessage} from './TaskCommentConversation';
import {NoteAnswerCopyButton} from './NoteAnswerCopyButton';
import {mutateKnowledge} from '../../data/knowledgeStore';
import {locateRevisionQuote} from '../../data/noteRevision';
import type {NoteWorkRow} from '../../data/projections/noteWork';
import {SavedAnswerStatus} from './NoteAnswerStatus';
import {AnswerDelete} from './AnswerDelete';
import {AnswerBookmark} from './AnswerBookmark';
import {NoteRevisionActions} from './NoteRevisionActions';
import {AnswerSources} from './AnswerSources';
import './note-work-result.css';
import './note-reply-reader.css';

// Both entrances use the same selected receipt, draft and read state.
export function WorkReplyDialog({row,title,onClose}:{row:NoteWorkRow;title:string;onClose:()=>void}){
  const {work}=useReadingDetail()!;
  const [editHost,attach]=useState<HTMLSpanElement|null>(null);
  const [tools,place]=useState<HTMLDivElement|null>(null);
  const initial=useRef(work.revisionEdit.added);
  const dialog=useRef<HTMLDialogElement>(null);
  const header=useRef<HTMLElement>(null);
  const turn=work.turn;
  const body=useSurfaceChange<HTMLDivElement>(turn&&work.thread?work.thread.turns.indexOf(turn):0,'step');
  const positions=useRef(new Map<string,number>());
  const height=useRef(0);
  // Keep each round's place while comparing. A new reply in the background
  // must neither move the current text nor replay the page transition.
  useLayoutEffect(()=>{
    const paper=dialog.current,page=body.current,id=turn?.id;
    if(!paper||!page||!id)return;
    // Ease the paper edges between rounds without scaling the type or controls.
    const from=height.current,to=paper.offsetHeight;
    const morph=from&&Math.abs(from-to)>2&&!effectsReduced()&&!document.hidden
      ?paper.animate([{height:from+'px'},{height:to+'px'}],
        {duration:255,easing:'cubic-bezier(.18,.8,.27,1)',id:'qn-round-size'})
      :undefined;
    page.scrollTop=positions.current.get(id)??0;
    const mark=()=>{
      height.current=paper.offsetHeight;
      const distance=page.scrollHeight-page.clientHeight;
      const progress=distance>0?Math.max(0,Math.min(1,page.scrollTop/distance)):0;
      header.current?.style.setProperty('--read',String(progress));
      page.toggleAttribute('data-above',progress>0);
      page.toggleAttribute('data-below',distance>0&&progress<1);
    };
    const remember=()=>{positions.current.set(id,page.scrollTop);mark()};
    const size=new ResizeObserver(mark);
    size.observe(paper);
    size.observe(page);
    if(page.firstElementChild)size.observe(page.firstElementChild);
    page.addEventListener('scroll',remember,{passive:true});
    mark();
    return ()=>{size.disconnect();page.removeEventListener('scroll',remember);morph?.cancel()};
  },[turn?.id,body]);
  function dismiss(){
    const node=dialog.current;
    if(!node||document.hidden||effectsReduced()){onClose();return}
    if(node.dataset.closing)return;
    node.dataset.closing='true';
    const exit=node.getAnimations().find(a=>a instanceof CSSAnimation&&a.animationName==='qn-paper-close');
    const finish=()=>{if(dialog.current===node)onClose()};
    if(exit)void exit.finished.then(finish,finish);
    else finish();
  }
  useEffect(()=>{
    if(work.revisionEdit.active&&work.revisionEdit.added&&work.revisionEdit.added!==initial.current)onClose();
  },[work.revisionEdit.active,work.revisionEdit.added,onClose]);
  return <ModalDialog className="qn-paper-dialog qn-reply-dialog" aria-label="阅读任务回复"
    dialogRef={dialog} initialFocus="[data-qd-dismiss]" onDismiss={dismiss} dismissOnBackdrop>
    <header ref={header}>
      <h2 title={title}>{title}</h2>
      <ReplyVersions row={row} compact/>
      <DialogCloseButton label="关闭阅读" onClick={dismiss}/>
    </header>
    <div className="qn-reply-body" ref={body}>
      <NoteWorkResult row={row} editHost={editHost} readerTools={tools}/>
    </div>
    <footer className="qn-reply-tools">
      <span ref={attach} className="qn-work-edit"/>
      <div ref={place}/>
    </footer>
  </ModalDialog>;
}

function ReplyVersions({row,compact}:{row?:NoteWorkRow;compact?:boolean}){
  const reading=useReadingDetail()!;
  const {note,turn,thread}=reading.work;
  if(!turn||!thread)return null;
  const latest=thread.latest===turn;
  const running=row&&reading.runningTasks?.some(r=>r.taskId===row.taskId&&r.project.project.id===turn.receipt?.projectId);
  if(thread.turns.length<2)return running?<small className="qn-work-last">上次回复</small>:null;
  const unreadHistory=thread.turns.some(t=>t!==thread.latest&&t.receipt&&isUnreadReceipt(t.receipt,note.readReceiptIds));
  const latestLabel=running?'上次回复':'最新回复';
  const round='第 '+(thread.turns.indexOf(turn)+1)+' 轮';
  const label=compact?(running?latestLabel:round):latestLabel+' · '+thread.turns.length+' 轮';
  return <div className="qn-work-versions">
    <label title={latest?latestLabel+' · '+round:round}>
      {latest?label:round}
      {latest&&unreadHistory&&<i aria-label="历史回复有未读" title="历史回复有未读"/>}
      <Icon name="chevron-down" size={13}/>
      <select aria-label="选择历史回复" value={turn.id} onChange={e=>{
        const id=e.target.value;
        reading.open({kind:'work',id,exact:id!==thread.latest.id},e.currentTarget);
      }}>
        {[...thread.turns].reverse().map((t,i)=><option key={t.id} value={t.id}>
          {i===0?latestLabel:'第 '+(thread.turns.length-i)+' 轮'}{t.receipt&&isUnreadReceipt(t.receipt,note.readReceiptIds)?' · 未读':''}　{when(t.at)}
        </option>)}
      </select>
    </label>
    {!latest&&<button type="button" onClick={e=>{
      const source=e.currentTarget;
      if(compact)source.parentElement?.querySelector('select')?.focus({preventScroll:true});
      reading.open({kind:'work',id:thread.latest.id},source);
    }}>回到最新</button>}
  </div>;
}

type ResultProps={row?:NoteWorkRow;editHost?:HTMLElement|null;readerTools?:HTMLElement|null};

export function NoteWorkResult({row,editHost,readerTools}:ResultProps){
  const {turn,thread}=useReadingDetail()!.work;
  const memory=useFigureMemory(readerTools!==undefined?turn?.id:undefined);
  if(!turn||!thread)return null;
  return <section className="qn-work-result" data-project-reply={row?true:undefined} aria-label={turn.answer?'笔记回答':'任务结果'}>
    {readerTools===undefined&&<ReplyVersions row={row}/>}
    <WorkBody key={turn.id} row={row} editHost={editHost} readerTools={readerTools} memory={memory}/>
  </section>;
}

function when(at:string){
  return new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
}

function WorkBody({row,editHost,readerTools,memory}:ResultProps&{memory:FigureMemory}){
  const [showSource,show]=useFigureValue(memory,'source',false);
  const {api}=useWorkdeck();
  const reading=useReadingDetail()!;
  const {work}=reading;
  const {note,conversation,revisionEdit,body:source}=work;
  const noteId=note.id,thread=work.thread!,turn=work.turn!;
  const {answer,receipt}=turn;
  const recipient=useChatRecipient(JSON.stringify([noteId,answer?.id]),answer?.agentConnectionId,undefined,!!answer?.discussionProjectId);
  const latest=thread.latest===turn;
  const focusDraft=useRef<TaskDraftFocus>(null);
  const askButton=useRef<HTMLButtonElement>(null);
  const [tail,setTail]=useState<HTMLDivElement|null>(null);
  const [error,fail]=useState('');
  const [visited,visit]=useState(false);
  const content=useRef<HTMLDivElement>(null);
  const project=receipt&&work.projects.find(p=>p.project.id===receipt.projectId);
  const inReader=readerTools!==undefined;
  const current=row&&project&&receipt&&latest&&row.latest?.id===receipt.id;
  const history=row&&project&&receipt&&!latest?{...row,files:noteResultFiles(project,receipt)}:undefined;
  const fileRow=current?row:history;
  const previous=thread.turns[thread.turns.indexOf(turn)-1];
  const query=answer?answer.question: previous&&receipt&&project?
    projectSpaceTaskActivity(project,receipt.taskId,receipt.itemId)
      .filter(event=>event.kind==='submission'&&event.actor==='user'&&event.at>previous.at&&event.at<=turn.at)
      .map(event=>event.body).filter(Boolean).join('\n'):'';
  const original=receipt?receiptNarrative(receipt.entry?.record.text??receipt.text).body:turn.text;
  const body=turn.edited?turn.text:original;
  const figure=useMemo(()=>inReader&&fileRow&&receipt?receiptPreview(receipt,body,fileRow.files,turn.edited):undefined,
    [inReader,receipt,body,turn.edited,fileRow?.files]);
  const gallery=!showSource&&figure?.view.kind==='gallery'?figure.view.pictures:undefined;
  const attachments=gallery&&fileRow?{...fileRow,files:fileRow.files?.filter(f=>!gallery.includes(f))}:fileRow;
  const reply=latest&&receipt&&project?confirmableNoteReply(project,receipt):undefined;
  const task=receipt&&project?.tasks[receipt.taskId];
  const closed=!!(row?.done||task?.manualClosure||task?.completion||receipt&&project?.collaboration?.tasks[receipt.taskId]?.archived);
  const review=latest&&row&&project&&receipt?.entry?.artifactId?deliveryReview(project,receipt.entry.artifactId):null;
  const showReview=review?.current&&(review.reviewable||review.accepted);
  const annotate=!!(receipt&&project&&task&&(row||receipt.itemId)&&!task.manualClosure&&!task.completion&&
    !project.collaboration?.tasks[receipt.taskId]?.archived&&(!closed||receipt.replyTurn?.confirmed));
  const scope=!latest?undefined:answer?answerAnnotationScope(noteId,answer.id):receipt&&annotate?receiptAnnotationScope(receipt):undefined;
  const pending=answer&&conversation.pending.filter(p=>p.parentAnswerId&&work.index.byId.get('answer:'+p.parentAnswerId)===thread);
  const inputs=answer?.ideaInputs??work.ideaRuns.find(run=>run.projectId===receipt?.projectId&&run.taskId===receipt?.taskId)?.inputs;
  const canLocate=turn.selection&&locateRevisionQuote(source,turn.selection)!==undefined;
  const canRevise=answer&&turn.selection&&canLocate&&!turn.adopted;
  const canUndo=revisionEdit.active&&revisionEdit.commentId===turn.id;
  async function feedback(id:string,value:'up'|'down'){
    fail('');
    try{
      await mutateKnowledge(library=>{
        const saved=library.notes.find(n=>n.id===noteId&&!n.archivedAt);
        if(!saved)throw Error('笔记已移除');
        const next={...saved.commentFeedback};
        if(next[id]===value)delete next[id];else next[id]=value;
        saved.commentFeedback=next;
      },noteId);
    }catch{fail('反馈保存失败，请重试。');}
  }
  const clip=receipt;
  const document=answer?conversation.renderAnswer(answer,latest):
    receipt?.entry&&project?<NoteDelivery receipt={receipt} taskId={receipt.taskId} project={project} entry={receipt.entry}
      workingBody={turn.edited?body:undefined} message inChat showReply={false}
      confirmResult={latest&&!closed&&!turn.edited&&!showReview}/>:
    receipt?<ReceiptMessage row={receipt} project={project} workingBody={turn.edited?body:undefined}/>:null;
  const rendered=(edit?:ReactNode)=><>
    {query&&query!==thread.title&&<div className="qn-work-instruction"><TaskRequestMessage id={turn.id} text={query} revision={previous?.edited?previous.text:undefined}/></div>}
    {!!inputs?.length&&<details className="qn-idea-actions"><summary>本次引用的结论</summary>
      <ul>{inputs.map(input=><li key={input.version}>{input.text}</li>)}</ul>
    </details>}
    {answer&&<SavedAnswerStatus connection={answer.agentConnectionId} durationMs={answer.generationDurationMs}/>}
    {latest&&receipt?.replyTurn?.sessionId===task?.parallel?.merge?.sessionId&&!!task?.parallel?.merge&&
      !!(task.parallel.merge.pending??task.parallel.merge.omitted).length&&
      <small>汇总时有 {(task.parallel.merge.pending??task.parallel.merge.omitted).length} 份分工需主 Agent 补充核对。</small>}
    {figure&&<TaskFigure preview={figure} content={content} source={showSource} swap={()=>show(!showSource)} memory={memory}/>}
    <div className="qn-work-text" ref={content} hidden={!!figure&&figure.view.kind!=='outline'&&!showSource} data-work-turn={turn.id} data-work-note={noteId}
      data-clip-note={clip?noteId:undefined} data-clip-receipt={clip?.id}
      data-clip-project={clip?.projectId} data-clip-task={clip?.taskId}>
      <CaptureReceiptSections.Provider value={!!clip}>{document}</CaptureReceiptSections.Provider>
    </div>
    {inReader&&attachments&&<ReplyFiles row={attachments} compact/>}
    {!!answer?.sources?.length&&<AnswerSources sources={answer.sources}/>}
    {turn.edited&&<details className="qnr-origin"><summary>查看 Agent 原文</summary><pre>{original}</pre></details>}
    {row?editHost&&edit&&createPortal(edit,editHost):<div className="qn-work-utilities">
      <div className="qn-work-actions-line" role="group" aria-label="结果操作">
        <NoteAnswerCopyButton answer={body} noteId={noteId} files={answer?note.attachments:undefined}
          projectId={receipt?.projectId} outputId={receipt?.entry?.record.outputId} iconOnly/>
        {edit}
        {answer&&<>
          <AnswerBookmark answerId={answer.id} text={answer.answer} compact/>
          <button type="button" title="回答详情" aria-label="回答详情" onClick={()=>work.onOpenAnswer(answer.id)}><Icon name="expand" size={15}/></button>
          <AnswerInsert answer={answer} onInsert={reading.insertCommentAnswer}/>
        </>}
        {turn.adopted&&<small>已采纳</small>}
      </div>
      <time dateTime={turn.at}>{when(turn.at)}</time>
      <details className="qn-work-secondary" onToggle={event=>{if(event.currentTarget.open) visit(true)}}>
        <summary onMouseDown={e=>e.preventDefault()}>原文与反馈</summary>
        {!canRevise && (canLocate||turn.adopted?<button type="button" className="qn-work-quote" title="定位原文"
          onClick={()=>work.onRecall(turn.adopted??turn.selection)}>{(turn.adopted??turn.selection)?.quote}</button>:<small>原选段已更改</small>)}
        {visited&&turn.selection&&canRevise&&<NoteRevisionActions content={content} selectionFirst markdown={body}
          target={{selection:turn.selection,apply:(selection,replacement)=>revisionEdit.apply(selection,replacement,{commentId:turn.id})}}/>}
        <div className="qn-work-actions-line">
          {canRevise&&<button type="button" title="定位原文" onClick={()=>work.onRecall(turn.selection)}>定位原文</button>}
          {(['up','down'] as const).map(value=><button type="button" key={value} aria-label={value==='up'?'有帮助':'无帮助'}
            aria-pressed={note.commentFeedback?.[turn.id]===value} onClick={()=>void feedback(turn.id,value)}>
            <Icon name={value==='up'?'thumb-up':'thumb-down'} size={16}/></button>)}
          {answer&&<AnswerDelete answer={answer} noteId={noteId} onDeleted={()=>work.collapse()}/>}
          {receipt&&<button type="button" onClick={e=>reading.readReceipt?.(receipt,e.currentTarget)}>查看回执</button>}
          {error&&<p role="alert">{error}</p>}
        </div>
      </details>
    </div>}
    {canUndo&&<div className="qn-work-revision"><button type="button" onClick={()=>void revisionEdit.toggle()}>{revisionEdit.undone?'重做替换':'撤销替换'}</button>
      {revisionEdit.issue&&<span role="alert">{revisionEdit.issue}</span>}</div>}
  </>;
  const result=<>
    <ChatAgentScope value={answer&&latest?recipient:undefined}><HtmlAnnotationScope scope={scope} source={receipt?.replyTurn??(receipt?.entry?.sessionId?{sessionId:receipt.entry.sessionId,runId:receipt.entry.runId}:undefined)}>
    {!inReader&&fileRow&&<ReplyFiles row={fileRow}/>}
    {receipt&&latest?<ReceiptTextEdit noteId={noteId} receiptId={receipt.id} original={original}
      working={turn.edited?body:undefined}>{rendered}</ReceiptTextEdit>:rendered()}
    {latest&&pending?.map(p=><div key={p.answerId} className="qn-work-wait">
      <strong>{p.question}</strong>{p.status}
    </div>)}
    <div className="qn-work-followups" ref={setTail}/>
    {latest&&(answer||!closed||annotate||showReview)&&<div className="qn-work-next">
      {row&&receipt&&project&&<div className="qn-work-decision">
        {showReview&&receipt.entry&&<ResultReviewEntry snapshot={project} taskId={receipt.taskId} itemId={receipt.itemId} result={receipt.entry}>
          {turn.edited&&review.reviewable?<><Icon name="check-square" size={14}/>审阅原件</>:undefined}
        </ResultReviewEntry>}
        {!closed&&!showReview&&(!turn.edited&&reply&&(!reply.confirmed||canCompleteReply(project,receipt.taskId,reply,api.mode==='live'))?
          <TaskReplyActions project={project} taskId={receipt.taskId} itemId={receipt.itemId} surface="comment" reply={reply} confirmOnly/>:
          !receipt.itemId&&<TaskDispositionButton action="complete" snapshot={project} taskId={receipt.taskId}/>)}
      </div>}
      {answer?<div className="qn-comment-chat">{conversation.compose(answer)}</div>:
        receipt&&project&&annotate&&<TaskFollowUp closed={closed}><TaskCommentConversation askButton={inReader&&current&&!closed?askButton:undefined} focusDraft={focusDraft} row={receipt} project={project} tail={tail} revision={turn.edited?body:undefined}/></TaskFollowUp>}
    </div>}
  </HtmlAnnotationScope></ChatAgentScope></>;
  if(history)return <AttachmentActions.Provider value={{files:history.files}}>{result}</AttachmentActions.Provider>;
  return current?<ResultActions key={receipt.id} project={project} row={row} closed={closed} focusDraft={focusDraft}
    readerTools={readerTools} askButton={askButton}>{result}</ResultActions>:result;
}

// A confirmed reply stays compact. Marking its HTML is an explicit request
// to prepare feedback on that revision. Nothing is submitted automatically.
function TaskFollowUp({closed,children}:{closed:boolean;children:ReactNode}){
  const annotations=useHtmlAnnotations();
  return !closed||annotations?.marks.length?children:null;
}
