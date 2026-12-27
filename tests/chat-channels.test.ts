import assert from 'node:assert/strict';
import {tripMemory} from '../src/data/tripContinuity';
import {channelSwitch,requestedChannel,workspaceChannels,type ChatChannel} from '../src/data/chat/channels';
import {isLocalOnly,localCommand,routesToWorkspace} from '../src/data/chat/commands';
import {asksProjectMemory,projectFollowUp,projectSubject,refersToCurrentProject,chatQuery,referenceIntent} from '../src/data/chat/query';
import {agentInput,localReply} from '../src/data/chat/responses';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {ensureCollaboration} from '../src/data/collaboration';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {readWorkspace} from '../src/data/projections/chatRead';
import type {WorkspaceData} from '../src/data/projections/chatSources';
import {decidedRoute,plainStudioChat,startsTrip,studioIntent,studioRoute,usesCurrentTrip} from '../src/data/studioIntents';
import {studioContext,isPlaceRecommendation,moreIdeasQuestion,type Studio,type StudioMode,type StudioTurn,type StudioResult} from '../src/data/travelStudio';

const today='2028-05-05',at=today+'T04:00:00Z';
const trip:Studio={kind:'travel',seed:'去海湾散步',turns:[],favorites:[],clips:[]};
const study:Studio={...trip,kind:'note',format:'研究报告',seed:'比较两种纸张'};
function answered(mode:StudioMode,question:string,answer:string,channel?:ChatChannel):StudioTurn{
  const result={mode,shape:{answer,places:[],profiles:[],days:[],sources:[],flights:[],tables:[],legs:[]}} as unknown as StudioResult;
  return {id:question,question,mode,at,result,channel};
}
const ideas=answered('ideas','看看古城','古城散步');
ideas.result!.shape.area='白塔古城';
const booking={...trip,turns:[ideas,answered('flights','看看机票','从哪里出发？')]};
const linked={...booking,work:{refs:[]},favorites:['garden']};
const bound={...study,work:{owner:{project:'show',sub:'hall'},refs:[]}};
for(const instruction of ['只读取关联项目的记忆，列出最晚核对日期。','根据当前项目记忆回答','所属子项目之前说过什么？','查查已绑定的项目的记忆']){
  assert.ok(refersToCurrentProject(instruction),instruction);
  assert.equal(projectSubject(instruction),undefined);
  assert.ok(asksProjectMemory(instruction),instruction);
  assert.ok(projectFollowUp(instruction),instruction);
  assert.equal(studioIntent(instruction,undefined,studioRoute(instruction),undefined,'show'),undefined);
  assert.equal(studioIntent(instruction,bound,studioRoute(instruction,bound)),undefined);
}
for(const instruction of ['请跨项目查找项目记忆','帮我打开当前项目记忆','更新当前项目记忆','查找「西区」项目的记忆','按所有项目记忆找答案','/工作台 查查当前项目记忆']){
  assert.equal(asksProjectMemory(instruction),false,instruction);
}
assert.equal(projectSubject('「关联」项目的记忆'),'关联');
for(const name of ['日本','成本','图书样本']){
  assert.equal(projectSubject(name+'项目的记忆'),name);
  assert.equal(refersToCurrentProject(name+'项目的记忆'),false);
  assert.equal(asksProjectMemory(name+'项目记忆有哪些？'),false);
}
assert.equal(asksProjectMemory('根据当前项目记忆，展区简称是什么？'),true);
assert.equal(asksProjectMemory('请帮我关联项目 西区，写入记忆'),false);
assert.ok(isLocalOnly('  仅本机，今天有哪些任务？'));
assert.ok(isLocalOnly('/本机 查看全部功能'));
assert.ok(!isLocalOnly('请解释“仅本机”的含义'));
assert.ok(plainStudioChat('你好，想聊聊你的看法'));
assert.ok(!plainStudioChat('结合这篇笔记说说想法'));
assert.ok(!plainStudioChat('帮我规划旅行'));
assert.ok(!plainStudioChat('写一份研究报告'));
assert.ok(!plainStudioChat('你好',study));
assert.ok(!plainStudioChat('我的安排',linked));
const interpret=(text:string,studio:Studio=linked,manual?:ChatChannel)=>studioIntent(text,studio,studioRoute(text,studio,manual),manual);
const inProject={...study,work:{refs:[],owner:{project:'show'}}};
const priorRequirements='结合之前的要求，这次还要留意哪几件事？';
assert.equal(interpret(priorRequirements,inProject),undefined);
assert.equal(studioIntent(priorRequirements,undefined,studioRoute(priorRequirements),undefined,'show'),undefined);
assert.equal(studioIntent(priorRequirements,undefined,studioRoute(priorRequirements))?.scope,'note');
assert.equal(interpret(priorRequirements,study)?.scope,'note');
assert.equal(interpret(priorRequirements,{...linked,work:inProject.work})?.scope,'trip');
for(const text of ['在港口偷半日闲，最该往哪儿钻','这个航司的生意经行得通吗','谁做第一棒，下一棒由谁接','给投资人一段能听明白的话','两天旅行能带走哪些难忘的印象？']){
  assert.deepEqual(interpret(text),{scope:'trip',previous:'flights'});
}
assert.equal(interpret('新思路',study)?.scope,'note');
assert.equal(interpret('航司有三十二人完成问卷，怎么判断样本偏差？')?.scope,'trip');
assert.equal(interpret('航司调研覆盖了2人，结论可信吗？')?.scope,'trip');
for(const prose of ['直飞能挽回流失的客人吗','商务舱的毛利如何估算','从香港出发的货运占比怎么算','往返成本翻倍后还有机会吗'])
  assert.equal(interpret(prose)?.scope,'trip',prose);
