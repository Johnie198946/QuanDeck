import {useMemo} from 'react';
import {deriveProjectActivity} from '../../data/projectActivity';
import {executionProgress} from '../../data/executionProgress';
import type {Snapshot} from '../../data/types';
import {ActiveProgress} from '../ui/ActiveProgress';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';

export function RunningRailActivity({projects,onOpen}:{projects:Snapshot[];onOpen:()=>void}) {
  const running=useMemo(()=>projects.flatMap(snapshot=>deriveProjectActivity(snapshot).entries.flatMap(entry=>{
    if(entry.state!=='running') return [];
    const session=entry.sessionId ? snapshot.sessions[entry.sessionId] : undefined;
    const transport=session ?? (entry.parentSessionId ? snapshot.sessions[entry.parentSessionId] : undefined);
    if(transport?.runtime?.disconnected || transport?.runtime?.stoppedConfirmed) return [];
    const agent=snapshot.agents.find(candidate=>candidate.id===entry.agentId);
    const progress=executionProgress('running',entry.step ?? session?.step,entry.percent ?? session?.percent);
    return [{key:snapshot.project.id+':'+entry.id,project:snapshot.project.name,entry,agent,progress,tool:entry.source?.tool || transport?.runtime?.connection.tool}];
  })),[projects]);
  if(!running.length) return null;
  return <button type="button" className="qd-rail-activity" onClick={onOpen} title="查看全部执行情况" aria-label={'查看 Agent 执行情况，'+running.length+' 项执行中'}>
    <span className="qd-rail-run-heading">执行中 <small>{running.length}</small><Icon name="chevron-right" size={12}/></span>
    {running.slice(0,2).map(({key,entry,agent,tool,progress,project})=><span key={key} className="qd-rail-run" title={project+' · '+entry.title}>
      <span className="qd-rail-run-identity">
        {agent ? <AgentLogo agent={agent} tool={tool} size={19}/> : <Icon name="user" size={17}/>}
        <b>{agent?.name || '执行者未注明'}</b>
      </span>
      <span className="qd-rail-run-task">{entry.title}</span>
      <ActiveProgress name={entry.title} value={progress?.value} total={progress?.total}
        text={progress?.mode==='steps' ? progress.value+'/'+progress.total+' 步' : progress?.mode==='unknown' ? progress.stage : undefined}/>
    </span>)}
    {running.length>2 && <span className="qd-rail-more">另有 {running.length-2} 项</span>}
  </button>;
}
