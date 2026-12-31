import { taskKey } from '../collaboration';
import { pendingReviewSubmission } from '../deliveryReview';
import { sessionView } from '../derive';
import { executionProgress, sessionProgress } from '../executionProgress';
import { latestAttempt } from '../orchestration';
import { redactRuntimeText, taskCheckpointDetails, taskProgressDetail } from '../runtimePresentation';
import {verdictLabels} from '../semanticRouting';
import type {parallelView} from '../parallelTask';
import type { Session, Snapshot } from '../types';
import type { DesktopHost } from '../../integration/desktop';
import { manualRestarts, progressIsCurrent } from './personalActivity';
import type { ProjectBranch } from './projectBranches';

export function projectSpaceExecutionState(branch: ProjectBranch) {
  // A written update moves a personal task forward without starting a live run.
  const entry=!branch.itemId&&(branch.status==='未开始'||branch.status==='待开始')&&branch.task.personalRecords?.filter(r=>r.progressOrigin).at(-1);
  const recorded=entry&&progressIsCurrent(entry.at,manualRestarts(branch.row.snapshot).get(branch.taskId));
  const fallback = {running:false, label:recorded?'进行中':branch.status};
  if (branch.task.manualClosure || branch.tone === 'done' || branch.tone === 'interrupted') return fallback;
  if (!branch.itemId && branch.task.parallel && !branch.task.parallel.merge) return fallback;
  const relay=branch.row.session;
  if (relay?.runtime?.relay) {
    // A pending review belongs to an earlier delivery. It must not hide the Agent's follow-up.
    const running=sessionView(relay)==='running' && !relay.runtime.request && !relay.runtime.disconnected &&
      !relay.runtime.stoppedConfirmed && branch.status!=='已取消';
    return running ? {running:true,label:'执行中'} : fallback;
  }
  const ledger = branch.row.snapshot.collaboration;
  const key = taskKey(branch.taskId,branch.itemId);
  const owner = ledger?.tasks[key];
  if (branch.status==='待验收' && pendingReviewSubmission(branch.row.snapshot,key)) return fallback;
  const claim = owner?.activeRunId ? ledger?.runs[owner.activeRunId] : undefined;
  const current = claim?.key === key && claim.purpose === 'execution' ? claim : undefined;
  // The ledger's task state includes queued claims. Prefer the source's execution state.
  if (current) {
    const phases = {
      queued:'排队中',waiting_input:'待回复',waiting_permission:'待授权',paused:'已暂停',
      succeeded:'本轮已结束',failed:'执行失败',cancelled:'已取消',lost:'执行中断',
    };
    if (current.status !== 'running') return {running:false,label:phases[current.status]};
    if (current.sessionId !== branch.row.session?.id) return {running:true,label:'执行中'};
  }
  if (branch.row.session) {
    const session=branch.row.session;
    if(session.runtime?.disconnected)return {running:false,label:'执行中断'};
    if(session.runtime?.stoppedConfirmed && session.status==='running')return {running:false,label:'已暂停'};
    return {running:sessionView(session) === 'running',label:branch.status};
  }
  if (owner && ['paused','blocked','in_review','cancelled','done','failed'].includes(owner.status)) return fallback;
  const running = current?.status === 'running' || branch.status === '执行中' || branch.item?.status === 'running';
  return running?{running:true,label:'执行中'}:fallback;
}

export interface TaskStreamEvent {id:string;at:string;label:string;text:string}
export type TaskReplyDelta = Parameters<Parameters<NonNullable<DesktopHost['onTaskReplyPreview']>>[0]>[0];
export interface TaskReplyPreview {runId:string;messageId?:string;text:string;hiddenTail?:boolean}

