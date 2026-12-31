import {isDiscarded} from '../taskClosure';
import {businessTasks,visibleSubprojects} from '../businessTasks';
import {reviewableArtifact,type TaskCloseout} from '../taskCloseout';
import type {Snapshot,Task} from '../types';
import {projectTaskStatuses} from './taskStatus';

export function personalTask(snapshot:Snapshot,task:Task,result:TaskCloseout){
  const state=snapshot.collaboration?.tasks[task.id];
  return !!task.personalChecklist && (state?.owner??task.owner)==='me' && !task.sessionIds.length && !state?.activeRunId &&
    !state?.latestSubmissionId && !state?.acceptedArtifactId && !result.children.length && !task.manualClosure &&
    !state?.dependencies.length && !result.root.query && state?.status!=='cancelled';
}

// Evidence of progress does not formally close a task.
export function taskActivity(status:string,personal:boolean,done:boolean,hasProgress:boolean){
  return personal&&!done&&hasProgress&&status==='待推进'?'进行中':status;
}

/** Resolve the executor recorded on the task. Never infer an Agent from the
 * project default, a discussion participant or the writer of the note. */
export function parallelAssignee(s:Snapshot,task:Task,showCoordinator=true) {
  const group=task.parallel;
  if(!group)return;
  return [...new Set([...group.members.map(member=>member.agentId),group.coordinatorId])].map(agentId=>{
    const name=s.agents.find(agent=>agent.id===agentId)?.name||agentId;
    return name+(showCoordinator&&task.parallel?.coordinatorId===agentId?(task.routing?.master?'（主 Agent）':'（汇总）'):'');
  }).join('、');
}

function taskAssignee(s:Snapshot,task:Task,owner:string|undefined,done:boolean) {
  const team=parallelAssignee(s,task);
  if(team)return team;
  if(owner==='me')return '我跟进';
  const session=task.sessionIds.map(id=>s.sessions[id]).filter(row=>row?.origin==='dispatch').at(-1);
  if(!session&&task.plannedAutomatic)return 'auto';
  const id=session?.agentId||task.noteWork?.agentId||task.plannedAgentId||task.scheduleDispatch?.agentId;
  if(id)return s.agents.find(agent=>agent.id===id)?.name||id;
  return done?'未记录执行人':'待分派';
}

/** One projection for the directory and the project. Children remain ordinary
 * tasks in the parent project. Pending review never counts as completion. */
export function subprojectOverview(snapshot:Snapshot, options?:Parameters<typeof projectTaskStatuses>[1]) {
  const tasks=businessTasks(snapshot).filter(task=>!isDiscarded(task.manualClosure));
  const groups=visibleSubprojects(snapshot,tasks);
  const ids=new Set(groups.map(group=>group.id));
  const statuses=projectTaskStatuses(snapshot,options);
  const rows=tasks.flatMap(task=>{
    const state=snapshot.collaboration?.tasks[task.id];
    const {state:result,label,stage}=statuses.get(task.id)!;
    const source=task.inputs?.find(input=>input.noteSource)?.noteSource;
    const owner=state?.owner??task.owner;
    const personal=personalTask(snapshot,task,result);
    const running=state?.status==='running'||result.root.relay?.state==='running'||result.root.relay?.state==='queued';
    const {query,relay,needsUpdate}=result.root;
    const hasReply=!task.manualClosure&&!needsUpdate&&(!!query||relay?.state==='reply_pending'||relay?.state==='reply_confirmed');
    const assignee=taskAssignee(snapshot,task,owner,result.done);
    const changeReason=result.root.returned?result.root.reviewNote?.trim():undefined;
    return [{task,source,owner,personal,state,running,hasReply,done:result.done,stage,label,assignee,changeReason,
      goal:result.root.goal,reviewArtifact:reviewableArtifact(result)}];
  });
  return {
    groups:groups.map(group=>{
      const tasks=rows.filter(row=>row.task.subprojectId===group.id);
      return {...group,tasks,total:tasks.length,done:tasks.filter(row=>row.done).length,
        running:tasks.filter(row=>!row.done&&row.running).length};
    }),
    loose:rows.filter(row=>!row.task.subprojectId||!ids.has(row.task.subprojectId)),
  };
}
