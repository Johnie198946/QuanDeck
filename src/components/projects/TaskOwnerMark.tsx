import type {Snapshot,Task} from '../../data/types';
import {parallelAssignee} from '../../data/projections/subprojects';
import {AgentLogo} from '../ui/AgentLogo';
import {Icon} from '../ui/Icon';

// Work arrangements track other people's contributions locally. Saving the
// arrangement does not send an assignment to the people named in the title.
export function personalOwnerLabel(task?:Task,ordinary='我'){
  return task?.workIntake?'我跟进':ordinary;
}

export function TaskOwnerMark({snapshot,task,id,withName=false,size=16,agent=true}:{
  snapshot?:Snapshot;task?:Task;id?:string;withName?:boolean;size?:number;agent?:boolean;
}){
  const team=snapshot&&task&&parallelAssignee(snapshot,task);
  if(team&&agent&&(!id||withName))return <><Icon name="merge" size={size}/>
    {withName?<span title={team}>{team}</span>:<span className="qd-visually-hidden">{team}</span>}</>;
  const latest=task?.sessionIds.map(key=>snapshot?.sessions[key]).filter(row=>row?.origin==='dispatch').at(-1);
  const automatic=task?.plannedAutomatic&&!latest&&!id;
  const assigned=id || latest?.agentId || (automatic&&snapshot?.defaultAgent) || task?.noteWork?.agentId || task?.plannedAgentId || task?.scheduleDispatch?.agentId;
  if(!agent||!assigned)return <><Icon name={agent?'ask-ai':'user'} size={size}/>{withName&&(agent?'Agent':personalOwnerLabel(task,'我负责'))}</>;
  const identity=snapshot?.agents.find(row=>row.id===assigned)??{id:assigned,name:assigned,color:'var(--qd-blue)'};
  return <><AgentLogo agent={identity} size={size} label={withName?undefined:identity.name}/>{withName&&(automatic?'auto':identity.name)}</>;
}
