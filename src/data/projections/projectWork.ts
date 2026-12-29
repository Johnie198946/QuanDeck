import type {Snapshot} from '../types';
import {dateDay,dayText,planningTask,type PlannedTask} from '../projectPlanning';
import {planningParents} from '../planningImpact';
import {taskDependencyReady} from '../collaboration';
import {dateInZone} from '../timeline';
import {canSettleTask} from '../taskDisposition';
import {boardCardStatus,boardSearchIndex,type BoardCard} from './homeBoardData';
import {briefHandoff} from './projectBriefs';
import {independentPersonalWork} from './personalActivity';
import {projectDay} from './projectManagement';
import type {ProjectDesk,ProjectStep} from './projectDesk';

export type WorkScope={desk:ProjectDesk;snapshot:Snapshot};
export type Lane=BoardCard['state'];
export type WorkItem=ReturnType<typeof workItem>;
export type ViewMode='board'|'today'|'tasks'|'timeline';

export function workItem({snapshot,desk}:WorkScope,step:ProjectStep,completed?:Map<string,string>){
  const {project,today}=desk;
  const {card}=step;
  const id=card.taskId;
  const task=id?snapshot.tasks[id]:undefined;
  const state=id?snapshot.collaboration?.tasks[id]:undefined;
  const plan:PlannedTask=id?planningTask(snapshot,id):{};
  const due=step.due??projectDay(card.due,project.timeZone||'Asia/Shanghai');
  const end=plan.end??due;
  const start=plan.start;
  const parents=(state?planningParents(snapshot,state):[]).map(key=>{
    const previous=snapshot.collaboration?.tasks[key];
    const predecessor=previous&&planningTask(snapshot,previous.taskId,previous.workItemId);
    const blocking=!!state?.dependencies.includes(key);
    const conflict=!!predecessor?.end&&!!(start||end)&&predecessor.end>=(start||end)!;
    return {key,title:previous?.title||'原任务不可用',blocking,conflict,
      waiting:blocking&&!!state&&!taskDependencyReady(snapshot,state.key,key)};
  });
  const handoff=briefHandoff(card);
  const mine=card.owners.includes('me');
  const active=card.state!=='done';
  const owner=card.ownerName||'待分派';
  const personal=!!task&&independentPersonalWork(snapshot,task.id)&&!card.steps.length;
  const manualBlock=personal&&state?.status==='blocked'&&!step.reminder&&(!card.attention||card.attention.kind==='blocked');
  const needsMe=active&&!manualBlock&&(!!step.reminder||handoff.needsMe||card.state==='review');
  const key=JSON.stringify([project.id,card.key]);
  const appointments=card.schedule?.filter(entry=>!entry.done&&(entry.timing!=='immediate'||entry.timeSource==='manual'||entry.remindAt!==undefined)&&dateInZone(entry.at,project.timeZone||'Asia/Shanghai')===today);
  const completeAt=task?.manualClosure?.at??task?.completion?.at??(id?completed?.get(id):undefined)??
    (card.planId?snapshot.plans.find(p=>p.id===card.planId)?.completedAt:undefined);
  const finishedToday=!active&&projectDay(completeAt,project.timeZone||'Asia/Shanghai')===today;
  return {key,step,card,project,snapshot,task,state,plan,parents,mine,owner,needsMe,handoff,personal,today,
    due,end,start,active,appointments,finishedToday,phase:task?.subprojectId};
}

/** Use the very same deduplication and dispositions as the portfolio. Work
 * from notes and calendar rows keep their own target for opening/editing. */
export function projectWork(scopes:readonly WorkScope[]){
  return scopes.flatMap(scope=>{
    const open=scope.desk.steps.map(step=>workItem(scope,step));
    const completed=completedTaskTimes(scope.snapshot);
    const closed=scope.desk.closed.map(card=>workItem(scope,{card,status:boardCardStatus(card),late:false},completed));
    return open.concat(closed);
  });
}

export function completedTaskTimes(snapshot:Snapshot){
  const completed=new Map<string,string>();
  for(const event of snapshot.collaboration?.events??[]){
    if(event.taskKey&&event.type==='human_task_state'&&event.detail==='done')completed.set(event.taskKey,event.at);
    if(event.taskKey&&event.type==='task_reopened')completed.delete(event.taskKey);
  }
  return completed;
}

export function discardedWork(scope:WorkScope,cards:BoardCard[]){
  return cards.filter(card=>card.projectId===scope.snapshot.project.id&&boardCardStatus(card)==='已废止')
    .map(card=>workItem(scope,{card,status:'已废止',late:false}));
}

export type WorkFilter={project?:string;owner?:string;term?:string;state?:string};
export function matchesWork(item:WorkItem,filter:WorkFilter){
  if(filter.project&&item.project.id!==filter.project)return false;
  if(filter.owner==='me'&&!item.mine||filter.owner==='agent'&&!item.card.owners.includes('agent')||
    filter.owner==='unassigned'&&!item.card.owners.includes('unassigned')||
    filter.owner?.startsWith('agent:')&&!item.card.agentIds?.includes(filter.owner.slice(6)))return false;
  if(filter.state){
    if(filter.state==='open'?!item.active:filter.state==='mine'?!item.needsMe:
      filter.state==='late'?!item.step.late:filter.state!==item.card.state)return false;
  }
  const query=filter.term?.trim().toLocaleLowerCase();
  return !query||boardSearchIndex(item.card).includes(query);
}

