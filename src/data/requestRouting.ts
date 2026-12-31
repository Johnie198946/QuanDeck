import {slideTaskGuide} from './presentationOutline';
import {scheduleTitleFields} from './noteTodoDue';
import {suggestOutcomeTemplate} from './outcomeNoteTemplate';
import type {ChatChannel} from './chat/channels';
import type {EditionKind} from './workNote';

// Only the author's request participates. Never append a filename, OCR text,
// project title, a retrieved document or an Agent's suggestion to this string.
const reports=/研究报告|调研报告|分析报告|洞察报告|文献综述|研究笔记|决策简报|研究简报|research report|market research/iu;
const brief=/工作(?:总结|汇报|报告|小结|复盘)|业务汇报|项目汇报|阶段汇报|专项汇报|述职报告|管理层简报|[周月季年日]报|weekly report|(?:整理|改|写|做|转)成.{0,6}(?:汇报|简报)/iu;
const trip=/旅行规划|规划旅行|旅行计划|旅游计划|旅行手册|行程规划|游玩攻略/;
// “路线图” also names a business roadmap. Require trip context before
// treating an authored request for a route as an itinerary deliverable.
export function pointDirections(text:string){
  return /(?:公交|地铁|列车|步行|骑行|驾车|导航|换乘|通勤)(?:线路|路线)|[车机]站到|怎么走|如何去|哪条|路上有|沿途.{0,10}(?:推荐|玩什么|有什么)|仅查|只查/.test(text)&&
    !/(?:每天|每日|全程|逐日|整趟|填写.{0,6}行程|[一二两三四五六七八九十\d]+天)/u.test(text);
}
export function travelRouteOutput(text:string,inTrip=false){
  if(!/路线|线路|行程图/.test(text)||/产品路线|战略路线|技术路线|业务路线|发展路线|项目路线|研发路线|路线图.{0,8}(?:汇报|方案评审)|路线图模板|教程|翻译|润色|代码|界面设计/.test(text))return false;
  if(!inTrip&&!/(?:旅行|旅游|游玩|行程|出游|自驾|自由行|度假|游览|想去|出发|往返|[一二两三四五六七八九十\d]+\s*(?:天|日游|日行程|晚))/.test(text))return false;
  return /(?:输出|生成|规划|排出|设计|制定|给我|只给|只要|只画|画(?:出|个|一张)?|绘制|做一?份|安排).{0,28}(?:路线|线路|行程图)|(?:整趟|全程|旅行|旅游|每天|每日|这条|游玩|自驾|刚才的|上面的)(?:路线|线路).{0,6}(?:排好|做出来|输出|规划一下|给我|生成行程|填入行程)/.test(text)
    && !pointDirections(text);
}
const management=/项目管理|项目台账|项目跟进|项目计划|项目执行计划|项目方案|项目看板|项目甘特图|project management/iu;
export const switchTo=/(?:切换?[到为回]|换[到成回]|改[成为]|转(?:换)?[为成到]|整理[成为]|写[成为]|做[成为]|输出为|(?:写|做|准备|生成|起草)(?=一?[份篇页]|项目计划|研究报告|工作汇报|旅行规划)|按)(?:一?[份篇页]|一个|新的|[「“《\s])*/u;
const makeReport=/(?:写|做|开始|输出|起草|准备|生成|整理|撰写|编制|产出|给我|制作|形成|汇总|改成|改为|转(?:换)?[成为]).{0,44}(?:报告|简报|汇报|综述|周报|月报|日报|年报)|(?:write|draft|prepare|create).{0,36}report/iu;
const projectReview=/(?:项目|任务).{0,24}(?:阻塞|卡[点在住]|风险|依赖|进度|里程碑|延期|逾期|推进|负责人|优先级|分工)|(?:跟进|跟踪|推进|拆解|管理|风险|延期|逾期|阻塞).{0,16}(?:项目|任务)|里程碑|任务依赖|前置依赖/u;
const research=/(?:市场|竞品|行业|用户|产品|专题|可行性)(?:分析|调研|研究)|(?:调研|研究|分析|对比|比较|评估).{0,30}(?:市场|行业|趋势|竞品|数据|论文|文献|策略|定价|商业模式|(?:任务|项目)管理(?:系统|软件|工具))|竞品对比|竞争格局/u;

