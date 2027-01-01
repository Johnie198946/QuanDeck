import {useState,type ReactNode} from 'react';
import type {agendaEntryResults} from '../../data/agendaEntryResults';
import {Icon} from '../ui/Icon';
import {deferredView} from '../layout/PageRenderBoundary';
import type {RelayReply} from '../../data/relayReply';
import {TaskReplyActions} from '../projects/TaskReplyActions';
import {NoteExcerpt} from '../knowledge/NoteExcerpt';
import type {NoteSelection} from '../../data/knowledgeNotes';

const AgendaResultPreview = deferredView('日程回复', () => import('./AgendaResultPreview').then(m => m.AgendaResultPreview), 'inline');

const replyDate = new Intl.DateTimeFormat('zh-CN', {
  year:'numeric', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
});

function ReplyStamp({at}: {at:string}) {
  const date = Date.parse(at);
  return Number.isFinite(date) ? <time dateTime={at}>{replyDate.format(date)}</time> : null;
}

export function AgendaQuote({title, quote, selection, onOpen}: {title:string; quote:string; selection?:NoteSelection; onOpen?:()=>void}) {
  return <div className="qh-reading-origin"><details className="qh-reading-disclosure">
    <summary><Icon name="pencil" size={14}/><span>来自《{title || '未命名笔记'}》</span><Icon name="chevron-down" size={14}/></summary>
    <blockquote><NoteExcerpt text={quote} selection={selection}/></blockquote>
  </details>{onOpen && <button type="button" title={'打开笔记「'+title+'」'} onClick={onOpen}>回到笔记<Icon name="arrow-right" size={13}/></button>}</div>;
}

export function AgendaReplies({replies,reply,write}: Pick<ReturnType<typeof agendaEntryResults>, 'replies'> & {reply?:RelayReply;write?:ReactNode}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [latest, ...earlier] = replies;
  if (!latest) return null;
  const {project,receipt}=latest;
  return <section className="qh-reading-replies" data-long={receipt.text.length>300||undefined} aria-label="任务结果">
    <div className="qh-reading-caption">
      <div className="qa-reply-label">
        <strong>{receipt.kind==='成果'?'成果':'任务回复'}</strong><ReplyStamp at={receipt.at}/>
        {reply?.confirmed&&<small>已确认</small>}
      </div>
      <div className="qa-reply-controls">
        {write}
        {reply&&<TaskReplyActions project={project} taskId={receipt.taskId} itemId={receipt.itemId} reply={reply} surface="agenda" confirmOnly/>}
      </div>
    </div>
    <AgendaResultPreview key={latest.receipt.id} result={latest}/>
    {earlier.length > 0 && <details className="qh-reading-disclosure" onToggle={e=>{
      if (e.target === e.currentTarget) setHistoryOpen(e.currentTarget.open);
    }}>
      <summary><Icon name="clock" size={14}/><span>更早的回复</span><small>{earlier.length} 条</small><Icon name="chevron-down" size={14}/></summary>
      {historyOpen && earlier.map(reply=><article className="qh-reading-past" key={reply.receipt.id}>
        <div className="qh-reading-caption"><strong>{reply.receipt.kind}</strong><ReplyStamp at={reply.receipt.at}/></div>
        <AgendaResultPreview result={reply}/>
      </article>)}
    </details>}
  </section>;
}
