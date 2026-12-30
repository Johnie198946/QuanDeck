import {useMemo} from 'react';
import {deriveProjectActivity} from '../../data/projectActivity';
import {executionProgress} from '../../data/executionProgress';
import type {Snapshot} from '../../data/types';
import {ActiveProgress} from '../ui/ActiveProgress';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';

export function RunningRailActivity({projects,onOpen,onOpenTask}:{projects:Snapshot[];onOpen:()=>void;onOpenTask:(projectId:string,taskId:string,itemId?:string)=>void}) {
  const running=useMemo(()=>projects.flatMap(snapshot=>deriveProjectActivity(snapshot).entries.flatMap(entry=>{
    if(entry.state!=='running') return [];
    const session=entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
    const transport=session ?? (entry.parentSessionId ? snapshot.sessions[entry.parentSessionId] : undefined);
    if(transport?.runtime?.disconnected || transport?.runtime?.stoppedConfirmed) return [];
    const agent=snapshot.agents.find(candidate=>candidate.id===entry.agentId);
    const progress=executionProgress('running',entry.step ?? session?.step,entry.percent ?? session?.percent);
    return [{key:snapshot.project.id+':'+entry.id,project:snapshot.project.name,projectId:snapshot.project.id,entry,agent,progress,tool:entry.source?.tool || transport?.runtime?.connection?.tool}];
  })),[projects]);
  if(!running.length) return null;
  const single = running.length === 1;
  const count = running.length > 99 ? '99+' : running.length+' 项';
  return <div className="qd-rail-activity">
    {running.slice(0,2).map(({key,entry,agent,tool,progress,project,projectId})=>{
      const status = progress?.amount || '执行中';
      const identity = agent?.name || '执行者未注明';
      return <button key={key} type="button" className="qd-rail-run"
        aria-label={(entry.taskId?'查看执行详情：':'查看执行情况：')+entry.title}
        aria-description={project+' · '+identity+' · '+status}
        onClick={()=>entry.taskId?onOpenTask(projectId,entry.taskId,entry.itemId):onOpen()}>
        <ActiveProgress variant="ring" name={entry.title} value={progress?.value} total={progress?.total} text={status}/>
        {agent ? <AgentLogo agent={agent} tool={tool} size={18}/> : <Icon name="user" size={18}/>}
        <span className="qd-rail-run-tip" aria-hidden="true">
          <span>{entry.title}</span>
          <small>{identity} · {status} · {project}</small>
        </span>
      </button>;
    })}
    <button type="button" className="qd-rail-run-heading" onClick={onOpen} aria-label={'查看 Agent 执行情况，'+running.length+' 项执行中'}>
      {single ? '执行中' : <>{count}<Icon name="chevron-right" size={11}/></>}
      <span className="qd-rail-run-tip" aria-hidden="true">查看全部执行情况 · {running.length} 项执行中</span>
    </button>
  </div>;
}
