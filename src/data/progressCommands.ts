import { readProjectById } from './projectUpdates';
import {scheduleEntries} from './agendaSchedule';
import {readKnowledge,addNoteTodoProgress} from './knowledgeStore';
import type {KnowledgeNote} from './knowledgeNotes';
import type {WorkdeckDataSource} from './repository';
import {sameProgress,type ProgressMove,type ProgressWrite} from './scheduleProgress';
import type {Snapshot,TaskProgressOrigin} from './types';
import {occurrenceResolver,sameSlot,type ProgressSlot} from './projections/progressTargets';
import {isBusinessTask} from './projectWorkflow';
import {isDiscarded} from './taskClosure';

type Source=Pick<WorkdeckDataSource,'listProjects'|'addTaskInput'|'addPlanProgress'>;
export type ProgressCommand={
  id:string;text:string;origin:TaskProgressOrigin;nextStep?:string;version?:number;move?:ProgressMove;withdraw?:boolean;
} & ({slot:ProgressSlot;requireOpen?:boolean}|{projectId:string;taskId:string});

/** Re-resolve the actual owner and clock before a note revision is committed
 * and again before delivery. Never fall through to a parent or a namesake. */
export function checkOccurrence(projects:Snapshot[],notes:KnowledgeNote[],slot:ProgressSlot,command:ProgressCommand){
  const rows=scheduleEntries(notes.filter(n=>!n.archivedAt),projects).filter(e=>e.key===slot.key);
  const entry=rows[0];
  if(rows.length!==1||!entry||entry.cancelled||entry.unavailable)throw Error('这次日程已取消、移除或关联不可用，请重新选择。');
  const current=occurrenceResolver(projects)(entry);
  const prior=entry.progress?.find(p=>!p.source&&p.id===command.id);
  if(!prior&&'slot' in command&&command.requireOpen&&(entry.done||entry.splitStatus))
    throw Error('这条日程的状态已变化，请重新选择。');
  if(prior&&!command.move?.fromSaved&&!sameProgress(prior,command.text,{progressOrigin:command.origin,nextStep:command.nextStep}))
    throw Error('该日程已有其他内容，请重新核对。');
  if(!sameSlot(slot,current.slot)&&(!prior||command.withdraw||command.move))throw Error('日程时间、名称或归属已变化，请重新选择。');
  return {current,prior};
}

export async function recordProgress(api:Source,command:ProgressCommand){
  const {id,text,origin,nextStep,version,move,withdraw}=command;
  if(!text.trim() || text.trim().length>2000)throw Error('请填写 1 到 2000 字的进展。');
  if(!('slot' in command)){
    const {projectId,taskId}=command;
    const snapshot=await readProjectById(api, projectId);
    if(!snapshot?.tasks[taskId]||snapshot.deletedTasks?.[taskId]||!isBusinessTask(snapshot,taskId)||isDiscarded(snapshot.tasks[taskId].manualClosure))
      throw Error('任务已移动或归档，请重新选择。');
    const result=await api.addTaskInput(projectId,taskId,text,id,[],{personal:true,progressOrigin:origin,nextStep,
      expectedTaskVersion:version,withdrawNoteProgress:withdraw});
    if(!result.ok)throw Error(result.message||'任务进展暂未保存。');
    return;
  }
  const {slot}=command;
  const [projects,library]=await Promise.all([api.listProjects(),readKnowledge()]);
  const {current,prior}=checkOccurrence(projects,library.notes,slot,command);
  if(prior&&!move&&!withdraw)return;
  const write:ProgressWrite={progressOrigin:origin,nextStep,expectedAt:slot.at,expectedTask:slot.taskId??null,withdraw,
    ...(command.requireOpen&&{expectedOpenTitle:slot.title})};
  if(slot.planId&&slot.projectId)await api.addPlanProgress(slot.planId,id,text,slot.projectId,move,write);
  else if(slot.noteId&&slot.todoId)await addNoteTodoProgress(slot.noteId,slot.todoId,id,text,move,
    {...write,expectedAssociation:current.entry.association??null});
  else throw Error('请重新选择具体日程。');
}
