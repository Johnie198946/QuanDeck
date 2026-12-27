import {dispatchRequest,intentText,projectWithGoal,requestedChannel,wantsDocument,type ChatChannel} from './chat/channels';
import {noChange} from './chat/settings';
import {hasSecret,isLocalOnly} from './chat/privacy';
import {noteTodoTime} from './noteTodoDue';
import {scheduleDraft} from './chat/query';
import type {EditionKind,WorkScope} from './workNote';
import type {Snapshot} from './types';
import type {Studio} from './travelStudio';
import type {WorkJob} from './workIntake';
import {projectPaths,uniqueScope} from './projections/studioProjects';

const report=/汇报|简报|述职|路演|周报|月报|年报|复盘会|汇演|工作总结|进度报告|进展报告/u;
// A single create command has its own local review. A batch, an explicit
// assignment or a deliverable still needs the work breakdown.
const delegate=/(?:派发|分派|分配|派给|分给|交给|指派|派工|派单|派任务|拆分|分解|拆解|管理起来|纳入管理|跟踪管理|安排分工|分工并|拆成|分成.{1,3}项|加到帮你管)/u;
const assignments=/(?:新?建|建立|创建|新增|添加)(?:(?:一组|一批|多[项个]|[两二三四五六七八九\d]+[项个])(?:项目|任务)|(?:个|一个|一项)?(?:项目|任务)[\s\S]*(?:负责|跟进人|执行人|分工|安排日程|(?:和|并|再|及)(?:新建|创建|安排)?任务))/u;
const workSignal=/任务|项目|派工|指派|分工|帮你管|负责人|执行人|管理起来|跟踪管理|纳入管理|(?:派给|交给|分给).{0,12}(?:Agent|Codex|Claude|执行|负责|跟进)/iu;
const doing=/(?:帮我|请|我要|我需要|让你|打算|计划|准备|安排|下周|明天|后天|周[一二三四五六日天]|做一|写一|起草|生成|分工|定于|负责|主讲|交付)/u;
const role=/^(?:再请|请|让|由|安排|然后|其中|另外|最后|再|还有|并由|交给|分给|派给|指派给)?\s*([\p{Script=Han}]{1,6}?|[a-zA-Z][\w.-]{1,24})\s*(?:来|将|要|会|主要)?\s*(负责|代表|主讲|统筹|协调|跟进|承担|准备|汇报|介绍|讲解|讲|处理|提交|提供|整理|对接|演示|撰写|完成|做|写)\s*(.+)$/u;
const excluded=/^(?:帮|请|帮我|为我|给我|我们要|希望|想|需要|还要|再|我想|我要|我需要|想让你|需要你|你|你们|他|她|然后|这次|领导|公司|项目|团队|客户|老板|一起|先|再由|提前|最好|按时|整体|进展|进度|汇报|最后|主要|各自|每人|分别)$|^(?:今天|明天|昨天|本周|下周|周[一二三四五六日天]|本次|这次|近期|上次)|[点时号去向给把让请想要的和与将已经了由能帮需吗]/u;
const advice=/[?？]|举例|怎么|如何|示例|假设|假如|是否|能否|教程|仅供|模拟|只(?:需|想|要)?(?:帮我)?(?:写|生成|整理|润色|讨论|看看|分析|提纲)|只写|(?:不|不用|不要|无需|别|先不|暂不|禁止|不需要).{0,15}(?:派|分工|交给|拆|管理|建|任务|日程|安排|跟进|记录|保存)/u;

function lines(input:string){
  return input.split(/[，,；;。\n！？!?]+/u).map(x=>x.replace(/^\s*(?:[-*•]|\d+[.、])?\s*/,'').trim()).filter(Boolean);
}
function roles(input:string){
  return lines(input).flatMap(line=>{
    const m=role.exec(line);
    if(!m||excluded.test(m[1])||/^了|^(?:完|好|过)了|^过|^给我|^让你/u.test(m[3]))return [];
    const [,who,verb,detail]=m;
    if(who==='我'&&verb==='准备'&&/^(?:让|请|找|去|给|要|向|和|跟|做一|写一|帮)/.test(detail))return [];
    if(who.length===1&&who!=='我'||/^(?:[一二三四五六七八九十]+|[A-Z]?\d+)$/.test(who))return [];
    return [{who,verb,detail,line}];
  });
}

/** Only user-authored text can suggest a work review. This is a local
 * affordance, never permission to create, contact or start anything. */
