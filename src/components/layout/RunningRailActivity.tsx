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
  return <div className="qd-rail-activity">
    <button type="button" className="qd-rail-run-heading" onClick={onOpen} title="查看全部执行情况" aria-label={'查看 Agent 执行情况，'+running.length+' 项执行中'}>
      执行中 <small>{running.length}</small><Icon name="chevron-right" size={12}/></button>
    {running.slice(0,2).map(({key,entry,agent,tool,progress,project,projectId})=><button key={key} type="button" className="qd-rail-run"
      aria-label={(entry.taskId?'查看执行详情：':'查看执行情况：')+entry.title}
      onClick={()=>entry.taskId?onOpenTask(projectId,entry.taskId,entry.itemId):onOpen()} title={project+' · '+entry.title}>
      <span className="qd-rail-run-identity">
        {agent ? <AgentLogo agent={agent} tool={tool} size={19}/> : <Icon name="user" size={17}/>}
        <b>{agent?.name || '执行者未注明'}</b>
      </span>
      <span className="qd-rail-run-task">{entry.title}</span>
      <ActiveProgress name={entry.title} value={progress?.value} total={progress?.total}
        text={progress?.mode==='steps' ? progress.value+'/'+progress.total+' 步' : progress?.mode==='unknown' ? progress.stage : undefined}/>
    </button>)}
    {running.length>2 && <button type="button" onClick={onOpen} className="qd-rail-more">另有 {running.length-2} 项</button>}
  </div>;
}
