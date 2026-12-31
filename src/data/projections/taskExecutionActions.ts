import type {Snapshot,Task} from '../types';
import {projectSpaceExecutionState} from './taskExecutionStream';
import {analysisAdmission,assignedAgent} from './analysisTaskExecution';
import {buildProjectBranches,type ProjectBranch} from './projectBranches';
import {inboxPausedExecution} from './agentInboxData';
import {returnedRelayReply} from '../relayReply';
import {taskHandoffAction} from '../projectTaskInput';
import {needsSplitReview} from '../splitReview';
import {parallelTaskIssue} from '../parallelTask';
import {excludedFromContext} from '../chat/privacy';
import {taskRequestTitle} from '../taskBriefFields';
import {taskScope} from './projectProgress';

export function isProjectSpaceTaskRunning(branch: ProjectBranch) {
  return projectSpaceExecutionState(branch).running;
}

export function taskExecutionAction(snapshot: Snapshot, branch: ProjectBranch) {
  const {task,taskId,itemId,row}=branch;
  const session=row.session;
  if (isProjectSpaceTaskRunning(branch)) {
    const runtime=session?.runtime;
    return session?.status==='running' && runtime?.purpose==='execution' && runtime.projectId===snapshot.project.id &&
      runtime.taskId===taskId && runtime.workItemId===itemId && !session.linkedAsHistory
      ? {kind:'stop' as const,id:session.id} : undefined;
  }
  if (returnedRelayReply(snapshot,taskId,itemId,session)?.confirmed===false)return;
  if (session && inboxPausedExecution(row)?.available) return {kind:'resume' as const,id:session.id};
  const admission=analysisAdmission(snapshot,task,row,itemId);
  if (admission.retrySession) return {kind:'retry' as const,id:admission.retrySession.id};
  const agentId=assignedAgent(snapshot,taskId,itemId);
  if (admission.mayStart) return {kind:'start' as const,id:agentId ?? ''};
}

export function selectedExecutionAction(snapshot:Snapshot,branch:ProjectBranch,agentChoice:string) {
  if (!agentChoice) return taskExecutionAction(snapshot,branch);
  const handoff=taskHandoffAction(snapshot,branch);
  if (handoff) return handoff;
  const action=taskExecutionAction(snapshot,branch);
  return action?.kind==='start' ? action : undefined;
}

export function canPrepareTask(snapshot:Snapshot,task:Task){
  return !needsSplitReview(snapshot,task)&&!parallelTaskIssue(snapshot,task,true);
}

// Check the same original fields as the Agent-facing project ledger, even
// when an appointment has since been given a shorter title.
export function canDispatchAgendaTask(snapshot:Snapshot,task:Task){
  const scope=taskScope(snapshot,task);
  return canPrepareTask(snapshot,task)&&![scope.projectName,scope.subprojectName,task.title,task.originalTitle,
    taskRequestTitle(task)].some(excludedFromContext);
}

// Only an unstarted, independent task can bypass the full task panel.
// An appointment referencing a task never gets here through a title match.
export function agendaStartBranch(snapshot:Snapshot,task:Task,entryTitle:string){
  if(excludedFromContext(entryTitle)||!canDispatchAgendaTask(snapshot,task))return;
  const branch=buildProjectBranches(snapshot).find(b=>b.taskId===task.id&&!b.itemId);
  if(branch&&taskExecutionAction(snapshot,branch)?.kind==='start')return branch;
}