assert.equal(interpret('新思路',{...study,work:{refs:[]}})?.scope,'work');
assert.equal(interpret('新思路',linked,'travel'),undefined);
for(const start of ['我过年想去日本','我想去日本，帮我推荐一下','明年春节想去日本']){
  assert.ok(startsTrip(start),start);
  const first=studioRoute(start);
  assert.equal(first.channel,'travel');
  assert.equal(studioIntent(start,undefined,first),undefined);
}
const intake={...answered('ideas','我过年想去日本','想看什么？'),dialogue:true};
intake.result!.answers=[{question:'什么体验？',answer:'自然风景和温泉'}, {question:'出发地？',answer:'香港出发，两个人'}];
const chatting={...trip,seed:intake.question,turns:[intake]};
assert.equal(isPlaceRecommendation(intake),false);
for(const q of ['还没定','香港出发，两个人','自然风景和温泉，想放松','我有五天假','看雪呢？','再看看照片']){
  const route=studioRoute(q,chatting);
  assert.equal(route.channel,'travel',q);
  assert.equal(studioIntent(q,chatting,route),undefined,q);
  assert.ok(usesCurrentTrip(chatting,q,route.mode),q);
}
const later={...intake,question:'有什么取舍？',id:'later',result:undefined};
const continued={studio:{...chatting,turns:[intake,later]}} as KnowledgeNote;
const conversationBrief=studioContext(continued,'consult',undefined,later.question);
assert.match(conversationBrief,/香港出发，两个人/);
assert.match(conversationBrief,/自然风景和温泉/);
assert.doesNotMatch(conversationBrief,/想看什么|也能先给|逐项说明/);
assert.doesNotMatch(studioContext({...continued,studio:{...continued.studio!,turns:[{...intake,tripOwner:'other'},later]}},'consult'),/香港出发|自然风景/);
const briefResponse={...intake,result:undefined,candidates:{...intake.result!,
  answers:[{question:'从哪里出发？',answer:'香港'},{question:'此前资料',answer:'其他项目的历史记录'}]}};
