import {taskKey} from '../collaboration';
import {scheduleDescendants,scheduleSourceAvailable} from '../planningImpact';
import {planningTask} from '../projectPlanning';
import type {Snapshot} from '../types';
import {buildProjectBranches} from './projectBranches';
import {completedTaskTimes} from './projectWork';
import {projectDay} from './projectManagement';
import {taskStages} from './taskStatus';

/** Reuse the task drawer's identities, titles and statuses. No calendar slot
 * or execution session is required, and neither creates a separate option. */
export function schedulePredecessors(snapshot:Snapshot,key:string){
  const excluded=scheduleDescendants(snapshot,key);
  const linked=snapshot.projectPlanning?.scheduleAfter?.[key];
  const dependencies=new Set(snapshot.collaboration?.tasks[key]?.dependencies);
  const groups=new Map(snapshot.projectPlanning?.subprojects?.map(group=>[group.id,group.name]));
  const finished=completedTaskTimes(snapshot);
  const zone=snapshot.project.timeZone||'Asia/Shanghai';
  return buildProjectBranches(snapshot).flatMap(branch=>{
    const {task,item,taskId,itemId,row}=branch;
    const id=taskKey(taskId,itemId);
    if(excluded.has(id)||dependencies.has(id)&&id!==linked||!scheduleSourceAvailable(snapshot,taskId,itemId))return [];
    const status=task.manualClosure?branch.status:branch.taskStatus;
    const title=[task.subprojectId&&groups.get(task.subprojectId),branch.parentTitle,branch.title].filter(Boolean).join(' / ');
    const end=planningTask(snapshot,taskId,itemId).end;
    const closed=item?item.completedAt:task.manualClosure?.at??task.completion?.at??finished.get(id);
    const at=[row.at,closed,(item??task).personalRecords?.at(-1)?.at]
      .reduce<number>((latest,value)=>Math.max(latest,Date.parse(value??'')||0),0);
    const date=projectDay(closed,zone);
    const detail=[date&&date+' 结束',end&&end+' 计划结束'].filter(Boolean).join(' · ');
    return [{key:id,title,status,end,detail,at,started:branch.started||status!==taskStages.pending}];
  }).sort((a,b)=>Number(b.started)-Number(a.started)||b.at-a.at);
}
