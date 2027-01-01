import {independentPersonalWork} from './personalActivity';
import {overviewTaskLabel,projectTaskStatuses,taskStages} from './taskStatus';
import {parallelView} from '../parallelTask';
import {taskDisplayTitle} from '../taskDisplayTitle';
import { rejectedAdmissionStopped } from '../dispatchRecovery';
import { currentRelayReply } from '../relayReply';
import { closureLabel } from '../taskClosure';
import {plainDeliveryIssue} from '../publicResearch';
import { inboxRows, inboxRowStatus, type InboxRow } from './agentInboxData';
import {pendingReviewSubmission} from '../deliveryReview';
import { taskKey } from '../collaboration';
import { latestAttempt } from '../orchestration';
import { overviewProject, type OverviewNode } from '../overviewTree';
import { createResultReader } from '../resultPresentation';
import { sessionProgress } from '../executionProgress';
import type { Snapshot, Task, WorkItem } from '../types';
import { scopedAnalysisRow } from './analysisTaskEvidence';
import type { AnalysisTaskRun } from './analysisTaskExecution';

export type BranchTone='neutral'|'done'|'warning'|'interrupted';
export interface ProjectBranch {
  key:string;projectId:string;taskId:string;itemId?:string;parentKey?:string;title:string;parentTitle?:string;
  task:Task;item?:WorkItem;row:InboxRow;node:OverviewNode;status:string;taskStatus:string;tone:BranchTone;percent?:number;detail?:string;started:boolean;
}
type BaseBranch=Omit<ProjectBranch,'status'|'tone'|'percent'|'started'|'detail'>;
const snapshots=new WeakMap<Snapshot,BaseBranch[]>();

function branchesForSnapshot(snapshot:Snapshot):BaseBranch[] {
  const stored=snapshots.get(snapshot);
  if(stored)return stored;
  const result:BaseBranch[]=[];
  if(!snapshot.project.id || snapshot.project.deletedAt)return result;
  const statuses=projectTaskStatuses(snapshot);
  const reader=createResultReader(snapshot);
  const rows=new Map(inboxRows([snapshot]).map(row=>[row.task.id,row]));
  function collect(node:OverviewNode,parent?:BaseBranch) {
    const task=node.taskId && snapshot.tasks[node.taskId];
    if(!task || node.projectId!==snapshot.project.id || snapshot.collaboration?.tasks[taskKey(task.id,node.itemId)]?.archived)return;
    const item=node.itemId?snapshot.orchestrations?.[task.id]?.items[node.itemId]:undefined;
    if(node.itemId && (!item || item.rootTaskId!==task.id))return;
    const fallback:InboxRow={key:node.key,snapshot,task,at:task.createdAt,agent:node.owner||'',status:node.state,
      group:node.bucket==='attention'?'attention':node.bucket==='running'?'running':'all',results:[],canDispatch:false};
    let row:InboxRow;
    if(item) {
      const tree=snapshot.orchestrations![task.id],attempt=latestAttempt(tree,item);
      const session=reader.sessions(task.id).filter(s=>{
        if(s.taskId!==task.id || s.linkedAsHistory)return false;
        const rt=s.runtime;
        return rt?rt.projectId===snapshot.project.id && rt.taskId===task.id && rt.purpose==='execution' && rt.workItemId===item.id:
          !!attempt && s.id===attempt.sessionId && s.origin==='dispatch';
      }).sort((a,b)=>b.lastActivity.localeCompare(a.lastActivity))[0];
      const results=reader.entries(task.id,item.id).filter(r=>{
        if(r.record.itemId!==item.id)return false;
        const sid=r.sessionId||r.record.sessionId,source=sid && snapshot.sessions[sid];
        if(!source)return true;
        if(source.taskId!==task.id || source.linkedAsHistory)return false;
        const rt=source.runtime;
        return rt?rt.projectId===snapshot.project.id && rt.taskId===task.id && rt.purpose==='execution' &&
          (rt.workItemId===item.id || !rt.workItemId && !!(r.artifactId || r.record.outputId)):item.attemptIds.some(a=>tree.attempts[a]?.sessionId===sid);
      });
      row={...fallback,item,session,results,problem:item.waiting?.question||item.statusReason,at:session?.lastActivity||item.completedAt||attempt?.startedAt||task.createdAt};
    }else row=scopedAnalysisRow(rows.get(task.id)||fallback,reader.entries(task.id,null));
    // Keep the execution fact for commands, independently of the visible task badge.
    const taskStatus=overviewTaskLabel(snapshot,node,statuses);
    const base={taskStatus,key:node.key,projectId:snapshot.project.id,taskId:task.id,itemId:item?.id,parentKey:parent?.key,parentTitle:parent?.title,title:item?node.title:taskDisplayTitle(task,row.results.map(result=>result.record.title)),task,item,row,node};
    result.push(base);
    node.children.forEach(child=>collect(child,base));
  }
  overviewProject(snapshot).children.forEach(node=>collect(node));
  snapshots.set(snapshot,result);
  return result;
}

