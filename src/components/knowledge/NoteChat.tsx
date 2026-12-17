import {useLayoutEffect,useRef,type ReactNode} from 'react';
import type {Snapshot} from '../../data/types';
import type {NoteExpansion} from '../../data/knowledgeNotes';
import type {NoteReceipt} from '../../data/noteReceipts';
import {noteQuoteLabel} from '../../data/noteDispatchPictures';
import {resultExcerpt} from '../../data/resultExcerpt';
import {projectSpaceTaskActivity} from '../../data/projections/projectSpaceTaskActivity';
import {HtmlAnnotationScope,answerAnnotationScope,receiptAnnotationScope} from '../runtime/HtmlAnnotationContext';
import {Icon} from '../ui/Icon';
import {TaskOwnerMark} from '../projects/TaskOwnerMark';
import {QuestionAgent} from './QuestionContext';
import {TaskCommentConversation} from './TaskCommentConversation';
import {NoteAnswerCopyButton} from './NoteAnswerCopyButton';
import {ResultContent} from '../results/ResultDocument';
import './note-chat.css';

export interface ChatSource{
  id:string;title:string;quote:string;at:string;text:string;answer?:NoteExpansion;receipt?:NoteReceipt;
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
  const history=useRef<HTMLDivElement>(null);
  const ordered=[...threads].sort((a,b)=>b.turns.at(-1)!.at.localeCompare(a.turns.at(-1)!.at));
  const thread=selected==='new'?undefined:ordered.find(t=>t.turns.some(turn=>turn.id===selected))??(selected?.startsWith('answer:')?undefined:ordered[0]);
  const current=thread?.turns.at(-1),receipt=current?.receipt,answer=current?.answer;
  const project=receipt&&projects.get(receipt.projectId);
  const followups=receipt&&project?projectSpaceTaskActivity(project,receipt.taskId,receipt.itemId)
    .filter(event=>event.kind==='submission'&&event.actor==='user'):[];
  const pending=conversation?.pending?.filter(p=>answer?p.parentAnswerId===answer.id:!current&&!p.parentAnswerId);
  const id=thread?.turns[0].id??'new';
  useLayoutEffect(()=>{
    const node=history.current;
    if(node)node.scrollTop=node.scrollHeight;
  },[id,current?.id,pending?.length]);
  const archived=receipt&&project?.collaboration?.tasks[receipt.taskId]?.archived;
  const scope=answer?answerAnnotationScope(noteId,answer.id):receipt&&!archived&&project&&!project.tasks[receipt.taskId]?.manualClosure?receiptAnnotationScope(receipt):undefined;
  return <section className="qn-chat" aria-label="笔记对话">
    <header>
      <label><Icon name="message" size={16}/><strong>{thread?.title||'新对话'}</strong><Icon name="chevron-down" size={14}/>
        <select aria-label="切换对话" value={id} onChange={e=>onSelect(e.target.value)}>
          <option value="new">新对话</option>
          {ordered.map(t=><option key={t.turns[0].id} value={t.turns[0].id}>{t.title} · {t.turns.length} 轮</option>)}
        </select>
      </label>
      {current&&<button type="button" onClick={()=>onSelect('new')}><Icon name="plus" size={15}/>新对话</button>}
    </header>
    <HtmlAnnotationScope key={id} scope={scope} source={receipt?.replyTurn}>
      <div className="qn-chat-history" ref={history}>
        {!current&&!pending?.length&&<div className="qn-chat-welcome"><Icon name="message" size={28}/>
          <h3>一起读这篇笔记</h3><p>可以从这里开始，也可以选中正文的一段来提问。</p></div>}
        {thread?.turns.map((turn,index)=>{
          const previous=thread.turns[index-1];
          const request=turn.answer?.question??(previous?followups.filter(event=>event.at>previous.at&&event.at<=turn.at).map(event=>event.body).filter(Boolean).join('\n'):noteQuoteLabel(turn.quote||turn.title));
          const task=turn.receipt&&project?.tasks[turn.receipt.taskId];
          return <article key={turn.id} data-turn={turn.id}>
            {request&&<p className="qn-chat-my">{request}</p>}
            <header>
              {turn.answer?<QuestionAgent historical fallback="message" connection={turn.answer.agentConnectionId} size={19}/>:
                <TaskOwnerMark snapshot={project} task={task} withName size={18}/>}
              <time dateTime={turn.at}>{new Date(turn.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
              <NoteAnswerCopyButton answer={turn.text} iconOnly/>
            </header>
            {turn.text.length>90||turn.text.includes('\n\n')?<details>
              <summary><span className="qn-chat-excerpt">{resultExcerpt(turn.text.split(/\n\s*\n/)[0],86)} <small>展开回复</small></span><small className="qn-chat-hide">收起回复</small></summary>
              <ResultContent text={turn.text}/>
            </details>:<ResultContent text={turn.text}/>}
            <button type="button" className="qn-chat-locate" onClick={()=>onReveal(turn.id)}>定位正文与批注 <Icon name="arrow-right" size={13}/></button>
          </article>;
        })}
        {pending?.map(p=><article key={p.answerId}><p className="qn-chat-my">{p.question}</p>{p.status}</article>)}
      </div>
      {archived||receipt&&project?.tasks[receipt.taskId]?.manualClosure?<p className="qn-chat-rest">该任务已结束，仍可回看历史。</p>:
        receipt&&project?<TaskCommentConversation row={receipt} project={project}/>:
        <div className="qn-comment-chat">{answer?conversation?.compose(answer):conversation?.start?.(onSelect)}</div>}
    </HtmlAnnotationScope>
  </section>;
}
