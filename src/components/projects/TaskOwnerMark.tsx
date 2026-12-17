import type {Snapshot,Task} from '../../data/types';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';

export function TaskOwnerMark({snapshot,task,id,withName=false,size=16,agent=true}:{
  snapshot?:Snapshot;task?:Task;id?:string;withName?:boolean;size?:number;agent?:boolean;
}){
  const latest=task?.sessionIds.map(key=>snapshot?.sessions[key]).filter(row=>row?.origin==='dispatch').at(-1);
  const assigned=id || latest?.agentId || task?.noteWork?.agentId || task?.plannedAgentId || task?.scheduleDispatch?.agentId;
  if(!agent||!assigned)return <><Icon name={agent?'ask-ai':'user'} size={size}/>{withName&&(agent?'Agent':'我负责')}</>;
  const identity=snapshot?.agents.find(row=>row.id===assigned)??{id:assigned,name:assigned,color:'#426d5b'};
  return <><AgentLogo agent={identity} size={size} label={withName?undefined:identity.name}/>{withName&&identity.name}</>;
}