export function bySchedule(a:WorkItem,b:WorkItem){
  return (a.start??a.end??'9999').localeCompare(b.start??b.end??'9999')||
    (a.end??'9999').localeCompare(b.end??'9999')||a.card.at.localeCompare(b.card.at)||a.key.localeCompare(b.key);
}

export function planGroups(snapshot:Snapshot,items:WorkItem[]){
  const groups=snapshot.projectPlanning?.subprojects??[];
  const byId=new Map(groups.map(g=>[g.id,[] as WorkItem[]]));
  const root:WorkItem[]=[];
  for(const item of items)((item.phase&&byId.get(item.phase))||root).push(item);
  const visible=groups.map(g=>({id:g.id,name:g.name,items:byId.get(g.id)!.sort(bySchedule)})).filter(g=>g.items.length);
  if(root.length)visible.push({id:'',name:groups.length?'项目直属任务':'全部任务',items:root.sort(bySchedule)});
  return visible;
}

export const todaySections={respond:'等我处理',late:'已经逾期',now:'今天要做',working:'继续推进',next:'接下来',later:'尚未排期',done:'今天完成'};
export type TodaySection=keyof typeof todaySections;
export type DailyChoices=Readonly<Record<string,string>>;

export function todayBucket(item:WorkItem,choices:DailyChoices):TodaySection|undefined{
  if(item.needsMe)return 'respond';
  if(!item.mine)return;
  if(!item.active)return item.finishedToday?'done':undefined;
  if(item.step.late)return 'late';
  if(choices[item.key]===item.today||item.due===item.today||item.appointments?.length||item.start===item.today)return 'now';
  if(item.card.state==='running'||item.card.state==='blocked'||item.start&&item.start<item.today)return 'working';
  return item.due||item.start?'next':'later';
}

export function myDay(items:readonly WorkItem[],choices:DailyChoices){
  const sections=(Object.keys(todaySections) as TodaySection[]).map(id=>({id,label:todaySections[id],items:[] as WorkItem[]}));
  for(const item of items){
    const id=todayBucket(item,choices);
    if(id)sections.find(s=>s.id===id)!.items.push(item);
  }
  for(const section of sections)section.items.sort((a,b)=>
    (a.due??a.start??'9999').localeCompare(b.due??b.start??'9999')||
    (a.card.priority??'P3').localeCompare(b.card.priority??'P3')||b.card.at.localeCompare(a.card.at));
  return sections.filter(s=>s.items.length);
}

export function shiftedPlan(item:Pick<PlannedTask,'start'|'end'>,days:number){
  const start=dateDay(item.start),end=dateDay(item.end);
  if(!Number.isInteger(days)||!days||start==null&&end==null)return;
  const shift=(date:number)=>dayText(date+days);
  return {start:start==null?undefined:shift(start),end:end==null?undefined:shift(end)};
}

type Move={type:'unchanged'|'complete'|'reopen'|'block'}|{type:'set';status:'running'|'ready'}|{type:'details';reason:string};
const detail=(reason:string):Move=>({type:'details',reason});

/** A column is not an authority to approve, dispatch or stop an Agent. */
export function moveTo(item:WorkItem,target:Lane):Move{
  const {card,state,task,snapshot,personal}=item;
  if(card.state===target)return {type:'unchanged'};
  if(!task||!state)return detail(card.noteId?'请在来源笔记里更新这项待办。':'请在日程中更新这项工作。');
  if(target==='review')return detail('有请求、回复或成果需要你确认时，任务会自动移到这一栏。');
  if(card.state==='review'||state.status==='in_review')return detail('请打开任务，处理请求、确认回复或验收成果。');
  if(card.state==='done'){
    if(target==='pending'&&task.owner==='me'&&!card.owners.includes('agent')&&canSettleTask(snapshot,task.id,'reopen'))return {type:'reopen'};
    return detail('请先重新打开任务，再调整状态。');
  }
  if(!personal||card.owners.includes('agent'))return detail(item.handoff.needsMe?'请在任务里处理 Agent 的请求。':'由执行记录更新状态。打开任务查看分工与进展。');
  if(item.parents.some(parent=>parent.waiting))return detail('请先完成前置任务的验收。');
  if(item.needsMe)return detail('请先处理任务里的待办请求。');
  if(target==='done'){
    if(card.state==='blocked')return detail('请先解决受阻原因，恢复进行后再完成。');
    return canSettleTask(snapshot,task.id,'complete')?{type:'complete'}:detail('请打开任务核对当前进展。');
  }
  if(target==='blocked')return {type:'block'};
  return {type:'set',status:target==='running'?'running':'ready'};
}