/** A claim and a provider run have different ids. Never subscribe to the displaced session. */
function streamSource(snapshot:Snapshot, taskId:string, itemId?:string, fallback?:Session) {
  const key=taskKey(taskId,itemId);
  const ledger=snapshot.collaboration;
  const activeId=ledger?.tasks[key]?.activeRunId;
  const active=activeId ? ledger?.runs[activeId] : undefined;
  if(activeId && (!active || active.key!==key || active.purpose!=='execution' || active.status!=='running'))return;
  const session=active ? (active.sessionId ? snapshot.sessions[active.sessionId] :
    fallback?.runtime?.collaboration?.runId===active.id ? fallback : undefined) : fallback;
  const rt=session?.runtime;
  const tree=snapshot.orchestrations?.[taskId];
  const legacyItem=session && !rt && Object.values(tree?.attempts??{}).find(attempt=>attempt.sessionId===session.id && session.id!==tree?.mainSessionId)?.workItemId;
  const ownSession=session && session.taskId===taskId && !session.linkedAsHistory &&
    ((!rt && legacyItem===itemId) || (rt && rt.projectId===snapshot.project.id && rt.taskId===taskId && rt.workItemId===itemId && rt.purpose==='execution' &&
      (!active || !rt.collaboration || rt.collaboration.runId===active.id))) ? session : undefined;
  if(ownSession && (sessionView(ownSession)!=='running' || rt?.disconnected || rt?.stoppedConfirmed))return;
  if(!ownSession && !active && session)return;
  const attempt=!ownSession && !active && itemId && tree?.items[itemId] ? latestAttempt(tree,tree.items[itemId]) : undefined;
  return {key,session:ownSession,claimId:active?.id || ownSession?.runtime?.collaboration?.runId,
    attempt:attempt?.status==='running' && attempt.workItemId===itemId ? attempt : undefined};
}

// Some drivers acknowledge an input without a separate user-message event.
// Use the start of that delivery, so a fast reply received before the ack
// is included, and steps from the preceding answer are never replayed.
function turnStart(rt:Session['runtime']) {
  let start=rt?.progressTurnStartedAt ?? rt?.context?.capturedAt;
  if (rt?.relay && rt.publicReplyIds?.length) {
    for (const [key,receipt] of Object.entries(rt.controlDeliveries??{})) {
      if (receipt.status==='sent' && /^(?:item-)?input:/.test(key) &&
          (!start || Date.parse(receipt.at)>Date.parse(start))) start=receipt.at;
    }
  }
  return start;
}

/** A parallel member has its own scoped relay, not the parent task's claim.
 * Use the same sanitised, current-turn progress as the single-run timeline. */
export function currentSessionProgress(session:Session) {
  const rt=session.runtime;
  const start=turnStart(rt);
  const last=rt?.progressUpdates?.filter(event=>!start || Date.parse(event.at)>=Date.parse(start)).at(-1);
  const progress=sessionProgress(session);
  return {stage:taskProgressDetail(progress?.stage || last?.stage),amount:progress?.amount};
}

type Milestone={key:string;at:string;kind:'split'|'transfer'|'step'|'reply'|'merge';label:string;detail?:string};

/** Dates and return paths come only from bound sessions in the shared
 * projection. The graph already shows the latest step for each active lane. */
