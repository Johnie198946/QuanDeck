import { isCollaborationArtifactFresh, taskKey, type CollaborationArtifact } from '../collaboration';
import { currentChangeRequest, deliveryReview, reviewFeedback } from '../deliveryReview';
import { taskResultEntries, type PresentedResult } from '../resultPresentation';
import type { Snapshot } from '../types';

/** Project shortcuts must never end a run, overwrite an open review or
 * reopen a task just because someone wanted to work on a draft. */
export function projectSubmissionBlock(snapshot:Snapshot,taskId:string,itemId?:string|null){
  const task=snapshot.tasks[taskId];
  const state=snapshot.collaboration?.tasks[taskKey(taskId,itemId)];
  if(!task||state?.archived||snapshot.deletedTasks?.[taskId])return '任务已移除，请先核对任务进度';
  if(state?.activeRunId)return '任务正在执行，结束后再提交';
  if(state?.status==='in_review')return '已有版本待验收，请先处理该版本';
  if(task.manualClosure||task.completion||state?.status==='done'||state?.status==='cancelled')
    return '任务已结束，重新打开后可提交';
}

export interface TaskDelivery {
  id:string;
  title:string;
  at:string;
  label:string;
  status:string;
  reviewable?:boolean;
  artifact?:CollaborationArtifact;
  result?:PresentedResult;
}

function versionStatus(snapshot:Snapshot,artifact:CollaborationArtifact,submissionId:string,state=deliveryReview(snapshot,artifact.id)) {
  const decision=snapshot.collaboration?.reviews.find(row=>row.key===artifact.key && row.submissionId===submissionId);
  if(state?.accepted)return state.fresh ? '已验收':'需重新核对';
  if(decision?.verdict==='needs_changes')return '已退回修改';
  if(decision?.verdict==='accepted')return '历史已验收';
  return state?.reviewable ? '待验收':'历史版本';
}

export function reportState(snapshot:Snapshot,report:PresentedResult) {
  const ledger=snapshot.collaboration;
  const art=report.artifactId && ledger?.artifacts.find(item=>item.id===report.artifactId);
  const submission=art && ledger?.submissions.find(item=>item.key===art.key && item.artifactId===art.id);
  return art && submission ? versionStatus(snapshot,art,submission.id) : report.status;
}

export function reportRound(snapshot:Snapshot,report:PresentedResult) {
  const art=report.artifactId && snapshot.collaboration?.artifacts.find(item=>item.id===report.artifactId);
  if(art && art.version)return 'v'+art.version;
  const session=report.sessionId ? snapshot.sessions[report.sessionId] : undefined;
  const round=session?.rounds.findIndex(row=>report.record.replyRoundId ? row.id===report.record.replyRoundId :
    row.at===report.record.at && row.reply===report.record.text);
  return typeof round==='number' && round>=0?'第 '+(round+1)+' 轮':'';
}

export function reportKind(report:PresentedResult,fallback:string) {
  if(report.record.attachments?.length)return fallback;
  const links=report.record.links??[];
  if(links.some(link=>{
    try {const url=new URL(link.url);return ['https:','http:'].includes(url.protocol) &&
      (['github.com','gitlab.com','bitbucket.org','gitee.com'].includes(url.hostname.toLowerCase()) || url.pathname.endsWith('.git'));}
    catch {return false;}
  }))return '代码仓库';
  if(links.length)return '链接';
  return report.record.text?.trim()?'文字':fallback;
}

/** Only a decision on the current submission belongs on the task itself.
 * The history and explicitly opened versions keep their own review state. */
export function taskReviewFollowUp(snapshot:Snapshot,taskId:string,itemId?:string|null) {
  const key=taskKey(taskId,itemId),ledger=snapshot.collaboration;
  const root=snapshot.tasks[taskId],task=ledger?.tasks[key];
  if(snapshot.project.deletedAt||!root||snapshot.deletedTasks?.[taskId]||root.manualClosure||
      (itemId&&snapshot.orchestrations?.[taskId]?.items[itemId]?.rootTaskId!==taskId)||
      !ledger||!task?.latestSubmissionId||task.taskId!==taskId||(task.workItemId??null)!==(itemId??null)||
      task.archived||task.activeRunId||!['ready','done'].includes(task.status))return;
  const submission=ledger.submissions.find(row=>row.key===key&&row.id===task.latestSubmissionId);
  if(!submission||submission.specRevision>task.specRevision)return;
  const saved=[...ledger.reviews].reverse().find(row=>row.key===key&&row.submissionId===submission.id);
  const artifact=ledger.artifacts.find(row=>row.key===key&&row.id===submission.artifactId);
  if(!saved||!artifact)return;
  const {note,supplement}=reviewFeedback(saved,submission);
  const review={...saved,note};
  if(review.verdict==='accepted'){
    if(submission.specRevision!==task.specRevision||task.status!=='done'||task.requiresRevalidation||task.acceptedArtifactId!==artifact.id)return;
    if(isCollaborationArtifactFresh(snapshot,artifact.id))return {kind:'accepted' as const,artifact,review};
    return;
  }
  if(root.completion||task.status!=='ready')return;
  const source=artifact.outputId&&snapshot.outputs?.[artifact.outputId];
  const editable=!!(!supplement&&!submission.runId&&source&&source.origin==='human'&&source.status==='published'&&
    source.taskId===taskId&&(source.workItemId??null)===(itemId??null));
  // Editing criteria supersedes the old review. Keep it as a reference, never
  // an automatic editing source or a review of the new requirements.
  if(task.specRevision>submission.specRevision)return {kind:'previous' as const,artifact,review,editable,supplement};
  if(currentChangeRequest(task,submission,review))return {kind:'returned' as const,artifact,review,editable,supplement};
}

