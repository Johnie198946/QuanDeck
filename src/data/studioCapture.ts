import {leadershipRequest} from './requestRouting';
import {suggestsWork} from './workBrief';
import {scheduleDraft} from './chat/query';
import {isLocalOnly,toolFor} from './chat/commands';
import {intentText} from './chat/channels';
import {noChange} from './chat/settings';
import {normalizeTimeText,noteTodoTime} from './noteTodoDue';
import {studioRoute,type StudioRoute} from './studioIntents';
import type {Studio} from './travelStudio';
import {relatedProgress,type ProgressChoice} from './projections/progressSuggestions';
import {continuationSignal} from './progressSemantics';

export type CaptureAction='record'|'schedule'|'progress'|'ask'|'manage'|'project'|'task';

// Only the initial capture can promote a heading. A question, an instruction
// and a statement of work already done must keep their original wording.
const prompt=/^(?:请|帮|给我|为我|麻烦|能否|能不能|可以|如何|怎么|我想|我要|我需要|想要|做一|写一|来一|出一|生成|起草|整理|分析|对比|比较|总结|规划|制定|设计|修改|更新|补充|检查|查询|搜索|查一下|推荐|列出|看看|根据|参考|结合|围绕|基于|用|已|我们已|我已|刚|完成|提交|确认|发出|做完|新增|创建|打开|\/)|[？?！!，,。；;：:]|(?:如何|怎么|是否|哪些|什么|为什么|多少|帮我|需要你|已完成|完成了|已提交|确认了)/u;
const heading=/(?:策划|规划|计划|策略|备忘|洞察|分析|报告|汇报|笔记|方案|复盘|记录|纪要|手册|提案|总结|大纲|行程|清单|进展|提纲|安排|规范|设计|日程)(?:\s*[（(](?:初稿|草稿|修订稿|终稿|定稿)[）)])?$/u;
export function captureHeading(text:string){
  const first=text.split('\n',1)[0].trim();
  if(first.length>60)return false;
  if(/^#\s+\S/.test(first))return true;
  if(!heading.test(first)||/[。！？；…：:,.，!?]$/.test(first))return false;
  return text.includes('\n')||first.length>2&&!fact.test(first)&&!change.test(first)&&!prompt.test(first);
}

const progressPrefix=/^(?:(?:请)?帮我|请|我想)?(?:(?:写|记录|记|补充|更新|填写|追加)(?:一条|一下)?(?:工作|项目|任务|日程|待办)?(?:新|最新)?进展(?:[：:，,\s]+|$)|(?:工作|项目|任务|日程|待办)?(?:新|最新)?进展[：:，,]\s*)/u;
export function progressCommand(text:string){
  return progressPrefix.test(text.trim())&&!/[?？]|(?:怎么|如何|能否|吗)[^。]*$/u.test(intentText(text));
}
export function progressText(text:string){
  return text.trim().replace(progressPrefix,'').trim();
}
const schedulePrefix=/^(?:(?:请)?帮我|请|我想)?(?:写|记|记录)(?:一个|一条|个)?日程[：:，,\s]*/u;
const arrange=/^(?:(?:请)?帮我|请|给我|我想)?安排(?:一下)?\s*/u;
export const recordPrefix=/^(?:(?:请)?帮我|请)?(?:(?:只|仅|先)?记下|记一下|记录一下|随手记[：:]|记录[：:])/u;
const fact=/^(?:今天|今日|昨天|昨日|刚刚|本周|上周)?(?:我|我们)?(?:已(?:经)?(?:完成|确认|提交|整理|发出|跟进|交付|核对|更新|对齐)|(?:完成|确认|提交|整理|跟进|交付|核对|更新|对齐)了)/u;
const furtherRequest=/帮我|帮忙|请你|告诉我|查一下|查询|搜索|推荐|制定|整理成|生成|分析一下|想知道|有空(?![了啦])|有会|有哪些|多少|列出|总结一下/u;
const instruction=/(?:^|[,。;!\n]\s*)(?:请|麻烦|帮|给我|为我|能不能|我想|我要|替我|你|根据|结合|基于|参考|用|把|整理|总结|分析|设计|起草|写一|做一|做成|规划|制定|列出|(?:来)?看看|查看|查下|查查|搜索|翻译|润色|改写|复盘|提醒|通知|新增|新建|修改|删除|取消|改到|推迟|提前)|给(?:我|出)?(?:个|些|点|一份)?建议|有什么建议|该怎么办|想想办法|能不能|能帮|可不可以/u;
/** A follow-up often describes a conversation, a dependency and an estimate.
 * A date by itself cannot turn that into an appointment or authorize a move. */
const change=/已(?:经|于|发|交|到|定|收|联|通|转|改|做|约|在|安排|确认|提交|更新|完成|准备|解决|沟通|延期|推迟)|刚刚|刚才|进展[是为]|(?:确定|确认|改好|做完|通过|发出?|收到|到(?:场|现场|公司)?|沟通|联系|完成|解决|约好|敲定|提交|谈好|谈妥|发来|说过|来消息|取消)了|定在|改成了/u;
type Candidates=ProgressChoice[]|(()=>ProgressChoice[]);
function followUp(text:string,raw:string,choices:Candidates){
  if(text.length>2000||instruction.test(text)||furtherRequest.test(text))return false;
  // A change of availability or a reply is a statement. Defer resolving
  // who or what it refers to until the user actually opens the picker.
  if(continuationSignal(text))return !/[,。;!\n]\s*(?:安排|约(?:个|一)|预订|发给|给我|查查|能不能)/u.test(text);
  const feedback=/反馈|回复|答复|转告|通知|提到|表示|希望|要求|想看|让(?:我|我们)|说(?:了|要|可以|得|还|想|会|让|[上本下]?(?:周|星期)|[今明后]天)/u.test(text);
  const forecast=/预计|估计|预估|有望|最快|最早|最晚|暂定|打算|才能|来得及|来不及/u.test(text);
  const delay=/卡在|卡住|受阻|还[没未在]|尚未|暂时|暂缓|等(?:到|待)|但是|只能|没法|无法|有变|推迟了|延期了|赶不上|来不了|才到/u.test(text);
  const updated=change.test(text);
  if(!feedback&&!forecast&&!delay&&!updated)return false;
  // A time-led event can be about a forecast or a feedback meeting.
  if(!updated&&!delay&&!/[,。;!]/.test(text)&&appointment(text))return false;
  if(feedback&&(forecast||delay||updated)||forecast&&delay)return true;
  return relatedProgress(typeof choices==='function'?choices():choices,raw).length>0;
}
function appointment(text:string){
  if(text.includes('\n')||/昨天|昨日|上周|已|[过了]$|完成了|改到|推迟|取消|提前|查看|提醒过|日程表|安排表/u.test(text))return false;
  const due=noteTodoTime(text,new Date());
  const normalized=normalizeTimeText(text);
  if(due.invalid)return /^(?:今天|明天|后天|周[一二三四五六日天])?\s*\d{1,2}(?::\d+|点)/u.test(normalized);
  const [first]=due.cue.split('|');
  if(!first||!normalized.startsWith(first)||normalized===first)return false;
  return !due.dateOnly&&/\d[:点时]|[ap]m/i.test(due.cue)||
    /开会|例会|评审|见面|面试|汇报会|提交|交稿|复诊|预约|拜访|开庭|取件|接机|截止/u.test(text);
}

/** A visible Enter default for an initial capture, never a decision to perform
 * a write. Explicit buttons bypass this suggestion; conversations do not use it. */
export function homeAction(text:string,route:StudioRoute,choices:Candidates=[]):CaptureAction{
  const value=text.trim();
  if(isLocalOnly(value))return 'ask';
  if(/^(?:(?:请)?帮我|请)?(?:只|仅)记下/u.test(value))return 'record';
  const intent=intentText(value);
  if(!value||/[?？]|么[。!]*$|(?:怎么|能否|如何|是否|哪些|什么|有没有|吗)[^。]*$/u.test(intent))return 'ask';
  if(progressCommand(value))return 'progress';
  if(schedulePrefix.test(value))return 'schedule';
  if(recordPrefix.test(value))return 'record';
  if(!intent||noChange.test(intent)||value.startsWith('/')||/^我的(?:日程|待办|项目进展)$/u.test(value))return 'ask';
  if(route.stage)return 'ask';
  if(route.channel!=='travel'&&suggestsWork(value))return 'manage';
  // A named single creation must reach the same confirmation as a chat
  // command, even if its title ends in “规划” or mentions a calendar date.
  if(/^(?:请|帮我|请你|给我|麻烦|我想|我要|先|再)*(?:(?:在|给).{0,48}?)?(?:新?建|建立|创建|新增|添加)/u.test(intent)){
    const tool=toolFor(value);
    if(tool==='project'||tool==='task')return tool;
  }
  if(/日程|日历|待办|提醒/.test(intent)&&toolFor(value)==='addSchedule')return 'schedule';
  if(fact.test(value)&&!furtherRequest.test(intent)&&!instruction.test(intent))return 'progress';
  if(route.channel==='travel'||route.mode!=='note')return 'ask';
  if(arrange.test(value)&&appointment(intent.replace(arrange,'')))return 'schedule';
  if(/^(?:请|帮|给我|为我|我想|麻烦)/u.test(value)||furtherRequest.test(intent))return 'ask';
  if(!captureHeading(value)&&followUp(intent,value,choices))return 'progress';
  if(appointment(intent))return 'schedule';
  if(route.channel==='briefing'&&leadershipRequest.test(intent))return 'ask';
  if(captureHeading(value)&&!prompt.test(value.split('\n',1)[0].trim()))return 'record';
  return 'ask';
}

export function captureSchedule(input:string,now=new Date()){
  const request=input.trim().replace(schedulePrefix,'');
  const rest=request.replace(arrange,'');
  const text=rest!==request&&appointment(rest)?rest:request;
  const draft=scheduleDraft(text,now);
  if(draft.invalid)throw Error('请核对日程的日期、时间和时长。');
  return {title:draft.title,date:draft.date,time:draft.time,minutes:draft.minutes};
}

/** Only an explicit write action may recover a misrouted first message.
 * Never take text from an Agent reply, a generated document or a quotation. */
export function previousProgress(studio:Studio,choices:ProgressChoice[]){
  const turn=studio.turns[0];
  if(studio.kind!=='note'||studio.fromExisting||studio.turns.length!==1||!turn||turn.reference||
    turn.direct||turn.workspace||turn.question.trim()!==studio.seed.trim())return '';
  const original=turn.question.trim();
  if(homeAction(original,studioRoute(original),choices)!=='progress')return '';
  const text=progressText(original);
  const related=relatedProgress(choices,text);
  if(!related.length||related.some(c=>(c.agenda??c.task).progress?.some(p=>p.text.trim()===text)))return '';
  return text;
}
