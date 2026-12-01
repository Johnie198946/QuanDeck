import { deliveryPresentation } from '../../src/data/deliveryPresentation';
import { taskCloseouts } from '../../src/data/taskCloseout';
import { taskKey } from '../../src/data/collaboration';
import type { Snapshot } from '../../src/data/types';
import type { ProjectTreeRow } from '../../src/components/projects/ProjectGantt';

export interface ProjectStandard {key:string;title:string;context:string;passed:boolean;active?:string;taskKey:string}

export function projectDeliveryStandards(snapshot:Snapshot,rows:ProjectTreeRow[]): ProjectStandard[] {
  const ledger=snapshot.collaboration;
  if(!ledger)return [];
  const reviews=new Map(ledger.reviews.map(r=>[r.submissionId,r]));
  const output: ProjectStandard[]=[];
  const slots=deliveryPresentation(snapshot).slots;
  const coveredTasks=new Set<string>();
  for(const slot of slots){
    coveredTasks.add(slot.taskKey);
    const active=slot.state==='running'?'正在完成':slot.state==='candidate'?'等待验收':undefined;
    const review=slot.submissionId && reviews.get(slot.submissionId);
    const checks=review && review.deliveryChecks?.find(r=>r.slotId===slot.id && r.contractRevision===slot.contract?.revision);
    if(!slot.contract?.criteria.length){
      output.push({key:slot.planId+'/'+slot.id,title:slot.title,context:'项目交付',active,passed:slot.state==='accepted',taskKey:slot.taskKey});
      continue;
    }
    slot.contract.criteria.forEach((text,i)=>{
      output.push({key:slot.planId+'/'+slot.id+'/'+i,title:text,context:slot.title,active,taskKey:slot.taskKey,
        passed:slot.state==='accepted'&&!!checks&&checks.criteria[i]?.text===text&&checks.criteria[i]?.passed===true});
    });
  }
  const closed=taskCloseouts(snapshot);
  for(const {node} of rows){
    if(!node.taskId)continue;
    const key=taskKey(node.taskId,node.itemId);
    const task=ledger.tasks[key], entry=closed.get(node.taskId);
    if(!task||task.archived||task.status==='cancelled'||coveredTasks.has(key)||!entry)continue;
    const active=task.status==='running'?'正在完成':task.status==='in_review'?'等待验收':undefined;
    const scope=node.itemId ? entry.children.find(row=>row.key===key) : entry.root;
    const review=task.latestSubmissionId && reviews.get(task.latestSubmissionId);
    scope?.criteria.forEach((text,i)=>{
      output.push({key:key+'/'+task.specRevision+'/'+i,title:text,context:node.title,active,taskKey:key,
        passed:scope.accepted&&!!review&&review.criteria[i]?.text===text&&review.criteria[i]?.passed===true});
    });
  }
  return output;
}
