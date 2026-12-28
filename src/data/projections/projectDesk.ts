import {compareProductAttention,requiresProjectResponse,type ProductAttention} from '../productAttention';
import {dateInZone} from '../timeline';
import type {Snapshot} from '../types';
import {boardCardStatus,type BoardCard} from './homeBoardData';
import {projectDay} from './projectManagement';

export type ProjectStep={
  card:BoardCard;
  due?:string;
  late:boolean;
  status:string;
  reminder?:ProductAttention;
};
export type ProjectDesk={
  project:Snapshot['project'];
  today:string;
  total:number;
  done:number;
  late:number;
  steps:ProjectStep[];
  closed:BoardCard[];
  responses:ProductAttention[];
};
const rank=(step:ProjectStep)=>step.reminder || step.card.state==='review'?0:
  step.card.state==='blocked'?3:step.late?1:2;
function order(a:ProjectStep,b:ProjectStep){
  return rank(a)-rank(b) ||
    (a.reminder && b.reminder ? compareProductAttention(a.reminder,b.reminder):0) ||
    (a.due??'9999').localeCompare(b.due??'9999') ||
    Number(b.card.state==='running')-Number(a.card.state==='running') ||
    (a.card.priority??'P3').localeCompare(b.card.priority??'P3') ||
    b.card.at.localeCompare(a.card.at);
}

export function countedProjectTask(card:BoardCard){
  return !!card.taskId&&boardCardStatus(card)!=='已废止';
}

/** The board owns task states. Closing the last task does not approve the project. */
export function projectDesk(project:Snapshot['project'],cards:readonly BoardCard[],reminders:readonly ProductAttention[],clock:number):ProjectDesk{
  const zone=project.timeZone||'Asia/Shanghai';
  const today=dateInZone(clock,zone);
  const responses=reminders.filter(r=>r.projectId===project.id&&requiresProjectResponse(r)).sort(compareProductAttention);
  const actionable=new Map<string,ProductAttention>();
  for(const r of responses)if(r.taskId&&!actionable.has(r.taskId))actionable.set(r.taskId,r);
  const steps:ProjectStep[]=[],closed:BoardCard[]=[];
  let late=0;
  for(const card of cards){
    if(card.projectId!==project.id||!countedProjectTask(card))continue;
    if(card.state==='done'){closed.push(card);continue;}
    const due=projectDay(card.due,zone);
    const overdue=!!due&&due<today;
    if(overdue)late++;
    steps.push({card,due,late:overdue,status:boardCardStatus(card),reminder:card.taskId? actionable.get(card.taskId):undefined});
  }
  return {project,today,total:steps.length+closed.length,done:closed.length,late,steps:steps.sort(order),closed,responses};
}

export function deskDue(day:string,today:string){
  if(day===today)return '今天';
  const [year,month,date]=day.split('-');
  return (year===today.slice(0,4)?'':year+' 年 ')+Number(month)+' 月 '+Number(date)+' 日';
}


/** When filtered, the secondary link drills into the visible match, including a closed task. */
export function deskStep(desk:ProjectDesk,filter:string,term:string):ProjectStep|undefined{
  if(term){
    const matches=(card:BoardCard)=>card.title.toLocaleLowerCase().includes(term);
    const step=desk.steps.find(s=>matches(s.card));
    if(step)return step;
    const closed=desk.closed.find(matches);
    if(closed)return {card:closed,late:false,status:boardCardStatus(closed)};
  }
  if(filter==='late')return desk.steps.find(s=>s.late);
  if(filter==='response')return desk.steps.find(s=>s.reminder);
  return desk.steps[0];
}