const remembered=tripMemory({...chatting,turns:[briefResponse,{...intake,question:'二月',result:answered('consult','二月','还有什么？').result}]});
assert.match(remembered,/香港/);
assert.match(remembered,/二月/);
assert.doesNotMatch(remembered,/从哪里出发|历史记录|还有什么/);
assert.doesNotMatch(tripMemory({...chatting,turns:[{...briefResponse,tripOwner:'other'}]}),/香港/);
assert.equal(interpret('新思路',linked,'research'),undefined);
for(const question of ['为什么要重新查机票','给我讲讲怎么做项目计划','如何规划行程才算合理','哪些人习惯先查机票','这份报告的读者想去海湾']){
  assert.ok(!startsTrip(question),question);
  assert.equal(interpret(question)?.scope,'trip',question);
}
assert.ok(startsTrip('我想去海湾，三天'));
assert.ok(!startsTrip('海湾有什么景点'));
assert.equal(interpret('把刚才的研究报告改成工作汇报'),undefined);
for(const text of ['帮我查机票','从香港出发，2人，直飞','HKG→BKK，商务舱','返程晚一点','只看单程','结合收藏生成两天行程','写一份行业研究报告'])
  assert.equal(interpret(text),undefined,text);
assert.ok(usesCurrentTrip(linked,'把收藏的地点串起来'));
assert.ok(!usesCurrentTrip(linked,'收藏的笔记有哪些'));
assert.ok(!usesCurrentTrip(linked,'查找收藏夹'));
// Empty favourites still belong to this trip. Never fall through to another project.
assert.ok(usesCurrentTrip(booking,'把收藏的地点串起来'));
const priorTicket='为什么要重新查机票？说清上次的价格能不能用。';
assert.ok(usesCurrentTrip(booking,priorTicket));
assert.ok(!usesCurrentTrip(trip,priorTicket));
assert.ok(usesCurrentTrip(booking,'为什么他们都先查机票','flights'));
assert.ok(!routesToWorkspace('‘先查机票’是别人的结论，证据呢？','note'));
for(const q of ['从渡口过去古镇还要多长时间','往山里过去，一早有车吗']){
  assert.ok(!referenceIntent(q));
  assert.ok(!routesToWorkspace(q,'note'));
  assert.equal(interpret(q)?.scope,'trip');
}
for(const q of ['京都历史遗迹旅行攻略','看看京都历史古迹','推荐几个伦敦的艺术馆',
  '推荐几座京都历史建筑','请推荐几家东京的美术馆','推荐几处泰国历史遗址',
  '伊斯坦布尔有哪些历史遗迹？','克罗地亚有哪些地方适合徒步？','请问，曼谷有什么寺庙？',
  '瑞士有哪些地方适合拍照','东京有啥博物馆']){
  assert.equal(referenceIntent(q),false,q);
  assert.equal(routesToWorkspace(q,'note'),false,q);
  assert.equal(routesToWorkspace(q,'project'),false,q);
  if(!q.startsWith('看看'))assert.deepEqual(studioRoute(q),{channel:'travel',mode:'ideas'},q);
}
for(const q of ['艺术项目复盘','推荐几个艺术馆的宣传标题','京都历史遗迹','客户推荐了几家艺术馆',
  '报告里有哪些历史建筑','我的相册里有哪些寺庙','项目里有哪些地方适合徒步？','翻译伊斯坦布尔有哪些历史遗迹？'])
  assert.notEqual(studioRoute(q).channel,'travel',q);
