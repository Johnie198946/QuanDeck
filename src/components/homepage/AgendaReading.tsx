import {useState} from 'react';
import type {agendaEntryResults} from '../../data/agendaEntryResults';
import {Icon} from '../ui/Icon';
import {AgendaResultPreview} from './AgendaResultPreview';
import {confirmableNoteReply, noteReplyStatus} from '../../data/noteReceipts';
import {TaskReplyActions} from '../projects/TaskReplyActions';
import {NoteExcerpt} from '../knowledge/NoteExcerpt';
import type {NoteSelection} from '../../data/knowledgeNotes';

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

export function AgendaReplies({replies}: Pick<ReturnType<typeof agendaEntryResults>, 'replies'>) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [latest, ...earlier] = replies;
  if (!latest) return null;
  const {project,receipt}=latest;
  const reply=confirmableNoteReply(project,receipt);
  return <section className="qh-reading-replies" aria-label="任务结果">
    <div className="qh-reading-caption">
      <strong>{receipt.kind === '成果' ? '成果' : '任务回复'}</strong><ReplyStamp at={receipt.at}/>
      {reply && noteReplyStatus(receipt,reply)==='待确认' && <TaskReplyActions project={project} taskId={receipt.taskId} itemId={receipt.itemId} reply={reply} surface="agenda"/>}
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
