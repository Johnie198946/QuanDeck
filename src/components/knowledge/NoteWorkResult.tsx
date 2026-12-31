import {noteResultFiles} from '../../data/projections/noteResultFiles';
import {AttachmentActions} from '../runtime/AttachmentActions';
import {ReplyFiles,ResultActions} from '../../../ui/workbench/studio/ResultActions';
import type {TaskDraftFocus} from '../../../ui/workbench/ProjectSpaceTaskComposer';
import {ChatAgentScope,useChatRecipient} from '../chat/ChatAgent';
import {useEffect,useRef,useState,type ReactNode} from 'react';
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

// One reader at a time. The larger view shares the turn and the note-local
// draft with the inline reader. Only an explicit append returns to the note.
export function WorkReplyDialog({row,title,onClose}:{row:NoteWorkRow;title:string;onClose:()=>void}){
  const {work}=useReadingDetail()!;
  const [host,attach]=useState<HTMLSpanElement|null>(null);
  const initial=useRef(work.revisionEdit.added);
  useEffect(()=>{
    if(work.revisionEdit.active&&work.revisionEdit.added&&work.revisionEdit.added!==initial.current)onClose();
  },[work.revisionEdit.active,work.revisionEdit.added,onClose]);
  return <ModalDialog className="qn-paper-dialog qn-reply-dialog" aria-label="阅读任务回复"
    initialFocus="[data-qd-dismiss]" onDismiss={onClose} dismissOnBackdrop>
    <header>
      <h2>{title}</h2>
      <span ref={attach} className="qn-work-edit"/>
      <DialogCloseButton label="关闭阅读" onClick={onClose}/>
    </header>
    <div className="qn-reply-body"><NoteWorkResult row={row} editHost={host}/></div>
  </ModalDialog>;
}

export function NoteWorkResult({row,editHost}:{row?:NoteWorkRow;editHost?:HTMLElement|null}){
  const reading=useReadingDetail()!;
  const {work}=reading;
  const {note,turn,thread}=work;
  if(!turn||!thread)return null;
  const latest=thread.latest===turn;
  const running=row&&reading.runningTasks?.some(r=>r.taskId===row.taskId&&r.project.project.id===turn.receipt?.projectId);
  const unreadHistory=thread.turns.some(t=>t!==thread.latest&&t.receipt&&isUnreadReceipt(t.receipt,note.readReceiptIds));
  const latestLabel=running?'上次回复':'最新回复';
  return <section className="qn-work-result" data-project-reply={row?true:undefined} aria-label={turn.answer?'笔记回答':'任务结果'}>
    {running&&thread.turns.length===1&&<small className="qn-work-last">上次回复</small>}
    {thread.turns.length>1&&<div className="qn-work-versions">
      <label>{latest?latestLabel+' · '+thread.turns.length+' 轮':'第 '+(thread.turns.indexOf(turn)+1)+' 轮'}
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
      {!latest&&<button type="button" onClick={e=>reading.open({kind:'work',id:thread.latest.id},e.currentTarget)}>回到最新</button>}
    </div>}
    <WorkBody key={turn.id} row={row} editHost={editHost}/>
  </section>;
}

function when(at:string){
  return new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
}

function WorkBody({row,editHost}:{row?:NoteWorkRow;editHost?:HTMLElement|null}){
  const {api}=useWorkdeck();
  const reading=useReadingDetail()!;
  const {work}=reading;
  const {note,conversation,revisionEdit,body:source}=work;
  const noteId=note.id,thread=work.thread!,turn=work.turn!;
  const {answer,receipt}=turn;
  const recipient=useChatRecipient(JSON.stringify([noteId,answer?.id]),answer?.agentConnectionId,undefined,!!answer?.discussionProjectId);
  const latest=thread.latest===turn;
  const focusDraft=useRef<TaskDraftFocus>(null);
  const [tail,setTail]=useState<HTMLDivElement|null>(null);
  const [error,fail]=useState('');
  const [visited,visit]=useState(false);
  const content=useRef<HTMLDivElement>(null);
  const project=receipt&&work.projects.find(p=>p.project.id===receipt.projectId);
  const previous=thread.turns[thread.turns.indexOf(turn)-1];
  const query=answer?answer.question: previous&&receipt&&project?
    projectSpaceTaskActivity(project,receipt.taskId,receipt.itemId)
      .filter(event=>event.kind==='submission'&&event.actor==='user'&&event.at>previous.at&&event.at<=turn.at)
      .map(event=>event.body).filter(Boolean).join('\n'):'';
  const original=receipt?receiptNarrative(receipt.entry?.record.text??receipt.text).body:turn.text;
  const body=turn.edited?turn.text:original;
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
    <div className="qn-work-text" ref={content} data-work-turn={turn.id} data-work-note={noteId}
      data-clip-note={clip?noteId:undefined} data-clip-receipt={clip?.id}
      data-clip-project={clip?.projectId} data-clip-task={clip?.taskId}>
      <CaptureReceiptSections.Provider value={!!clip}>{document}</CaptureReceiptSections.Provider>
    </div>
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
  const result=<ChatAgentScope value={answer&&latest?recipient:undefined}><HtmlAnnotationScope scope={scope} source={receipt?.replyTurn??(receipt?.entry?.sessionId?{sessionId:receipt.entry.sessionId,runId:receipt.entry.runId}:undefined)}>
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
        receipt&&project&&annotate&&<TaskFollowUp closed={closed}><TaskCommentConversation focusDraft={focusDraft} row={receipt} project={project} tail={tail} revision={turn.edited?body:undefined}/></TaskFollowUp>}
    </div>}
  </HtmlAnnotationScope></ChatAgentScope>;
  if(row&&project&&receipt&&!latest){
    const files=noteResultFiles(project,receipt);
    return <AttachmentActions.Provider value={{files}}><ReplyFiles row={{...row,files}}/>{result}</AttachmentActions.Provider>;
  }
  return row&&project&&latest&&receipt&&row.latest?.id===receipt.id?
    <ResultActions key={receipt.id} project={project} row={row} closed={closed} focusDraft={focusDraft}>{result}</ResultActions>:result;
}

// A confirmed reply stays compact. Marking its HTML is an explicit request
// to prepare feedback on that revision. Nothing is submitted automatically.
function TaskFollowUp({closed,children}:{closed:boolean;children:ReactNode}){
  const annotations=useHtmlAnnotations();
  return !closed||annotations?.marks.length?children:null;
}
