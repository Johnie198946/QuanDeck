import {currentProjectLog,logKinds} from '../projectLog';
import {planningTask} from '../projectPlanning';
import type {Snapshot} from '../types';
import {projectDay} from './projectManagement';
import type {ProjectDesk,ProjectStep} from './projectDesk';
import {reviewReason} from './homeBoardData';

type SignalTone='critical'|'warning'|'review'|'active'|'quiet'|'finished';
const health=(tone:SignalTone,label:string)=>({tone,label});
const signals:Record<SignalTone,number>={critical:0,warning:1,review:2,active:3,quiet:4,finished:5};

/** A risk states an observed condition. No percentage guesses and no
 * inferred project acceptance when the last task has been completed. */
export function projectFacts(snapshot:Snapshot,desk:ProjectDesk,hasResult=false){
  const {today,project,steps,total,done,late,responses}=desk;
  const target=projectDay(project.deadline,project.timeZone||'Asia/Shanghai');
  const finished=total>0&&done===total;
  const overdue=!!target&&target<today&&!finished;
  const records=currentProjectLog(snapshot);
  const log=records.filter(item=>!item.resolution);
  const resolved=records.filter(item=>!!item.resolution);
  const issues=log.filter(item=>item.kind==='issue'||item.kind==='risk'||!!item.due&&item.due<today);
  const changes=log.filter(item=>!issues.includes(item));
  const reviews=steps.filter(s=>s.card.state==='review');
  const accepting=reviews.filter(s=>reviewReason(s.card)==='待验收');
  const blocked=steps.filter(s=>s.card.state==='blocked');
  const conflicts=steps.filter(s=>!!target&&!!s.due&&s.due>target);
  const active=steps.filter(s=>s.card.state==='running');
  const milestones=steps.filter(s=>s.card.taskId&&planningTask(snapshot,s.card.taskId).milestone);
  const flags:{label:string;text:string;step?:ProjectStep;log?:typeof log[number]}[]=[];
  if(overdue)flags.push({label:'项目逾期',text:target!+' 截止'});
  for(const step of steps){
    const reasons=[
      step.late&&'已逾期',step.card.state==='blocked'&&'受阻',!!target&&!!step.due&&step.due>target&&'超出项目期限',
      reviewReason(step.card) ?? step.reminder?.label,
    ].filter(Boolean);
    if(reasons.length)flags.push({label:reasons.join(' · '),text:step.card.title,step});
  }
  for(const item of log)flags.push({label:logKinds[item.kind],text:item.subject,log:item});
  const state=overdue?health('critical','项目逾期'):
    late?health('critical',late+' 项逾期'):
    blocked.length?health('warning',blocked.length+' 项受阻'):
    conflicts.length?health('warning','排期超限'):
    issues.length?health('warning',issues.length+ (issues.every(item=>item.kind==='risk')?' 项风险':' 项待跟进')):
    reviews.length?health('review',accepting.length===reviews.length?reviews.length+' 项待验收':
      reviews.every(step=>reviewReason(step.card)==='回复待确认')?'回复待确认':'等我处理'):
    responses.length?health('review','等我处理'):
    changes.length?health('review','待跟进'):
    finished?health('finished','任务完成'):
    !total?health('quiet',hasResult?'已有成果':'待规划'):
    active.length||done?health('active','进行中'):health('quiet','待开始');
  return {target,finished,overdue,log,resolved,flags,reviews,blocked,milestones,active,state,
    risk:state.tone==='critical'||state.tone==='warning',rank:signals[state.tone]};
}

export type ProjectFacts=ReturnType<typeof projectFacts>;
export type ProjectOrder='recent'|'target'|'risk'|'name';
type Row={pinned:boolean;desk:ProjectDesk;facts:ProjectFacts};
export function byProjectOrder(order:ProjectOrder){
  return (a:Row,b:Row)=>{
    const one=a.desk.project,two=b.desk.project;
    const pinned=Number(b.pinned)-Number(a.pinned);
    if(pinned)return pinned;
    if(order==='name')return one.name.localeCompare(two.name,'zh-CN')||one.id.localeCompare(two.id);
    const byEnd=(a.facts.target??'9999').localeCompare(b.facts.target??'9999');
    return (order==='target'?byEnd:order==='risk'?a.facts.rank-b.facts.rank||byEnd:0)||
      (two.createdAt??'').localeCompare(one.createdAt??'')||one.id.localeCompare(two.id);
  };
}
