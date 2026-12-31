import {fixedTaskAgent} from '../taskRouting';
import type { InboxRow } from './agentInboxData';
import { canRetryDispatch } from '../dispatchRecovery';
import {taskSessionMemory} from '../sessionHistory';
import type { Snapshot, Task } from '../types';

type RunPhase = 'starting'|'running'|'completed'|'blocked';
export interface AnalysisTaskEvent {
  id: string;
  at: string;
  phase: RunPhase;
  activity: string;
  percent: number | null;
  detail?: string;
}
export interface AnalysisTaskRun {
  phase: RunPhase;
  percent: number | null;
  activity: string;
  mode: 'local'|'agent';
  result?: string;
  error?: string;
  awaitingReceipt?: boolean;
  updatedAt: string;
  method?: {source?: string; tool: string; logic?: string};
  events?: AnalysisTaskEvent[];
}

export function analysisAdmission(project:Snapshot,task:Task,row?:InboxRow,itemId?:string) {
  if(taskSessionMemory(project,task.id,itemId)==='closed')return {mayStart:false,retrySession:undefined};
  const sessions=Object.values(project.sessions).filter(session=>!session.linkedAsHistory && session.taskId===task.id && (session.runtime
    ? taskSessionMemory(project,task.id,itemId,session)!=='retired'
    : session.origin==='dispatch' && (!itemId || session.id===row?.session?.id)));
  const latest=sessions.sort((a,b)=>(b.startedAt||b.lastActivity).localeCompare(a.startedAt||a.lastActivity))[0];
  const retrySession=!task.manualClosure && latest && canRetryDispatch(latest) ? latest : undefined;
  return {mayStart:!task.manualClosure && !task.parallel && !latest,retrySession};
}

export function assignedAgent(snapshot:Snapshot,taskId:string,itemId?:string) {
  const task=snapshot.tasks[taskId],tree=snapshot.orchestrations?.[taskId],item=itemId?tree?.items[itemId]:undefined;
  return (item?.executorId && tree?.executors[item.executorId]?.agentId) || item?.suggestedAgentId || fixedTaskAgent(task) || snapshot.defaultAgent;
}