export function suggestsWork(input:string){
  const raw=input.trim();
  if(!raw||raw.startsWith('/')||advice.test(raw)||isLocalOnly(raw)||hasSecret(raw)||
    /^(?:帮我)?(?:记下|记录一下|写进展|写日程|提醒我|翻译|改写|润色|解释|转述)|^(?:昨天|上周|昨日|此前|已经|已完成|已提交)/u.test(raw))return false;
  const text=intentText(raw);
  if(projectWithGoal.test(text))return false;
  if(dispatchRequest.test(text)&&/任务/u.test(text)&&!/[，,。；;\n].*\S|拆分|拆解|拆成|分工|一批|一组|分别|各自|新建|创建/u.test(text))return false;
  if(!text||noChange.test(text)||/^(?:请)?(?:问|查询|查看|列出|分析一下)|(?:已经|已)(?:派发|分配|安排|完成|交给|提交)|(?:派发|分配|安排|交给|汇报)了/u.test(text))return false;
  if((delegate.test(text)&&workSignal.test(text)||assignments.test(text))&&!/(?:任务管理|项目管理|派发|分工)(?:功能|原理|流程|方案|工具|系统|软件|介绍)/u.test(text))return true;
  // A requested final deliverable needs a brief and a proof, even when the
  // author has not named a team. Leave quick drafts and code discussions alone.
  if(requestedEdition(raw)&&/(?:html|markdown|\.md\b|演示稿|成稿|成品|正式版|汇报材料|述职材料|提交给|交付给|给领导|向领导|给客户|董事会)/iu.test(text)&&
    !/(?:代码|语法|脚本|模板|例子|示例|范文|写法|草稿即可|仅需初稿|只要初稿|先写初稿|不用排版)/u.test(text))return true;
  const speakers=roles(text);
  return doing.test(text)&&(speakers.length>=2&&new Set(speakers.map(r=>r.who)).size>=2||
    speakers.length>=1&&report.test(text)&&/(?:负责|代表|主讲|分工|统筹)/u.test(text));
}

export function requestedEdition(input:string,channel?:ChatChannel):EditionKind|undefined{
  const text=intentText(input);
  if(!text||channel==='travel'||/[?？]|怎么|如何|为什么|写法|举例|(?:只|先)(?:要|看|列|讨论|梳理|给).{0,4}(?:思路|建议|提纲|大纲)|(?:不要|不用|先不|暂不|无需).{0,6}(?:写|起草|做|生成)/u.test(input))return;
  const html=/(?:写|做|生成|输出|整理|改|转|给|起草|导出|形成|准备|制作).{0,45}(?:html|markdown|\.md\b|网页|演示稿)|(?:html|markdown|\.md\b|网页).{0,16}(?:报告|汇报|简报|项目计划)/iu.test(text);
  const type=channel??requestedChannel(text);
  if(!wantsDocument(input)&&!html&&!/(?:做|写|起草|制定|生成|整理成|输出).{0,24}(?:项目方案|执行计划|汇报材料|述职材料|演示稿)/u.test(text))return;
  if(type==='research')return 'study';
  if(type==='briefing'||report.test(text)||/演示稿|述职材料/u.test(text))return 'briefing';
  if(type==='management'||/项目方案|执行计划|分工计划/.test(text))return 'management';
  if(html&&/报告|总结稿|演讲稿|发言稿/u.test(text))return 'briefing';
}

// Recover only a previous *user request* in a plain note. Do not infer a
// project from the assistant's suggestions or turn an explicit direct chat into work.
export function initialWork(studio?:Studio){
  const first=studio?.turns[0];
  if(!studio||studio.kind!=='note'||studio.work||studio.fromExisting||!first||first.direct||first.workspace||first.reference||
    first.question.trim()!==studio.seed.trim()||!suggestsWork(first.question))return;
  return first.question;
}

export function suggestedScope(text:string,projects:Snapshot[],owner?:WorkScope):WorkScope|undefined{
  return owner??uniqueScope(projectPaths(text,projects));
}