export function returnedHumanDelivery(snapshot:Snapshot,taskId:string,itemId?:string|null){
  const current=taskReviewFollowUp(snapshot,taskId,itemId);
  if(current?.kind==='returned'&&current.editable)return {artifact:current.artifact,note:current.review.note};
}

export function taskDeliveries(snapshot:Snapshot,taskId:string,itemId?:string):TaskDelivery[] {
  const scope=taskKey(taskId,itemId), ledger=snapshot.collaboration;
  const versions=new Map((ledger?.artifacts??[]).filter(row=>row.key===scope).map(row=>[row.id,row]));
  const rows:TaskDelivery[]=[];
  const used=new Set<string>();
  for(const submission of [...(ledger?.submissions??[])].reverse()) {
    if(submission.key!==scope || used.has(submission.artifactId))continue;
    const artifact=versions.get(submission.artifactId);
    if(!artifact)continue;
    used.add(artifact.id);
    const review=deliveryReview(snapshot,artifact.id);
    const status=versionStatus(snapshot,artifact,submission.id,review);
    rows.push({id:artifact.id,title:artifact.title,at:submission.at,label:'v'+artifact.version,status,artifact,...(review?.reviewable&&{reviewable:true})});
  }
  for(const result of taskResultEntries(snapshot,taskId,itemId??null)) {
    const record=result.record;
    if(record.itemId!==itemId || result.artifactId && used.has(result.artifactId))continue;
    rows.push({id:'record:'+record.id,title:record.title,at:record.at,label:reportRound(snapshot,result)||'交付记录',
      status:result.status,result});
  }
  return rows.sort((a,b)=>b.at.localeCompare(a.at) || (b.artifact?.version??0)-(a.artifact?.version??0));
}

export function requestedChoices(snapshot:Snapshot,taskId:string,itemId?:string) {
  const task=snapshot.tasks[taskId];
  const scope=snapshot.collaboration?.tasks[taskKey(taskId,itemId)];
  if(!task || task.manualClosure || task.completion || scope?.archived || ['done','cancelled'].includes(scope?.status??''))return [];
  return Object.values(snapshot.sessions).flatMap(session=>{
    const runtime=session.runtime;
    if(session.linkedAsHistory || runtime?.handedOffTo || !runtime?.runId || runtime.purpose!=='execution' ||
      runtime.projectId!==snapshot.project.id || runtime.taskId!==taskId || session.taskId!==taskId || runtime.workItemId!==itemId ||
      ['archived','cancelled','failed','paused'].includes(session.status))return [];
    const binding=runtime.collaboration;
    if(binding && (binding.projectId!==snapshot.project.id || binding.taskId!==taskId || binding.workItemId!==itemId ||
      scope?.activeRunId && binding.runId!==scope.activeRunId))return [];
    const requests=Object.values(runtime.requests ?? (runtime.request?{[runtime.request.id]:runtime.request}:{}))
      .filter(request=>request.kind==='question' && request.questions?.some(q=>q.options?.length));
    return requests.length?[{session,requests}]:[];
  });
}


export function legacyDeliveryAgent(snapshot:Snapshot,taskId:string,itemId?:string) {
  const tree=snapshot.orchestrations?.[taskId];
  const childSessions=new Set(Object.values(tree?.attempts??{}).filter(attempt=>attempt.sessionId!==tree?.mainSessionId).map(attempt=>attempt.sessionId));
  const agents=new Set(Object.values(snapshot.sessions).filter(session=>{
    if(session.taskId!==taskId || session.linkedAsHistory || session.origin!=='dispatch')return false;
    if(session.runtime) return session.runtime.projectId===snapshot.project.id && session.runtime.purpose==='execution' && session.runtime.workItemId===itemId;
    return itemId ? Object.values(tree?.attempts??{}).some(attempt=>attempt.sessionId===session.id && attempt.workItemId===itemId) : !childSessions.has(session.id);
  }).map(session=>session.agentId).filter(Boolean));
  return agents.size===1 ? [...agents][0] : undefined;
}
