import { taskRequirementsReader } from './projections/taskRequirements';
import { isIndependentNoteTask } from './noteWorkSharing';
import { taskRequestTitle } from './taskBriefFields';
import { taskKey } from './collaboration';
import { buildProjectRelayMemory } from './projectRelayMemory';
import { planningTask } from './projectPlanning';
import { dateInZone } from './timeline';
import type { Snapshot } from './types';

/** Register work in the creation transaction, including tasks created by automatic plans. */
export function registerTaskPriorities(snapshot:Snapshot, previous?:Snapshot) {
  if (snapshot.project.deletedAt) return false;
  let changed=false;
  const activeRoots=Object.keys(snapshot.tasks).filter(id=>!snapshot.collaboration?.tasks[id]?.archived);
  const startedEmpty=!previous || !Object.keys(previous.tasks).some(id=>!previous.collaboration?.tasks[id]?.archived);
  // Old selection dispatches persisted the user's "confirm and start" response before the
  // quote-based overlap guard could refuse the claim. Recover only that precise unstarted case.
  function restoreConfirmedSelection(taskId:string, inputId:string) {
    const task=snapshot.tasks[taskId], work=task.noteWork, owner=snapshot.collaboration?.tasks[taskId];
    if (!task.noteIntakeRequested || !work || work.independent || work.recoveredStartInputId || task.scheduleDispatch ||
        task.owner!=='agent' || task.manualClosure || task.completion || task.firstExecutionAt || task.sessionIds.length ||
        task.sessionHistory?.length || owner?.archived || owner?.activeRunId || owner?.latestSubmissionId ||
        !['draft','ready'].includes(owner?.status??'') || owner?.dependencies.length || work.waitsFor.length || work.shared.length ||
        Object.values(snapshot.collaboration?.runs??{}).some(run=>run.key===taskId) ||
        !snapshot.plans.some(plan=>plan.id===task.schedulePlanId && plan.taskId===taskId && !plan.cancelled && plan.timing==='immediate')) return;
    const confirmation=task.inputs?.find(input=>input.id===inputId && !input.noteSource);
    const [question,answer]=confirmation?.text.trim().split('\n')??[];
    if (!question || !/(同内容|重叠|重复|并行|同时|另行)/.test(question) ||
        !/^(同时|并行|分别|独立)(完成|执行|开始|进行)[。！!]?$/u.test(answer?.trim()??'')) return;
    const source=task.inputs?.find(input=>input.noteSource?.selection)?.noteSource;
    if (!source?.selection || !Object.values(snapshot.tasks).some(peer=>peer.id!==taskId && peer.noteWork &&
        peer.noteWork.logicKey!==work.logicKey && peer.sessionIds.length && peer.inputs?.some(input=>
          input.noteSource?.noteId===source.noteId && input.noteSource.selection?.quote===source.selection!.quote))) return;
    work.recoveredStartInputId=inputId;
    task.scheduleDispatch={agentId:work.agentId,sourceDirectory:work.sourceDirectory};
    changed=true;
  }
  function register(taskId:string,itemId?:string) {
    const key=taskKey(taskId,itemId);
    if (snapshot.collaboration?.tasks[key]?.archived) return;
    const planning=snapshot.projectPlanning??={revision:0,tasks:{}};
    const confirmed=planning.priorityAssessments?.[key]?.executionInputId;
    if (!itemId && confirmed) restoreConfirmedSelection(taskId,confirmed);
    if (!itemId && isIndependentNoteTask(snapshot.tasks[taskId]) && !planning.tasks[key]?.priority) {
      const previousJob = planning.priorityAssessments?.[key];
      planning.tasks[key]={...planningTask(snapshot,taskId),priority:'P2'};
      (planning.priorityAssessments??={})[key]={...previousJob,taskId,status:'ranked',question:undefined,reason:'从笔记直接发送，按普通任务开始执行。'};
      planning.revision++;
      changed=true;
      return;
    }
    if (planning.tasks[key]?.priority || planning.priorityAssessments?.[key]) return;
    const assessments=planning.priorityAssessments??={};
    if (!itemId && activeRoots[0]===taskId && (activeRoots.length===1 || startedEmpty)) {
      planning.tasks[key]={...planningTask(snapshot,taskId),priority:'P0'};
      assessments[key]={taskId,status:'ranked',reason:'项目的首个任务，自动设为 P0。'};
      // A legacy singleton may already have an open planning editor.
      if (previous?.tasks[taskId]) planning.revision++;
    } else {
      const existed=itemId?previous?.orchestrations?.[taskId]?.items[itemId]:previous?.tasks[taskId];
      assessments[key]={taskId,itemId,status:'queued',...(existed && {backfill:true})};
    }
    changed=true;
  }
  for (const id of activeRoots) {
    register(id);
    for (const child of Object.keys(snapshot.orchestrations?.[id]?.items??{})) register(id,child);
  }
  for (const [key,job] of Object.entries(snapshot.projectPlanning?.priorityAssessments??{})) {
    if (snapshot.tasks[job.taskId] && !snapshot.collaboration?.tasks[key]?.archived &&
        (!job.itemId || snapshot.orchestrations?.[job.taskId]?.items[job.itemId])) continue;
    delete snapshot.projectPlanning!.priorityAssessments![key];
    changed=true;
  }
  return changed;
}

