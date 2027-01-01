import { taskRequirementsReader, readableCriteria, criterionWithNotes, submissionRequirements } from './projections/taskRequirements';
import { noteQueryOutcome, relayTaskProgress } from './relayReply';
import { closureLabel } from './taskClosure';
import { createArtifactFreshnessReader, taskKey, type CollaborationTask } from './collaboration';
import { currentChangeRequest } from './deliveryReview';
import { readableHtmlFeedback } from './htmlAnnotationFeedback';
import { sessionView } from './derive';
import { rejectedAdmissionStopped } from './dispatchRecovery';
import { activeExecution, isTaskExecution, rootExecution } from './sessionHistory';
import { resultExcerpt } from './resultExcerpt';
import type { Snapshot, Task } from './types';

export interface CloseoutEntry {
  key: string; itemId?: string; title: string; label: string; summary: string; goal: string;
  query?: ReturnType<typeof noteQueryOutcome>;
  relay?: ReturnType<typeof relayTaskProgress>;
  artifactId?: string; artifactTitle?: string; reviewNote?: string; criteria: string[]; remaining: string[];
  returned: boolean; pending: boolean; accepted: boolean; needsUpdate: boolean; settled: boolean;
}
export interface TaskCloseout { root: CloseoutEntry; children: CloseoutEntry[]; quiet: boolean; done: boolean; }

export function reviewableArtifact(state?:TaskCloseout){
  return state?.root.pending&&!state.root.needsUpdate?state.root.artifactId:undefined;
}

const labels: Record<CollaborationTask['status'],string> = {
  draft:'草稿',ready:'待推进',running:'进行中',blocked:'等待条件',paused:'已暂停',in_review:'待验收',done:'已记录完成',failed:'执行失败',cancelled:'已取消',
};

// A request or an interruption is a display fact. It never confirms a reply,
// changes the responsible person, or settles the task.
function executionNotice(s:Snapshot,task:Task,row?:CollaborationTask) {
  if (s.project.deletedAt || row?.archived || task.completion || task.manualClosure || row?.workItemId ||
      row && !['ready','running','paused','failed'].includes(row.status)) return;
  if (row?.activeRunId) {
    const claim=activeExecution(s,task.id);
    if (!claim) return;
    return ({queued:'排队中',waiting_permission:'等我授权',waiting_input:'等我回复',paused:'已暂停',
      lost:'执行中断',failed:'执行失败',cancelled:'已停止',running:undefined,succeeded:undefined})[claim.status];
  }
  if (row && row.status!=='ready' && row.status!=='running') return;
  if (task.parallel && !task.parallel.merge) {
    const members=task.parallel.members.flatMap(member=>{
      const session=member.sessionId && s.sessions[member.sessionId];
      return session && isTaskExecution(s,session,task.id,member.id)?[sessionView(session)]:[];
    });
    if (members.includes('waiting_permission')) return '等我授权';
    if (members.includes('waiting_reply')) return '等我回复';
    return;
  }
  const session=rootExecution(s,task);
  const runtime=session?.runtime;
  if (!session || !runtime?.relay || runtime.handedOffTo) return;
  if (rejectedAdmissionStopped(session)) return '未发送';
  if (runtime.disconnected) return '执行中断';
  const view=sessionView(session);
  if (view==='unknown') return '受理待核实';
  if (view==='rejected' || view==='failed' || session.failure) return '执行失败';
  if (view==='cancelled') return '已停止';
  if (view==='paused' || runtime.stoppedConfirmed && view==='running') return '已暂停';
  if (view==='submitting') return '发送中';
  if (view==='waiting_permission') return '等我授权';
  if (view==='waiting_reply') return '等我回复';
}