export const reportTopic=/汇报|简报|述职|路演|周报|月报|年报|复盘会|汇演|工作总结|进度报告|进展报告/u;
function namedChannel(text:string):ChatChannel|undefined{
  if(reports.test(text))return 'research';
  if(brief.test(text)||/^(?:给|向|面向)?.{0,8}(?:领导|老板|高层|董事会).{0,8}(?:汇报|简报)/u.test(text))return 'briefing';
  if(management.test(text))return 'management';
  if(trip.test(text))return 'travel';
}

/** Read the requested output before subject words such as 旅游 or 机票.
 * Quoted material, a rejected format and the old half of “把 X 改成 Y” are not commands. */
export function intentText(text:string,quote=' '){
  return text.trim().normalize('NFKC')
    .replace(/(?:\x60{3}|~{3})[\s\S]*?(?:\x60{3}|~{3}|$)|\x60[^\x60\n]*\x60/gu,quote)
    .replace(/^[ \t]*>[^\n]*|https?:\/\/[^\s，。]+/gimu,quote)
    .replace(/[《「“‘"][^》」”’"\n]+[》」”’"]/gu,quote)
    .replace(/(?:不要|不用|无需|别(?:再|查|做|写|看|给|找|推荐|生成)|不生成|不做|不想|先不|暂不|不需要|不使用|不参考|不读取|禁止)[^,。;!?\n]{0,32}?(?=,|。|;|!|\?|只|改成|换成|而是|$)/gu,'')
    .replace(/^[,\s。;!?]+/u,'');
}

// A planning brief can contain milestones. That fact alone is not a request
// to manage a project. A named target such as “项目计划” still takes priority.
export const planningTopic=/(?:明年|来年|下年度|下一年|年度|全年|业务|战略|市场|产品|品牌|营销).{0,18}(?:规划|重点|计划|目标|策略|怎么做|做什么|做啥|方案|材料|打法)|市场推广|年度规划|业务规划|路线图|商业计划|季度规划|市场计划|go[- ]to[- ]market|annual plan|roadmap/iu;
export const leadershipRequest=/(?:向|给|跟|面向).{0,8}(?:领导|老板|高层|经理|团队|上级|董事会).{0,12}(?:汇报|简报|述职|演示|pptx?|幻灯片)/iu;
const projectDraft=/(?:做|写|制作|起草|准备|生成|编制|整理成|改[成为]|转[成为]|给我|制定|输出|形成).{0,40}项目(?:管理|计划|看板|方案|执行计划)/u;
const publication=/(?:写|做|生成|输出|整理|改|转|给|起草|导出|形成|准备|制作).{0,45}(?:html|markdown|\.md\b|网页|演示稿)|(?:html|markdown|\.md\b|网页).{0,16}(?:报告|汇报|简报|项目计划)/iu;
const outline=/(?:只|仅|先|反复|一起|来回|讨论|修改|调整|确认|打磨|优化|梳理|拟定|出|列|给|写|做|整理|要|准备|起草|生成|输出).{0,16}(?:大纲|提纲)|(?:大纲|提纲).{0,8}(?:先|改|调整|讨论|确认)/u;
const framework=/(?:先|只)(?:和我|帮我|跟我|给我)?(?:理一?下|梳理|理清|聊聊?|说说?|讲讲?|了解|讨论|看看?|列出|给出?|问问?).{0,14}(?:思路|(?:解决|论证|大致)的?逻辑|(?<!开发|技术|前端|后端|软件|测试|应用|开源)框架)/u;
const slides=/(?:pptx?|power\s*point|幻灯片|演示文稿|演示胶片)/iu;
const makeSlides=/(?:做|写|制作|整理|起草|改成|改为|转成|转为|准备|生成|输出|设计|给我|需要|创建|产出|导出|打包|画|要一份).{0,36}(?:pptx?|power\s*point|幻灯片|演示文稿|演示胶片)|(?:pptx?|power\s*point|幻灯片|演示文稿|演示胶片)\s*(?:的\s*)?(?:大纲|提纲|纲要|页纲|逐页|每一?页|怎么排|排版|设计稿)/iu;
const example=/(?:怎么写|如何写|如何做|怎么做|写法|教程|例子|范文|语法|示例代码|生成器|打开|新建|保存到|模板[。!?]?$)/u;
// A negative instruction at the end limits the current deliverable. A
// rejected source format before a new command must not cancel that command.
const holdCopy=/(?:先不|暂不|不要|不用|无需|不必|别)(?:直接|马上|立刻|再)?(?:写|做|出|生成|起草|交付)?(?:整篇|全部|最终|完整)?(?:正文|全文|成稿|成品|报告|整稿|文稿)(?:[。！!？，,；;\s]|$)/u;
const noDraft=/(?:只|先)(?:要|看|列|讨论|梳理|给|聊).{0,5}(?:思路|建议|提纲|大纲)|(?:不要|不用|先不|暂不|无需|别|不必).{0,7}(?:写|起草|做|成稿|生成|全文|正文)/u;

export type DeliveryStage='answer'|'clarify'|'outline'|'presentation-outline'|'draft';
export type RequestRoute={
  channel?:ChatChannel;
  edition?:EditionKind;
  stage:DeliveryStage;
  via:'selected'|'target'|'subject'|'context'|'unspecified';
};
type Prior={channel?:ChatChannel;stage?:DeliveryStage};
export const outlineStage=(stage?:DeliveryStage)=>stage==='outline'||stage==='presentation-outline';
export const discussionStage=(stage?:DeliveryStage)=>outlineStage(stage)||stage==='clarify';

function targetChannel(text:string){
  const output=text.split(switchTo);
  for(let i=output.length-1;i>0;i--){
    const target=output[i].slice(0,36).split(/[,。;!?\n]/)[0];
    const named=namedChannel(target);
    if(named)return named;
    if(/^(?:汇报|述职|周报|简报)/u.test(target))return 'briefing';
  }
}

function subjectChannel(s:string):ChatChannel|undefined{
  if(!s)return;
  if(brief.test(s)&&!reports.test(s)||leadershipRequest.test(s))return 'briefing';
  if(reports.test(s)||research.test(s)||/横向对标|情景推演|趋势洞察|竞品对标/u.test(s))return 'research';
  if(management.test(s))return /总结|回顾|复盘/.test(s)?'briefing':'management';
  if(trip.test(s)||travelRouteOutput(s))return 'travel';
  if(planningTopic.test(s)&&!/旅行|旅游|行程|度假|出游|想去|自驾/u.test(s))return 'briefing';
  if(projectReview.test(s))return /总结|回顾|复盘/.test(s)?'briefing':'management';
  if(reportTopic.test(s)&&makeReport.test(s))return 'briefing';
  const suggestion=suggestOutcomeTemplate('',s);
  return suggestion==='notebook'?undefined:suggestion;
}

function wantsCopy(s:string){
  return (makeReport.test(s)||projectDraft.test(s))&&!example.test(s);
}

function manuscript(s:string,channel?:ChatChannel):EditionKind|undefined{
  if(!s||channel==='travel'||example.test(s))return;
  const html=publication.test(s);
  if(!wantsCopy(s)&&!html&&!/(?:做|写|起草|制定|生成|整理成|输出).{0,24}(?:项目方案|执行计划|汇报材料|述职材料|演示稿)/u.test(s))return;
  if(channel==='research')return 'study';
  if(channel)return channel;
  if(reportTopic.test(s)||/演示稿|述职材料/u.test(s))return 'briefing';
  if(/项目方案|执行计划|分工计划/.test(s))return 'management';
  if(html&&/报告|总结稿|演讲稿|发言稿/u.test(s))return 'briefing';
}

function competingTargets(s:string){
  const alternatives=s.split(/还是|或(?:者)?|二选一/u)
    .map(part=>namedChannel(part)??(planningTopic.test(part)||/(?:汇报|简报)[\s。!?]*$/u.test(part)?'briefing':undefined)).filter(Boolean);
  return new Set(alternatives).size>1;
}

// A presentation is an output form, not a fifth business channel. Only a
// request to produce one starts outline collaboration. Reading a .pptx or
// converting slides to a report must not activate the presentation workflow.
export function slideContent(text:string){
  const s=intentText(text);
  if(!s||publication.test(s)||/(?:如何|怎么|教程|脚本|插件|生成器|转换器|解释|提取|解析|示例代码|或者|还是)|(?:只|先)?读(?:取|一下)?(?:这|第)|(?:只|仅|先)(?!按|根据).{0,8}(?:大纲|提纲|思路|框架)|不(?:画|出).{0,8}图/u.test(s))return;
  if(s.match(/(?:第\s*[零一二两三四五六七八九十百\d]{1,4}\s*页|[这上下每]一?页|当前页|本页|逐页|封面页|末页|最后一页)/gu)?.length===1&&
    /(?:出|生成|画|制作|改成|做成|给|设计|要|补|重做).{0,32}svg|svg.{0,8}(?:画出来|发我|给我)/iu.test(s))return 'svg';
  if(/(?:逐页|每一?页|第\s*[零一二两三四五六七八九十百\d]{1,4}\s*页).{0,16}(?:文案|讲稿|内容|版式|布局|标题)/u.test(s)&&
    /(?:写|生成|出|给|做|设计|展开|整理|补齐|修改|细化)/u.test(s))return 'copy';
}

function presentation(s:string){
  if(!slides.test(s))return /(?:给|出|写|列|生成|整理|设计|做).{0,16}(?:逐页大纲|逐页提纲|逐页纲要|每页标题与文案)/u.test(s)&&!example.test(s);
  const clauses=s.split(/[,。;!?\n]/u);
  const producing=clauses.find(part=>slides.test(part)&&makeSlides.test(part));
  const requested=producing??s;
  if(/(?:如何|怎么)(?:制作|做|生成|设计|导出|使用)|教程|什么意思|怎么用|打不开|(?:读一下|解读|识别|看看|分析一下|提取|解析|总结|打开).{0,8}(?:这份|这个|现有|已有|上传的|这套|这张)?\s*(?:pptx?|幻灯片)/iu.test(requested))return false;
  if(/(?:开发|写|设计|实现|做).{0,10}(?:工具|脚本|插件|程序|软件|代码|系统).{0,20}(?:pptx?|幻灯片)|(?:pptx?|幻灯片).{0,15}(?:生成器|转换器|插件|工具|类库|软件|源码|脚本|代码|导出方案|生成功能|开发库|流程怎么|模板$)/iu.test(requested))return false;
  const tail=s.split(slides).at(-1)!;
  if(!/(?:先|仅|只).{0,8}(?:大纲|提纲)/u.test(requested)&&
    /(?:改成|转为|转成|整理成|写成|输出为|做成|生成|写一份).{0,20}(?:汇报|报告|计划|攻略|笔记|文档|摘要|清单|html|markdown)/iu.test(tail))return false;
  return !!producing||/(?:列出?|梳理|拟|改|给出?|细化|更新|整理|输出).{0,18}(?:大纲|提纲|纲要|逐页内容)/u.test(s)||
    /^(?:工作汇报|研究报告|项目计划)?\s*(?:pptx?|power\s*point|幻灯片|演示文稿)[!。]?$/iu.test(s);
}

// Check the unabridged request here. intentText strips negations for routing.
export function allowsSlideDraft(question:string){
  return !/(?:不想|暂不|先不|不用|不要|无需|不必|不许|禁止|别|不能|不需要|不得|不)(?:再|自动|直接|替我|帮我|给我|立即|现在|先|在笔记里|进行|去|做|新|\s){0,5}(?:建|创建|拆|分|开|添|加|改|写入|放入|保存|回填|落|另存|存储|插入|同步|动|更新)[^，,。？！!?\n]{0,5}(?:页|笔记|正文|文档|内容|草稿|稿子|PPT|演示文稿)|(?:只|仅)(?:在|给我|要|限)?(?:聊天|聊聊?|讨论|对话|说说|分析|提建议|给建议|返回文本|在这里)|(?:先|暂时)(?:讨论|聊聊|给建议)|(?:如何|怎么)(?:做|制作|设计|生成)|只发原话/iu.test(question)&&slideContent(question)!=='svg';
}
export function presentationInstruction(question:string){
  return question&&routeRequest(question).stage==='presentation-outline'&&slideContent(question)!=='svg'?slideTaskGuide:'';
}

const continueOutline=/(?:第.{1,4}页|大纲|提纲|纲要|页数|讲稿|逐页|页标题|一页|每页|这一版|这版|上一版|前一版|分节|受众|第.{1,4}章|增删页)|^(?:请|帮我|再|继续|先)*(?:改一?下|修改|调整|去掉|删除|合并|保留|压缩|缩短|扩充|加一|补充|展开|拆分|换成|改为|改成|精简)|^(?:继续|可以|确认|同意|通过|再来一版)[!。]?$/u;
const editSection=/(?:第\s*[零一二两三四五六七八九十百\d]{1,4}\s*[页章节]|[上这下]一?[页章节]|封面页|末页|结尾页|最后一页).{0,16}(?:改|删|增加|加|补|换|写|放|讲|合并|挪|调整|保留|设为|移到|突出)|(?:改|删|加|补|换|合并|调整|保留|重写|重做).{0,8}第\s*[零一二两三四五六七八九十百\d]{1,4}\s*[页章节]/u;
const newTopic=/另(?:一|外)|换个话题|重新开始|接下来聊|新话题|查.{0,10}(?:航班|机票|车票)|想去|打算去/u;
export function routeRequest(input:string,selected?:ChatChannel,prior?:Prior):RequestRoute{
  const s=intentText(input);
  const target=targetChannel(s);
  const subject=target??subjectChannel(s);
  const page=slideContent(input);
  const deck=presentation(s)||!!page&&(slides.test(s)||page==='svg'||prior?.stage==='presentation-outline');
  // A requested edit to one slide may mention a different business topic.
  // It does not convert the whole manuscript or open a second workflow.
  if(prior?.stage&&outlineStage(prior.stage)&&!publication.test(s)&&(!selected||selected===prior.channel)&&
    (editSection.test(s)&&!page||page&&prior.stage==='presentation-outline')&&!newTopic.test(s)&&!/(?:整篇|整份|全文|另写|另外写|单独写)/u.test(s))
    return {stage:prior.stage,channel:prior.channel,via:'context'};
  if(prior?.stage==='outline'&&prior.channel&&prior.channel!=='travel'&&(!selected||selected===prior.channel)&&
     !deck&&!target&&!newTopic.test(s)&&(!subject||subject===prior.channel)&&
     /(?:按(?:这份|这个|上版)?大纲|大纲.{0,4}(?:确认|定稿|通过)|继续|直接|现在|可以|请).{0,8}(?:写|出|扩写|起草|生成).{0,3}(?:全文|完整稿|成稿|正文)/u.test(s))
    return {channel:prior.channel,edition:prior.channel==='research'?'study':prior.channel,stage:'draft',via:'context'};
  const follows=outlineStage(prior?.stage)&&!!s&&continueOutline.test(s)&&!newTopic.test(s)&&
    !target&&!wantsCopy(s)&&!publication.test(s)&&(!selected||selected===prior?.channel)&&(!subject||subject===prior?.channel);
  const presentationOutline=deck||follows&&prior?.stage==='presentation-outline';
  const inherit=outlineStage(prior?.stage)&&!newTopic.test(s)&&(follows||publication.test(s)||page&&deck);
  const channel=selected??(presentationOutline&&!target&&(leadershipRequest.test(s)||/(?:工作|项目|业务)进展|董事会|管理层|向领导/u.test(s))?'briefing':subject)??(inherit?prior?.channel:undefined);
  const via=selected?'selected':target?'target':subject?'subject':inherit?'context':'unspecified';
  if(!selected&&competingTargets(s))return {stage:'clarify',via:'unspecified'};
  if(presentationOutline)return {channel,via,stage:'presentation-outline'};
  if(follows||(framework.test(s)||outline.test(s))&&!example.test(s)&&!/(?:大纲|提纲).{0,10}(?:已确认|已定稿|已通过|确认了|改成|转成|扩写成)/u.test(s))
    return {channel,via,stage:'outline'};
  const lastClause=input.trim().replace(/[。!！]+$/u,'').split(/[，,。;；\n]/u).at(-1)??'';
  const edition=/[?？]|怎么|如何|为什么|举例/u.test(s)||noDraft.test(s)||holdCopy.test(lastClause)?undefined:manuscript(s,channel);
  return {channel:channel??(edition==='study'?'research':edition),edition,stage:edition?'draft':'answer',via};
}

export function requestedChannel(text:string){return routeRequest(text).channel}
export function requestedEdition(text:string,channel?:ChatChannel){return routeRequest(text,channel).edition}
export function wantsDocument(text:string){
  const s=intentText(text);
  return wantsCopy(s)&&!discussionStage(routeRequest(text).stage)&&!noDraft.test(s)&&!holdCopy.test(text.split(/[，,。;；\n]/u).filter(Boolean).at(-1)??'');
}
/** An invitation to review an editable delegation, never an authorization.
 * Only the current author's plain message can open this flow. */
export type FollowIntent={goal:string;trigger:import('./noteFollow').FollowTrigger;table?:boolean};
export function followIntent(text:string):FollowIntent|undefined{
 const goal=text.trim(),q=intentText(goal);
 if(!q||goal.length>800||/[\r\n]|^\/|[?？]|(?:别|不要|不用|停止|取消|暂停|不必|无需|暂不|先不|只记|仅记录|记下|只存|只需|举例|例如|比如|假设|解释|翻译|改写|如何|怎么|能不能|讨论|模拟|如果我说|原文|引用|指令[：:]|他说|她说|材料[：:]|示例|提醒我|只问|只做一次)/u.test(goal))return;
 const week=q.match(/每(?:周|星期)([一二三四五六日天])/u);
 if(week&&/(?:帮我|替我|给我|自动|定时|生成|准备|整理|写|起草|汇总).{0,24}(?:周报|汇报|报告|简报|复盘|进展|小结)/u.test(q)){
   const time=scheduleTitleFields(q).time??'16:00';
   return {goal,trigger:{kind:'weekly',day:'日一二三四五六天'.indexOf(week[1])%7,time,project:false}};
 }
 const match=q.match(/(?:等(?:到)?|收到|拿到|有了)([^,。!;]{1,30}?)(?:到(?:了|齐)?|发来|齐了|补齐|收到|后|时|一来)(?:后|时|了)?\s*[,，]?\s*(?:再|就|请|自动|帮我|替我|开始).{0,24}(?:算|分析|对比|写|核|汇总|生成|做|更新|整理|准备|查)/u);
 if(match)return {goal,trigger:{kind:'condition',keywords:match[1].trim()},table:/这张表|此表/u.test(q)};
 if(/(?:持续|定期|以后|今后|有新(?:的)?(?:材料|资料|信息|数据)|有变化|有更新|每次.{0,6}新增).{0,22}(?:跟进|跟踪|维护|更新|核对|检查|复核|比对)/u.test(q))
   return {goal,trigger:{kind:'change'},table:/这张表|此表|表格/u.test(q)};
}
