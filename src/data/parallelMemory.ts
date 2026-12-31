import {hashText} from './contentHash';
import {projectDispatchRecords} from './projectRelayMemory';
import {retainedText,NODE_ROUNDS,latestAssessment,type Assessment} from './semanticRouting';
import type {ParallelTask} from './parallelTask';
import type {CollaborationContext} from './collaboration';
import type {Snapshot} from './types';

/** Construct the node's packet from the already scoped project projection.
 * In particular, never spread the task, notebook, workspaces, board or a peer's reply. */
export function nodeMemory(snapshot:Snapshot,taskId:string) {
  const {ledger,blackboard}=projectDispatchRecords(snapshot,taskId);
  const {project,projectSpec}=ledger;
  const focus=blackboard.focus;
  const task=ledger.tasks.find(t=>t.key===taskId);
  if(focus?.key!==taskId || !task || !('specId' in task) || project.id!==snapshot.project.id)
    throw Error('无法核对分工所属的项目和任务。');
  const rules=[...ledger.humanRequirements,...ledger.humanPreferences];
  const shared={
    project:{id:project.id,name:project.name,goal:project.goal,goalRevision:project.goalRevision,
      background:project.background,deadline:project.deadline,timeZone:project.timeZone},
    subproject:task.subproject,projectSpec,requirements:rules,
    dimensions:ledger.dimensions.filter(row=>!row.key),
    lessons:ledger.lessons.map(({situation,action,outcome,limitation})=>({situation,action,outcome,limitation})),
    history:ledger.tasks.flatMap(row=>'history' in row && row.history && row.key!==taskId ?
      [{key:row.key,title:row.title,history:row.history}]:[]),
    decisions:blackboard.chosenOptions,
  };
  const document='项目记忆（同项目的有效背景与来源，历史资料仅供参考）\n'+JSON.stringify(shared);
  const pin:NonNullable<CollaborationContext['projectInputPin']>={
    projectId:project.id,taskKey:taskId,taskRevision:focus.specRevision,revision:project.inputRevision??null,
    specId:projectSpec?.id??null,specVersion:projectSpec?.version??null,goalRevision:project.goalRevision,
    hasGoal:!!project.goal,indexHash:hashText(document),rules:rules.map(r=>({id:r.decisionId,revision:r.revision})),
    fieldIds:shared.dimensions.map(d=>d.id),inputIds:[],fileIds:[],
    memoryReceipt:{version:2,sub:task.subproject?.name,subCount:task.subproject?1:0,cardCount:0,
      groups:[{label:'共享项目记忆',count:1,items:[project.name+(project.goal?' · '+project.goal:'')]}]},
  };
  return {document,pin};
}

/** Bind a review to the exact original reply, including superseded rounds.
 * Reading a rejected round never makes it eligible for the merge. */
export function reviewedSource(snapshot:Snapshot,taskId:string,group:ParallelTask,assessment:Assessment) {
  const {source,agentId,round}=assessment;
  const session=snapshot.sessions[source.sessionId],rt=session?.runtime;
  const reply=session?.rounds.find(r=>r.id===source.roundId);
  const index=group.members.findIndex(m=>m.id===source.memberId);
  // reserveNodes archives each superseded execution. Its reviewed excerpts
  // remain valid only for that exact member, run, round and content hash.
  if(index<0 || !reply || !rt?.stoppedConfirmed || !rt.nodeReleased ||
     snapshot.tasks[taskId]?.parallel?.id!==group.id ||
     rt.node?.memberId!==source.memberId || rt.node.round!==round || !snapshot.tasks[taskId]?.sessionIds.includes(source.sessionId) ||
     session.id!==source.sessionId || session.taskId!==taskId || session.agentId!==agentId || rt.runId!==source.runId ||
     rt.projectId!==snapshot.project.id || rt.taskId!==taskId || rt.parallelGroupId!==group.id || rt.nodeFinished!==source.roundId)
    throw Error('分工的原始回执与采用依据不符，已暂停合并。');
  return {index,session,reply,parts:retainedText(assessment,reply.reply)};
}

export function retainedSource(snapshot:Snapshot,taskId:string,group:ParallelTask,assessment:Assessment) {
  if(assessment.verdict==='reject')throw Error('分工的原始回执与采用依据不符，已暂停合并。');
  const {index,session,parts}=reviewedSource(snapshot,taskId,group,assessment);
  return {index,session,parts};
}

export function retainedEvidence(snapshot:Snapshot,taskId:string,group:ParallelTask) {
  return (group.reviews??[]).flatMap(review=>review.assessments.flatMap(assessment=>{
    if(assessment.verdict==='reject')return [];
    const {index,session,parts}=retainedSource(snapshot,taskId,group,assessment);
    const workspace=session.runtime?.taskWorkspace;
    return [{来源:index+1,轮次:assessment.round,保留:parts,依据版本:assessment.source.hash,
      ...(assessment.verdict==='full' && {目录:workspace?.directory,起点:workspace?.baseSha})}];
  }));
}

export function remainingGaps(group:ParallelTask) {
  return group.members.flatMap((m,i)=>{
    const evaluated=latestAssessment(group,m.id);
    const missing=evaluated?.source.sessionId!==m.sessionId;
    if(!missing && evaluated.verdict==='full')return [];
    return [{来源:i+1,职责:m.instruction,轮次:m.round??1,已达上限:(m.round??1)>=NODE_ROUNDS,
      缺口:missing?'未取得有效结果':evaluated.correction}];
  });
}