export function buildProjectBranches(snapshot:Snapshot,runs:Readonly<Record<string,AnalysisTaskRun>>={}):ProjectBranch[] {
  return branchesForSnapshot(snapshot).map(base=>{
    const {node,task,item,row}=base;
    const run=!item?runs[task.id]:undefined;
    const ledger=snapshot.collaboration?.tasks[taskKey(task.id,item?.id)],state=ledger?.status;
    const session=row.session,phase=session?.status;
    const source=session && sessionProgress(session);
    if(!item&&task.manualClosure)return {...base,status:closureLabel(task.manualClosure),tone:'done',started:true};
    const master=task.routing?.master;
    if(!item && master && !master.delivered && !task.completion && state!=='done' && state!=='cancelled'){
      if(master.issue)return {...base,status:master.stopped?'已停止':'主会话待核对',tone:'interrupted',started:true,detail:master.issue};
      if(master.phase==='planning' && !session?.runtime?.request && session?.dispatchPhase==='acknowledged' &&
        !session.failure && !session.runtime?.disconnected)
        return {...base,status:'理解任务与拆分',tone:'neutral',started:true};
    }
    if (!item && task.parallel && !task.parallel.merge && !task.completion && state!=='done' && state!=='cancelled') {
      const view=parallelView(snapshot,task);
      if (view) return {...base,status:view.label,started:true,
        tone:view.label==='并行执行中'||view.label==='正在整理结果'?'neutral':'interrupted',
        detail:'已回复 '+view.sources.length+' / '+view.rows.length};
    }
    if (session?.runtime?.relay) {
      const finished = !!task.manualClosure || !!task.completion || state === 'done' || item?.status === 'done';
      const cancelled = state === 'cancelled' || phase === 'cancelled' || item?.status === 'cancelled';
      const failed = phase === 'failed' || session.dispatchPhase === 'rejected' || !!session.runtime.disconnected;
      const request = Object.values(session.runtime.requests ?? {}).find(entry => entry.kind === 'permission') ?? session.runtime.request ?? Object.values(session.runtime.requests ?? {}).at(-1);
      const submitted = pendingReviewSubmission(snapshot,taskKey(task.id,item?.id));
      const reply = currentRelayReply(snapshot,task.id,item?.id);
      if (task.parallel && reply && !finished) return {...base,status:reply.confirmed?'已确认回复':'结果已生成',tone:'neutral',started:true};
      if (node.query) return {...base,status:node.query.label,tone:node.query.confirmed ? 'done' : 'warning',started:true};
      const status = finished ? (task.manualClosure ? closureLabel(task.manualClosure) : '已完成') : cancelled ? '已取消' :
        rejectedAdmissionStopped(session) ? '未发送' : failed ? '执行中断' : request ? (request.kind === 'permission' ? '待授权' : '待回复') : submitted ? '待验收' :
        reply ? (reply.confirmed ? '已确认回复' : '回复待确认') : inboxRowStatus(row);
      const tone:BranchTone = finished ? 'done' : failed ? 'interrupted' :
        request || submitted || (reply && !reply.confirmed) || (!reply && phase === 'paused') ? 'warning' : 'neutral';
      return {...base,tone,status,detail:session.failure || session.waitingReason || source?.stage,started:true};
    }
    const native=source || node.execution;
    const latest=item && latestAttempt(snapshot.orchestrations![task.id],item);
    const done=(item?item.status==='done':!!task.completion) || state==='done' || row.results.some(r=>r.status==='已确认') || (!session && run?.phase==='completed');
    const failed=state==='failed' || state==='cancelled' || item?.status==='failed' || item?.status==='cancelled' ||
      latest?.status==='interrupted' || phase==='failed' || phase==='cancelled' || session?.dispatchPhase==='rejected' || (!session && run?.phase==='blocked' && !run.awaitingReceipt);
    const stopped=state==='paused' || item?.status==='paused' || phase==='paused';
    const waiting=state==='blocked' || state==='in_review' || node.awaitingReview || node.bucket==='attention' ||
      !!item?.waiting || !!run?.awaitingReceipt || (!item && !!task.due?.date && task.due.date<snapshot.date);
    const submitted = (!session || ['paused','done','completed','failed','cancelled'].includes(session.status)) && pendingReviewSubmission(snapshot,taskKey(task.id,item?.id));
    const tone:BranchTone=done?'done':submitted?'warning':failed?'interrupted':stopped||waiting?'warning':'neutral';
    let status=row.session || row.results.length ? inboxRowStatus(row) : node.state;
    const manual=!item&&!run&&!session&&!row.results.length&&independentPersonalWork(snapshot,task.id);
    if(done)status='已完成';
    else if(submitted)status='待验收';
    else if(!session && run)status=run.awaitingReceipt?'回执待核对':({starting:'准备执行',running:'执行中',completed:'已完成',blocked:'执行遇阻'} as const)[run.phase];
    else if(!session && !row.results.length) {
      if(state==='blocked')status='待处理';
      else if(state==='failed')status='执行失败';
      else if(state==='paused')status='已暂停';
      else if(state==='cancelled')status='已取消';
      else if(state==='in_review')status='待验收';
      else if(state==='running')status=manual?'进行中':'执行中';
      else if(!item && node.bucket==='pending' && !node.automaticReview)status='未开始';
    }
    const percent=done?100:native?.value!==undefined && native.total?Math.round(native.value/native.total*100):
      !session && typeof run?.percent==='number' && Number.isFinite(run.percent)?run.percent:undefined;
    const detail=(submitted && (submitted.unresolved.length ? '本版未完成：'+submitted.unresolved.map(plainDeliveryIssue).join(' ') : '成果已交付，等你验收。')) || ledger?.blockReason || row.problem || native?.stage || run?.error || run?.activity || node.detail || item?.expected;
    const taskStatus=!session && run ? done?taskStages.done:run.awaitingReceipt?taskStages.review:
      run.phase==='blocked'?taskStages.blocked:taskStages.running : base.taskStatus;
    return {...base,taskStatus,tone,status,percent,detail,started:!!run||!!session||done||!!latest||(!manual&&['running','in_review','failed','paused'].includes(state||''))||!!row.results.length};
  });
}
