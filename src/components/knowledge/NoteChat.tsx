import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import type {Snapshot} from '../../data/types';
import type {NoteExpansion,NoteSelection} from '../../data/knowledgeNotes';
import {confirmableNoteReply,type NoteReceipt} from '../../data/noteReceipts';
import {TaskReplyActions} from '../projects/TaskReplyActions';
import {deliveryReview} from '../../data/deliveryReview';
import {ResultReviewEntry} from '../../../ui/workbench/ResultReviewEntry';
import {readableBlocks} from '../../../ui/workbench/NoteBlocks';
import {noteQuoteLabel} from '../../data/noteDispatchPictures';
import {resultExcerpt} from '../../data/resultExcerpt';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import {HtmlAnnotationScope,answerAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import {Icon} from '../ui/Icon';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import {QuestionAgent} from './QuestionContext';
import {ChatUserMessage,ChatAssistantMessage} from '../../../ui/workbench/ChatMessages';
import {useReadingDetail} from '../../../ui/workbench/ReadingDetailContext';
import {AnswerInsert} from '../../../ui/workbench/ReadingUpdateEntry';
import {workTaskSource} from '../../../ui/workbench/workTaskSource';
import {ProgressButton} from '../../../ui/workbench/ProjectProgress';
import {TaskDispositionButton} from '../projects/TaskDispositionButton';
import {receiptNarrative} from '../../data/receiptNarrative';
import {NoteDelivery,ReceiptMessage} from './NoteReceiptDetails';
import {ReceiptTextEdit} from './ReceiptTextEdit';
import {TaskCommentConversation,TaskRequestMessage} from './TaskCommentConversation';
import {NoteAnswerCopyButton} from './NoteAnswerCopyButton';
import {ResultContent} from '../results/ResultDocument';
import './note-chat.css';

export interface ChatSource{
  id:string;title:string;quote:string;at:string;text:string;answer?:NoteExpansion;receipt?:NoteReceipt;edited?:boolean;selection?:NoteSelection;
}
export type ChatThread={title:string;turns:ChatSource[]};
export type ChatComposerSource={
  compose:(answer:NoteExpansion)=>ReactNode;
  start?:(select:(id:string)=>void)=>ReactNode;
  pending?:{answerId:string;parentAnswerId?:string;question:string;status:ReactNode}[];
};

export function NoteChat({threads,projects,noteId,selected,onSelect,onReveal,conversation}:{
  threads:ChatThread[];projects:Map<string,Snapshot>;noteId:string;selected?:string;
  onSelect:(id:string)=>void;onReveal:(id:string)=>void;conversation?:ChatComposerSource;
}){
  const reading=useReadingDetail(),work=reading?.work;
  const [tail,setTail]=useState<HTMLDivElement|null>(null);
  const [tools,attachTools]=useState<HTMLSpanElement|null>(null);
  const history=useRef<HTMLDivElement>(null);
  const ordered=[...threads].sort((a,b)=>b.turns.at(-1)!.at.localeCompare(a.turns.at(-1)!.at));
  const thread=selected==='new'?undefined:ordered.find(t=>t.turns.some(turn=>turn.id===selected))??(selected?.startsWith('answer:')?undefined:ordered[0]);
  const current=thread?.turns.at(-1),receipt=current?.receipt,answer=current?.answer;
  const project=receipt&&projects.get(receipt.projectId);
  const followups=receipt&&project?projectSpaceTaskActivity(project,receipt.taskId,receipt.itemId)
    .filter(event=>event.kind==='submission'&&event.actor==='user'):[];
  const pending=conversation?.pending?.filter(p=>answer?p.parentAnswerId===answer.id:!current&&!p.parentAnswerId&&(!selected?.startsWith('answer:')||selected==='answer:'+p.answerId));
  const id=thread?.turns[0].id??'new';
  const group=receipt&&work?.groups.find(group=>group.snapshot.project.id===receipt.projectId);
  const row=receipt&&group?.rows.find(row=>row.taskId===receipt.taskId);
  const [expandedFor,expand]=useState('');
  const historyCount=work?.back&&thread?thread.turns.length-1:0;
  const showAll=!historyCount||expandedFor===id;
  const reply=receipt&&project&&confirmableNoteReply(project,receipt);
  const archived=receipt&&project?.collaboration?.tasks[receipt.taskId]?.archived;
  const closed=!!(archived||row?.done||receipt&&(project?.tasks[receipt.taskId]?.manualClosure||project?.tasks[receipt.taskId]?.completion));
  // A formal delivery must go through its review dialog even when
  // the writer has made a local copy. Keep the target mounted on approval.
  const review=row&&project&&receipt?.entry?.artifactId?deliveryReview(project,receipt.entry.artifactId):null;
  const showReview=review?.current&&(review.reviewable||review.accepted);
  const scope=answer?answerAnnotationScope(noteId,answer.id):receipt&&!closed&&project?receiptAnnotationScope(receipt):undefined;
  const restart=closed&&work&&receipt&&row?.latest?.id===receipt.id&&row.material&&
    workTaskSource(work.note,work.body,receipt.projectId,[row],[row.material],()=>work.back?.());
  useLayoutEffect(()=>{
    // A long answer should open at the beginning of the new turn. Keep
    // earlier messages accessible above it, without hiding the last answer.
    const node=history.current;
    if(!node)return;
    const last=node.querySelector<HTMLElement>('[data-turn][data-current]');
    if(work?.back&&!pending?.length)node.scrollTop=0;
    else if(last&&!pending?.length)node.scrollTop+=last.getBoundingClientRect().top-node.getBoundingClientRect().top;
    else node.scrollTop=node.scrollHeight;
    if(work?.back)node.focus({preventScroll:true});
  },[id,current?.id,pending?.length]);
  return <section className="qn-chat qpc-chat" aria-label="笔记对话">
    <header>
      {work?.back&&<button type="button" onClick={work.back} title="返回工作" aria-label="返回工作"><Icon name="chevron-left" size={18}/></button>}
      <label><strong>{thread?.title||'新对话'}</strong><Icon name="chevron-down" size={14}/>
        <select aria-label="切换对话" value={id} onChange={e=>{
          const next=e.currentTarget.value;
          const latest=ordered.find(t=>t.turns[0].id===next)?.turns.at(-1);
          if(work?.back)work.onRecall(latest?.selection);
          if(latest?.receipt&&reading?.readReceipt)reading.readReceipt(latest.receipt,e.currentTarget,'chat');
          else onSelect(next);
        }}>
          <option value="new">新对话</option>
          {ordered.map(t=><option key={t.turns[0].id} value={t.turns[0].id}>{t.title} · {t.turns.length} 轮</option>)}
        </select>
      </label>
      {!!historyCount&&<button type="button" className="qn-chat-earlier" aria-expanded={showAll} onClick={()=>{expand(showAll?'':id);if(history.current)history.current.scrollTop=0;}}>
        {showAll?'收起历史':'前 '+historyCount+' 轮'}<Icon name="chevron-down" size={13}/>
      </button>}
      {work?.back&&<span ref={attachTools} className="qn-chat-editor-tools"/>}
      {current&&!work?.back&&<button type="button" aria-label="新对话" title="新对话" onClick={()=>onSelect('new')}><Icon name="plus" size={17}/></button>}
    </header>
    <HtmlAnnotationScope key={id} scope={scope} source={receipt?.replyTurn}>
      <div className="qn-chat-history qpc-thread" tabIndex={-1} ref={history}>
        {!current&&!pending?.length&&<div className="qn-chat-welcome"><Icon name="message" size={28}/>
          <h3>一起读这篇笔记</h3><p>可以从这里开始，也可以选中正文的一段来提问。</p></div>}
        {thread?.turns.map((turn,index)=>{
          if(!showAll&&turn!==current)return null;
          const previous=thread.turns[index-1];
          const firstRequest=noteQuoteLabel(readableBlocks(turn.quote||turn.title));
          const request=turn.answer?.question??(previous?followups.filter(event=>event.at>previous.at&&event.at<=turn.at).map(event=>event.body).filter(Boolean).join('\n'):firstRequest);
          // The original passage is highlighted in the editor. Keep later
          // instructions visible without repeating the entire brief.
          const showRequest=!!request&&(!work?.back||!turn.selection||!!previous||!!historyCount&&showAll||!!turn.answer&&(request!==thread.title||request.length>18));
          const item=turn.receipt,last=current===turn;
          const task=item&&project?.tasks[item.taskId];
          const original=item?receiptNarrative(item.entry?.record.text??item.text).body:turn.text;
          const body=turn.edited?turn.text:original;
          const message=item?.entry&&project?
            <NoteDelivery receipt={item} taskId={item.taskId} project={project} entry={item.entry} workingBody={turn.edited?body:undefined}
              message inChat showReply={false} confirmResult={last&&!closed&&!turn.edited&&!showReview}/>:
            item?<ReceiptMessage row={item} project={project} workingBody={turn.edited?body:undefined}/>:<ResultContent text={body}/>;
          const rendered=(edit?:ReactNode)=><>
            {!last&&body.length>260?<details>
              <summary>{resultExcerpt(body,76)} <small>展开回复</small></summary>{message}
            </details>:message}
            {turn.edited&&<details className="qnr-origin"><summary>查看 Agent 原文</summary><pre>{original}</pre></details>}
            <div className="qn-chat-tools" role="group" aria-label="回复操作">
              <NoteAnswerCopyButton answer={body} noteId={noteId} projectId={item?.projectId} outputId={item?.entry?.record.outputId} iconOnly/>
              {tools&&edit?createPortal(edit,tools):edit}
              {turn.answer&&reading&&<AnswerInsert answer={turn.answer} onInsert={reading.insertCommentAnswer}/>}
              <button type="button" title="定位正文与批注" aria-label="定位正文与批注" onClick={()=>onReveal(turn.id)}><Icon name="marquee" size={15}/></button>
              <time dateTime={turn.at}>{new Date(turn.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
            </div>
          </>;
          return <article key={turn.id} className="qpc-turn" data-turn={turn.id} data-current={last||undefined}>
            {showRequest&&<TaskRequestMessage id={turn.id} text={request} revision={previous?.edited?previous.text:undefined}/>}
            <ChatAssistantMessage sourceId={turn.id} label="助手回复" avatar={turn.answer?
              <QuestionAgent historical compact fallback="message" connection={turn.answer.agentConnectionId} size={26}/>:
              <TaskOwnerMark snapshot={project} task={task} size={26}/>}>
              {item&&last?<ReceiptTextEdit noteId={noteId} receiptId={item.id} original={original}
                working={turn.edited?body:undefined}>{rendered}</ReceiptTextEdit>:rendered()}
            </ChatAssistantMessage>
          </article>;
        })}
        {pending?.map(p=><article key={p.answerId} className="qpc-turn">
          <ChatUserMessage sourceId={p.answerId}>{p.question}</ChatUserMessage>
          <ChatAssistantMessage label="正在回复">{p.status}</ChatAssistantMessage>
        </article>)}
        <div ref={setTail}/>
      </div>
      {work&&row&&receipt&&project&&<div className="qn-chat-task">
        <button type="button" title="查看任务详情" onClick={()=>work.onOpen({...receipt,originNoteId:noteId})}>
          <Icon name="check-square" size={14}/>{row.status}<Icon name="chevron-right" size={12}/>
        </button>
        {restart&&<button type="button" onClick={()=>work.onNew(restart)}>用这版再做</button>}
        {showReview&&receipt.entry&&<ResultReviewEntry snapshot={project} taskId={receipt.taskId} itemId={receipt.itemId} result={receipt.entry}>
          {current?.edited&&review.reviewable?<><Icon name="check-square" size={14}/>审阅原件</>:undefined}
        </ResultReviewEntry>}
        {!closed&&!showReview&&(!current?.edited&&reply&&!reply.confirmed?
          <TaskReplyActions project={project} taskId={receipt.taskId} itemId={receipt.itemId} surface="comment" reply={reply} confirmOnly/>:
          !receipt.itemId&&<TaskDispositionButton action="complete" snapshot={project} taskId={receipt.taskId}/>)}
        <ProgressButton projects={[project]} origin={{kind:'note',noteId}} initial={{projectId:receipt.projectId,taskId:receipt.taskId}} prepare={work.prepare}/>
      </div>}
      {closed?(!row&&<p className="qn-chat-rest">该任务已结束，仍可回看历史。</p>):
        receipt&&project?<TaskCommentConversation row={receipt} project={project} tail={tail} revision={current?.edited?current.text:undefined}/>:
        <div className="qn-comment-chat">{answer?conversation?.compose(answer):conversation?.start?.(onSelect)}</div>}
    </HtmlAnnotationScope>
  </section>;
}