const compact=(s:string,max=90)=>s.replace(/\s+/g,' ').trim().slice(0,max);
function deadline(text:string,now:Date){
  const due=noteTodoTime(text,now);
  if(!due.cue||due.invalid||/预计|暂定|或是|待定|可能|大概|改到|[去上]周|昨天|[去上]年/.test(text))return;
  const {date,time,invalid}=scheduleDraft(text,now);
  if(!invalid)return {date,time};
}
function assignmentTitle(who:string,verb:string,detail:string,reporting:boolean){
  if(!reporting||verb!=='代表')return compact((who==='我'?'':who+' · ')+(verb==='负责'?'':verb)+detail,150);
  const topic=detail.replace(/([a-z\d])(?=[\p{Script=Han}])/giu,'$1 ')
    .replace(/(.+?)(?:汇报|介绍|讲解|讲|展示|说明|演示)(?:一下|下)?(?=.+)/u,'$1 · ');
  return compact(who+' · '+topic,150);
}
// Fill a review, never dispatch. Named people and supplied titles take priority.
function splitJobs(input:string,now:Date):WorkJob[]{
  const split=/(?:拆(?:分|解)?|分解|分)[成为]\s*([两二三四五六七八九十]|1[0-6]|[2-9])\s*(?:项|个|条)(?:子?任务)?/u;
  const hit=split.exec(input);
  if(!hit||!workSignal.test(input)||advice.test(input))return [];
  const count=Number(hit[1])||'一二三四五六七八九十'.indexOf(hit[1].replace('两','二'))+1;
  const rest=input.slice(hit.index+hit[0].length).replace(/^[：:，,、\s]+(?:分别是|分别为)?/u,'');
  const items=lines(rest).flatMap(s=>s.split('、')).map(s=>s.trim()).filter(Boolean);
  if(items.length===count)return items.map(s=>({title:compact(s,150),due:deadline(s,now)}));
  if(rest.trim()&&!/^[。!！\s]*$/u.test(rest))return [];
  const name=compact(input.slice(0,hit.index).replace(/^(?:请你?|我想|帮我|给我|把|将|先|来|做|安排|\s)+/u,'')
    .replace(/(?:这个|这项|的)?(?:项目|任务)$/u,''),55);
  if(!name)return [];
  const steps=[
    ['准备并执行','核对结果'],
    ['确认范围和验收标准','执行并记录进展','验收并整理遗留问题'],
    ['确认目标与范围','准备材料与分工','执行并记录进展','验收并复盘'],
    ['确认目标与范围','梳理依赖与风险','准备材料与分工','执行并记录进展','验收并复盘'],
  ][count-2];
  return steps?.map(step=>({title:name+' · '+step}))??[];
}
export function workBrief(input:string,now=new Date(),chosen?:EditionKind){
  const text=intentText(input);
  const kind=chosen??requestedEdition(input);
  const isReport=kind==='briefing'||!kind&&report.test(text);
  const names=roles(text);
  const topic=input.match(/[「《“]([^」》”\n]{2,30})[」》”]/u)?.[1]||
    text.match(/(?:汇报|介绍|展示|推进|准备|筹备)(?:一下)?\s*([a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*){0,3})/iu)?.[1]||
    text.match(/^([a-z][a-z0-9-]*(?: [a-z][a-z0-9-]*){0,3})/iu)?.[1];
  const subject=isReport?(/年度|今年|全年/.test(text)?'年度进展汇报':'进展汇报'):kind==='study'?'研究报告':'工作安排';
  const title=compact(topic?[topic,subject].join(' · '):isReport||kind==='study'?subject:
    (lines(input)[0]||'').replace(/^(?:请帮我|请你|请|帮我|我想|我要|派发任务|安排分工|分配任务|创建任务|新建任务|任务)[：:\s]*/u,'')||subject,56);
  const jobs:WorkJob[]=names.length||kind?[]:splitJobs(text,now);
  for(const {who,verb,detail,line} of names){
    const task=assignmentTitle(who,verb,detail,isReport);
    if(task&&!jobs.some(item=>item.title===task))jobs.push({title:task,due:deadline(line,now)});
  }
  const central=lines(text).filter(s=>!names.some(n=>n.line===s)&&!/开始于|发布于|数据截至|上线时间|去年|昨日|已完成|已于|上次/.test(s))
    .map(s=>deadline(s,now)).filter(Boolean);
  if(!jobs.length||isReport&&!names.some(n=>n.who==='我'))jobs.unshift({title:isReport?'统筹'+title:title});
  if(kind&&!names.length&&jobs.length===1){
    const steps={
      briefing:['汇总各项进展与依据','核对风险和待决事项'],
      study:['确定研究范围并收集来源','核对证据、反例和资料缺口'],
      management:['核对里程碑与依赖','梳理分工和验收标准']
    }[kind];
    for(const step of steps)jobs.push({title:compact(title+' · '+step,150)});
  }
  if(central.length===1){
    const lead=jobs[names.findIndex(n=>n.who==='我')]??jobs[0];
    lead.due??=central[0];
  }
  return {title,kind,isReport,jobs:jobs.slice(0,16)};
}