assert.ok(referenceIntent('上次去京都看过哪些历史遗迹'));
for(const q of ['上次去京都旅行看过哪些历史遗迹','我去过哪些历史建筑','查一下历史建筑的笔记','我的历史旅行记录',
  '根据之前的对话推荐几个伦敦的艺术馆','历史遗迹旅行攻略的修改历史']){
  assert.equal(referenceIntent(q),true,q);
  assert.equal(routesToWorkspace(q,'note'),true,q);
}
for(const q of ['查过去的旅行记录','过去三个月我看过哪些航班','步行过去，参考之前的行程']){
  assert.ok(referenceIntent(q),q);
  assert.ok(routesToWorkspace(q,'note'),q);
}
for(const q of ['查一下上次的机票记录','之前看过哪些航班','我上次出差住的哪家酒店','上次的机票在我的笔记里吗']){
  assert.ok(!usesCurrentTrip(booking,q,studioRoute(q,booking).mode),q);
  assert.ok(routesToWorkspace(q,'note'),q);
}
assert.equal(localCommand('把试印交给三个小组，给我一份执行稿',undefined),undefined);
assert.equal(localCommand('把试印任务交给 Agent 执行',undefined)?.tool,'dispatch');
const selection={requestId:'a',noteId:'n',revision:1,stats:[],sourceIds:['n@1'],route:'briefing',draft:true,reuse:true} as const;
const decision={...selection,stats:[],sourceIds:['n@1']};
assert.deepEqual(decidedRoute(decision,{scope:'trip'}),{mode:'write',channel:'briefing',format:'工作汇报'});
assert.deepEqual(decidedRoute({...decision,route:'consult',draft:false},{scope:'travel'}),{mode:'consult',channel:'travel'});
assert.throws(()=>decidedRoute(decision,{scope:'travel'}));
assert.throws(()=>decidedRoute({...decision,route:'plan'},{scope:'trip'}));
assert.throws(()=>decidedRoute({...decision,route:'deleteNote' as never},{scope:'note'}));
const legacy:Studio={...trip,kind:'note',seed:'我想去海湾',turns:[answered('note','我想去海湾','有空可以去。')]};
const cases:[string,ChatChannel|undefined,StudioMode,Studio?,ChatChannel?][]=[
  ['我想去北海','travel','ideas'],['准备去九州，春天出发','travel','ideas'],
  ['古城有啥好玩的？','travel','ideas'],['去海岛可以玩什么','travel','ideas'],
  ['老城有哪些值得一逛的地方','travel','ideas'],['What to see in the old town','travel','ideas'],
  ['给我一份五天的海岛旅行计划','travel','ideas'],['北海有什么好玩的地方','travel','ideas'],
  ['What about the old town?','travel','ideas',trip],['Things to do in Kyoto','travel','ideas'],
  ['再看一下白塔古城','travel','ideas',trip],['白塔古城呢？','travel','ideas',trip],
  ['古城有哪些好去处？','travel','ideas',trip],['换一批','travel','ideas',trip],
  ['再看一下白塔古城','travel','ideas',legacy],['再看一下白塔古城',undefined,'note',{...legacy,fromExisting:true}],
  ['去白塔古城逛一逛','travel','ideas',trip],['帮我挑几个小众景点','travel','ideas',trip],
  ['古城景点','travel','ideas',booking],['古城还有别的景点吗？','travel','ideas',legacy],
  ['古城有哪些名胜古迹？','travel','ideas'],['古城打卡点','travel','ideas',booking],
  ['有哪些必去的地方','travel','ideas',trip],['古城有啥可逛的地方','travel','ideas'],
  ['山城值得玩吗','travel','ideas',trip],['有哪几个好逛的地方','travel','ideas',trip],
  ['老城玩什么','travel','ideas',booking],['去古城去哪儿逛','travel','ideas'],
  ['古城景点门票多少钱','travel','consult',trip],['古城景点的无障碍设施','travel','consult',trip],
  ['古城景点的地址','travel','consult',trip],['景点附近几点有巴士','travel','consult',trip],
  ['景点客流的研究报告','research','note',trip],['规划三天的景点行程','travel','plan',trip],
  ['那古城能玩什么','travel','ideas',trip],['去古城可以看啥','travel','ideas',trip],
  ['不要周报，再看一下古城','travel','ideas',trip],['先不查航班，再看看古城','travel','ideas',trip],
  ['我想去掉这张图',undefined,'note',trip],['翻译一下这段话',undefined,'note',trip],
  ['看看石桥镇怎么玩','travel','ideas',trip],['古城还有什么值得逛的','travel','ideas',trip],
  ['先别查机票，看看古城','travel','ideas',trip],['去古城的火车时刻和景点','travel','consult',trip],
  ['想看景点的实景照片','travel','consult',trip],['先查站台换乘和巴士时刻表','travel','consult',trip],
  ['帮我看一下机票','travel','flights',trip],['从香港出发，2人，直飞','travel','flights',booking],
  ['不要转机','travel','flights',booking],['再看一下古城','travel','ideas',booking],
  ['2人去古城怎么玩','travel','ideas',booking],['再看看去古城的机票','travel','flights',booking],
  ['白塔古城？','travel','ideas',booking],['白塔古城','travel','consult',{...booking,briefRevision:2}],
  ['先不查机票了，再看看古城','travel','ideas',booking],['给我一份机票行业调研报告','research','write',booking],
  ['只见线的火车时刻和拍摄点','travel','consult',booking],['重新规划一下行程','travel','plan',booking],
  ['帮我生成行程','travel','plan',trip],['结合收藏生成两天行程','travel','plan',trip],
  ['请按想去的地点生成一份行程表','travel','plan',booking],['帮我生成一份旅行计划','travel','plan',trip],
  ['按收藏生成 2 天的行程，节奏轻松些','travel','plan',trip],['重新生成行程吧','travel','plan',trip],
  ['生成两天的老城行程','travel','plan',trip],['按收藏生成日程','travel','plan',trip],
  ['怎么生成2天行程？','travel','consult',trip],['如何制定行程','travel','consult',trip],
  ['不生成行程，看看古城','travel','ideas',trip],['生成机票行程单','travel','flights',booking],
  ['怎么生成行程？','travel','consult',trip],['生成行程需要多久','travel','consult',trip],
  ['先别生成行程，看看古城','travel','ideas',trip],['不要生成行程，换一批','travel','ideas',trip],
  ['看看行程里的交通费用','travel','consult',trip],['生成行程','travel','ideas'],
  ['排一份五天行程','travel','plan',trip],['我想去掉这块阴影',undefined,'note'],
  ['翻译《旅游景点》这个标题',undefined,'note'],['给家里的小猫起个名字',undefined,'note'],
  ['帮我写一份机票行业研究报告','research','write',trip],['做一份研究报告','research','write'],
  ['想看看旅游市场调研的证据','research','note'],['研究报告怎么写？','research','note'],
  ['不要写旅游攻略，做一份市场研究报告','research','write'],['补两条证据','research','note',study],
  ['把研究报告改成工作汇报','briefing','write',study],['把项目进度整理成一页汇报','briefing','write'],
  ['把研究报告改成工作汇报，按时间分段','briefing','write',study],['参考研究报告，写一份工作汇报','briefing','write',study],
  ['把工作汇报转换为研究报告','research','write',trip],['请查找公开资料写一份旅游行业研究报告','research','write'],
  ['给我一份项目计划','management','write'],['把研究报告整理成项目管理方案','management','write',study],
  ['汇总本周周报','briefing','write'],['总结上周的工作','briefing','note'],
  ['项目依赖和里程碑有哪些','management','note'],['梳理项目风险和负责人','management','note',trip],
  ['按项目管理来拆解这项任务','management','note',study],['切回旅行规划，看看北海','travel','ideas',study],
  ['给出比较理由','research','note',trip,'research'],['看看古城','travel','ideas',study,'travel'],
  ['列个清单','management','note',undefined,'management'],['我想去海边','briefing','note',trip,'briefing'],
];
for(const [text,channel,mode,studio,manual] of cases){
  const route=studioRoute(text,studio,manual);
  assert.equal(route.channel,channel,text);
  assert.equal(route.mode,mode,text);
}

