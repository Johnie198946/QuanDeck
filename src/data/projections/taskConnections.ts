import {taskDependencyReady,taskKey} from '../collaboration';
import {planningParents} from '../planningImpact';
import type {Snapshot} from '../types';
import {taskSourceTitle} from './taskReplyHistory';
import {deletedKey} from './visibleWork';

export type TaskLinkTarget={taskId:string;itemId?:string;resultId?:string;replyId?:string;replyHash?:string};
export type TaskConnection={
  key:string; target:TaskLinkTarget; title:string; kind:'前置任务'|'后续任务';
  reason:string; excerpt?:string;
};

// A source citation, a scheduling constraint and an execution gate are
// different relationships. Display them together without changing any of them.
export function taskConnections(s:Snapshot, taskId:string, itemId?:string) {
  const rows:TaskConnection[]=[];
  const key=taskKey(taskId,itemId);
  const task=s.tasks[taskId];
  if (!task || s.project.deletedAt || deletedKey(s,key)) return rows;
  const ledger=s.collaboration?.tasks;
  const scope=ledger?.[key];
  const source=!itemId ? task.followUp : undefined;
  const parentKeys=new Set(scope ? planningParents(s,scope) : []);
  const linked=source && source.projectId===s.project.id ? taskKey(source.taskId,source.itemId) : undefined;
  if (linked) parentKeys.add(linked);
  for(const parentKey of parentKeys) {
    if (parentKey===key || deletedKey(s,parentKey)) continue;
    const ref=linked===parentKey ? source : undefined;
    const parent=ledger?.[parentKey];
    const id=parent?.taskId ?? ref?.taskId;
    const item=parent?.workItemId ?? ref?.itemId;
    const title=id && taskSourceTitle(s,id,item);
    if (!id || !title || parent?.archived) continue;
    const quote=ref?.reply && task.brief?.preparation?.excerpts.find(q=>q.key===ref.reply!.hash);
    // Link a declared prerequisite to its actual accepted version, never
    // to a newer submission. An explicit quotation always takes precedence.
    const accepted=!ref && parent?.acceptedArtifactId && s.collaboration?.artifacts.find(a=>
      a.key===parentKey && a.id===parent.acceptedArtifactId);
    const result=accepted && s.collaboration?.submissions.some(sub=>sub.key===parentKey && sub.artifactId===accepted.id) ? accepted : undefined;
    const reason=scope?.dependencies.includes(parentKey) ?
      (taskDependencyReady(s,key,parentKey)?'已满足依赖':'等待验收') :
      s.projectPlanning?.scheduleAfter?.[key]===parentKey?'排期前置':quote?'引用回复':'关联任务';
    rows.push({key:parentKey,target:{taskId:id,itemId:item,replyId:ref?.reply?.id,replyHash:ref?.reply?.hash,resultId:result?.id},
      title,kind:'前置任务',reason,excerpt:quote?.text || result?.title});
  }
  for (const next of Object.values(s.tasks)) {
    const ref=next.followUp;
    if (!ref || ref.projectId!==s.project.id || ref.taskId!==taskId || ref.itemId!==itemId || next.id===taskId) continue;
    const title=taskSourceTitle(s,next.id);
    if (!title) continue;
    const quote=ref.reply && next.brief?.preparation?.excerpts.some(q=>q.key===ref.reply!.hash);
    rows.push({key:next.id,target:{taskId:next.id},title,kind:'后续任务',reason:quote?'引用回复':'关联任务'});
  }
  const linkedKeys=new Set(rows.map(row=>row.key));
  for(const child of Object.values(ledger??{})) {
    if(child.archived || child.key===key || linkedKeys.has(child.key) || !planningParents(s,child).includes(key))continue;
    const title=taskSourceTitle(s,child.taskId,child.workItemId);
    if(!title)continue;
    rows.push({key:child.key,target:{taskId:child.taskId,itemId:child.workItemId},title,kind:'后续任务',
      reason:child.dependencies.includes(key)?'依赖本任务':'排在本任务后'});
  }
  return rows;
}
