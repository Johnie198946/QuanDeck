import {ChatAgent} from '../../src/components/chat/ChatAgent';
import {Icon} from '../../src/components/ui/Icon';
import {ReplyAgent,replyIdentity} from '../../src/components/ui/ReplyAgent';
import {formatInboxTime} from '../../src/data/projections/agentInboxData';
import type {ProjectBranch} from '../../src/data/projections/projectBranches';
import type {TaskReplyEdition} from '../../src/data/projections/taskReplyHistory';
import {resultExcerpt} from '../../src/data/resultExcerpt';

export function TaskRoundTrail({branch,previous,open}:{
  branch:ProjectBranch;previous:TaskReplyEdition;open:(id:string)=>void;
}) {
  const agent=branch.row.snapshot.agents.find(a=>a.id===previous.agentId);
  return <div className="qps-round">
    <span className="qps-round-node"><ChatAgent author={agent?.name}><ReplyAgent agent={agent} provider={previous.tool} size={23}/></ChatAgent></span>
    <button type="button" className="qps-round-open" onClick={()=>open(previous.id)}
      aria-label={'查看第 '+previous.number+' 轮回复'}>
    <span className="qps-round-lines">
      <span className="qps-round-meta">
        <strong>第 {previous.number} 轮回复</strong>
        <span>{replyIdentity({agent,provider:previous.tool})?.agent.name||previous.agentId}</span>
        {previous.confirmed&&<span>已确认</span>}
        <time dateTime={previous.at}>{formatInboxTime(previous.at)}</time>
      </span>
      <span className="qps-round-excerpt">{resultExcerpt(previous.text,120)}</span>
    </span>
    <span className="qps-round-read">看原文<Icon name="chevron-right" size={14}/></span>
    </button>
  </div>;
}

/** Explain the route chosen when this request was sent. The current default
 * Agent and the number of connected Agents can both have changed since. */
export function TaskRouteSummary({branch,replies,open,running}:{
  branch:ProjectBranch;replies:TaskReplyEdition[];open:(id:string)=>void;running:boolean;
}) {
  const {task,row,itemId}=branch;
  const session=row.session;
  const route=!itemId && !task.parallel && task.routing;
  const latest=replies.at(-1);
  const previous=latest?.current ? replies.at(-2) : latest;
  const same=previous && previous.sessionId===(latest?.current ? latest.sessionId : session?.id);
  const name=row.snapshot.agents.find(a=>a.id===session?.agentId)?.name;
  const title=same?'原会话追问':session?.runtime?.automaticHandoff?'自动接手':
    route && route.mode==='single'?'指定执行':route && route.mode==='auto'?'自动安排':'执行进展';
  const reason=title==='自动安排' && route ? route.reason : name;
  return <div className="qps-route-summary">
    {(replies.length>1 || previous && running) && <nav aria-label="按轮次回看" className="qps-route-stops">
      {replies.slice(-3).map(r=><button type="button" key={r.id} onClick={()=>open(r.id)}
        aria-label={'打开第 '+r.number+' 轮原文'} title={'第 '+r.number+' 轮 · '+resultExcerpt(r.request||r.text,54)}
        data-current={r.current||undefined}>{r.number}</button>)}
      {running && <span aria-label="本轮执行中" role="img"/>}
    </nav>}
    <strong>{title}</strong>
    {reason && <span>{reason}</span>}
  </div>;
}