// A change of output must not reinterpret a title or fetch the entire workspace.
assert.equal(requestedChannel('把「项目管理」这份资料写成研究报告'),'research');
assert.equal(channelSwitch('切换到项目管理频道'),'management');
assert.equal(channelSwitch('换成研究报告模式'),'research');
assert.equal(channelSwitch('切回自动识别'),'auto');
assert.equal(channelSwitch('切回旅行规划，看看海湾'),undefined);
assert.equal(channelSwitch('打开工作汇报'),undefined);
for(const area of ['note','project'] as const){
  for(const text of ['做一份研究报告','帮我写一份机票行业研究报告','把刚才的研究报告改成工作汇报','再看一下白塔古城',
    '不要周报，再看一下古城','先不查航班，再看看古城','把工作汇报转换为研究报告','给我写一份项目计划'])
    assert.equal(routesToWorkspace(text,area),false,text);
  for(const text of ['总结上周工作','新建研究报告笔记','历史机票参考','看看项目的前置依赖','用历史资料作为新项目的参考','根据历史行程写一份研究报告'])
    assert.equal(routesToWorkspace(text,area),true,text);
  assert.ok(routesToWorkspace('/工作台 了解旅行',area,'research'));
  assert.ok(routesToWorkspace('打开设置',area,'travel'));
  assert.ok(routesToWorkspace('做一份研究报告《样品》，内容是样品正在制作。',area));
  assert.ok(!routesToWorkspace('结合项目现有约束，该怎样设计日程？',area));
}
const note=(studio:Studio):KnowledgeNote=>({id:'paper',createdAt:at,updatedAt:at,title:'样张',body:studio.seed,revision:3,attachments:[],history:[],expansions:[],studio});
const former=answered('consult','再看一下白塔古城','去古城散步');
const savedShape=former.result!.shape;
savedShape.area='白塔古城';
savedShape.places.push(['p1','南门','白塔古城','城门','沿城墙走半圈','','南门',null,null,'','']);
assert.ok(isPlaceRecommendation(former));
assert.ok(isPlaceRecommendation({...former,question:'白塔古城'}));
assert.ok(!isPlaceRecommendation({...former,question:'再看一下白塔古城开放时间'}));
assert.ok(!isPlaceRecommendation({...former,question:'去白塔古城的巴士怎么换乘'}));
const previousTrip:Studio={...trip,briefRevision:1,dates:{start:'2028-05-05',days:2},turns:[
  former,{id:'next',mode:'ideas',at,question:moreIdeasQuestion},
]};
assert.match(studioContext(note(previousTrip),'ideas'),/上次推荐范围：白塔古城/);
assert.doesNotMatch(studioContext(note({...previousTrip,trip:{destination:'新城',when:'下月',companions:'1人'}}),'ideas'),/上次推荐范围|上次想看/);
assert.equal(former.mode,'consult');
const old=answered('consult','查酒店价格','旧价格');
const research=answered('note','做纸张调研','纸张结论','research');
const brief=answered('write','写成周报','汇报摘要','briefing');
const turns=[old,research,brief];
const mixed={...trip,turns,dates:{start:'2029-02-17',days:3}};
assert.equal(studioRoute('压缩成三句',mixed).channel,'briefing');
assert.equal(studioRoute('再看看海港镇',mixed).mode,'ideas');
assert.equal(studioRoute('再看一下结论',mixed).channel,'briefing');
assert.equal(studioRoute('继续', {...mixed,turns:[...turns,{...research,error:'已停止'}]}).channel,'briefing');
const own=studioContext(note(mixed),'write','research','比较纸张');
assert.match(own,/纸张结论/);
assert.doesNotMatch(own,/汇报摘要|旧价格|海湾|已选日期/);
assert.doesNotMatch(studioContext(note(mixed),'write','research','写一份研究报告，分析当前纸张市场'),/汇报摘要|旧价格|海湾/);
assert.match(studioContext(note(mixed),'write','research','改成研究报告'),/汇报摘要/);
const transform=studioContext(note(mixed),'write','research','根据刚才这份周报做一份研究报告');
assert.match(transform,/汇报摘要/);
assert.doesNotMatch(transform,/旧价格|已选日期|海湾|成稿类型：工作汇报/);
const lastDraft=answered('write','研究纸张','比较完成','research');
lastDraft.result!.shape.document='纸张试印明细';
const inTrip={...note({...trip,turns:[old,lastDraft]}),body:'旧机场'};
const converted=studioContext(inTrip,'write','briefing','把刚才的研究报告改成工作汇报');
assert.match(converted,/纸张试印明细/);
assert.doesNotMatch(converted,/旧机场|海湾|酒店|旧价格/);
const fromBody=studioContext(inTrip,'write','briefing','根据这篇笔记的正文写一份出差工作汇报');
assert.match(fromBody,/旧机场/);
assert.doesNotMatch(fromBody,/纸张试印明细/);
const travel=studioContext(note(mixed),'consult');
assert.match(travel,/已选日期/);assert.match(travel,/旧价格/);assert.doesNotMatch(travel,/纸张结论|汇报摘要/);
const fast=studioContext(note({...mixed,turns:[...turns,answered('consult','两位，直飞','票价待核'),
  answered('consult','Nonstop flights only','pending'),answered('flights','两大一小','票价待核'),{...old,mode:'ideas',question:'看看古城'}]}),'ideas');
