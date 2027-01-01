import {visibleWork} from './visibleWork';
import {overviewTaskLabel,projectTaskStatuses} from './taskStatus';
import {plainDeliveryIssue} from '../publicResearch';
import { overviewNodeKey, overviewProject, type OverviewNode } from '../overviewTree';
import { selectProductAttention, type ProductAttention } from '../productAttention';
import { receiptRepairReader, type ReceiptRepair } from '../automaticReceiptRepair';
import { noteWorkGuard } from '../noteWorkSharing';
import type { Snapshot } from '../types';

export interface ProjectRegisterNode extends OverviewNode {
  workBucket: OverviewNode['bucket'];
  taskStatus?:string;
  waitingForPeer?: boolean;
  receiptRepair?: ReceiptRepair;
  attention?: ProductAttention;
  children: ProjectRegisterNode[];
}

/** The badge and action on a row refer to the same task or subtask. Parent rows only summarize child attention. */
export function projectRegister(snapshot: Snapshot, now = Date.now(), statuses=projectTaskStatuses(visibleWork(snapshot))): ProjectRegisterNode {
  snapshot = visibleWork(snapshot);
  const repairs = receiptRepairReader(snapshot);
  const byKey = new Map<string, ProductAttention>();
  for (const item of selectProductAttention([snapshot], now)) {
    if (!item.taskId) continue;
    // Parallel members have a runtime work item but share one task drawer.
    // Route only a live member's request to that drawer, keeping its source entry.
    const team = snapshot.tasks[item.taskId]?.parallel;
    const member = team && !team.merge && item.itemId && (item.kind==='permission'||item.kind==='question') &&
      team.members.find(row=>(row.revision?.itemId??row.id)===item.itemId && row.sessionId===item.entry?.sessionId);
    const name = member && (snapshot.agents.find(a=>a.id===member.agentId)?.name||member.agentId);
    const request = name ? {...item,itemId:undefined,
      detail:item.kind==='permission'?name+' 需要你的授权。':name+' · '+item.detail} : item;
    const key = overviewNodeKey(snapshot.project.id, item.taskId, request.itemId);
    if (!byKey.has(key)) byKey.set(key, request);
  }
  function projectNode(source: OverviewNode): ProjectRegisterNode {
    let node: OverviewNode & {waitingForPeer?:boolean;taskStatus?:string} = source;
    const task = !source.itemId && source.taskId ? snapshot.tasks[source.taskId] : undefined;
    if (source.taskId) node={...node,taskStatus:overviewTaskLabel(snapshot,source,statuses)};
    if (task?.noteWork) {
      const executor = snapshot.agents.find(agent=>agent.id===task.noteWork!.agentId)?.name || task.noteWork.agentId;
      // A requested assignee is known even before the external agent acknowledges the job.
      if (!source.agentId) node = {...node,owner:executor};
      if (!source.automaticReview && source.bucket==='pending' && noteWorkGuard(snapshot,task.id)) node={...node,waitingForPeer:true,state:task.noteWork.units.length?'等待分工':'由原任务承接'};
    }
    const children = node.children.map(projectNode);
    if (node.taskId && snapshot.tasks[node.taskId]?.manualClosure && !node.itemId) {
      return {...node, workBucket:'done',bucket:'done',awaitingReview:false,children};
    }
    const attention = byKey.get(node.key);
    if (attention) return { ...node, workBucket:source.bucket, bucket:'attention', state:attention.label, attention, children };
    const repair = node.taskId && repairs.current(node.taskId, node.itemId);
    if (repair && repair.state !== 'needs_help' && !children.some(child => child.bucket === 'attention')) {
      const bucket = source.bucket === 'running' ? 'running' : 'pending';
      return {...node, receiptRepair:repair, detail:plainDeliveryIssue(repair.reason), state: repair.state === 'pending' ? '待补齐' : '补齐中', workBucket:bucket, bucket, awaitingReview:false, children};
    }
    if (children.some(child => child.bucket === 'attention') && node.bucket !== 'attention') {
      return { ...node, workBucket:source.bucket, bucket:'attention', state:node.kind === 'project' ? '待处理' : '子任务待处理', children };
    }
    return { ...node, workBucket:source.bucket, children };
  }
  return projectNode(overviewProject(snapshot));
}
