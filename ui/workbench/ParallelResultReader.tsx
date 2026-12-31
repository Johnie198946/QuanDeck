import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ReplyAgent} from '../../src/components/ui/ReplyAgent';
import {Icon} from '../../src/components/ui/Icon';
import {NodeReviews} from '../../src/components/projects/MasterProgress';
import {memberReading,type ParallelReply} from '../../src/data/projections/taskReplyHistory';
import {formatInboxTime} from '../../src/data/projections/agentInboxData';
import {verdictLabels} from '../../src/data/semanticRouting';
import type {Snapshot,Task} from '../../src/data/types';
import './parallel-result-reader.css';

type Row=ParallelReply['view']['rows'][number];
export type ReadingSources={
  view:ParallelReply['view'];selected?:Row;select:(id?:string)=>void;
};
type Context={snapshot:Snapshot;task:Task;render:(text:string,runId:string)=>ReactNode};

// Only shorten at an actual phrase break. Preserve the full assignment
// when shortening would give two responsibilities an identical label.
function sourceTitles(rows:Row[]){
  const labels=rows.map(({member})=>member.requested||member.instruction);
  const first=labels.map(text=>text.split(/[。；\n]/u,1)[0].trim());
  return labels.map((text,i)=>first[i] && first.indexOf(first[i])===first.lastIndexOf(first[i])?first[i]:text);
}

export function ParallelResultReader({team,children,expand,...context}:Context & {
  team:ReadingSources;children:ReactNode;expand?:ReactNode;
}) {
  const {view:{rows,group},selected,select}=team;
  const prefix=useId();
  const bar=useRef<HTMLDivElement>(null);
  const current=selected?rows.indexOf(selected)+1:0;
  const key=selected?.member.id;
  const [rounds,setRounds]=useState(new Map<string,number>());
  const prior=key?rounds.get(key):undefined;
  const positionKey=JSON.stringify([key,prior]);
  const positions=useRef(new Map<string,number>());
  const missing=group.merge?.pending??group.merge?.omitted;
  const incomplete=!!missing?.length && !context.task.completion && !context.task.manualClosure;
  const sources=[undefined,...rows];
  const names=sourceTitles(rows);
  function remember(){
    const scroller=bar.current?.closest('.qps-task-drawer-body');
    if(scroller)positions.current.set(positionKey,scroller.scrollTop);
  }
  function choose(index:number){
    if(current===index)return;
    remember();
    select(sources[index]?.member.id);
  }
  useLayoutEffect(()=>{
    const scroller=bar.current?.closest('.qps-task-drawer-body');
    if(scroller)scroller.scrollTop=positions.current.get(positionKey)??0;
  },[positionKey]);
  return <>
    <div className="qps-sources">
      <div role="tablist" ref={bar} aria-label="结果来源" className="qps-source-list">
        {sources.map((row,i)=>{
          const label=row?'分工 '+i+' · '+(row.member.requested||row.member.instruction)+' · '+row.name:'汇总';
          return <button type="button" id={prefix+'-source-'+i} key={row?.member.id??'summary'}
            role="tab" aria-selected={i===current} tabIndex={i===current?0:-1}
            aria-controls={prefix+'-text'} aria-label={label} title={label}
            onClick={()=>choose(i)} onKeyDown={e=>{
              if(e.metaKey||e.ctrlKey||e.altKey)return;
              const n=sources.length;
              const next=({ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,Home:0,End:n-1} as Record<string,number>)[e.key];
              if(typeof next!=='number')return;
              e.preventDefault();
              (bar.current?.children[next] as HTMLElement)?.focus({preventScroll:true});
              choose(next);
            }}>
            {row && <small>{i}</small>}<span>{row?names[i-1]:'汇总'}</span>
          </button>;
        })}
      </div>
      {expand}
    </div>
    <div role="tabpanel" id={prefix+'-text'} className="qps-source-content" tabIndex={0}
      aria-labelledby={prefix+'-source-'+current}>
      {selected ? <MemberResult key={selected.member.id} {...context} row={selected} prior={prior} change={round=>{
        remember();
        const next=new Map(rounds);
        if(round===selected.member.round)next.delete(selected.member.id);
        else next.set(selected.member.id,round);
        setRounds(next);
      }}/> :
        <>{incomplete && <p role="status" className="qps-source-gap">分工仍有缺项，确认回复不会完成任务</p>}{children}</>}
    </div>
  </>;
}

function MemberResult({snapshot,task,row,render,prior,change}:Context & {row:Row;prior?:number;change:(round:number)=>void}) {
  const {member}=row;
  const [more,show]=useState(false);
  const {source,latest,round,agentId,takeover,receipt,review}=memberReading(snapshot,task.id,row,prior);
  const agent=snapshot.agents.find(a=>a.id===agentId);
  const name=agent?.name??agentId;
  const verdict=review && source ? verdictLabels[review.verdict] : receipt?.reason ?? (source?'已回复':'记录待核对');
  const stamp=source?.reply.at;
  const rounds=Array.from({length:latest},(_,i)=>latest-i);
  return <article className="qps-report qps-answer qps-source-answer" aria-label={'分工原文 · '+name}>
    <header>
      <ReplyAgent agent={agent} provider={source?.tool} size={21}/>
      <strong title={name}>{name}</strong>
      {rounds.length>1 && <label>{takeover && '接手 · '}第 {round} 轮<Icon name="chevron-down" size={12}/>
        <select aria-label="分工轮次" value={round} onChange={e=>{change(Number(e.target.value));show(false);}}>
          {rounds.map(n=><option value={n} key={n}>第 {n} 轮</option>)}
        </select>
      </label>}
      <button type="button" aria-expanded={more} onClick={()=>show(!more)}
        aria-label={'查看分工与评估 · '+verdict} data-verdict={source?review?.verdict:'missing'}>
        {verdict}<Icon name="chevron-down" size={12}/>
      </button>
      {stamp && <time dateTime={stamp}>{formatInboxTime(stamp)}</time>}
    </header>
    {more && <div className="qd-member-about">
      <p className="qd-parallel-role">{member.instruction}</p>
      {member.boundary && <small>边界　{member.boundary}</small>}
      {member.requested && member.requested!==member.instruction && <small>指定分工　{member.requested}</small>}
      {member.adjustment && <small>{member.adjustment}</small>}
      {takeover && <small>{snapshot.agents.find(a=>a.id===takeover.agentId)?.name||takeover.agentId} {takeover.reason}，由主 Agent 接手</small>}
      {(review || receipt) && <NodeReviews snapshot={snapshot} task={task} memberId={member.id} round={round}/>}
    </div>}
    {source ? render(source.reply.reply,source.runId) :
      <p role="status">{receipt?.reason ? '这轮没有返回正文。' : '这轮原文暂时无法核对。'}</p>}
  </article>;
}