assert.doesNotMatch(fast,/纸张|周报|酒店|旧价格|看看古城|直飞|Nonstop|两大一小/);
assert.deepEqual(mixed.turns,turns);

const project=createEmptySnapshot({id:'print',name:'印刷厂'});
project.tasks.proof={id:'proof',title:'确认样张',createdAt:at,manualLock:true,completion:null,sessionIds:[],
  personalRecords:[{id:'ink',at,text:'等待油墨',progressOrigin:{kind:'home'}}]};
ensureCollaboration(project);
const data:WorkspaceData={projects:[project,createEmptySnapshot({id:'exhibit',name:'第二展厅'})],library:emptyKnowledge(),today,zone:'Asia/Shanghai'};
const query=(s:string)=>chatQuery(s,today);
const question='梳理项目「印刷厂」的风险和前置依赖';
const reading=readWorkspace(data,query(question));
assert.equal(reading.query.kind,'management');
assert.deepEqual(reading.query.projectIds,['print']);
assert.ok(reading.matches.some(r=>r.kind==='task'&&r.title==='确认样张'));
assert.ok(reading.matches.some(r=>r.kind==='progress'&&r.excerpt.includes('等待油墨')));
assert.ok(reading.matches.every(r=>r.project==='print'));
assert.equal(readWorkspace(data,query('整理项目「不存在」的风险')).matches.length,0);
const request=agentInput(data,reading,question,'new',[],false);
assert.deepEqual(request.channels,['management']);
assert.match(localReply(reading).answer,/进展与决策[\s\S]*等待油墨/);
assert.deepEqual(request.projects.map(p=>p.id),['print']);
const prior={id:'prev',question:'旧问题',reply:{...localReply(reading),provider:'test',answer:'旧结论'}};
const same=agentInput(data,reading,'继续','next',[prior],false);
assert.equal(same.history.length,1);
const stale=prior.reply.citations.map(c=>({...c,excerpt:c.excerpt+'已变更'}));
const foreign=agentInput(data,reading,'继续','next',[
  {...prior,reply:{...prior.reply,query:query('给我写周报')}},
  {...prior,reply:{...prior.reply,citations:stale}},
  {...prior,reply:localReply(reading)},
],false);
assert.deepEqual(foreign.history,[]);
assert.deepEqual(workspaceChannels(query('本周工作汇报')),['briefing']);
assert.deepEqual(workspaceChannels(query('参考之前的旅行记录')),['travel']);
assert.deepEqual(workspaceChannels(query('根据历史旅行记录写一份旅游研究报告')),['research']);
assert.deepEqual(workspaceChannels({...query('根据历史旅行记录'),channel:'research'}),['research']);
assert.deepEqual(workspaceChannels({...query('上周的工作总结'),channel:'management'}),['management']);
const researchFromHistory=query('根据以前的旅行记录写一份研究报告');
assert.equal(researchFromHistory.kind,'travel');
assert.equal(query('根据以前的旅行记录做一份工作汇报').kind,'travel');
assert.equal(query('根据以前的旅行记录整理成项目管理计划').kind,'travel');
assert.deepEqual(workspaceChannels(chatQuery('压缩成三句话',today,researchFromHistory)),['research']);
const reworded=chatQuery('把刚才的研究报告改成工作汇报',today,researchFromHistory);
assert.equal(reworded.kind,'travel');
assert.deepEqual(workspaceChannels(reworded),['briefing']);
assert.deepEqual(workspaceChannels({kind:'briefing',text:'两问',channel:'management',parts:[
  query('上周工作总结'),query('参考之前的旅行记录')]}),['management']);
assert.deepEqual(workspaceChannels({kind:'briefing',text:'两问',parts:[
  query('上周工作总结'),query('参考之前的旅行记录'),query('本周工作总结')]}),['briefing','travel']);
console.log('Chat channels: '+cases.length+' routing cases, scoped history, manual choice, project evidence and compound prompts passed');
