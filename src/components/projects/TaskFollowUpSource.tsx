import type {TaskInputDraft} from '../../data/taskInput';
import {replyMaterial,type TaskReplyEdition} from '../../data/projections/taskReplyHistory';
import {resultExcerpt} from '../../data/resultExcerpt';
import {Icon} from '../ui/Icon';

export interface FollowUpDraft {
  taskId:string;
  itemId?:string;
  title:string;
  subprojectId?:string;
  draft?:TaskInputDraft;
  reply?:TaskReplyEdition;
  parallel?:boolean;
  schedule?:{when:string;inNote:boolean};
}

export function TaskFollowUpSource({source,include,change,busy}:{
  source:FollowUpDraft;include:boolean;change:(value:boolean)=>void;busy:boolean;
}) {
  const reply=source.reply;
  const quote=reply && replyMaterial(reply);
  return <section className="qh-follow-source" aria-label="前置任务">
    <div><Icon name="merge" size={15}/><span>前置任务</span><strong title={source.title}>{source.title}</strong></div>
    {source.schedule&&<small>来自 {source.schedule.when} 的日程。新任务会在原日程{source.schedule.inNote?'和帮你记':''}中单独列出。</small>}
    {reply && quote ? <>
      <label><input type="checkbox" checked={include} disabled={busy} onChange={e=>change(e.target.checked)}/>
        附上第 {reply.number} 轮回复正文
        <small>{reply.confirmed?'已确认回复':reply.current?'回复待确认':'历史回复'}</small>
      </label>
      {include && <details>
        <summary>{resultExcerpt(quote.text,76)}</summary>
        <p>{quote.text}</p>
      </details>}
    </> : null}
    <small>{include && quote?'仅引用所选回复的文字，原附件留在前置任务。':'只关联任务，不附上回复。'}原任务状态不变。</small>
  </section>;
}