export function parallelMilestones(snapshot:Snapshot,view:NonNullable<ReturnType<typeof parallelView>>) {
  const {group,rows,merge}=view;
  const entries:Milestone[]=[];
  const nameOf=(id:string)=>snapshot.agents.find(a=>a.id===id)?.name||id;
  for(const [index,{session,member,round,name:agent}] of rows.entries()) {
    const name=rows.some((row,i)=>i!==index&&row.name===agent) ? agent+' · 分工 '+(index+1) : agent;
    const rt=session?.runtime;
    for(const step of member.takeovers??[]){
      const next=Object.values(snapshot.sessions).find(s=>s.runtime?.workItemId===step.itemId &&
        s.runtime.parallelGroupId===group.id && s.runtime.node?.memberId===member.id &&
        s.runtime.node.round===step.round+1 && s.agentId===group.coordinatorId && s.taskId===session?.taskId);
      if(next?.dispatchPhase!=='acknowledged' || !next.runtime?.acceptedAt)continue;
      const action=step.agentId===group.coordinatorId?' 已重新接手分工 '+(index+1):' 已接手 '+nameOf(step.agentId)+' 的分工';
      entries.push({key:step.itemId+'-takeover',kind:'transfer',at:next.runtime.acceptedAt,
        label:'主 Agent '+nameOf(group.coordinatorId)+action,detail:step.reason+' · 第 '+(step.round+1)+' 轮 · '+member.instruction});
    }
    if(!session || !rt || session.dispatchPhase!=='acknowledged')continue;
    if(member.revision?.source && (group.review || group.reviews) && rt.acceptedAt)entries.push({
      key:member.id+'-revision',kind:'step',at:rt.acceptedAt,label:name+' 已收到补做要求',detail:member.revision.instruction,
    });
    if(!member.takeovers?.length && member.initialAgentId && member.initialAgentId!==member.agentId && rt.acceptedAt && !member.revision?.source){
      entries.push({key:member.id+'-transfer',kind:'transfer',at:rt.acceptedAt,
        label:name+' 已接手 '+nameOf(member.initialAgentId)+' 的分工',detail:member.instruction});
    }
    const start=turnStart(rt) ?? rt.acceptedAt;
    const current=round ? '' : currentSessionProgress(session).stage;
    const seen=new Set([current,'']);
    for(const event of [...(rt.progressUpdates??[])].reverse()){
      if(start && !(Date.parse(event.at)>=Date.parse(start)))continue;
      const step=taskProgressDetail(event.stage);
      if(seen.has(step))continue;
      seen.add(step);
      entries.push({key:member.id+'-step-'+event.id,at:event.at,kind:'step',label:name,detail:step});
    }
    if(round)entries.push({key:member.id+'-reply',kind:'reply',at:round.at,label:name+' 已回复',detail:member.instruction});
  }
  for(const review of group.reviews??[])for(const assessment of review.assessments){
    entries.push({key:review.turn+assessment.source.memberId,kind:'step',at:review.receipt.finishedAt,
      label:nameOf(assessment.agentId)+' 第 '+assessment.round+' 轮 · '+verdictLabels[assessment.verdict],detail:assessment.reason});
  }
  if(group.merge && merge?.dispatchPhase==='acknowledged' && merge.runtime?.acceptedAt){
    entries.push({key:group.id+'-merge',kind:'merge',at:group.merge.at,
      label:nameOf(group.coordinatorId)+' 已收到汇总任务'});
  }
  if(entries.length)entries.push({key:group.id+'-split',kind:'split',at:group.createdAt,label:'已安排 '+rows.length+' 份分工'});
  return entries.filter(e=>Number.isFinite(Date.parse(e.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}

function streamProgress(source:ReturnType<typeof streamSource>) {
  const progress=source?.session ? sessionProgress(source.session)
    : source?.attempt ? executionProgress('running',source.attempt.step) : null;
  return progress && {...progress,stage:taskProgressDetail(progress.stage)};
}

/** Only display events that belong to this execution. Older turns stay in the task timeline. */
function streamEvents(snapshot:Snapshot, source:ReturnType<typeof streamSource>, replies:boolean) {
  if(!source)return [];
  const {session,attempt,claimId,key}=source;
  const events:TaskStreamEvent[]=[];
  const rt=session?.runtime;
  const began=turnStart(rt);
  const inTurn=(at:string)=>!began || !(Date.parse(at)<Date.parse(began));
  const updates=rt?.progressUpdates?.filter(update=>inTurn(update.at))??[];
  for(const update of updates) {
    const text=[taskProgressDetail(update.stage || update.label),update.amount].filter(Boolean).join(' · ');
    if(text)events.push({id:'progress:'+update.id,at:update.at,label:'执行阶段',text});
  }
  if(claimId)for(const point of snapshot.collaboration?.checkpoints??[]){
    if(point.runId!==claimId || point.key!==key || !inTurn(point.at))continue;
    const text=taskCheckpointDetails(point);
    if(text)events.push({id:'checkpoint:'+point.id,at:point.at,label:'进度回报',text});
  }
  if(replies)for(const round of session?.rounds ?? attempt?.rounds ?? []) {
    if(!rt?.publicReplyIds?.includes(round.id) && inTurn(round.at) && round.reply.trim() && !/<quandeck[-_]/i.test(round.reply))
      events.push({id:'reply:'+round.id,at:round.at,label:'公开回复',text:redactRuntimeText(round.reply)});
  }
  // Older snapshots may store the current step without an event timestamp.
  const current=streamProgress(source);
  if(!updates.length && current && (current.stage || current.amount))
    events.push({id:'current',at:'',label:'当前阶段',text:[current.stage,current.amount].filter(Boolean).join(' · ')});
  return events.sort((a,b)=>!a.at? 1 : !b.at? -1 : a.at.localeCompare(b.at)).slice(-12);
}

export function projectSpaceLiveEvents(snapshot:Snapshot, taskId:string, itemId?:string, fallback?:Session) {
  return streamEvents(snapshot,streamSource(snapshot,taskId,itemId,fallback),true).reverse();
}

function branchSource(branch:ProjectBranch) {
  if(branch.projectId!==branch.row.snapshot.project.id || branch.task.id!==branch.taskId)return;
  return streamSource(branch.row.snapshot,branch.taskId,branch.itemId,branch.row.session);
}

/** The modal renders replies separately. Its timeline follows reading order, oldest first. */
export function taskExecutionStream(branch:ProjectBranch) {
  const state=projectSpaceExecutionState(branch);
  const source=state.running ? branchSource(branch) : undefined;
  const steps=streamEvents(branch.row.snapshot,source,false)
    .filter((event,i,events)=>!i || event.text!==events[i-1].text)
    .map(({id,at,text})=>({id,at,label:text}));
  // Codex can finish a public update before calling another tool. Keep the latest
  // such update readable until a new message starts, even on reopening the panel.
  const session=source?.session, rt=session?.runtime;
  const start=turnStart(rt);
  const message=start && rt?.finalReplyId && !rt.publicReplyIds?.includes(rt.finalReplyId) ? session?.rounds.find(r=>r.id===rt.finalReplyId && Date.parse(r.at)>=Date.parse(start)) : undefined;
  const update=message && !/<quandeck[-_]/i.test(message.reply) ? redactRuntimeText(message.reply) : '';
  return {...state,runId:rt?.runId,agentId:session?.agentId,tool:rt?.connection?.tool,progress:streamProgress(source),steps,update};
}

/** A preview is transient public assistant text, never a receipt, activity log, or saved result. */
export function appendTaskReplyPreview(previous:TaskReplyPreview|undefined,event:TaskReplyDelta,branch:ProjectBranch):TaskReplyPreview|undefined {
  if(event.projectId!==branch.projectId || event.taskId!==branch.taskId || event.itemId!==branch.itemId ||
     !event.runId || !event.delta || !projectSpaceExecutionState(branch).running)return previous;
  const session=branchSource(branch)?.session;
  if(session?.runtime?.runId!==event.runId || session.rounds.some(round=>round.id===event.messageId))return previous;
  const current=previous?.runId===event.runId && previous.messageId===event.messageId ? previous : undefined;
  if(current?.hiddenTail)return current;
  const value=(current?.text??'')+event.delta;
  // The authoritative result renderer will consume card payloads once the message is complete.
  const marker=value.search(/<quandeck[-_]|(?:```|~~~)\s*quandeck[-_.]/i);
  // The stored preview already masks the first fragment of a bearer token. Mask later fragments too.
  const text=redactRuntimeText(marker<0 ? value : value.slice(0,marker).trimEnd())
    .replace(/(\bBearer\s+\[已隐藏\])[A-Za-z0-9._~+\/=-]+/gi,'$1');
  return {runId:event.runId,messageId:event.messageId,text,...(marker>=0 && {hiddenTail:true})};
}