/** Use task and blocker records from the same ledger and blackboard used to dispatch work. */
export function taskPriorityContext(snapshot:Snapshot,taskId:string,itemId?:string,now=Date.now()) {
  const {ledger,blackboard}=buildProjectRelayMemory(snapshot,snapshot.project.id);
  const key=taskKey(taskId,itemId),task=snapshot.tasks[taskId];
  const selected=ledger.tasks.find(row=>row.key===key);
  const current=taskRequirementsReader(snapshot)(taskId,itemId);
  const board=new Map(blackboard.tasks.map(row=>[row.key,row]));
  const tasks=ledger.tasks.map(row=>{
    const state=board.get(row.key);
    const planning=snapshot.projectPlanning?.tasks[row.key];
    return {id:row.key,title:row.title,goal:row.key===key?row.goal?.slice(0,240):undefined,state:row.state,
      archived:row.archived,priority:planning?.priority,plannedEnd:planning?.end,
      deadline:row.key===row.taskId?snapshot.tasks[row.taskId]?.due:undefined,
      dependencies:snapshot.collaboration?.tasks[row.key]?.dependencies,waitingFor:state?.waitingFor,blocker:state?.blocker?.slice(0,240)};
  });
  const request=itemId?snapshot.orchestrations?.[taskId]?.items[itemId]:task;
  return {today:dateInZone(now,snapshot.project.timeZone??'Asia/Shanghai'),timeZone:snapshot.project.timeZone??'Asia/Shanghai',project:{name:ledger.project.name,goal:ledger.project.goal,background:ledger.project.background?.slice(0,1600),deadline:ledger.project.deadline},
    target:key,requirements:{title:request?.title,goal:selected?.goal,original:!itemId&&task?taskRequestTitle(task):undefined,
      brief:current,criteria:current?.criteria??selected?.criteria,inputs:selected?.inputs?.map(row=>row.text.slice(0,600)).slice(-6),
      due:!itemId?task?.due:undefined,planning:{...planningTask(snapshot,taskId,itemId),...(current&&{deliverable:current.deliverable})}},
    tasks,openDecisions:ledger.sharedDecisions.filter(row=>blackboard.openDecisions.includes(row.id)).slice(-8).map(row=>row.title),confirmedDecisions:blackboard.confirmedDecisions?.filter(row=>!row.taskKey || row.taskKey===key || row.taskKey===taskId).slice(-8)};
}
