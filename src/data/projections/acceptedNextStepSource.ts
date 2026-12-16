import { getTaskHandoff, type TaskHandoffView } from '../taskHandoff';
import type { Snapshot } from '../types';
import type { ReviewTarget } from '../productAttention';

export interface AcceptedSourcePin {
  artifactId:string;
  artifactHash:string;
  version:number;
  submissionId:string;
  reviewId:string;
  handoffHash:string;
}

/** Shared by the preview and the final check inside the native handoff transaction. */
export function matchesAcceptedSource(snapshot:Snapshot, memory:TaskHandoffView, expected:AcceptedSourcePin) {
  const {record}=memory;
  const task=snapshot.collaboration?.tasks[record.key];
  const artifact=snapshot.collaboration?.artifacts.find(a=>a.id===record.artifactId && a.key===record.key);
  return !!expected && !!artifact && !snapshot.project.deletedAt && task?.status==='done' && !task.archived &&
    task.latestSubmissionId===expected.submissionId && task.acceptedArtifactId===expected.artifactId &&
    memory.current && !memory.stale && memory.reviewStatus==='accepted' && memory.reviewId===expected.reviewId &&
    record.projectId===snapshot.project.id && record.submissionId===expected.submissionId && record.hash===expected.handoffHash &&
    record.artifactId===expected.artifactId && record.artifactHash===expected.artifactHash && artifact.version===expected.version;
}

export type AcceptedTarget=Omit<ReviewTarget,'row'> & {row:Pick<ReviewTarget['row'],'projectId'|'taskId'|'itemId'>};
export function acceptedNextStepSource(snapshot:Snapshot,target:AcceptedTarget) {
  if(target.row.projectId!==snapshot.project.id || !target.artifact || target.version===undefined || !target.hash || !target.submission)return;
  const memory=getTaskHandoff(snapshot,target.scope,target.artifact);
  if(!memory?.reviewId || memory.record.taskId!==target.row.taskId ||
    (memory.record.workItemId??null)!==(target.row.itemId??null))return;
  const pin:AcceptedSourcePin={artifactId:target.artifact,artifactHash:target.hash,version:target.version,
    submissionId:target.submission,reviewId:memory.reviewId,handoffHash:memory.record.hash};
  if(!matchesAcceptedSource(snapshot,memory,pin))return;
  const artifact=snapshot.collaboration!.artifacts.find(a=>a.id===target.artifact)!;
  const task=snapshot.collaboration!.tasks[target.scope];
  return {projectId:snapshot.project.id,projectName:snapshot.project.name,taskKey:task.key,taskTitle:task.title,
    artifactTitle:artifact.title,excerpt:memory.record.content.summary,attachments:artifact.attachments??[],pin};
}
export type AcceptedNextSource=NonNullable<ReturnType<typeof acceptedNextStepSource>>;

export async function nextStepRequestKey(source:AcceptedNextSource, goal:string) {
  // The same confirmed goal survives retries, remounts and reloads. A new goal can use the same source.
  const input=[source.projectId,source.taskKey,source.pin.artifactId,source.pin.artifactHash,
    source.pin.submissionId,source.pin.reviewId,source.pin.handoffHash,goal.trim()];
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(input)));
  return 'accepted-next-'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
