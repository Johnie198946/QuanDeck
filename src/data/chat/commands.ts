import {workspaceContinuation} from '../requestMethods';
import {routeRequest,discussionStage} from '../requestRouting';
import {toolLabels,toolGroups,type Tool,type ToolCall,type Origin,type ChatTurn,type Query} from './catalog';
import {reportRange} from '../workReport';
import {settingsFor,noChange} from './settings';
import {usesVaultSources,namedRows,periodFor,todayIn,quoted,historyWording,referenceIntent,summaryIntent,scheduleDraft,classify,continuesQuery,projectFollowUp} from './query';
import {chatBranches,type WorkspaceData} from '../projections/chatSources';
import {startsFlightRequest,isFlightQuery} from '../receiptFlightResults';
import {noteFormats} from '../studioIntents';
import {answerDraft} from './drafts';
import {hasSecret,localPrefix,isLocalOnly} from './privacy';
import {dispatchRequest,intentText,newProject,projectWithGoal,usesPriorMaterial,wantsDocument,type ChatChannel} from './channels';

const launch=/^(?:帮我|请问|请你?|给我|麻烦|替我|我要|我想|可以|能不能|能否|一下|\s)*(?:打开|带我去|跳转到|进入|切换到|转到|前往|调出|启动|去看|去|查看一下)/u;
const bodyStart=(s:string)=>s.replace(/^(?:[：:\s，,]|叫做?|名为|题为|内容是|标题是|为|一下|一个|一条|一篇)+/u,'').trim();
const strip=(s:string)=>bodyStart(s).replace(/[。！？]$/,'').trim();
const names: [Tool,RegExp][]=[
  ['memory',/项目记忆|项目台账|任务台账|协作黑板|复盘经验|方向与规范/],
  ['editProject',/项目设置|编辑项目|修改项目|归档项目|删除项目|项目截止日期|项目负责人|项目目标/],
  ['discussion',/项目对话|项目分析|项目讨论|项目聊天/],
  ['materials',/资料收藏|项目收藏|项目资料|上传资料|添加资料/],
  ['planning',/任务计划|里程碑|前置任务|排期|项目规划|任务依赖|子项目|项目计划/],
  ['outcome',/成果笔记|整理成果|项目成果|项目空间|旅行攻略|项目跟进|项目风险|出版/],
  ['recap',/昨日总结|昨天的总结/],['reports',/工作汇报|日报|周报|月报|工作报告/],
  ['progress',/写进展|项目进展|任务进展/],['inbox',/收件箱/],
  ['outcomes',/成果库|我的成果|日程成果/],['gantt',/甘特图/],['board',/看板/],['tasks',/任务管理|任务列表|全部任务/],
  ['schedule',/日程|日历|待办/],['travel',/规划旅行|旅行计划/],['card',/一句话成卡|做卡片/],
  ['experiences',/经验|偏好库|方法库/],['notes',/帮你记|笔记库|笔记列表/],['projects',/帮你管|项目管理|我的项目|项目列表/],
  ['ideas',/帮你想|画布|工作流|思路/],['monitor',/帮你盯|执行监控/],['search',/帮你找|全局搜索/],['home',/首页|主页面/],
];
export const projectTools:Tool[]=['editProject','memory','discussion','materials','planning','outcome','pin','unpin'];
export const noteTools:Tool[]=['viewNote','deleteNote','append','rename','star','unstar','collect','tripDates','tripIdea'];
const editSchedule=/改[一改下]*日程|调整日程|编辑日程|改期待办|修改待办|(?:待办|日程|提醒).{0,40}(?:推迟|延后|提前|改到|移到|换到|改成|改为|改期)/u;
const addSchedule=/提醒我|(?:帮我|给我)(?:明天|后天|今天|周[一二三四五六日]|下周).{0,16}提醒|(?:建|新增|创建|添加|加个|安排|设置|设定|定个|写入|加入|加到|放到|记到|排[进入到]).{0,18}(?:待办|提醒|日程|日历)|^(?:待办|日程|提醒)[：:]/u;
const newTask=/(?:新建|创建|添加|新增|建|派发|发|派|布置)(?:一个|个|一项|条|一条)?(?:项目|新|个人)?任务/u;
const newNote=/(?:新建|创建|添加|新增|建|写)(?:一篇|个|条|一条|一份|一个)?(?:工作|新|灵感|工作汇报|研究报告)?笔记|(?:新建|创建|写|做|准备)(?:一篇|一份|个|一个)?研究报告|(?:保存|存|记|写)(?:到|进|入)帮你记(?:里面|里|中)?|(?:保存|存|记|写|整理)(?:为|成|到|入)(?:一篇|新)?(?:灵感|工作汇报|研究报告)?笔记|^(?:请|帮我|麻烦)*(?:记下灵感|记下|记一下|记录一下|记一条|记录[：:])/u;
const updating=/(?:记录|新增|追加|填写|写|更新|同步|补充)(?:一下|一条|任务|工作|项目|我的)?进展/u;
const newTrip=/(?:规划|设计|策划|制定|安排|新建|创建|写|做).{0,22}(?:旅行|旅游|行程|攻略)|想去.{1,24}(?:旅行|游玩|旅游|玩|度假|几天)/u;
// Mentioning an undecided flight is common in a trip brief. A search verb
// from another sentence (e.g. "找几个景点") is not a flight search.
function tripBriefRequest(s:string){
  if(referenceIntent(s)||startsFlightRequest.test(s))return false;
  const severalDays=/[一二三四五六七八九十两\d]+\s*(?:天|晚|日游|日行程)|多日游/u.test(s);
  const wants=/想(?:去|玩|逛|看|拍|泡|体验)|找[找点些个一]+.{0,14}(?:地方|景点|灵感|机位)|留.{0,10}(?:逛|购物)|自由行|旅行手册|每天的路线|景点|自驾游/u.test(s);
  const undecided=/(?:机票|航班|往返|去程|回程).{0,4}(?:待定|未定|暂定|未订|没订|没买|还没|先按|暂按|不查|不用查)|(?:没订|不查|不订|还没买)(?:机票|航班)/u.test(s);
  return severalDays&&wants||newTrip.test(s)&&(undecided||wants)||undecided&&wants;
}
const reuseTool=/^(?:请|帮我)*(?:用|按|根据)刚才的(?:参考|建议|回答|记录)(?:来)?(规划旅行|做成卡片)[。！]?$/u;
export function toolFor(s:string):Tool|undefined{
  // Ignore verbs embedded in quoted note, project and task names.
  s=s.replace(/[「《“"][^」》”"\n]+[」》”"]/gu,'《标题》');
  if(projectWithGoal.test(s)&&!noChange.test(s))return 'project';
  const reuse=s.match(reuseTool);
  if(reuse)return reuse[1]==='规划旅行'?'travel':'card';
  if(launch.test(s)){
    const label=s.replace(launch,'').replace(/[。！]$/u,'').trim();
    const exact=(Object.keys(toolLabels) as Tool[]).find(tool=>toolLabels[tool]===label);
    if(exact)return exact;
  }
  if(tripBriefRequest(s)&&!newTask.test(s)&&!addSchedule.test(s))return 'travel';
  if(isFlightQuery(s)&&!referenceIntent(s)&&!/记录|旧的|已保存|以前|收藏|原来的|去年|上周|历史|汇报|总结|笔记|日程|提醒我/.test(s)
    &&/查|搜|找|预订|预定|订机票|航班搜索|买.{0,12}机票|看.{0,18}航班/.test(s))return 'flights';
  if(!noChange.test(s)&&!newTask.test(s)&&/排期|里程碑|优先级|开始日期|结束日期|前置任务/i.test(s)&&
    /^(?:任务排期|调整排期)$|(?:设置|查看|打开|安排|修改|调整|取消|移除|更改|编辑|设为|设成|改为|改到|设成|改成).{0,50}(?:任务|里程碑|排期|优先级|前置任务)|(?:任务|里程碑|排期|优先级).{0,55}(?:调到|改到|调整|设为|改为|设成|改成)|给.{0,45}排期/.test(s))return 'scheduleTask';
  if(/(?:带入|保存到|放到|转为|写进|写入|存入|填入)(?:工作汇报|周报|日报|月报)/u.test(s)&&!noChange.test(s))return 'reports';
  if(launch.test(s)){
    if(/任务详情|任务[《「“"]|[》」”"]的?任务/.test(s))return 'taskDetail';
    if(/笔记[《「“"]|[》」”"]的?笔记/.test(s))return 'viewNote';
    const item=names.find(([,pattern])=>pattern.test(s));
    if(item)return item[0];
  }
  if(noChange.test(s))return;
  if(/(?:重开|重新打开|恢复|取消完成).{0,35}(?:日程|待办)|(?:待办|日程).{0,30}(?:重开|改为未完成|取消完成)/.test(s))return 'undoSchedule';
  if(/(?:把|将|标记).{0,35}(?:待办|日程).{0,30}(?:完成|勾掉)|(?:完成|勾选|勾掉)(?:这条|这项|这个|一下)?(?:日程|待办)/.test(s)&&!/(?:已经|已完成的|有哪些|多少|[？?]$)/.test(s))return 'finishSchedule';
  // Dispatch needs an agent or a task target. A handoff described in a draft
  // is not itself a request to run a task.
  if(dispatchRequest.test(s))return 'dispatch';
  if(/任务.{0,45}(?:设|改|标记|标)(?:为|成)已完成/.test(s))return 'taskDetail';
  if(/(?:关闭|完成|重开|重新打开|验收|修改|编辑|查看详情|归档|退回|删除|恢复|跟进|审核|更换负责人)(?:这个|这项|这个项目的)?任务(?!排期|进展)|任务.{0,36}(?:修改为|改为完成|标为完成|标记为完成|标记完成|重新打开|重开|退回|验收|修改交付|更换负责人)/u.test(s)&&!/已完成|完成了|完成的|未完成|哪些|多少|是否|如何|怎么|总结|[?？]$/.test(s))return 'taskDetail';
  if(editSchedule.test(s))return 'editSchedule';
  if(addSchedule.test(s))return 'addSchedule';
  if(/(?:取消|解除|移除|不再)固定.{0,14}项目|取消置顶项目/.test(s))return 'unpin';
  if(/固定项目|置顶项目|项目.{0,30}(?:置顶|固定到首页)/.test(s))return 'pin';
  if(/(?:修改|调整|更改|配置|设置|归档|删除|编辑|重命名).{0,26}项目(?:设置|名称|目标|截止日期|负责人|颜色|模板|$)|项目.{0,36}(?:修改|重命名|改名|改为|改成|设为|设置|归档|删除)|(?:项目名称|项目截止日期|项目负责人|项目目标).{0,14}(?:改|换|变)/.test(s))return 'editProject';
  if(/(?:修改|更改|调整|变更|改一下).{0,16}(?:出发日期|行程日期|旅行条件|旅行日期|同行人|出发日)/.test(s))return 'tripDates';
  if(/(?:添加到|放到|加入|加到)(?:我的)?想去/.test(s))return 'tripIdea';
  if(/(?:收藏|保存|收进|添加)到.{0,24}项目|把.{0,20}笔记.{0,18}收藏到/.test(s))return 'collect';
  if(/(?:删除|移除)(?:这篇|这条|该|我的|一篇)?(?:笔记|《)|(?:笔记|《.+》).{0,16}(?:删除|删掉)/.test(s))return 'deleteNote';
  if(/取消收藏.{0,20}笔记|取消收藏《|取消星标/.test(s))return 'unstar';
  if(/(?:收藏|星标)(?:这篇|这条|一下|我的)?(?:笔记|《)|笔记.{1,30}(?:加星|标星)/.test(s))return 'star';
  if(/重命名.{0,30}笔记|(?:笔记|《.+》).{0,26}(?:改名|重命名|标题改)|修改笔记标题/.test(s))return 'rename';
  if(/追加到.{0,30}笔记|(?:笔记|《.+》).{0,50}(?:追加|补上|补充|加上|添上)|(?:追加|补充).{0,24}《/.test(s))return 'append';
  if(newTask.test(s))return 'task';
  if(newProject.test(s))return 'project';
  if(updating.test(s))return 'progress';
  if(newNote.test(s))return 'note';
  if(/生成.{0,8}卡片|一句话成卡|做成卡片/.test(s))return 'card';
  if(newTrip.test(s)&&!referenceIntent(s))return 'travel';
  if(/^(?:项目设置|项目记忆|任务计划|资料收藏|成果笔记|项目对话|工作汇报|任务管理|任务看板|甘特图|笔记库|首页|帮你记|帮你管|项目管理|帮你盯|帮你想|帮你找|收件箱|我的日程)$/u.test(s))return names.find(([,pattern])=>pattern.test(s))?.[0];
}
const aliases:Partial<Record<Tool,string>>={
  profile:'用户名 名字 头像 日志 动画',notifications:'桌面通知 免打扰',library:'Obsidian 索引 自动保存',
  data:'备份 导出 恢复 缓存 归档 清理',maps:'位置 路线插画 密钥 Google',agents:'默认助手 模型 浏览器 Codex Claude DeepSeek Antigravity WorkBuddy 连接',permissions:'审批 端外摘录 访问权限',
  flights:'机票 飞机 订票',travel:'旅游 行程 攻略',schedule:'日历 待办 时间表',reports:'总结 日报 周报 月报 工作报告',
  progress:'记录进度',taskDetail:'完成任务 修改任务 重开任务 交付 验收',planning:'任务依赖 里程碑 子项目',scheduleTask:'优先级 前置任务',
  outcome:'项目管理 项目跟进 成果模板',note:noteFormats.join(' '),materials:'文件 附件 素材',projects:'项目列表',monitor:'监控 提醒',notes:'全部笔记',
};
export function matchingTools(input:string){
  const value=input.toLocaleLowerCase().replace(/\s/g,'');
  const matches=new Set<Tool>();
  for(const group of toolGroups)for(const tool of group.tools){
    const words=[group.label,toolLabels[tool],aliases[tool]||''];
    if(words.some(s=>s.toLocaleLowerCase().replace(/\s/g,'').includes(value)))matches.add(tool);
  }
  if(value&&!matches.size){
    const tool=toolFor(value);
    if(tool)matches.add(tool);
    for(const section of settingsFor(value))matches.add(section);
  }
  return matches;
}
export type ConversationArea='note'|'project'|'task';
export const capabilities=/^(?:你(?:都)?能做什么|你(?:有|能用)哪些功能|全部功能|列出(?:所有|全部)?功能|查看全部功能)[?？。]?$/u;
export {isLocalOnly} from './privacy';
export function requiresLocalHandling(text:string){
  const value=text.trim();
  return isLocalOnly(value)||hasSecret(value)||!!settingsFor(value).length||capabilities.test(value);
}
function keepNativeRequest(text:string){
  const instruction=text.replace(/[「《“"][^」》”"\n]+[」》”"]/gu,' ');
  if(/^(?:请|帮我|请你|麻烦|继续|再|给我|先|把|将)*(?:翻译|润色|改写|校对|排版|改个说法|优化这|续写|导读|帮忙修改|找真实配图)/u.test(instruction)&&
    !/根据(?:我|以前|之前|过往)|历史(?:项目|记录)|参考(?:以前|过往|历史)/u.test(instruction))return true;
  if(/(?:改成|改为|替换为|翻译成|翻译为|写成|调整|改一下|删去|去掉|补充|完善|修改|更新|优化|移动|增加|插入).{0,20}(?:布局|标题样式|字号|颜色|配色|版式|标点|原文|选段|措辞|字体|行距|表格|背景图|配图|引用格式|脚注|组件|图标|文案|截图|代码|这段|这页|这一版|交付物|上一版)/u.test(instruction))return true;
  return /^(?:请|帮我|再|继续|先)*(?:按|根据|照着)(?:这些|刚才的|我的|所选|这条)?(?:批注|修改意见|截图|标注|反馈|评审意见).{0,32}(?:调整|修改|重新|补充|完善)/u.test(instruction);
}
export function workspaceIntent(text:string,area:ConversationArea,selected:boolean,previous?:ChatTurn,wasLocal=false,channel?:ChatChannel,projectId?:string){
  const raw=text.trim(),question=raw.replace(localPrefix,'').trim();
  const local=raw!==question;
  if(!local&&!selected&&!requiresLocalHandling(raw)&&workspaceContinuation(question,previous,channel))
    return {text:question,localOnly:wasLocal};
  if(!local&&!selected&&!hasSecret(raw)&&!/^\/(?:chat|工作台)\s/iu.test(raw)&&keepNativeRequest(raw))return;
  const follow=!!previous?.reply?.query&&continuesQuery(question);
  if(projectId&&!selected&&!local&&!(follow&&wasLocal)&&!requiresLocalHandling(raw)&&projectFollowUp(question)&&!toolFor(question))return;
  if(local||selected||follow||routesToWorkspace(question,area,channel))return {text:question||'查看全部功能',localOnly:local||wasLocal&&(selected||follow)};
}
// Only for classification. A traveller asking how to get there is not
// asking the Agent to read their past notes. Keep any separate history
// clause intact and always send the original question to the selected Agent.
export function directionReading(text:string){
  return text.replace(/过去(?=\s*(?:具体|大概|大约|一般|得|还要|需要|要)?\s*(?:怎么走|怎么坐|怎么搭|怎么换乘|如何走|多久|多远|几分钟|多少分钟|多长时间|几公里|多少钱))/gu,'到那边')
    .replace(/(怎么|怎样|如何|步行|徒步|走路|骑车|骑行|打车|开车|自驾|坐车|搭车|乘车|公交|地铁|坐火车|坐巴士|从[^，,。！？?!\n]{0,15}(?:站|机场|码头|旅馆|酒店))\s*过去(?=$|[，,。？！?!、;\s]|(?:方便|可行|安全吗|合适|来得及|赶得上|行吗|能|还|再|多少|大约|看雪|拍|玩|吗|呢))/gu,'$1到那边');
}
export function routesToWorkspace(text:string,area:ConversationArea,selected?:ChatChannel){
  const s=historyWording(directionReading(text.trim()));
  if(!s)return false;
  if(capabilities.test(s)||localPrefix.test(s))return true;
  if(/^\/(?:chat|工作台)\s/iu.test(s)||hasSecret(s))return true;
  if(keepNativeRequest(s))return false;
  if(settingsFor(s).length)return true;
  // A supplied title and body are a note command. Keep its confirmation card.
  if(newNote.test(s)&&quoted(s).length&&/(?:内容|正文)(?:是|为|[：:])/.test(s))return true;
  const intent=intentText(s),route=routeRequest(s,selected),channel=route.channel;
  const writing=channel&&channel!=='travel';
  const fromRecords=referenceIntent(intent)||/今天|昨天|(?:本|上|这|下)[周月季年]|最近|工作记录|在项目中|所有项目/.test(intent);
  if(!/(?:新建|创建|保存|存入|写进|填入|写入|记下|添加|放入|派发|提醒我|打开)/.test(intent)){
    if(discussionStage(route.stage)&&usesVaultSources(s))return true;
    if(discussionStage(route.stage)&&!fromRecords&&!/知识库|项目资料|项目数据|工作台/.test(intent))return false;
    if(writing&&wantsDocument(s)&&(usesPriorMaterial(s)&&!referenceIntent(intent)||!fromRecords&&(channel!=='briefing'||/[：:，,\n]/.test(s))))return false;
    if(channel==='research'&&!fromRecords&&!/笔记|附件|任务(?!管理(?:系统|软件|工具))|知识库|项目资料|项目进度|项目风险/.test(intent))return false;
    if(!fromRecords&&isFlightQuery(s)&&!isFlightQuery(intent)&&!newTask.test(s)&&!addSchedule.test(s))return false;
  }
  if(summaryIntent(intent)||/跨项目|全局搜索|帮你[管记盯想找]|(?:之前|以前|历史|上周|昨天|最近|所有|全部|今天|明天|我的).{0,16}(?:笔记|记录|日程|待办|项目进度|工作总结|工作情况|做了什么|对话|有哪些任务)/u.test(s))return true;
  if(referenceIntent(s)&&/(?:参考|结合|过去|借鉴|复用|根据|查找|查查|找找|搜一下|帮我找|以往的|历史数据|历史记录)/.test(s))return true;
  if(area!=='project'&&tripBriefRequest(s)&&!newTask.test(s)&&!addSchedule.test(s))return false;
  const kind=classify(intent||s);
  if(/(?:这篇|今[日天]|后天|下周|上周|明天|前天|昨天|当[前天]|这[个项条](?:项目|任务)|本项目|该项目|我的|所有|全部|最近|我已完成).{0,16}(?:有哪些|有什么|日程|工作记录|任务列表|的任务|项目列表|待办|项目资料|有哪些笔记|进展记录|附件|笔记里|笔记中)/.test(s))return true;
  if(/(?:查找|搜索|检索|请展开|查看).{0,32}(?:第[一二三四五六七八九十\d]+条来源|[《「“"]|本机|工作台|附件)/.test(s))return true;
  if(/(?:我|请|帮我)?(?:在)?(?:附件|笔记库|本地知识库|项目资料)(?:中|内|里)?(?:查找|搜|检索)|^收藏的笔记$|^我的笔记$|(?:我|本机)?(?:都)?有(?:哪些|多少|什么)(?:篇|条|个)?(?:笔记|项目|记录|日程|待办|任务|资料|附件)|我已完成的任务/.test(s))return true;
  if(kind==='search'&&/^(?:请|帮我|请你|麻烦|给我)*(?:查找|搜索|检索|搜一下|找一下)/u.test(s)&&
    !/全网|联网|网上|网站|网页|官网|最新|实时|https?:|网络资料|新闻|价格|图片|照片/.test(s))return true;
  // A selection may discuss a calendar feature without asking for the user's calendar.
  if(kind==='agenda'&&!newTrip.test(s)&&(
    /^(?:日程|待办|日历)(?:表|列表|清单)?[?？。]?$|查(?:下|一?查|一下|看|询)?|看看|列出|找出|显示|梳理|回顾|核对|有哪些|有什么|有何安排|有多少|还有|安排了什么|有没有|有会吗|有什么会|[今明]天(?:要)?做什么/u.test(s)||
    /(?:[这本上下]个?[周月]|周[一二三四五六日天]|[0-9]{1,2}[月日号]|逾期|未完成|已完成|到期|过期|最近|未来|我的|所有|全部).{0,12}(?:待办|日程|日历)|(?:日程|待办|日历)(?:表|清单)?(?:里|上|中|还有|都|有|剩|列表|情况)/u.test(s)
  ))return true;
  if(kind==='collection'||['history','files','vault','monitor'].includes(kind)&&!newTrip.test(s)&&/记录|笔记|汇报|周报|月报|日程|待办|我的|收藏夹|收件箱|任务列表|以前|附件|日历|安排了什么/.test(s))return true;
  if(kind==='annotations'||kind==='checklist'||kind==='travel'&&referenceIntent(s))return true;
  if(/(?:帮我|请|我)?(?:搜|搜索|查找|看看|查一下|找找|列出|查询|查看).{0,24}(?:项目列表|资料库|我的项目|工作记录|过往|经验库|历史|笔记|知识库|日程|最近的工作|已保存的|以前的|收藏夹|收件箱|任务列表)/.test(s))return true;
  if(['tasks','projects','memory'].includes(kind)&&/(?:哪些|多少|列表|项目|打开|工作台|任务汇总)/.test(s)&&/(?:查|看|找|搜|记录里|几条|有哪些|多少|怎么样|吗|[?？]$)/.test(s))return true;
  if(kind==='management'&&!toolFor(s))return true;
  if(/(?:查|查看|哪些|今天|明天|上周|所有|全局|帮我找|给我列).{0,26}(?:日程|收件箱|待办|笔记库|验收|工作汇报)/.test(s))return true;
  if(/(?:上次|以往|以前|之前|去年|过去|我有|历史|去过|我记过).{0,24}(?:行程|旅行|聊过|说过|工作|任务|项目|资料|去过|住过)/.test(s))return true;
  const tool=toolFor(s);
  // Explicit writing, scheduling and continuation tools keep their original context.
  if(!tool)return false;
  if(tool==='travel'||tool==='card')return launch.test(s)||reuseTool.test(s);
  if(area==='project'&&['task','progress','collect','append'].includes(tool))return false;
  if(area==='note'&&['progress','append','collect','rename'].includes(tool)&&!quoted(s).length&&tool!=='rename')return false;
  return true;
}
export function localCommand(text:string,origin:Origin|undefined,previous?:ChatTurn,now=new Date()):ToolCall|undefined{
  const tool=toolFor(text);
  if(!tool||!(tool in toolLabels))return;
  const q=quoted(text);
  const call:ToolCall={tool};
  const after=(re:RegExp)=>bodyStart(text.split(re).at(-1)||'');
  const refers=/上面|刚才|上条|这一版|这份|这个(?:回答|结果|总结)|上一个|这段|前面/.test(text);
  const last=previous?.reply&&(previous.reply.query&&previous.reply.total>0||previous.reply.provider)?answerDraft(previous.reply):undefined;
  if(tool==='reports'){
    if(refers&&last&&previous?.reply?.query?.kind==='summary'&&!launch.test(text)){
      const report=reportWithDraft(previous.reply.query,last,todayIn(now.getTime()));
      if(!report)throw Error('这份总结跨越了多个汇报周期。可以先存为笔记，或指定日、周、月重新总结。');
      return report;
    }
    const period=periodFor(text,todayIn(now.getTime()));
    return {tool,date:period?.start,period:reportPeriod({kind:'summary',text,period})};
  }
  if(tool==='scheduleTask'){
    const plan:NonNullable<ToolCall['plan']>={};
    const priority=text.match(/(?:优先级|优先|调整为|改到|设为|改成|改为).{0,6}(P[0-5])\b/iu)?.[1];
    if(priority)plan.priority=priority.toUpperCase() as typeof plan.priority;
    if(/里程碑/.test(text)&&/设|取消|去掉|改成|改为|移除/.test(text))plan.milestone=!/取消|去掉|移除/.test(text);
    const date=periodFor(text.replace(/[「《“"][^」》”"]+[」》”"]/g,''),todayIn(now.getTime()));
    if(date&&date.start!==date.end&&/排期|开始|到|至/.test(text)){plan.start=date.start;plan.end=date.end}
    else if(date&&date.start===date.end){
      if(/开始|开工/.test(text))plan.start=date.start;
      else if(/结束|截止|排期/.test(text))plan.end=date.end;
    }
    return {tool,plan};
  }
  if(tool==='flights'){
    const parts=text.split(/(?:回程|返程|回来|返回)/u);
    const date=periodFor(parts[0],todayIn(now.getTime()));
    const back=parts[1]?periodFor(parts[1],todayIn(now.getTime())):undefined;
    const returnTrip=/往返|来回|回程|返程/.test(text);
    return {tool,text,date:date&&(date.start===date.end||returnTrip&&/至|\d日到|—/.test(text))?date.start:'',
      returnDate:back&&back.start===back.end?back.start:returnTrip&&date&&date.start!==date.end&&/至|\d日到|—/.test(text)?date.end:''};
  }
  if(tool==='addSchedule'){
    const {invalid,...draft}=scheduleDraft(text,now);
    if(invalid)throw Error('请核对日程的日期、时间和时长。');
    return {tool,...draft};
  }
  if(['editSchedule','finishSchedule','undoSchedule'].includes(tool))return {tool,text};
  if(tool==='note'||tool==='card'){
    if(tool==='note'){
      const pattern=text.match(newNote)?.[0]||'';
      const format=noteFormats.find(kind=>pattern.includes(kind))||(/记下灵感/.test(text)?'灵感笔记':undefined);
      if(format)call.format=format;
    }
    const body=after(tool==='note'?newNote:/一句话成卡|生成卡片|做成卡片/);
    call.text=(refers||!body&&/保存为|存成|写入|记到|存为|存到帮你记/.test(text))&&last?last:body||undefined;
    if(tool==='note'&&q.length&&body.includes(q[0])){
      const parts=body.match(/^(?:标题(?:为|是)?|叫|名为)?[《「“"]([^》」”"]+)[》」”"](?:[：:，,。\s]+(?:内容(?:是|为)?[：:]?)?(.+))?$/su);
      if(parts){call.title=parts[1];call.text=parts[2]?.trim()||undefined}
    }
  }
  if(tool==='editProject'){
    for(const clause of text.split(/[，,；;\n]|并(?:且)?(?=把|将|改|调|目标|截止|负责人)/u)){
      const parts=clause.match(/(?:改名|重命名|调整|修改|更改|改|换|设|定)(?:为|成|到|是)[：:\s]*(.+)$/u);
      if(!parts)continue;
      const key=clause.slice(0,parts.index!),value=quoted(parts[1])[0]||strip(parts[1]);
      if(/负责人/.test(key))call.ownerName=value;
      else if(/目标|描述/.test(key))call.text=value;
      else if(/截止|交付日期/.test(key)){
        const period=periodFor(value,todayIn(now.getTime()));
        if(period?.start===period?.end)call.deadline=period?.start;
      }else if(/名称|名字|改名|重命名/.test(key+parts[0].slice(0,3)))call.title=value;
    }
  }
  if(tool==='project'){
    const command=newProject.exec(text);
    const body=command?bodyStart(text.slice(command.index+command[0].length)):'';
    const [name,goal]=body.split(/[，,。；;\n]\s*(?:目标|用来|内容|希望)?(?:是|为)?[：:\s]*([\s\S]*)/u);
    call.title=quoted(name)[0]||strip(name);
    call.text=goal;
  }
  if(tool==='task'){
    const title=strip(after(newTask));
    call.title=title.replace(/^(?:在|到|给)?[《「“"]|[》」”"]$/g,'').slice(0,120);
    if(refers&&last)call.text=last;
  }
  if(tool==='progress')call.text=after(updating);
  if(tool==='append')call.text=refers&&last?last:after(/(?:追加|补上|补充|加上|添上)(?:如下内容|以下内容|一段|一句)?/);
  if(tool==='rename'){
    const title=after(/(?:改名|重命名|标题改|标题)(?:为|成)?/);
    call.title=q[1]||quoted(title)[0]||title;
  }
  if(tool==='tripIdea')call.text=q.at(-1)||strip(text.replace(/(?:请|帮我|把|将|添加到|放到|加入|加到|我的|想去清单|想去)/gu,''));
  if(tool==='search')call.text=q[0]||after(/帮你找|全局搜索/);
  if(tool==='travel'||tool==='tripDates')call.text=refers&&previous?previous.question:launch.test(text)?'':text;
  if(origin?.noteId&&noteTools.includes(tool)&&!q.length&&
     (!['tripDates','tripIdea'].includes(tool)||/这篇|这次|当前|这里|本次|这个行程/.test(text)))call.noteId=origin.noteId;
  return call;
}
/** Split what to look up from the new object name, so a target title cannot narrow the historical search. */
export function sourceRequest(text:string,call:ToolCall){
  const index=call.tool==='note'?text.search(newNote):call.tool==='project'?text.search(newProject):
    call.tool==='task'?text.search(newTask):call.tool==='append'?text.search(/追加|补上|补充|加上/):-1;
  if(index<1)return;
  const from=text.slice(0,index).replace(/^(?:帮我|请|把|将)+|(?:然后|并且|并|再|用来|为我|帮我|[，,。\s])+$/gu,'');
  if(!from||/刚才|上一个|这段|这个(?:回答|总结|结果)|这份(?:总结|回答|报告)|上面/.test(from))return;
  if(call.tool==='note'&&text.slice(index).startsWith('整理')&&/工作|项目进展|做过的事情/.test(from))return '总结'+from;
  if(summaryIntent(from)||referenceIntent(from)||/搜[索一下]|查找|整理|总结|根据|基于|参考|归纳|提炼/.test(from))return from;
}
export function bindCall(call:ToolCall,text:string,origin:Origin|undefined,data:WorkspaceData):ToolCall{
  const target=call.tool==='rename'?text.split(/(?:改名|重命名|标题改|修改笔记标题)(?:为|成)/)[0]:
    call.tool==='append'?text.split(/(?:追加|补充|加上|添上)(?!到)/)[0]||text:
    call.tool==='editProject'?text.split(/(?:改名|重命名|改|改动|设)(?:为|成|到)/)[0]:
    call.tool==='task'?text.split(newTask)[0]:text;
  const namedProjects=namedRows(data.projects,s=>s.project.name,target);
  const notes=namedRows(data.library.notes,n=>n.title,target);
  const out={...call};
  if(!out.projectId&&(projectTools.includes(call.tool)||['task','progress','collect','taskDetail','dispatch','scheduleTask'].includes(call.tool))){
    if(namedProjects.length===1)out.projectId=namedProjects[0].project.id;
    else if(!namedProjects.length&&origin?.projectId&&(!quoted(target).length||!projectTools.includes(call.tool)&&!/项目[《「“"]/.test(target))&&data.projects.some(s=>s.project.id===origin.projectId))out.projectId=origin.projectId;
  }
  if(!out.taskId&&['taskDetail','dispatch','progress','scheduleTask'].includes(call.tool)){
    const tasks=chatBranches(data.projects,out.projectId).filter(t=>call.tool!=='progress'||!t.itemId);
    const matches=namedRows(tasks,t=>t.title,text);
    if(matches.length===1){
      const {taskId,itemId,projectId}=matches[0];
      Object.assign(out,{taskId,itemId,projectId});
    }else if(!matches.length&&origin?.taskId&&out.projectId===origin.projectId&&!quoted(target).length){
      const task=tasks.find(t=>t.taskId===origin.taskId&&t.itemId===origin.itemId);
      if(task)Object.assign(out,{taskId:task.taskId,itemId:task.itemId});
    }
  }
  if(noteTools.includes(call.tool)){
    const note=call.noteId?data.library.notes.find(n=>n.id===call.noteId):notes.length===1?notes[0]:undefined;
    if(note){out.noteId=note.id;out.expectedRevision=note.revision}
  }
  return out;
}
export function reportPeriod(query:Query):'day'|'week'|'month'{
  const range=query.period;
  if(/日报/.test(query.text))return 'day';
  if(/月报|上个?月|本月|这个月|季度|年报/.test(query.text))return 'month';
  if(/周报|周|星期/.test(query.text))return 'week';
  if(!range||range.start===range.end)return 'day';
  return Date.parse(range.end)-Date.parse(range.start)>6*86400000?'month':'week';
}
export function reportWithDraft(query:Query,text:string,today=todayIn()):ToolCall|undefined{
  if(query.kind!=='summary'||!query.period||query.focus?.length||!text)return;
  const {start,end}=query.period;
  const period=reportPeriod(query);
  const full=reportRange(start,period);
  if(full.start!==start||end!==full.end&&!(end===today&&end<full.end))return;
  return {tool:'reports',period,date:start,reportDraft:text};
}
export function suggestedTools(query:Query):ToolCall[]{
  if(query.missingProject)return [{tool:'projects'}];
  if(query.parts)return query.parts.flatMap(suggestedTools);
  const tools:Partial<Record<Query['kind'],Tool[]>>={
    management:['planning','outcome','task'],
    summary:['reports'],agenda:['addSchedule','schedule'],tasks:['task','progress','tasks'],projects:['project','projects'],
    annotations:['viewNote'],checklist:['tasks','addSchedule'],notes:['note','notes'],travel:['travel'],monitor:['monitor','inbox'],history:['reports','notes'],memory:['experiences','memory'],
    ideas:['ideas'],results:['outcomes'],collection:['materials'],vault:['library'],discussions:['discussion'],overview:['schedule','tasks','reports'],
  };
  return (tools[query.kind]||[]).map(tool=>({tool,
    ...(tool==='travel'?{text:query.text}:{}),...(tool==='reports'?{date:query.period?.start,period:reportPeriod(query)}:{}),
    ...(query.projectIds?.length===1&&{projectId:query.projectIds[0]})}));
}
