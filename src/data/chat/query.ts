import {strikeIntent} from '../workspaceQuestion';
import {normalizeTimeText, noteTodoTime} from '../noteTodoDue';
import {dateInZone, nextDate, timeInZone} from '../timeline';
import {reportRange} from '../workReport';
import type {Period,Query,ReadKind} from './catalog';
import {intentText,requestedChannel,usesLastAnswer,wantsDocument} from './channels';

// For intent detection only. Historic sites are destinations. An independent
// reference to saved notes, past trips or prior conversations still applies.
export const historyWording=(s:string)=>/记录|笔记|收藏|资料|项目|任务|对话|行程|附件|文档|工作台/u.test(s)?
  s:s.replace(/历史(?=遗迹|古迹|遗址|建筑)/gu,'古代');

// A bare directional verb does not grant access to history. Require a
// reference to past material or a period, independent of the route or mode of travel.
const past=/历史|过往|以往|之前|以前|往年|原来|上次|上回|曾经|过去(?=\s*(?:的|[\d一二两三四五六七八九十百半几]+\s*个?(?:天|星期|周|月|年)))|参考我|根据我|结合我|我的记录|从记录|我记过|去过|住过|我做过|我写过|去年|前年|此前|近期|已保存|旧[的方案稿资料]|复用|借鉴|跨项目|工作台|全局/iu;
const trip=/旅行|旅游|行程|攻略|出行|酒店|机票|航班|景点|住宿|路线|交通|目的地|出游|自由行|想去|徒步|自驾|游玩|车票|民宿|温泉|去过|旅程|出差|住过|游记|游览|(?:上次|之前|去年|上回|曾经|以前)(?:我|我们)?去.{2,14}(?:花了|预算|费用|住哪|玩了|吃了|买了)|\b(?:trips?|travel)\b/iu;
const summary=/周报|月报|日报|年报|季报|干过什么|工作(?:总结|回顾|汇报|复盘|小结|报告|情况|进度怎么样|成果总结)|(?:总结|回顾|盘点|复盘|梳理|整理).{0,12}(?:工作|进度|进展|做了|项目|成果)|(?:今天|昨天|本周|上周|这周|最近|本月|上月|上个月|今年|去年).{0,9}(?:总结|汇报|回顾|做了(?:些)?什么|做了哪些|做了啥|干了什么|做了多少|有哪些产出|忙了啥|干了啥|忙了什么|完成了什么|完成了哪些(?:工作|事项|成果)|进展如何)|工作.{0,8}(?:总结|回顾|汇报|复盘|小结|盘点|整理成)|(?:这周|本周|上周|今天|昨天|上个?月|本月|上半年|下半年|季度|今年|去年|过去.{1,4}[天周月年]).{0,10}(?:做过的事|做了哪些事|忙了什么|干了哪些事)|work summary|weekly report/iu;
export const referenceIntent=(s:string)=>past.test(historyWording(s))||/工作参考|新(?:的)?(?:工作|项目|方案|任务|行程).{0,12}(?:参考|建议|风格|启发)|参考.{0,12}(?:方案|案例|记录|项目|做法|笔记|资料|旅行|行程|出行|攻略)/u.test(s)||/(?:旅行|出行|行程)参考/u.test(s);
export const summaryIntent=(s:string)=>summary.test(s)&& !/(?:总结|汇报).{0,3}(?:模板|怎么写|格式|范文)/u.test(s);
export const travelIntent=(s:string)=>trip.test(s);
// A time reference is not a request to read the whole workspace. Both chat
// routing and optional writing references use the same rule, before retrieval.
// Only the current instruction may widen the scope, never a quoted passage.
export function projectFollowUp(text:string){
  // Workspace routing can also match an excerpt or a negated instruction.
  // They can narrow a request but cannot grant access to another source.
  if(!asksProjectMemory(text)&&!referenceIntent(text)&&!/(?:上周|昨天|前几天|上轮|前面|前几次|最近|刚才).{0,12}(?:要求|决定|约定|结论|进展|反馈|讨论|对话|说过|安排)/u.test(text))return false;
  const s=intentText(text.replace(/\uFFFC/gu,' '),'\uFFFC');
  if(/^\/(?:chat|工作台)\s/iu.test(s)||/跨项目|全局|工作台|帮你找|笔记库|知识库|收件箱|收藏夹|个人批注|本机记录|来源编号|第\s*[一二三四五六七八九十\d]+\s*(?:条|份|个)来源/u.test(s))return false;
  if(/(?:我的|所有|全部|各个|别的|其他|其它|类似|不同|另一个|多个|已保存)的?(?:项目|笔记|记录|日程|待办|任务|工作|周报|月报|汇报|对话|资料|附件)/u.test(s))return false;
  if(/(?:过往|以往|往年|去年|以前|历史)的?(?:项目(?!要求|进展|约定|目标|讨论)|笔记|工作记录|周报|月报|附件)/u.test(s))return false;
  if(/(?:项目|笔记|任务)\s*\uFFFC|\uFFFC\s*(?:项目|笔记|任务)/u.test(s)&&/(?:查找|查询|搜索|参考|对比|结合|检索|根据)/u.test(s))return false;
  if(/(?:搜索|查找|查询|检索|搜一下|查看|找找|看看).{0,12}(?:笔记|文件|附件|修改历史|版本|日程表|工作记录)/u.test(s))return false;
  if(/去过|住过|(?:以前|去年|上次|上回|之前|过往|历史|以往)(?:我|我们)?去|(?:旅行|行程|酒店|航班|出差|出行)记录/u.test(s))return false;
  return true;
}
export const quoted=(s:string)=>Array.from(s.matchAll(/[《「“"]([^》」”"\n]{1,120})[》」”"]/gu),m=>m[1].trim()).filter(Boolean);
/** A name contained in a longer matched title is not a second target. Keep genuinely ambiguous matches. */
export function namedRows<T>(rows:T[],label:(row:T)=>string,text:string){
  const norm=(s:string)=>s.trim().normalize('NFKC').toLowerCase();
  const literal=new Set(quoted(text).map(norm)),raw=norm(text.replace(/[《「“"][^》」”"\n]{1,120}[》」”"]/gu,' '));
  const hits=rows.map(row=>({row,name:norm(label(row)||'')}))
    .filter(({name})=>name&&(literal.has(name)||name.length>=2&&raw.includes(name)));
  const unique=[...new Set(hits.map(v=>v.name))];
  return hits.filter(({name})=>literal.has(name)||!unique.some(s=>s.length>name.length&&s.includes(name))).map(v=>v.row);
}
/** A project named explicitly must not silently turn into a workspace-wide request. */
// The current binding is a scope, never a literal name like “只读取关联”.
// Explicitly quoted names still win, including names containing these words.
const relativeProject=/(?:当前|这个|所属的?|(?:已)?(?:关联|绑定)的?|(?:^|[\s，,。:：]|读取?|根据|基于|参考|查看|查询|查查|核对|回顾|关于|总结|对|从|在|用|本次|请|的)(?:本|此|该))(?:子)?项目/u;
export const refersToCurrentProject=(text:string)=>relativeProject.test(intentText(text));
export function asksProjectMemory(text:string){
  const s=intentText(text);
  if(/^\/(?:chat|工作台)\s/iu.test(s)||/跨项目|全部项目|所有项目|其他项目|其它项目|项目\s*[「《“"]|[」》”"]\s*项目/u.test(text)||
    /(?:新建|变更|删除|清空|忘记|写入|修改|更新|编辑|解除|取消|切换|移除|派发|创建|添加|设置|打开|新开)|^(?:帮我|请|给我|先)*(?:关联|绑定)(?:子)?项目(?:到|为|\s|$)/u.test(s)||
    wantsDocument(text))return false;
  return (relativeProject.test(s)||/(?:这篇|本篇|当前)(?:笔记|会话)(?:所属|关联)/u.test(s)||
    /项目记忆/u.test(s)&&!projectSubject(text))&&
    /记忆|记得|还记|已知|先前的约定|之前说过|当时约定|项目的?(?:既有|已有|已确认的?)?(?:约定|约束|要求|决定)/u.test(s);
}
export function projectSubject(text:string){
  const quotedName=text.match(/(?:项目\s*[《「“"]([^》」”"]+)[》」”"]|[《「“"]([^》」”"]+)[》」”"]\s*项目)/u);
  if(quotedName)return (quotedName[1]||quotedName[2]).trim();
  if(refersToCurrentProject(text))return;
  const prefix=text.split('项目')[0];
  if(!prefix||prefix===text||/[《「“"、，,；;。]/.test(prefix))return;
  const name=prefix.replace(/^(?:请问|请你?|把|帮我|给我|替我|看看|查看|列出|使用|基于|用到|再根据|借鉴|对照|分析一下|查一下|查查|我想|我在|我们|我的?|关于|有关|查询|一下|根据|参考|结合|用|以前|上次|之前|历史|以往|过去|这次|总结|盘点|复盘|整理|回顾|梳理|分析|统计|这周|这月|本周|本月|今日|昨日|今天|昨天|今年|去年|上上?周|上个?月|[上下]?半年|(?:[上本这]个?|第?[一二三四1-4])季度|最近|近|[一二三四五六七八九十两\d]+个?(?:星期|天|周|月|年|日)|的|在|给|对|\s)+/u,'').trim();
  if(name.length<2||name.length>40||/和|以及|跟|还有|或者|比较|多少|哪|是否|有没有|了几|什么|相关|不同|参与|负责|完成/.test(name))return;
  if(/(?:的|个|全部|所有|当前|本次|其他|其余|新建|做过|过去|工作|进行|近期|历史|手头|我有|参加|管理|立项|看下|查找|待办|归档|团队|进行中|启动|在做|跟进|在执行|运行中|执行中|新增|子|新|季度|年度|月度|周度|星期|周末|活跃|这些|重点|各|按|分别按|按照|分|每个|以往)$/.test(name))return;
  return name;
}
export const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
export const todayIn=(now=Date.now(),zone=localZone())=>dateInZone(now,zone);

function day(year:number,month:number,d:number){
  const raw=[year,String(month).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
  const date=new Date(raw+'T12:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==raw)throw Error('没有这个日期，请核对年月日。');
  return raw;
}
const whole=(start:string,end=start):Period=>{
  if(start>end)throw Error('起始日期晚于结束日期，请核对后再查。');
  return {start,end};
};
export function periodFor(input:string,today:string):Period|undefined{
  const s=normalizeTimeText(input),y=Number(today.slice(0,4)),m=Number(today.slice(5,7));
  const year=/前年/.test(s)?y-2:/去年/.test(s)?y-1:/明年/.test(s)?y+1:y;
  const dates=Array.from(s.matchAll(/(?<![\d./-])(?:(\d{4})[-年/])?(\d{1,2})[-月/](\d{1,2})(?![\d/-])(?:日|号)?/gu))
    .filter(m=>!/^\s*(?:天|周|个月|小时|分钟|人|位|家|项|个任务)/u.test(s.slice(m.index!+m[0].length)));
  if(dates.length){
    const [,a,b,c]=dates[0],first=day(Number(a||year),Number(b),Number(c));
    const tail=s.slice(dates[0].index!+dates[0][0].length);
    if(dates[1]&&/^\s*(?:到|至|~|—|–|-)/u.test(tail)){
      const [,e,f,g]=dates[1];
      return whole(first,day(Number(e||a||year),Number(f),Number(g)));
    }
    const end=tail.match(/^\s*(?:到|至|~|—|–|-)\s*(\d{1,2})[日号]/u);
    return whole(first,end?day(Number(a||year),Number(b),Number(end[1])):/(?:以来|至今|到现在)/.test(tail)?today:first);
  }
  const recent=s.replace(/(最近|过去|近)半年/gu,(_,p)=>p+'6个月').replace(/([近去这])([一二两三四五六七八九十])个(?=月|星期|周|年)/gu,(_,a,b)=>a+('零一二三四五六七八九十'.indexOf(b.replace('两','二')))+'个')
    .match(/(?:最近|近|过去|这)\s*(\d+)\s*(?:个)?(天|周|星期|月|年)/u);
  if(recent){
    const n=Number(recent[1]);
    if(n<1||n>3650)throw Error('请核对时间范围。');
    const unit=recent[2];
    const months=n*(unit==='年'?12:1);
    const lastDay=new Date(Date.UTC(y,m-months,0)).getUTCDate();
    const start=unit==='月'||unit==='年'?new Date(Date.UTC(y,m-1-months,Math.min(lastDay,Number(today.slice(-2)))+1)).toISOString().slice(0,10):
      nextDate(today,1-n*(unit==='周'||unit==='星期'?7:1));
    return whole(start,today);
  }
  const offset=({前天:-2,昨天:-1,昨日:-1,今天:0,今日:0,明天:1,明日:1,后天:2} as Record<string,number>)[s.match(/前天|昨天|昨日|今天|今日|明天|明日|后天/u)?.[0]||''];
  if(offset!==undefined)return whole(nextDate(today,offset));
  const week=s.match(/(上上|上|下|这|本)(?:个)?(?:星期|礼拜|周)([一二三四五六日天](?!\s*报))?/u);
  if(week){
    const range=reportRange(nextDate(today,week[1]==='上上'?-14:week[1]==='上'?-7:week[1]==='下'?7:0),'week');
    if(week[2])return whole(nextDate(range.start,Math.min('一二三四五六日天'.indexOf(week[2]),6)));
    return range;
  }
  if(/上上个?月|上个月|上月/.test(s)){
    const last=nextDate(reportRange(today,'month').start,-1);
    return reportRange(/上上/.test(s)?nextDate(reportRange(last,'month').start,-1):last,'month');
  }
  if(/下个?月/.test(s))return reportRange(nextDate(reportRange(today,'month').end,1),'month');
  if(/本月|这个月|当月/.test(s))return reportRange(today,'month');
  const yr=Number(s.match(/(\d{4})年/u)?.[1]||year);
  const month=s.match(/(?<!\d)(\d{1,2})月/u);
  if(month)return reportRange(day(yr,Number(month[1]),1),'month');
  if(/上半年|下半年/.test(s))return /上半年/.test(s)?whole(day(yr,1,1),day(yr,6,30)):whole(day(yr,7,1),day(yr,12,31));
  const quarter=s.match(/(?:第?([一二三四1-4])|([本这上])个?)季度/u);
  if(quarter||/季度(?:工作)?(?:总结|报告|复盘)|季报/.test(s)){
    const num=quarter?.[1]?Number(quarter[1])||'一二三四'.indexOf(quarter[1])+1:Math.ceil(m/3)-(quarter?.[2]==='上'?1:0);
    const start=new Date(Date.UTC(yr,(num-1)*3,1)).toISOString().slice(0,10);
    return whole(start,new Date(Date.UTC(yr,num*3,0)).toISOString().slice(0,10));
  }
  if(/去年|今年|全年|前年|[12]\d{3}年|年报|年度/.test(s))return whole(day(yr,1,1),day(yr,12,31));
  if(/最近|近期|这几天|过去一周/.test(s))return whole(nextDate(today,-6),today);
  if(/日报|每日/.test(s))return whole(today);
  if(/月报/.test(s))return reportRange(today,'month');
  if(/周报|weekly report/iu.test(s))return reportRange(today,'week');
}
/** A report outline describes sections, not a status filter. */
function statusOf(s:string){
  const open=/未完成|没做完|还没|未处理|未结束|没完成|待完成/.test(s);
  const done=/已(?:经)?完成|完成了哪些|(?<!未|没|待)完成的|已结束/.test(s);
  const running=/进行中|执行中|运行中/.test(s);
  const other=/待跟进|待处理|受阻|待办|下一步|风险|下周计划|下月计划|(?:工作|项目)?进展/.test(s);
  const mixed=Number(open)+Number(done)+Number(running)>1||other&&summaryIntent(s);
  return {mixed,status:mixed?undefined:open?'open' as const:done?'done' as const:running?'running' as const:undefined};
}

const noteCollection=/收藏的笔记|收藏了什么笔记|星标笔记/;
const materialCollection=/资料收藏|收藏夹|我的收藏/;
const savedItems=/收藏过|收藏的|已收藏/;
export function refersToSavedItems(s:string){
  return savedItems.test(s)&&!noteCollection.test(s)&&!materialCollection.test(s)&&!referenceIntent(s)&&classify(s)==='collection';
}
// Some relative references can mean either the preceding answer or a
// separate lookup. Only let an active subject claim a conversational one.
export function relativeTripReference(s:string){
  const marker=past.exec(s);
  return !!marker&&continuesQuery(s.slice(marker.index))&&!referenceIntent(s.replace(past,''))&&
    !/记录|笔记|资料|行程|订单|收藏|项目|任务|附件/u.test(s)&&classify(s)==='travel';
}
// Distinguish an instruction to use a library from a request to build a
// library or save something to it. A pasted link or quotation cannot opt in.
export function usesVaultSources(text:string){
  const intent=intentText(text);
  if(/(?:存入|写入|导入|放入|存到|写到|同步到|归档到|添加到).{0,6}知识库/u.test(intent))return false;
  return /(?:根据|基于|结合|参考|查阅|使用|利用|从|查找|检索|搜索|查看|阅读|用).{0,18}(?:本地)?(?:知识库|Obsidian|Markdown 库)(?!管理|功能|系统|软件|产品|工具|架构|方案|怎么|如何|建设)/iu.test(intent);
}
export function classify(s:string):ReadKind {
  if(strikeIntent.test(s))return 'checklist';
  if(/个人批注|笔记批注|我写的批注|我的批注|查.{0,8}批注|看.{0,8}批注|有哪些批注|批注记录/.test(s))return 'annotations';
  if(usesVaultSources(s)||/知识库|Obsidian|Markdown 库/iu.test(intentText(s))&&/搜|查找|查询|关于|找找|参考|摘录|检索|查一下/.test(s))return 'vault';
  if(/(?:已保存|历史|以前|上次|过往|定稿|之前的|查找|查阅).{0,6}(?:日报|周报|月报|工作汇报)|(?:日报|周报|月报|工作汇报).{0,6}(?:定稿|历史版本|原稿|草稿|未定稿)/.test(s))return 'history';
  if(/(?:新(?:的)?工作|工作)参考/.test(s)&&!/(?:周报|工作总结)/.test(s))return 'reference';
  const management=requestedChannel(s)==='management'&&!/查找|搜索|检索|项目对话|历史记录|资料收藏|任务列表|新建任务/.test(s);
  if(summaryIntent(s)&&!management)return 'summary';
  if(/附件|查文件|文件原文|文件内容|找文件|文件列表/.test(s))return 'files';
  if(noteCollection.test(s))return 'collection';
  if(management)return 'management';
  if(trip.test(s))return 'travel';
  if(/项目对话|聊天记录|讨论记录|对话历史|以前的对话|问答记录|对话记录|聊过|说过/.test(s))return 'discussions';
  if(materialCollection.test(s)||savedItems.test(s))return 'collection';
  if(/以前的版本|修改历史|之前的版本|版本历史|修订|原稿|历史版本|修改记录/.test(s))return 'history';
  if(/收件箱|已返回|正在执行|谁在执行|等我决策|排队|等待执行|Agent.{0,5}(?:在忙|在做|运行中|在执行)|告警|需[要我]*处理|帮你盯|等我确认|等我回复|运行情况/iu.test(s))return 'monitor';
  if(/日程|待办|日历|安排了什么|有何安排|有什么安排|有什么会|今天要做|明天要做|今天做什么|今日安排/.test(s))return 'agenda';
  if(/成果库|交付|验收|已有成果|成果笔记/.test(s))return 'results';
  if(/经验|教训|习惯|偏好|记忆/.test(s)&&!/新(?:的)?(?:工作|项目|任务)|可复用|复用到/.test(s))return 'memory';
  if(/画布|灵感|帮你想|工作流|方法模板/.test(s))return 'ideas';
  if(referenceIntent(s)&&/参考|建议|复用|借鉴|怎么做|新的|新项目|方案|延续|思路|做法|案例/.test(s))return 'reference';
  if(/全局搜索|帮你找|(?:查找|搜索|检索|搜一?下|搜搜|找一下|找找)/.test(s))return 'search';
  if(/笔记|帮你记|记录了哪些/.test(s))return 'notes';
  if(/任务|进展|进度|延期|阻塞|甘特|台账|风险/.test(s))return 'tasks';
  if(/项目|帮你管/.test(s))return 'projects';
  if(/首页|工作台概览|所有模块|有哪些功能|能做什么/.test(s))return 'overview';
  if(past.test(s))return 'reference';
  return 'general';
}
/** New destinations and new task titles are not filters on the earlier evidence. */
export function historySubject(text:string){
  const goal=text.match(/[，,。；;]\s*(?:再|并)?(?:请|帮我|给我|为我|为|给|我想|打算|考虑|这次|下次|下一|用于|用来|计划|准备|提供|推荐|规划|设计|策划)/u);
  if(goal?.index&&referenceIntent(text.slice(0,goal.index)))return text.slice(0,goal.index);
  const transition=/(?:[，,。；;]\s*|用来|用于|帮我|然后|再|让我|为我|作为|给我|作为参考|给|为|推荐|考虑|[，,。；;]\s*帮我)(?=(?:下次|下回|下一|这次|明年|明天|准备|规划|制定|设计|安排|策划|计划|最近在考虑|(?:做|写|给)?(?:一?些|一份|几个)?新(?:的|工作|项目|任务|方案|行程|旅行)|下个?月|下周|[0-9]{1,4}[年月]\d{1,2}))/u;
  const split=text.search(transition);
  if(split>0&&referenceIntent(text.slice(0,split)))return text.slice(0,split);
  return text;
}
function historicalTopic(text:string,kind:ReadKind){
  if(kind==='summary'||kind==='reference'){
    const about=text.match(/(?:关于|有关|包含|涉及|以(?!前|往|后))\s*([^，,。；;《》]{2,32}?)(?:的|为主题的?)(?:工作|项目|进展|周报|日报|月报|总结|复盘|记录|资料|笔记)/u);
    if(about&&!/之前|以往|以前|其他|历史|所有|过去|最近|本周|这周/.test(about[1]))return about[1].trim();
  }
  if(kind==='reference'){
    const source=text.match(/(?:以前|以往|过往|之前|历史|上次|过去|此前)(?:我写过|做过|保存过|的)*\s*([\p{L}\d· -]{2,28}?)(?:相关)?(?:的)?(?:笔记|项目|资料|案例|记录|方案)(?=里|中|和|及|与|来|，|。|,|$)/u)?.[1]?.trim();
    if(source&&!/全部|所有|公司|相关|工作|记录|笔记|项目|资料|经验|年度|这次|最近|过去|当时|个人|已有|一[些个份]|我们|参考|做过|保存|相关|这个|这些|那个|近期|历史|本周|今年|上次|之前|[天周年月日季]$/.test(source))return source;
  }
  if(kind!=='travel')return;
  const earlier=text.replace(/(?:\d{4}年|今年|去年|前年|上周|上个?月|[一二三四五六七八九十\d]{1,3}月)(?:[一二三四五六七八九十\d]{1,3}[日号])?/gu,'以前');
  const found=earlier.match(/(?:上次|上回|曾经|之前|以前|以往|去过|住过|历史|过往|曾去|关于|过去|查查|看看|查询|查找|搜索|找找)(?:上次|上回|曾经|之前|以前|以往|过去|我|到|在|去过|去|的|那次|有关|关于|记录中|笔记里|旅行中|出差去)*\s*([\p{L}、· -]{2,32}?)(?=那次|期间|的时候|时[去住吃有]|之旅|(?:的|出差的?)?(?:经验|开销|花了|预算|费用|玩了|吃了|买了|住哪|游记|旅行|旅游|行程|攻略|住宿|旅程|景点|酒店|出差|路线|交通|机票|航班|民宿|住过|住的|住在|自由行|玩了|吃过|有什么|有哪些|哪里|还有)|[？?吗，,。！]|$)/u);
  const value=found?.[1].trim().replace(/的$/u,'');
  if(value&&!/(?:记录|以往|之前|以前|过去|所有|全部|曾经|旅游|行程|旅行|攻略|航班|酒店|资料|历史|有哪些|什么|哪里|哪儿|我的|参考|规划|建议|想去|推荐|游记|收藏|想法|下次|去过|地方|笔记|工作|景点|安排|总结|怎么|如何|几次|哪[几些个家]|五一|国庆|春节|周末|出差|经验|相关|出游|最近|出行|计划|一起|记录里|还记得|可以|目的地)/u.test(value))return value;
}
function extractTerm(text:string,kind:ReadKind){
  const topic=historicalTopic(text,kind);
  if(topic)return topic;
  if(kind==='files'){
    const word=text.match(/(?:附件|文件)(?:里面|里|内|中|正文|内容|当中|的)*(?:查找|查询|搜索|查|找找|找|搜|提到|包含)(?:一下|过)?[：:\s]*(.+?)(?:的(?:附件|文件|内容|资料|记录))?[。？！?]*$/u)?.[1];
    if(word&&!/什么|哪些|有[没无]|一下|多少/.test(word))return word.trim();
  }
  if(kind==='vault'&&usesVaultSources(text)){
    const topic=text.match(/(?:知识库|obsidian|markdown 库)(?:里面|中|里|内)?的?(?:关于)?([^，。；,;\n]{2,40}?)(?:相关)?(?:资料|记录|笔记|文件|内容)(?=[，。；,;\n\s]|$)/iu)?.[1];
    if(topic&&!/^(?:全部|所有|我的|已有|相关|保存的|历史|当前|项目|中的)$/u.test(topic))return topic.trim();
  }
  const term=text.match(/(?:全局搜索|帮你找|检索|搜索|查找|搜一?下|找一?下|找找|搜一搜|帮我找|搜搜)(?:一下)?[：:\s]*(.+)/u)?.[1]||
    text.match(/(?:有关|关于|涉及|提到过?|包含)\s*(.+?)(?:的)?(?:笔记|资料|记录|文件|内容|问答|项目|讨论)/u)?.[1]||
    (kind==='vault'?text.match(/(?:知识库|obsidian)(?:中|里|里面)?(?:搜|查|找)(?:一下)?(.+)/iu)?.[1]:undefined);
  if(!term||/^(?:全部|所有|这个|我的|之前|以前|记录|上周|今天|昨日|昨天)|参考|哪些|什么|多少|一下我/.test(term))return;
  return term.replace(/^(?:有无|所有|全部|我的|关于|有关|对应|在)?(?:知识库|笔记库)?(?:里|中)?(?:关于|有关)?[：:\s]*/u,'')
    .replace(/(的)?(有关|相关)?(的)?(资料|记录|笔记|项目|文件|内容|附件|相关信息)?[？。?！]*$/u,'').trim();
}
/** Keep the date, project and destination of each independent request in its own scope. */
function separateQuestions(text:string,today:string):Query[]|undefined{
  if(!/参考|借鉴|建议/.test(text))return;
  const headings=/(?:工作|项目)(?:的)?(?:参考|建议)|(?:工作|项目)(?:和|与|、)(?:旅行|出行|行程)(?:的)?(?:参考|建议)/;
  const trips=/(?:旅行|出行|行程)(?:的)?(?:参考|建议)|(?:旅行|出行|行程)(?:和|与|、)工作(?:的)?(?:参考|建议)/;
  const lead=text.match(/^(.+?(?:工作总结|工作小结|工作回顾|总结.{0,10}工作|周报|月报|日报))\s*(?:[，,。；;、\n]|再|然后|并且|并|和)\s*(.+)$/su);
  const tail=lead?.[2]||text;
  const work=headings.test(tail),travel=trips.test(tail);
  if(Number(!!lead)+Number(work)+Number(travel)<2)return;
  const parts:Query[]=[];
  if(lead)parts.push(singleQuery(lead[1],today));
  const split=tail.match(/^(.+?(?:工作|项目)(?:参考|建议))\s*(?:[，,。；;、\n]|再|然后|并且|并|和)\s*(.+(?:旅行|出行|行程)(?:参考|建议).*)$/su);
  const common=tail.replace(/^(?:再|并|然后|以及|另外)+/u,'');
  if(work){
    const target=split?.[1]||common.replace(/(?:和|与|、)(?:旅行|出行|行程)(?:记录)?/gu,'');
    const query=singleQuery(target,today);
    parts.push({...query,kind:'reference'});
  }
  if(travel){
    const target=split?.[2]||common.replace(/(?:工作|项目)(?:记录)?(?:和|与|、)(?=旅行|出行|行程)/gu,'');
    const query=singleQuery(target,today);
    parts.push({...query,kind:'travel'});
  }
  return parts;
}
export function continuesQuery(text:string){
  if(/(?:执行任务|继续执行|继续做|继续跑|重新派发|提交成果|继续写|继续梳理|再(?:写|推荐|查航班|看一?下|看看|来[几一]))/.test(text)&&
    !/来源|刚才|上一[条个版]|上面|这些|前面/.test(text))return false;
  return /^(?:请|帮我|请你|麻烦|能不能|可以|能否|再)*(?:把|将|就|根据|基于|结合|对|按)?(?:上[轮次面文述条一]|刚才|刚刚|前面|其中|这(?:个|些|一版|几[个条]|份|段|几项)|它|来源|第\s*[一二三四五六七八九十\d]|展开|精简|简短|概括|说说|细说|具体|压缩|缩短|改写|改成|改为|详细|更详细|短一点|补充一点|换成|换个(?:说法|角度|版本)|按(?:项目|日期|时间|进度|优先|主题|状态|天|周|月)|仅(?:看|保留|列)|只(?:看|保留|列|要)|还有|还有吗|别的呢|接着说|继续(?:说|分析|展开|总结|讲|查)|那.{0,16}呢|那?[上这本][个周月年]|那?[昨今][天日]).{0,80}$/u.test(text)||
    /^(?:那|继续|然后|还有|再说说|再细一点|为什么|怎么办|有依据吗|下一步)[？?呢吧。]*$/.test(text);
}
export const rewriteLast=(text:string)=>continuesQuery(text)&&usesLastAnswer(text)&&wantsDocument(text)&&!referenceIntent(text);
export function chatQuery(text:string,today:string,previous?:Query):Query{
  const parts=separateQuestions(text,today);
  if(parts)return {kind:'briefing',text,parts};
  // Re-read the same evidence when changing the format of an answer. A word
  // like “周报” describes the new output, not a new period to search.
  if(previous&&rewriteLast(text))return {...previous,channel:requestedChannel(text)};
  if(wantsDocument(text)&&referenceIntent(text)){
    const source=text.split(/(?:改成|写成|整理成|做成|转成|起草|生成|编制|[写做](?=一?[份篇页]))/u)[0].trim();
    if(source!==text&&referenceIntent(source)&&travelIntent(source))
      return {...singleQuery(source,today),channel:requestedChannel(text)};
  }
  return singleQuery(text,today,previous?.kind==='briefing'?undefined:previous);
}
function singleQuery(text:string,today:string,previous?:Query):Query{
  let kind=classify(text);
  const follow=!!previous&&continuesQuery(text);
  const inherit=follow&&(kind==='general'||/^(?:按项目|按日期|按时间|按任务|按状态)/.test(text)||kind===previous?.kind||kind==='reference'&&/上面|这些|刚才/.test(text));
  if(inherit)kind=previous.kind;
  // Dates belonging to a new journey or a new project are not the dates of historical evidence.
  const subject=kind==='reference'||kind==='travel'?historySubject(text):text;
  const forPast=(kind==='reference'||kind==='travel')?subject.split(/(?:用来|帮我(?:规划|安排|制定|设计)|规划|制定|设计|策划|准备|这次|下次|新的|[，,。])(?=.{0,24}(?:明天|下[个周月年]|明年|[0-9]+[年月日天]|新[的工作项目]))/u)[0].replace(/(?:明天|后天|下个?月|下周[一二三四五六日天]?|明年)/gu,''):text;
  const explicit=kind==='general'?undefined:periodFor(kind==='history'?forPast.replace(/日报|周报|月报|年报/g,''):forPast,today);
  const period=explicit||(inherit&&!/全部|所有时间|不限日期|不限制时间/.test(text)?previous.period:undefined)||
    (kind==='summary'&&!/全部|所有|历年|历史|一直以来|有史以来/.test(text)?reportRange(today,'week'):
      kind==='agenda'&&!/全部|所有|历史|以往|待办清单|未完成/.test(text)?whole(today):undefined);
  const filter=statusOf(kind==='reference'||kind==='travel'?subject:text);
  const status=filter.status??(!filter.mixed&&inherit&&!/全部|所有状态|不限状态/.test(text)?previous.status:undefined);
  const changedPlace=inherit&&kind==='travel'&&text.match(/^那(?:在|去)?([\p{L}· -]{2,16})呢[？?]?$/u)?.[1];
  const term=quoted(subject)[0]||extractTerm(subject,kind)||(changedPlace&&!/上周|上个?月|去年|这次|今天|最近|以前|以往|行程|酒店|住宿|景点|预算|价格|旅行/.test(changedPlace)?changedPlace:undefined);
  const channel=inherit&&!requestedChannel(text)&&previous.channel;
  return {kind,text,period,status,...channel&&{channel},term:term||(inherit?previous.term:undefined),...(inherit&&!/全部项目|跨项目|所有项目/.test(text)&&{projectIds:previous.projectIds,notes:previous.notes,focus:explicit?undefined:previous.focus})};
}

export function scheduleDraft(text:string,now=new Date()){
  const due=noteTodoTime(text,now),zone=localZone(),hasTime=!!due.cue&&!due.invalid;
  const at=hasTime?Date.parse(due.dueAt):now.getTime();
  let title=text;
  for(const token of due.cue.split('|').filter(Boolean)){
    const cue=token.trim();
    if(title.includes(cue)){title=title.replace(cue,'');continue}
    const normalized=normalizeTimeText(title),at=normalized.indexOf(cue);
    if(at<0)continue;
    // Map the normalized clock back to the unmodified words. A task name can also include Chinese numerals.
    const prefix=normalized.slice(0,at).trimEnd(),suffix=normalized.slice(at+cue.length).trimStart();
    if(title.startsWith(prefix)&&title.endsWith(suffix))title=prefix+' '+suffix;
    else title=normalized.replace(cue,'');
  }
  const durationRule=/(?:时长|持续|用时|预留|占用)\s*(?:([\d.一二两三四五六七八九十百]+)\s*(?:个)?)?(半)?\s*(分钟|小时|钟头)/u;
  const duration=normalizeTimeText(text).match(durationRule);
  const minutes=duration?(Number(duration[1]||0)+(duration[2]?0.5:0))*(duration[3]==='分钟'?1:60):0;
  title=quoted(text).at(-1)||title.replace(durationRule,'')
    .replace(/^(?:[，：:,\s]|请帮我|帮我|给我|麻烦|帮忙|提醒我|请(?=提醒|帮|新建|添加)|新[建增]|添加|创建|安排(?=一[个条]|日程|待办)|设个|定个|设置|加[一上]?个|一个|一条|待办事项|待办|日程|提醒|日历|加入|到我的|我想|把|将)+/u,'')
    .replace(/(?:加入|加到|放到|记到|排[进到入])(?:我的)?(?:日程|日历|待办)[。！]?$|[，。,:：\s]+$/u,'').trim();
  return {title,date:dateInZone(at-(due.dayEnd?60000:0),zone),time:!hasTime||due.dateOnly||due.dayEnd?'':timeInZone(at,zone),
    minutes:minutes>0&&minutes<=1440&&hasTime&&!due.dateOnly?minutes:0,
    invalid:due.invalid||!!duration&&(!Number.isInteger(minutes)||minutes<=0||minutes>1440)};
}
