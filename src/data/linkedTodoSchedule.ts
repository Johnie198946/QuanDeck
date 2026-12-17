import {dateInZone,instant,timeInZone} from './timeline';
import type {PlanItem,Snapshot,Task} from './types';

/** Only a task's own zero-duration reminder can represent its source checkbox.
 * A meeting, a scheduled execution and a follow-up each have their own clock. */
export function todoReminder(task:Task,plan:PlanItem|undefined){
  if(!plan||task.schedulePlanId!==plan.id||plan.taskId!==task.id||plan.timing!=='immediate'||plan.follows||
     plan.workItemId||plan.minutes||plan.calendarEvent||plan.cancelled||plan.completedAt||plan.outcomeText||
     !plan.reminder||!['note','manual'].includes(plan.reminder.source)||!Number.isFinite(Date.parse(plan.reminder.at)))return;
  const refs=new Set<string>();
  for(const input of task.inputs??[]){
    const link=input.noteSource;
    if(link?.todoId)refs.add('note:'+link.noteId+':'+link.todoId);
  }
  if(refs.size!==1||plan.reminder.sourceKey&&!refs.has(plan.reminder.sourceKey))return;
  return plan;
}

export function todoDeadline(snapshot:Snapshot,task:Task,plan:PlanItem){
  const entry=todoReminder(task,plan);
  if(!entry)return;
  const zone=snapshot.project.timeZone??'Asia/Shanghai',at=Date.parse(entry.reminder!.at);
  const dayEnd=Date.parse(entry.scheduleDayEndAt??'')===at;
  const date=dateInZone(at-(dayEnd?1:0),zone);
  const time=timeInZone(at,zone);
  return dayEnd?{date,precision:'date' as const,rawText:date}
    :{date,precision:'time' as const,time,rawText:date+' '+time};
}

/** Apply calendar changes in the same project transaction as the reminder.
 * Revision checks then also protect an already-open project planning form. */
export function planningFromTodo(snapshot:Snapshot,plan:PlanItem,initial=false){
  const task=plan.taskId?snapshot.tasks[plan.taskId]:undefined;
  if(!task)return;
  const due=todoDeadline(snapshot,task,plan);
  if(!due)return;
  const planning=snapshot.projectPlanning??={revision:0,tasks:{}};
  const fields=planning.tasks[task.id]??{};
  if(fields.start&&fields.start>due.date)throw Error('截止日期早于项目中的任务开始日期，请先调整排期。');
  task.due=due;
  planning.tasks[task.id]={...fields,end:due.date};
  if(!initial)planning.revision++;
}

/** Date-only changes keep the previous time. Explicitly clearing the time
 * means the end of that day, distinct from 00:00 at the start of the day. */
export function todoFromPlanning(snapshot:Snapshot,taskId:string,end:string,time?:string){
  const task=snapshot.tasks[taskId];
  const plan=task&&todoReminder(task,snapshot.plans.find(row=>row.id===task.schedulePlanId));
  if(!plan)return;
  const zone=snapshot.project.timeZone??'Asia/Shanghai';
  const prev=todoDeadline(snapshot,task,plan);
  const clock=time??prev?.time??'';
  const at=instant(clock||'24:00',end,zone);
  plan.reminder={source:'manual',at};
  if(clock)delete plan.scheduleDayEndAt;
  else plan.scheduleDayEndAt=at;
  task.due=todoDeadline(snapshot,task,plan);
}