/** One projection per journal refresh, without projecting historical runs, receipts or usage. */
export function taskCloseouts(s: Snapshot) {
  const c=s.collaboration;
  const requirements=taskRequirementsReader(s);
  const fresh=createArtifactFreshnessReader(s);
  const activeSpecs=new Map((c?.specs??[]).map(v=>[v.key+'@'+v.revision,v]));
  const subs=new Map((c?.submissions??[]).map(v=>[v.id,v]));
  const artifacts=new Map((c?.artifacts??[]).map(v=>[v.id,v]));
  const reviews=new Map((c?.reviews??[]).map(v=>[v.submissionId,v]));
  const handoffs=new Map((c?.handoffs??[]).map(v=>[v.submissionId,v]));
  const published=new Map<string, NonNullable<Snapshot['outputs']>[string]>();
  for(const output of Object.values(s.outputs??{})) if(output.status==='published') {
    const key=taskKey(output.taskId,output.workItemId), before=published.get(key);
    if(!before || before.updatedAt<output.updatedAt) published.set(key,output);
  }
  const groups=new Map<string,CollaborationTask[]>();
  for(const row of Object.values(c?.tasks??{})) if(row.workItemId&&!row.archived) {
    const g=groups.get(row.taskId); if(g)g.push(row); else groups.set(row.taskId,[row]);
  }
  function entry(taskId:string,row?:CollaborationTask):CloseoutEntry {
    const task=s.tasks[taskId], key=row?.key??taskId;
    const spec=row&&activeSpecs.get(key+'@'+row.specRevision);
    const latest=row?.latestSubmissionId ? subs.get(row.latestSubmissionId) : undefined;
    const sub=latest?.key===key ? latest : undefined;
    const submitted=sub&&artifacts.get(sub.artifactId);
    const artifact=submitted?.key===key ? submitted : undefined;
    const receipt=sub&&reviews.get(sub.id);
    const review=receipt?.key===key ? receipt : undefined;
    const returned=row?.status!=='running' && !!currentChangeRequest(row,sub,review);
    const handoff=sub&&handoffs.get(sub.id);
    const pending=row?.status==='in_review';
    const needsUpdate=(pending || row?.status==='done') && (!!row?.requiresRevalidation || !!artifact && (sub?.specRevision!==row?.specRevision || !fresh(artifact.id)));
    const accepted=!!artifact && row?.status==='done' && !needsUpdate && !row.legacyCompletion &&
      row.acceptedArtifactId===artifact.id && review?.verdict==='accepted';
    const goal=spec?.goal || task.originalTitle || task.title;
    const query = !row?.workItemId ? noteQueryOutcome(s,taskId) : undefined;
    const relay = !query && !row?.workItemId && !returned ? relayTaskProgress(s,taskId) : undefined;
    const notice = !query && (!returned || row?.activeRunId) && relay?.state!=='reply_confirmed' && relay?.state!=='reply_pending'
      ? executionNotice(s,task,row) : undefined;
    const recorded = !!query?.confirmed || (row ? row.status==='done' : !!task.completion);
    const summary=handoff?.content?.summary || artifact?.body || published.get(key)?.body;
    const current=!pending&&!recorded?requirements(taskId,row?.workItemId):undefined;
    const saved=!current&&sub&&sub.specRevision===row?.specRevision?submissionRequirements(s,sub):undefined;
    return { key, itemId:row?.workItemId, title:row?.title??task.title,
      query, relay, label: query?.label ?? notice ?? relay?.label ?? (returned?'待修改':needsUpdate?'需复核':accepted?'已验收':pending?'待验收':recorded?'已记录完成':row?labels[row.status]:'待推进'),
      summary:resultExcerpt(query?.text||summary||row?.blockReason||goal), goal, artifactId:artifact?.id, artifactTitle:artifact?.title || published.get(key)?.title,
      criteria:current?.criteria.length?readableCriteria(current):(spec?.criteria??[]).map(c=>criterionWithNotes(c,saved?.criterionNotes)),
      reviewNote:review?.note && readableHtmlFeedback(review.note), remaining:sub?.unresolved??[],
      returned, pending, accepted, needsUpdate, settled:recorded&&!needsUpdate&&!pending };
  }
  const result=new Map<string,TaskCloseout>();
  for (const task of Object.values(s.tasks)) {
    const row=c?.tasks[task.id], root=entry(task.id,row);
    const children=(groups.get(task.id)??[]).map(child=>entry(task.id,child));
    if (task.manualClosure) {
      result.set(task.id, {
        root: {...root, label:closureLabel(task.manualClosure), summary:task.manualClosure.note || root.summary,
          pending:false, returned:false, needsUpdate:false, settled:true},
        children, done:true, quiet:true,
      });
      continue;
    }
    const activeChildren=children.filter(x=>c?.tasks[x.key]?.status!=='cancelled');
    const done=root.settled&&activeChildren.every(x=>x.settled);
    result.set(task.id,{root,children,done,quiet:root.pending||row?.status==='done'||root.settled});
  }
  return result;
}
