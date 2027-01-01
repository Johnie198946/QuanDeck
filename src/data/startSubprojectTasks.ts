import { readProjectById } from './projectUpdates';
import type {WorkdeckDataSource} from './repository';
import type {RuntimeCommands} from './runtimeContracts';
import type {Snapshot} from './types';
import {parallelScope,type ParallelPlan} from './parallelTask';
import {needsSplitReview} from './splitReview';

export function startableSplit(s:Snapshot,id:string) {
  const task=s.tasks[id],state=s.collaboration?.tasks[id];
  if(!task||(!task.subprojectId&&!task.workIntake) || !state || state.archived || state.status!=='ready'||state.activeRunId||
    state.dependencies.length||state.latestSubmissionId||state.acceptedArtifactId||task.sessionIds.length||
    task.manualClosure||task.completion||task.firstExecutionAt||task.scheduleDispatch||task.noteWork||
    s.orchestrations?.[task.id]||needsSplitReview(s,task))return;
  if(task.personalChecklist && state.owner==='me')return {owner:'me' as const,version:state.version};
  if(task.plannedAgentId && state.owner==='agent')return {owner:'agent' as const,
    agent:task.plannedAutomatic && s.defaultAgent || task.plannedAgentId,automatic:task.plannedAutomatic,version:state.version};
}

// Each operation keeps its normal acknowledgement and version checks. Don't
// translate "started" to "completed", and never replay successful siblings.
export async function startSubprojectTasks(api:Pick<WorkdeckDataSource,'listProjects'|'collaborate'>&Partial<Pick<RuntimeCommands,'dispatchProjectTask'|'runParallelTask'>>,
  before:Snapshot,ids:string[],onChange?:(count:number)=>void,plans?:ReadonlyMap<string,ParallelPlan>,single?:ReadonlySet<string>){
  const selected=[...new Set(ids)];
  const projectId=before.project.id;
  const failed:{id:string;message:string}[]=[];
  const started:string[]=[];
  if(!selected.length||selected.length>64)throw Error('一次可开始 1 到 64 项任务。');
  for(const id of selected){
    try{
      const prior=startableSplit(before,id);
      const snapshot=await readProjectById(api, projectId);
      const now=snapshot&&startableSplit(snapshot,id);
      if(!prior||!now||prior.owner!==now.owner||prior.version!==now.version||
          prior.agent!==now.agent||prior.automatic!==now.automatic||snapshot?.tasks[id].subprojectId!==before.tasks[id].subprojectId||
          snapshot.tasks[id].title!==before.tasks[id].title)
        throw Error('任务已变化或已开始，请核对。');
      const plan=plans?.get(id);
      if(plan&&(now.owner!=='agent'||now.agent!==plan.coordinatorId||!api.runParallelTask))
        throw Error('分工已变化，请在任务中重新核对。');
      const result=plan?await api.runParallelTask!(projectId,id,{kind:'start',plan,expectedScope:parallelScope(before,before.tasks[id])})
        :now.owner==='me'?await api.collaborate({projectId,taskId:id,expectedVersion:now.version,
        type:'set_task_state',idempotencyKey:'start-'+id+'-'+now.version,payload:{status:'running'}})
        :await api.dispatchProjectTask?.(projectId,id,now.agent,undefined,false,undefined,
          now.automatic&&!single?.has(id)?'auto':'single');
      if(!result?.ok)throw Error(result?.message||'未收到任务受理结果，请在详情中核对。');
      started.push(id);
    }catch(e){failed.push({id,message:e instanceof Error?e.message:'暂时无法开始。'});}
    onChange?.(started.length+failed.length);
  }
  return {started,failed};
}
