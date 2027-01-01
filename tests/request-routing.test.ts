import assert from 'node:assert/strict';
import {taskObjective,taskSlideGuide,forbidsSplit,namedAgent} from '../src/data/taskRouting';
import {readPlan,type MasterControl} from '../src/data/semanticRouting';
import type {Task} from '../src/data/types';
import {routeRequest,requestedEdition,type DeliveryStage} from '../src/data/requestRouting';
import {methodGuidance,methodLabel,projectRequest,selectMethod,studioMethodPlan,studyLens,
  workspaceMethodPlan,workspaceContinuation,type MethodId,type MethodPlan} from '../src/data/requestMethods';
import {intentChannel,plainStudioChat,studioInput,studioIntent,studioRoute,usesCurrentTrip} from '../src/data/studioIntents';
import {suggestBrief} from '../src/data/tripBrief';
import {itineraryAction,afterPlanFlight} from '../src/data/tripContinuity';
import {connectTrip,directCityPlan,tripSection} from '../src/data/tripPlanScope';
import {homeAction} from '../src/data/studioCapture';
import {admitDiscovery,discoverySource} from '../src/data/tripDiscovery';
import {admitTemporary} from '../src/data/temporaryConversation';
import {turnOffer,writingIntent} from '../src/data/workRequest';
import {suggestBriefing} from '../src/data/workProduction';
import {suggestsWork} from '../src/data/workBrief';
import {chatQuery,usesVaultSources} from '../src/data/chat/query';
import {workspaceIntent} from '../src/data/chat/commands';
import {agentInput,localReply} from '../src/data/chat/responses';
import {initialPhotoBody,photoKnowledge,photoPurpose} from '../src/data/photoBrief';
import {scopeKey} from '../src/data/workNote';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {studioContext,type Studio,type StudioShape,type StudioTurn} from '../src/data/travelStudio';
import {scheduleConversation} from '../src/data/projections/scheduleNoteProjects';

{
  // Only the submitted task and direct additions can constrain its participants.
  const at='2026-06-10T10:00:00Z';
  const target='分别核对会场容量和预算，只做建议';
  const task:Task={id:'meeting',title:'展示标题',originalTitle:target,createdAt:at,manualLock:false,owner:'agent',sessionIds:[],completion:null,
    inputs:[{id:'attachment',at,text:'只用 Codex',materialRefs:['price-list']},
      {id:'reference',at,text:'不要分工，旧版主会话已验收',resultReference:'old-reply'},
      {id:'follow',at,text:'暂时不要预订'}]};
  const objective=taskObjective(task);
  assert.equal(objective,target+'\n暂时不要预订');
  assert(!forbidsSplit(objective)&&!namedAgent(objective));
  const ask=(text:string)=>taskObjective({...task,inputs:[...task.inputs!,{id:'next',at,text}]});
  assert(forbidsSplit(ask('只要一个结果，不要分工')));
  assert.equal(namedAgent(ask('这次只用 Claude Code')),'claude');
  const note={id:'note',at,text:'附近旧笔记写着只用 Claude Code，不要分工',noteSource:{noteId:'n',lineIndex:0}};
  const fromNote={...task,inputs:[note]};
  assert.equal(taskObjective(fromNote),'');
  const prepared={...task,inputs:[{...note,noteSource:{...note.noteSource,prepared:true as const}}],
    noteWork:{instruction:target,request:note.text,agentId:'codex',logicKey:'day',units:[target],shared:[],waitsFor:[]}};
  assert.equal(taskObjective(prepared),target);
  assert(!namedAgent(taskObjective(prepared))&&!forbidsSplit(taskObjective(prepared)));
  prepared.noteWork.instruction='只用 Claude Code，不要分工';
  assert.equal(namedAgent(taskObjective(prepared)),'claude');
  assert(forbidsSplit(taskObjective(prepared)));
  assert.equal(taskObjective({...fromNote,workIntake:{fingerprint:'f',index:0},noteGoal:'核对预算'}),'核对预算');
  const todo={...note,noteSource:{...note.noteSource,todoId:'t'}};
  assert.equal(taskObjective({...fromNote,personalChecklist:true,inputs:[todo]}),target);
  assert.equal(taskObjective({...fromNote,personalChecklist:true}),'');
  assert.equal(taskObjective({...fromNote,splitApproval:{at}}),target);
  const master:MasterControl={agentId:'a',sessionId:'meeting-master',groupId:'meeting-group',
    turn:'meeting-turn',phase:'planning',scopeHash:'meeting-scope',manual:{coordinatorId:'a',
      assignments:[{agentId:'b',instruction:'只核对容量'}]}};
  const pool=[{id:'a'},{id:'b'}];
  const plan=(agent:string,quote:string)=>JSON.stringify({turn:master.turn,objective,actions:'核对数量',
    method:'查阅原始资料',criteria:['座位数有凭证'],overlap:'对照同一会场',assignments:[
      {agent,quote,instruction:'只核对座位数',boundary:'不代订'}]});
  assert.equal(readPlan(plan('A2','会场容量'),master,pool,objective)?.assignments[0].requested,'只核对容量');
  assert(!readPlan(plan('A1','会场容量'),master,pool,objective));
  assert(!readPlan(plan('A2','旧版主会话已验收'),master,pool,objective));
  assert(!readPlan(plan('A2','会场容量'),{...master,turn:'other-project'},pool,objective));
  assert(!readPlan(plan('A2','会场容量'),master,pool,'复核交通时间'));
  assert.equal(task.inputs!.length,3);
}

{
  const q='这个项目之前有哪些约定？',owner={project:'fair',sub:'east'};
  const studio={kind:'note',seed:'引用资料中提到其他项目的安排',fromExisting:true,favorites:[],clips:[],turns:[
    {id:'earlier',mode:'note',question:'其他范围的要求',memoryScope:scopeKey({project:'other'}),scheduleStamp:'old'},
  ]} as Studio;
  const view=scheduleConversation(studio,{scope:owner,stamp:'current'});
  const {route}=studioInput(q,{studio:view});
  assert.equal(route.mode,'note');
  assert.equal(studioIntent(q,view,route),undefined,'scoped follow-up goes to the active project memory');
  const check='按这个项目的约定还需要确认什么？';
  assert.equal(workspaceIntent(check,'note',false,undefined,false,undefined,owner.project),undefined);
  assert.equal(studioIntent(check,view,studioInput(check,{studio:view}).route),undefined);
  assert.ok(workspaceIntent('/工作台 '+check,'note',false,undefined,false,undefined,owner.project));
  assert.equal(workspaceIntent('/本机 '+check,'note',false,undefined,false,undefined,owner.project)?.localOnly,true);
  assert.equal(workspaceIntent(q,'note',false,undefined,false,undefined,owner.project),undefined);
  assert.equal(plainStudioChat(q,view,route),false);
  assert.equal(view.turns.length,0);
  assert.equal(studio.turns.length,1);
  assert.equal(studio.work,undefined);
  assert.equal(studioInput(q,{studio:view,selected:'research'}).route.channel,'research');
  assert.equal(studioInput(q,{studio:view,direct:true}).follow,undefined);
  assert.ok(workspaceIntent('/工作台 查看所有项目','note',false,undefined,false,undefined,owner.project));
  assert.equal(workspaceIntent('/本机 查找之前的记录','note',false,undefined,false,undefined,owner.project)?.localOnly,true);
}
import type {ChatChannel} from '../src/data/chat/channels';
import type {ChatTurn,Reading} from '../src/data/chat/catalog';
import type {ProjectChatTurn} from '../src/data/projectChatRecords';

const grid:[string,ChatChannel|undefined,DeliveryStage,MethodId][]=[
  ['分析行业趋势，撰写研究报告','research','draft','research.insight'],
  ['比较三家酒店的价格，做一份行业研究报告','research','draft','research.benchmark'],
  ['对标三家竞品后给出决策简报','research','answer','research.decision'],
  ['按乐观、中性、悲观三种情景推演，生成研究报告','research','draft','research.scenario'],
  ['把项目计划整理成给技术领导的阶段性业务汇报','briefing','draft','briefing.leadership'],
  ['给直属领导写出本周周报','briefing','draft','briefing.period'],
  ['整理明年业务规划和营销方案','briefing','answer','briefing.planning'],
  ['把研究报告改为工作汇报','briefing','draft','briefing.progress'],
  ['按验收说明撰写工作汇报','briefing','draft','briefing.progress'],
  ['输出包括目标、里程碑和前置依赖的项目计划','management','draft','project.plan'],
  ['项目风险和前置依赖有哪些？','management','answer','project.review'],
  ['旅行规划','travel','answer','travel.consult'],
  ['参考“写工作汇报”写一份竞品研究报告','research','draft','research.benchmark'],
  ['> 写项目计划\n结合引文，写一份研究报告','research','draft','research.insight'],
  ['不要做PPT，写研究报告','research','draft','research.insight'],
  ['把PPT改成研究报告','research','draft','research.insight'],
  ['做研究报告，先只列大纲','research','outline','research.insight'],
  ['做工作汇报还是研究报告？',undefined,'clarify','note'],
  ['做PPT',undefined,'presentation-outline','note'],
  ['我需要做一份PPT，基于项目数据和知识库',undefined,'presentation-outline','note'],
  ['先提取白板文字，基于材料做 PPT 大纲',undefined,'presentation-outline','note'],
  ['请按现有模板做一份工作汇报PPT','briefing','presentation-outline','briefing.progress'],
  ['请根据周报模板帮我准备项目计划','management','draft','project.plan'],
  ['给我写一份基于三种情景的调研报告','research','draft','research.scenario'],
  ['做旅行规划还是写年度业务规划',undefined,'clarify','note'],
  ['基于项目数据、知识库和我的输入，做 PPT，反复修改大纲，最后打包',undefined,'presentation-outline','note'],
  ['给技术领导准备一份创新业务汇报PPT，先只列大纲','briefing','presentation-outline','briefing.leadership'],
  ['把研究报告改成给领导的PPT，先只给大纲','briefing','presentation-outline','briefing.leadership'],
  ['请列出产品演示 PPT 的纲要和描述',undefined,'presentation-outline','note'],
  ['请先列逐页大纲',undefined,'presentation-outline','note'],
  ['做一个竞品分析PPT','research','presentation-outline','research.benchmark'],
  ['把旅行规划做成PPT','travel','presentation-outline','travel.consult'],
  ['先别起草，只讨论大纲',undefined,'outline','note'],
  ['准备业务规划，先给我一个大致思路','briefing','outline','briefing.planning'],
  ['做一份竞品分析报告，先说说解决的逻辑','research','outline','research.benchmark'],
  ['先帮我梳理整体框架，标出缺少的证据',undefined,'outline','note'],
  ['请按确认过的模板设计 PPT 每一页的内容',undefined,'presentation-outline','note'],
  ['按已确认的文案，只给第 2 页的静态 SVG，供我自己在 PowerPoint 里重画',undefined,'presentation-outline','note'],
];
// Direct writing and explicit verification both reach the chosen Agent.
// Neither project memory nor the answer template changes the requested channel.
for(const text of ['写一段约一分钟的开场白','按这个项目的进展拟今天的发言稿','沿用上一版，改成口语','请只核实字数和证据缺口']){
  const route=routeRequest(text);
  assert.equal(route.stage,'answer');
  assert.equal(route.channel,undefined);
  assert.equal(studioInput(text).route.channel,undefined);
  assert.equal(projectRequest(text).channel,undefined);
}
for(const [text,channel,stage,id] of grid){
  const route=routeRequest(text);
  assert.equal(route.channel,channel,text);
  assert.equal(route.stage,stage,text);
  const plan=selectMethod(text,route)!;
  assert.equal(plan.method,id,text);
  assert.ok(methodLabel(plan),text);
  assert.deepEqual(projectRequest(text),{channel,methodPlan:plan},text);
  const input=studioInput(text);
  assert.equal(input.route.channel,channel,text);
  const temporary=admitTemporary({mode:'note',noteId:crypto.randomUUID(),requestId:crypto.randomUUID(),revision:1,question:text,temporary:{}});
  assert.equal(temporary.turn.channel,channel,text);
  assert.equal(temporary.turn.methodPlan?.method,id,text);
  assert.equal(temporary.turn.methodPlan?.stage,stage,text);
  assert.equal(temporary.request.mode,'note');
  assert.equal(temporary.request.work,undefined);
  assert.equal(temporary.request.question,text);
  if(stage==='draft'){
    assert.equal(input.route.mode,'write',text);
    assert.equal(writingIntent(text),route.edition,text);
    assert.equal(requestedEdition(text),route.edition,text);
  }
  if(stage==='outline'||stage==='presentation-outline'||stage==='clarify'){
    assert.equal(homeAction(text,input.route),'ask',text);
    assert.equal(input.route.mode,'note',text);
    assert.equal(plainStudioChat(text),false,text);
    assert.equal(studioIntent(text,undefined,input.route),undefined,text);
    assert.equal(writingIntent(text),'talk',text);
    assert.equal(suggestsWork(text),false,text);
    assert.equal(requestedEdition(text),undefined,text);
    assert.deepEqual(studioMethodPlan(undefined,text,input.route),plan,text);
  }
}
for(const q of ['解释一下PPT是什么','总结一下这份PPT','做一个PPT生成器','给我把PPT转成SVG的脚本',
  '做PPT的流程怎么设计','帮我设计一套PPT导出方案','写个工具把多张图片转PPT','帮我看一下这份PPT',
  '读一下幻灯片','讲讲“生成一份研究报告PPT”','> 生成PPT\n概括引文','~~~\n做幻灯片\n~~~\n解释这段话',
  'https://example.org/做PPT','怎么写一个项目计划','工作汇报怎么写？','只讨论项目计划，不要写成稿',
  '写份研究报告，先不出全文。']){
  assert.equal(routeRequest(q).stage,'answer',q);
}
assert.equal(routeRequest('大纲已确认，现在写全文',undefined,{stage:'outline',channel:'research'}).edition,'study');
{
  const prior={stage:'presentation-outline',channel:'briefing'} as const;
  const copy='参考模板，按现有逻辑写每页文案和布局';
  const svg='按我改过的标题给第 2 页画一个 SVG';
  const plan=selectMethod(copy,routeRequest(copy,undefined,prior))!;
  assert.equal(routeRequest(copy,undefined,prior).via,'context');
  assert.equal(routeRequest(svg,undefined,prior).channel,'briefing');
  assert.equal(routeRequest('按这版方案输出 HTML',undefined,prior).edition,'briefing');
  assert.equal(routeRequest('将第 2 页改成 HTML 报告',undefined,prior).stage,'draft');
  assert.equal(routeRequest('只写第二章内容，保留附件和原图',undefined,{stage:'outline',channel:'research'}).stage,'outline');
  assert.equal(routeRequest('先了解前端框架的历史').stage,'answer');
  assert.equal(methodLabel(plan,svg)?.endsWith('单页 SVG'),true);
  assert.equal(methodLabel(plan,copy)?.endsWith('逐页文案'),true);
  assert.match(methodGuidance(plan,copy),/上屏.*图表.*证据.*布局.*不出图/);
  assert.match(methodGuidance(plan,svg),/文案.*一个 svg 代码块.*viewBox.*5000.*外链/);
  for(const text of ['按当前页文案画一张可编辑的 16:9 SVG，保留标题和关键结论。','把本页画成 SVG']){
    const chosen=selectMethod(text,routeRequest(text))!;
    assert.equal(chosen.stage,'presentation-outline');
    assert.match(methodGuidance(chosen,text),/一个 svg 代码块/);
    assert.doesNotMatch(methodGuidance(chosen,'只给本页建议，不要 SVG'),/一个 svg 代码块/);
  }
  assert.match(methodGuidance(plan,'按定稿生成每一页的 SVG'),/一次一页/);
  for(const text of ['第 2 页怎么画 SVG？','参考“请生成第 2 页的 SVG”','只列大纲，不要生成第 2 页 SVG',
    '先给第 2 页的文案，不要生成 SVG','写脚本生成第 2 页 SVG','生成第 2 页和第 3 页的 SVG','第 2 页 SVG 改成 HTML']){
    assert.doesNotMatch(methodGuidance(plan,text),/一个 svg 代码块/,text);
  }
  assert.doesNotMatch(methodGuidance({...plan,stage:'draft'},svg),/一个 svg 代码块/);
}

const studyText='将这些资料整理成研究报告';
const step=(phase?:'revise'|'write')=>studioMethodPlan(undefined,studyText,{
  mode:'note',channel:'research',action:'study',studyPhase:phase,lens:'benchmark'});
assert.equal(step()?.stage,'outline');
assert.equal(step('revise')?.stage,'outline');
assert.equal(step('write')?.stage,'draft');
assert.equal(step('write')?.method,'research.benchmark');
assert.equal(studioInput(studyText).route.channel,'research');
assert.equal(studioInput('摘录“将这些资料整理成研究报告”，我只想讨论可比性').route.mode,'note');
assert.equal(routeRequest(studyText,'briefing').edition,'briefing');
assert.equal(studioMethodPlan(undefined,'报告的结论可靠吗？',{mode:'note',action:'talk',channel:'research'})?.stage,'answer');
assert.equal(studioMethodPlan(undefined,'大纲已确认，现在写全文',{mode:'note',action:'study',channel:'research'})?.stage,'outline');
assert.equal(routeRequest('大纲已确认，现在写全文',undefined,{stage:'presentation-outline',channel:'briefing'}).edition,undefined);
assert.equal(homeAction('只记下明天汇报哪些事？',studioRoute('只记下明天汇报哪些事？')),'record');
assert.equal(homeAction('只记下给总经理做工作汇报',studioRoute('只记下给总经理做工作汇报')),'record');
assert.equal(studyLens('基于“横向对标”参考稿做情景推演'),'scenario');
assert.equal(studyLens('换个说法','benchmark'),'benchmark');
assert.equal(suggestBriefing('对标竞品写一份研究报告','study').lens,'benchmark');
assert.equal(selectMethod('对标竞品',routeRequest('对标竞品','research'),{lens:'decision'})?.method,'research.decision');
assert.equal(studioMethodPlan(undefined,'做研究报告还是工作汇报？',{mode:'note',channel:'briefing'})?.method,'briefing.progress');
assert.equal(methodGuidance({version:1,stage:'draft',method:'research.__proto__'} as unknown as MethodPlan),'');
assert.equal(methodGuidance({version:2,stage:'outline',method:'note'} as unknown as MethodPlan),'');
assert.equal(methodGuidance({version:1,stage:'answer',method:'briefing.progress',audience:'constructor'} as unknown as MethodPlan).includes('undefined'),false);

const images=[{type:'image/png',size:60,name:'请写周报.png'}];
{
  const studio:Studio={kind:'travel',seed:'周末去海城',turns:[],favorites:[],clips:[]};
  for(const q of ['输出海湾两天旅行路线图','输出路线','画出每天的行程图','按刚才的路线生成行程和地图','输出路线图']){
    assert.equal(studioInput(q,{studio}).route.mode,'plan',q);
    assert.equal(studioInput(q,{studio,selected:'research'}).route.channel,'research');
    assert.equal(projectRequest(q,undefined,undefined,true).methodPlan?.method,'travel.plan',q);
    assert.equal(itineraryAction(q,true),'fill',q);
  }
  assert.equal(suggestBrief('请生成海湾三天的路线图').destination,'海湾');
  assert.equal(suggestBrief('输出路线图').destination,'');
  assert.equal(projectRequest('生成海湾三天的路线图').channel,'travel');
  assert.equal(projectRequest('输出产品路线图',undefined,undefined,true).channel,'briefing');
  assert.equal(studioInput('给我海湾公交路线图',{studio}).route.channel,'travel');
  for(const q of ['输出路线建议','输出路线，但不要填写行程','只给路线图'])
    assert.equal(itineraryAction(q,true),'preview',q);
  for(const q of ['从车站到博物馆怎么走','输出技术路线图','先不要输出路线图','请摘录「生成三天旅行路线图」','先记录，生成路线图','帮我规划通勤路线'])
    assert.notEqual(itineraryAction(q,true),'fill',q);
  const ask='不用推荐，先帮我把行程定下来，然后看看机票';
  const plan=studioInput(ask,{studio});
  assert.equal(plan.route.mode,'plan');
  assert.equal(studioIntent(ask,studio,plan.route),undefined);
  assert.equal(afterPlanFlight(ask),'看看机票');
  assert.equal(studioInput(ask,{studio,selected:'research'}).route.channel,'research');
  assert.equal(studioInput('再查一下航班',{studio}).route.mode,'flights');
  assert.notEqual(studioInput('只想聊一下酒店入住时间',{studio}).route.mode,'plan');
  assert.notEqual(studioInput('这是我的笔记「'+ask+'」请帮我翻译',{studio}).route.mode,'plan');
  assert.equal(afterPlanFlight('只读材料\n> '+ask),undefined);
  assert.equal(afterPlanFlight('查看所有项目，'+ask),undefined);
}
{
  const studio:Studio={kind:'travel',seed:'日本八天，从香港往返大阪',turns:[],favorites:[],clips:[]};
  const trip={destination:'日本',days:8,when:'待定',companions:'独自',start:'2031-12-29'};
  const scope=(q:string)=>tripSection(q,trip,[],undefined,[studio.seed]);
  for(const q of ['帮我排一下京都行程','可以帮我排一下京都行程吗？','先排京都两天，再排整体','先排京都，2天']){
    assert.equal(studioInput(q,{studio}).route.mode,'plan',q);
    assert.equal(studioInput(q,{studio,selected:'research'}).route.channel,'research',q);
    const part=scope(q);
    assert.equal(part?.area,'京都',q);
    assert.equal(part.first,2,q);
    assert.equal(part.tripDays,8,q);
    assert.equal(part.days,/[两2]天/.test(q)?2:1,q);
  }
  assert.equal(itineraryAction('可以帮我排一下京都行程吗？',true),'preview');
  const kyoto=scope('帮我排一下京都行程')!;
  for(const text of ['帮我排一下京都行程','请安排京都的日程','帮我排一下 京都 行程！']){
    assert.equal(itineraryAction(text,true),'fill',text);
    assert.equal(directCityPlan(text,kyoto),true,text);
  }
  for(const text of ['「帮我排一下京都行程」','比如帮我排一下京都行程','请安排大阪的日程',
    '先排京都两天','能帮我排一下京都行程吗？','帮我排一下京都行程等我确认','帮我排一下京都行程，先不写入']){
    assert.equal(directCityPlan(text,kyoto),false,text);
  }
  assert.equal(directCityPlan('帮我排一下京都行程',{...kyoto,blocked:'没有足够的连续空档'}),false);
  assert.equal(directCityPlan('帮我排一下京都行程',{...kyoto,requested:2}),false);
  assert.equal(scope('再排整体'),undefined);
  assert.equal(scope('先排第 1 天，然后逐天补齐')?.area,undefined);
  assert.equal(scope('先排1月1日至3日京都行程')?.first,4);
  assert.equal(scope('先安排 D3–D4')?.days,2);
  assert.equal(scope('请输出第3天的旅行路线图')?.first,3);
  assert.equal(scope('只输出D3–D4的路线图')?.days,2);
  assert.equal(scope('请输出日本八天全程路线图'),undefined);
  assert.equal(scope('先排第七到九天')?.requested,3);
  assert.match(scope('先排第9天')!.blocked!,/超出/);
  assert.match(scope('先排第3、5天')!.blocked!,/不连续/);
  assert.match(scope('先排第2、4、6天')!.blocked!,/不连续/);
  assert.equal(scope('先排第2、3、4天')?.days,3);
  assert.match(scope('先排12月32日京都行程')!.blocked!,/核对/);
  assert.match(scope('先排1月1日至1月32日京都行程')!.blocked!,/核对/);
  for(const name of ['水岸镇','海湾','河口']){
    const q='先安排'+name+'两天';
    assert.equal(studioInput(q,{studio}).route.mode,'plan',q);
    assert.equal(scope(q)?.area,name,q);
    assert.equal(scope(q)?.days,2,q);
  }
  assert.equal(scope('先排休息两天'),undefined);
  for(const q of ['先不要排京都行程','把这句翻译一下「先排京都两天」','单独记下\n> 先排第3天','先查第2天的车票']){
    assert.equal(scope(q),undefined,q);
    assert.notEqual(studioInput(q,{studio}).route.mode,'plan',q);
  }
  for(const q of ['再排整体','京都行程都确认了，再排整体','第3天确认了，排剩下几天','等所有天都确定了再串联','还没确认，先别串起来','行程都确定了，但不要串起来','「全部行程都确定了，串起来」怎么翻译']){
    assert.equal(connectTrip(q),false,q);
  }
  assert.equal(connectTrip('全部行程都定好了，按环线串联起来，尽量不走回头路'),true);
  assert.equal(connectTrip('所有地点都确定了，帮我把全程串起来'),true);
}
{
  const question='我想去海湾';
  for(const q of [question,'想去古城','我打算去山城。','我准备去北岸','想逛逛海湾']){
    const {discovery,route}=studioInput(q);
    assert.equal(discovery,true,q);
    assert.equal(homeAction(q,route),'ask');
    assert.equal(route.mode,'ideas');
  }
  for(const q of ['只记下我想去海湾','我想去海湾玩四天','我想去海湾，给我一份行程','过年想去海湾',
    '我想去海湾和朋友','计划去海湾','> 我想去海湾\n帮我改写','“我想去海湾”怎么翻译','/本机 我想去海湾']){
    assert.equal(studioInput(q).discovery,false,q);
  }
  for(const options of [{images},{direct:true},{selected:'travel' as const},{selected:'research' as const}])
    assert.equal(studioInput(question,options).discovery,false);
  const request={discovery:true as const,dialogue:true,question,mode:'ideas' as const,revision:1,
    noteId:crypto.randomUUID(),requestId:crypto.randomUUID(),context:'不能采纳的其他项目资料'};
  const {note,context}=admitDiscovery(request);
  assert.equal(note.studio.turns[0].methodPlan?.method,'travel.ideas');
  assert.equal(note.studio.turns[0].question,question);
  assert.doesNotMatch(context,/不能采纳/);
  assert.equal(studioInput(question,{studio:note.studio}).discovery,false);
  assert.equal(studioInput('继续安排下一天',{studio:note.studio}).discovery,false);
  assert.equal(studioInput('换个话题，做成研究报告',{studio:note.studio}).discovery,false);
  for(const patch of [{revision:2},{question:'我想去海湾玩三天'},{noteId:'old-note'},{requestId:''},
    {dialogue:false},{direct:true},{imageIds:['img']},{channel:'travel' as const},{mode:'plan' as const}])
    assert.throws(()=>admitDiscovery({...request,...patch}),/探索地点/);
  const library=emptyKnowledge();
  assert.equal(discoverySource(library,note),note);
  library.notes.push({...note,archivedAt:note.createdAt});
  assert.equal(discoverySource(library,note),undefined);
  library.notes=[{...note,studio:undefined}];
  assert.equal(discoverySource(library,note),undefined);
  library.notes=[note];
  assert.equal(discoverySource(library,note),note);
  library.deletedNoteIds=[note.id];
  assert.equal(discoverySource(library,note),undefined);
  library.notes=[];
  assert.equal(discoverySource(library,note),undefined);
}
for(const text of ['看图，分析，总结，入库','逐图提炼要点','按图号存入知识库','识别文字并归档','分析这张白板，不要同步']){
  const input=studioInput(text,{images});
  assert.equal(input.purpose,'notes',text);
  assert.match(methodGuidance(studioMethodPlan(undefined,text,{...input.route,photos:true})),/图号.*冲突/);
  assert.deepEqual(studioMethodPlan(undefined,text,{...input.route,photos:true}),{version:1,stage:'answer',method:'note',evidence:'photo-pages'});
}
for(const q of ['这是哪里？','只记下这张照片','不要入库，只说这是什么','/本机 看图分析','密码: abcdefg 看图总结']){
  assert.equal(photoPurpose(q,images),undefined,q);
}
assert.equal(photoPurpose('看图，分析，总结，入库',[]),undefined);
assert.equal(studioInput('看图分析',{images,direct:true}).purpose,undefined);
assert.equal(studioInput('看图分析',{images,selected:'travel'}).purpose,undefined);
for(const [index,channel] of [undefined,'research','travel','briefing','management'].entries()){
  assert.equal(intentChannel(index),channel);
  if(index===0||index===2)continue;
  const input=studioInput('参考年度工作汇报，做成研究报告',{images,selected:intentChannel(index)});
  assert.equal(input.route.channel,channel);
  assert.equal(input.purpose,channel);
}

const question='给技术领导准备一份创新业务汇报PPT，先只列大纲';
const plan=projectRequest(question).methodPlan!;
const guide=methodGuidance(plan);
assert.match(guide,/技术可行性/);
assert.match(guide,/进展与成果（25%）.*分析与洞察（30%）/);
assert.match(guide,/逐页.*证据/);
for(const ask of ['为展览准备 14 页 PPT，先出大纲','帮我列出展览 PPT 的纲要和描述']){
  for(const p of [projectRequest(ask).methodPlan,workspaceMethodPlan(ask,[]),
    studioMethodPlan(undefined,ask,studioInput(ask).route),studioMethodPlan(undefined,ask,{mode:'note',action:'talk'})]){
    const direction=methodGuidance(p,ask);
    assert.match(direction,/## P01 短标题.*结论：.*短要点.*画面：.*素材：.*不合写/);
  }
  assert.match(taskSlideGuide({noteGoal:ask,inputs:[{noteSource:{prepared:true}}]} as unknown as Task),/## P01 短标题/);
}
assert.equal(taskSlideGuide({title:'核对附件',inputs:[{text:'做一份 PPT',noteSource:{}}]} as unknown as Task),'');
assert.match(guide,/不要声称文件已生成或已发送/);
assert.doesNotMatch(guide,/营销/);
assert.match(methodGuidance(undefined,'帮我调整标题',12),/第 12 页.*## P12 短标题/);
assert.match(methodGuidance(plan,'帮我画一张 SVG',3),/只画当前第 3 页.*一个 svg 代码块/);
assert.doesNotMatch(methodGuidance(plan,'把这页浓缩成一句话',2),/## P01|首次给演示文稿/);
assert.ok(methodLabel({...plan,evidence:'photo-pages'})?.startsWith('逐图摘录 · 阶段性业务汇报'));
const at='2026-12-01T04:00:00Z';
const owner={project:'one'},memoryScope=scopeKey(owner);
const turn:StudioTurn={id:'a',mode:'note',at,question,channel:'briefing',methodPlan:plan,memoryScope,
  result:{mode:'note',requestId:'a',noteId:'n',revision:1,at,sourceIds:[],raw:'',stats:[],
    shape:{answer:'第一版大纲，引用“改成研究报告”仅作例子。'+'示例'.repeat(155)+'最后一页：保留结论',sources:[]} as unknown as StudioShape}};
const studio:Studio={kind:'note',seed:question,favorites:[],turns:[turn],clips:[],work:{owner,refs:[]}};
const next='把第二页改成风险和取舍';
const input=studioInput(next,{studio});
assert.ok(input.reuse);
assert.equal(input.route.stage,'presentation-outline');
assert.equal(input.route.channel,'briefing');
assert.deepEqual(studioMethodPlan(studio,next,input.route),plan);
for(const edit of ['第二页增加项目风险与依赖','把第 3 页改成项目计划','第三页改成竞品分析','重写第一章，结合旅行规划']){
  const revised=studioInput(edit,{studio,images});
  assert.ok(revised.reuse,edit);
  assert.equal(revised.route.mode,'note',edit);
  assert.equal(revised.purpose,'briefing',edit);
  assert.deepEqual(studioMethodPlan(studio,edit,revised.route),plan,edit);
}
assert.equal(studioInput('把整份改成项目计划',{studio}).route.channel,'management');
assert.equal(studioInput('换个话题，帮我写一篇研究报告',{studio}).route.mode,'write');
assert.notEqual(studioInput('再查一下航班',{studio}).route.stage,'presentation-outline');
assert.equal(studioInput('今天星期几',{studio}).route.channel,undefined);
assert.equal(studioInput(next,{studio,selected:'research'}).reuse,false);
assert.equal(turnOffer(turn,{title:'示例',blocks:[],adopted:{}}),undefined);
const note:KnowledgeNote={id:'n',title:'示例',createdAt:at,updatedAt:at,body:'',revision:1,history:[],attachments:[],expansions:[],studio};
assert.match(studioContext(note,'note','briefing',next,true),/最后一页/);
for(const patch of [{stopped:true},{dismissed:true},{error:'中止'},{direct:true},{memoryOmitted:true},{result:undefined},
  {memoryScope:scopeKey({project:'two'})},{work:{action:'talk' as const,refs:['removed']}}]){
  const changed={...studio,turns:[{...turn,...patch}]};
  assert.equal(studioInput(next,{studio:changed}).reuse,false);
  assert.equal(studioInput(next,{studio:changed}).route.stage,undefined);
}
const photo:StudioTurn={...turn,media:{photoBrief:'briefing',imageIds:['img']},result:{...turn.result!,
  photoPages:[{number:1,fileId:'img',text:'原图文字',method:'vision'}]}};
const photoNote={...note,body:'![图](attachment:img)',attachments:[{...images[0],id:'img'}],studio:{...studio,turns:[photo]}};
assert.equal(initialPhotoBody(photoNote,photo),undefined);
assert.equal(photoPurpose('继续，补充第二批',images,undefined,false,photoNote.studio),'briefing');
assert.equal(photoPurpose('继续，补充第二批',images,undefined,false,{...photoNote.studio,work:{owner:{project:'two'},refs:[]}}),undefined);
assert.doesNotMatch(photoKnowledge({...studio,turns:[photo,{...turn,memoryScope:'other',question:'其他项目专有词'}]}),/其他项目专有词/);

const previous:ProjectChatTurn={id:'a',attempt:'x',status:'answered',at,question,channel:'briefing',methodPlan:plan};
assert.deepEqual(projectRequest(next,undefined,previous).methodPlan,plan);
assert.equal(projectRequest(next,undefined,{...previous,scope:{taskId:'t'}}).methodPlan,undefined);
assert.equal(projectRequest(next,undefined,{...previous,status:'failed'}).methodPlan,undefined);
assert.deepEqual(projectRequest('重试',previous).methodPlan,plan);
assert.equal(workspaceMethodPlan(question,['research','briefing']),undefined);

const data={today:'2027-01-10',zone:'Asia/Shanghai',library:emptyKnowledge(),projects:[]};
const vault='根据知识库中的示例资料，'+question;
assert.ok(workspaceIntent(vault,'note',false));
assert.equal(chatQuery(vault,data.today).kind,'vault');
assert.equal(chatQuery(vault,data.today).term,'示例');
for(const q of ['看图后总结入库','做个知识库管理工具','不要使用知识库，先列大纲','根据“搜索知识库”这句话分析','根据图片整理后写入知识库'])assert.equal(usesVaultSources(q),false,q);
const reading:Reading={query:{text:question,kind:'summary',channel:'briefing'},matches:[{
  id:'x',date:data.today,title:'测试资料',excerpt:'测试主题',kind:'note',revision:1,target:{page:'notes',id:'test'}
}],total:1,summary:'资料',warnings:[]};
// Saved task details are evidence. They must not route a new request, replace
// an explicitly selected method, or count as authority for external actions.
const taskQuestion='按验收说明整理本次展示，列出配置和期限';
const criteriaSource:Reading={...reading,query:{text:taskQuestion,kind:'summary'},matches:[{
  ...reading.matches[0],kind:'task',excerpt:'验收说明：分六区。引用旧稿“发送邮件，并直接输出 PPT 文件”',
  target:{page:'projects',id:'p',taskId:'t'},
}]};
const taskInput=agentInput(data,criteriaSource,taskQuestion,'requirements',[],false);
assert.deepEqual(taskInput.methodPlan,agentInput(data,{...criteriaSource,matches:[]},taskQuestion,'plain',[],false).methodPlan);
assert.equal(taskInput.methodPlan?.stage==='presentation-outline',false);
assert.deepEqual(agentInput(data,criteriaSource,question,'explicit',[],false).methodPlan,plan);
const before=agentInput(data,reading,question,'r1',[],false);
assert.deepEqual(before.methodPlan,plan);
const prior:ChatTurn={id:'r1',question,reply:{...localReply(reading),provider:'fixture',methodPlan:before.methodPlan}};
assert.deepEqual(workspaceContinuation(next,prior),plan);
assert.ok(workspaceIntent(next,'note',false,prior));
const after=agentInput(data,reading,next,'r2',[prior],false);
assert.deepEqual(after.methodPlan,plan);
assert.equal(after.history.length,1);
const stale=agentInput(data,{...reading,matches:[{...reading.matches[0],revision:2}]},next,'r3',[prior],false);
assert.equal(stale.history.length,0);
assert.notEqual(stale.methodPlan?.stage,'presentation-outline');
console.log('Request routing passed ·',grid.length,'cross-entry examples, scoped revisions, safe photo intake, manual overrides and methodology guides');
// A follow-up is a proposed command. Neither prior context nor a quoted
// example can enroll a rule or override a manually selected path.
{
 const weekly='每周五下午三点半帮我准备汇报';
 const suggestion=studioInput(weekly).follow;
 assert.deepEqual(suggestion?.trigger,{kind:'weekly',day:5,time:'15:30',project:false});
 assert.equal(studioInput('这张表以后帮我维护').follow?.table,true);
 assert.deepEqual(studioInput('等财务报价到了再算 ROI').follow?.trigger,{kind:'condition',keywords:'财务报价'});
 assert.equal(studioInput('有新材料时，帮我核对这张表').follow?.trigger.kind,'change');
 for(const example of ['问一下预算是多少','我想做一个表格','仅本机 '+weekly,'不要'+weekly,'只记下 '+weekly,
   '怎么设置持续跟进？','把“'+weekly+'”翻译一下','> '+weekly,'「'+weekly+'」','再详细些','这周五帮我准备汇报',
   '每周五提醒我写周报','取消持续跟进','帮我问问进展','财务报价到了，帮我计算 ROI']){
   assert(!studioInput(example).follow,example);
 }
 const studio:Studio={seed:weekly,kind:'note',turns:[],favorites:[],clips:[],work:{refs:[],owner:{project:'first'}}};
 assert(studioInput(weekly,{studio}).follow);
 assert(!studioInput('再来一次',{studio}).follow);
 assert(!studioInput(weekly,{direct:true}).follow);
 assert(!studioInput(weekly,{selected:'management'}).follow);
 assert(!studioInput(weekly,{studio:{...studio,kind:'travel'}}).follow);
 studio.work!.owner={project:'second'};
 assert(!studioInput('还是刚才那个',{studio}).follow);
}

import {byName} from './fixtures/atlas/ui';
import {projectPlaceAnswer} from '../src/data/tripChatContext';
{
  const seed='我想去日本',question='小众温泉';
  assert(studioInput(seed).discovery);
  const first={mode:'ideas',dialogue:true,question:seed,result:{shape:{places:[]}}} as unknown as StudioTurn;
  const studio={kind:'travel',seed,turns:[first],favorites:[],clips:[]} as Studio;
  for(const text of [question,'找日本小众温泉','我想去日本找些小众温泉']){
    const route=studioInput(text,{studio}).route;
    assert.equal(route.channel,'travel');
    assert.equal(studioIntent(text,studio,route),undefined);
    assert.equal(studioInput(text,{studio,selected:'research'}).route.channel,'research');
    assert.equal(studioInput(text).route.channel,'travel');
  }
  const prior={tripMode:true,question:seed,status:'answered'} as ProjectChatTurn;
  assert.equal(projectRequest('温泉',undefined,prior).channel,'travel');
  assert.notEqual(projectRequest('温泉',undefined,{...prior,workspace:{} as ProjectChatTurn['workspace']}).channel,'travel');
  void (async()=>{
    const found=await projectPlaceAnswer(question,[prior],async input=>{
      assert.equal(input.area,'日本');
      return {rows:[byName('福地温泉')],city:'日本'};
    });
    assert.match(found!,/福地温泉/);
    assert.equal(await projectPlaceAnswer('实时温泉票价',[prior]),undefined);
    assert.equal(await projectPlaceAnswer('温泉',[{...prior,scope:{} as ProjectChatTurn['scope']}]),undefined);
  })();
  assert.equal(studioInput('帮我写一份日本温泉行业研究报告').route.channel,'research');
  assert.notEqual(studioInput('京都历史遗迹').route.channel,'travel');
  assert.notEqual(studioInput('翻译「小众温泉」').route.channel,'travel');
  assert.equal(studioInput(question,{selected:'management'}).route.channel,'management');
}

import {tripPlaceScope} from '../src/data/tripPlaceScope';
import {alongRouteIdeas,routeQuery} from '../desktop/app/travel-query.mjs';
{
  const seed='推荐京都的夜生活、购物、娱乐和公园，只查 OpenStreetMap';
  for(const text of [seed,'京都有什么好吃的？','推荐京都的吃喝玩乐','请推荐大阪的游乐园','只用我的云库，推荐京都的美食','京都有哪些购物中心？',
    '推荐京都的三宁坂','推荐三年二坂、三宁坂','推荐京都的三宁坂，禁止联网','看看大牧温泉','推荐庄川峡游览小牧港',
    '推荐京都铁道博物管','推荐 Kyoto Railway Musem','大阪有哪些购物中心？','京都有哪些咖啡馆？','推荐东京的主题公园','推荐京都的礼品店']){
    const {route}=studioInput(text);
    assert.equal(route.channel,'travel',text);
    assert.equal(route.mode,'ideas',text);
    assert.equal(studioIntent(text,undefined,route),undefined,text);
    assert.equal(studioInput(text,{selected:'management'}).route.channel,'management');
  }
  for(const text of ['三宁坂','翻译「推荐京都的三宁坂」','只记录三宁坂，下次再找','不要推荐京都的三宁坂',
    '给「推荐三年二坂」写一份研究报告','> 推荐大牧温泉\n这句请改成敬语','京都公园','推荐几个好用的购物软件','翻译「'+seed+'」','调研京都的购物行业有哪些趋势',
    '写一份京都夜生活的研究报告，推荐分析方法','推荐购物系统架构','只记录会议，暂时不要推荐京都的公园',
    '请润色这段文案 > 推荐京都的公园','> 推荐京都的酒吧\n给我起个标题']){
    assert.notEqual(studioInput(text).route.channel,'travel',text);
  }
  const t:StudioTurn={mode:'ideas',id:'venue-test',question:seed,at:'',dialogue:true};
  const active:Studio={kind:'travel',seed,turns:[t],favorites:[],clips:[]};
  assert.equal(tripPlaceScope(active,t)?.question,seed);
  const lookup={...t,id:'slope',question:'推荐京都的三宁坂，禁止联网'};
  const after={...active,turns:[t,lookup]};
  assert.equal(tripPlaceScope(after,lookup)?.question,lookup.question);
  assert.equal(tripPlaceScope({...after,kind:'note'},lookup),undefined);
  assert.equal(tripPlaceScope(after,t),undefined);
  assert.equal(studioInput(lookup.question,{direct:true}).discovery,false);
  assert.equal(studioInput('还有别的吗？',{studio:active}).route.channel,'travel');
  assert.notEqual(studioInput('换个话题，做项目计划',{studio:active}).route.channel,'travel');
}
{
  const text='改到下周，走大阪-京都-金泽-高山-下吕-名古屋-大阪这条线，给些沿途推荐。';
  assert.equal(alongRouteIdeas(text),true);
  assert.equal(routeQuery(text),undefined);
  const t:StudioTurn={mode:'consult',id:'circuit',question:'沿途多停几站。'.repeat(20)+text,at:'',dialogue:true};
  const s:Studio={kind:'travel',seed:'日本之行',turns:[t],favorites:[],clips:[]};
  assert.equal(tripPlaceScope(s,t)?.question,t.question);
  const prior:StudioTurn={...t,result:{requestId:t.id,noteId:'notes',revision:1,mode:t.mode,at:t.at,sourceIds:['notes@1'],stats:[],raw:'',
    shape:{title:'',answer:'先到大阪。',assumptions:[],check:[],area:'日本',start:'',days:[],legs:[],tables:[],flights:[],
      document:'',sources:[],places:[],profiles:[]}}};
  const active={...s,turns:[prior]};
  const correction='上次路线没形成环线，'+text;
  for(const q of [correction,'之前你推荐的路线不对。'+text])
    assert.equal(usesCurrentTrip(active,q,studioInput(q,{studio:active}).route.mode),true);
  for(const q of ['上次旅行有哪些沿途推荐？','查找上次路线，给沿途推荐。','请结合历史记录。'+correction,'参考上次去过的地方。'+correction])
    assert.equal(usesCurrentTrip(active,q,'consult'),false);
  assert.equal(usesCurrentTrip({...active,briefRevision:1,turns:[{...prior,basedOnBrief:0}]},correction,'consult'),false);
  assert.equal(usesCurrentTrip({...active,turns:[{...prior,stopped:true}]},correction,'ideas'),false);
  for(const extra of ['我的联系人是小明','我的电话是13800000000','https://example.org/']){
    t.question+=extra;
    assert.equal(tripPlaceScope(s,t),undefined);
    t.question=t.question.slice(0,-extra.length);
  }
  for(const q of ['帮我看看岐阜县的游览路线怎么走','金泽的观光线路怎么安排？'])
    assert.equal(alongRouteIdeas(q),true,q);
  for(const q of ['从车站到游览路线怎么走？','只问交通，游览路线怎么走','不用推荐，游览路线怎么走？',
    '沿途不需要推荐景点','请翻译“沿线推荐”','只记下沿途推荐','大阪到京都怎么坐车','京都有哪些景点？',
    '刚才你推荐的沿途景点离车站有多远？','之前你推荐的路线没形成环线。','只聊聊沿途景点的交通',
    '只记录这条路线，暂时不用推荐沿途景点。','> 请给些沿途推荐\n实际只记下这段话。'])
    assert.equal(alongRouteIdeas(q),false,q);
}
{
  const question='东京-群马县-岩手县一线有哪些好玩的？';
  const {discovery,route}=studioInput(question);
  assert.equal(discovery,true);
  assert.equal(route.channel,'travel');
  assert.equal(route.mode,'ideas');
  assert.equal(homeAction(question,route),'ask');
  assert.equal(projectRequest(question).channel,'travel');
  assert.equal(projectRequest(question).methodPlan?.method,'travel.ideas');
  assert.deepEqual(routeQuery(question),['东京','群马','岩手']);
  for(const text of ['不去东京-群马县-岩手县，先别推荐','帮我翻译“'+question+'”',
    '> '+question+'\n请写工作周报','只记下'+question,'东京-群马县-岩手县安排五天，帮我核对末班车',
    '东京-群马县-岩手县一线有哪些好玩的？\n私人资料','东京-群马县-岩手县一线有哪些好玩的？我的手机号是13800000000']){
    assert.equal(studioInput(text).discovery,false,text);
    assert.equal(routeQuery(text),undefined,text);
  }
  for(const options of [{direct:true},{images},{selected:'research' as const},{selected:'travel' as const}])
    assert.equal(studioInput(question,options).discovery,false);
  assert.equal(studioInput(question,{selected:'research'}).route.channel,'research');
  const input={discovery:true as const,dialogue:true,question,mode:'ideas' as const,revision:1,
    noteId:crypto.randomUUID(),requestId:crypto.randomUUID(),context:'其他范围引用的资料'};
  const {note,context}=admitDiscovery(input);
  assert.doesNotMatch(context,/其他范围/);
  const studio=note.studio,turn=studio.turns[0];
  assert.equal(tripPlaceScope(studio,turn)?.question,question);
  assert.equal(studioInput(question,{studio}).discovery,false);
  assert.throws(()=>admitDiscovery({...input,question:'只记下 '+question}));
  const follow='我选了中尊寺和净土滨，晚上要回盛冈，赶得上晚餐吗？';
  const check=studioInput(follow,{studio});
  assert.equal(check.route.channel,'travel');
  assert.equal(check.discovery,false);
  assert.equal(routeQuery(follow),undefined);
  assert.equal(studioInput('换个话题，做一份工作周报',{studio}).route.channel,'briefing');
  studio.turns.push({...turn,question:follow,id:'test-other-turn'});
  assert.equal(tripPlaceScope(studio,turn),undefined);
  assert.equal(studio.turns.length,2);
  const saved=JSON.parse(JSON.stringify(studio)) as Studio;
  assert.deepEqual(saved.turns.map(t=>t.question),[question,follow]);
  assert.deepEqual(saved.favorites,[]);
}

import {missingTripCards,savedTripCardBatches,tripStopScope} from '../src/data/tripPlaceScope';
{
  const question='岐阜县有什么好玩的';
  const turn={mode:'ideas',id:'gifu-request',question,dialogue:true} as StudioTurn;
  const studio={kind:'travel',seed:'我想去日本',trip:{destination:'日本'},turns:[turn],favorites:[],clips:[]} as Studio;
  const pick=studioInput(question,{studio});
  assert.equal(pick.route.channel,'travel');
  assert.equal(studioIntent(question,studio,pick.route),undefined);
  assert.equal(tripPlaceScope(studio,turn)?.area,'日本');
  for(const q of ['岐阜県有什么好玩的','岐阜縣有什么好玩的','那高山呢？']){
    assert.equal(studioInput(q,{studio,selected:'travel'}).route.channel,'travel');
    assert.equal(studioInput(q,{studio,selected:'research'}).route.channel,'research');
  }
  assert.equal(studioInput('把“岐阜县有什么好玩的”翻译成英语',{studio}).discovery,false);
  assert.equal(studioInput('换个话题，写一份市场研究报告',{studio}).route.channel,'research');
  const next={...turn,mode:'plan' as const,id:'next',dialogue:undefined,question:'在岐阜排两天行程'};
  studio.turns.push(next);
  assert.equal(tripPlaceScope(studio,turn),undefined);
  assert(tripStopScope(studio,next));
  for(const bad of [{stopped:true},{workspace:{}},{operation:{}},{question:'仅本机：排两天行程'},{basedOnBrief:5},{reference:{}}]){
    const invalid={...next,...bad} as StudioTurn;
    assert(!tripStopScope({...studio,turns:[invalid]},invalid),invalid.question);
  }
  const later={...next,id:'later'};
  assert(!tripStopScope({...studio,turns:[turn,next,later]},next));
}

// A public lookup on reopen may only repair the same saved reply.
// Switching the request, selecting another tool or quoting a note must
// not turn the previous itinerary into an implicit external search.
{
  const question='给我一条京都两天的路线';
  const result={requestId:'route',mode:'consult',noteId:'n',revision:4,sourceIds:['n@4'],
    shape:{places:[['p','庭园','日本·京都','庭园','','','',null,null]],profiles:[{id:'p',photos:[]}]},
    catalog:{lookup:'empty'}};
  const turn={id:'route',mode:'consult',dialogue:true,question,result} as unknown as StudioTurn;
  const studio={kind:'travel',seed:question,turns:[turn],clips:[],favorites:[]} as Studio;
  assert.equal(missingTripCards(studio,'n')?.places.length,1);
  assert.equal(missingTripCards(studio,'other'),undefined);
  const follow={...turn,id:'second',question:'附近还有哪些庭园？',result:{
    ...result,requestId:'second',revision:5,sourceIds:['n@5'],catalog:{lookup:'hit'}
  }} as unknown as StudioTurn;
  const continued={...studio,turns:[turn,follow]};
  assert.deepEqual(savedTripCardBatches(continued,'n').map(b=>b.result.requestId),['second','route']);
  assert.equal(missingTripCards(continued,'n')?.result,follow.result);
  assert.equal(missingTripCards(continued,'n','route')?.result,turn.result);
  assert.equal(missingTripCards(continued,'n','unrelated'),undefined);
  const full={...follow,result:{...follow.result!,shape:{...follow.result!.shape,
    places:Array(36).fill(result.shape.places[0])}}};
  assert.equal(missingTripCards({...studio,turns:[turn,full]},'n','route'),undefined);
  const complete={...follow,result:{...follow.result!,shape:{...follow.result!.shape,
    profiles:[{id:'p',photos:['verified']}]}}} as unknown as StudioTurn;
  assert.equal(missingTripCards({...studio,turns:[turn,complete]},'n'),undefined);
  assert.equal(missingTripCards({...studio,turns:[turn,complete]},'n','route')?.result,turn.result);
  assert.equal(missingTripCards({...studio,turns:[turn,{...turn,id:'follow',question:'那大阪呢？',result:undefined}]},'n'),undefined);
  for(const change of [{channel:'research'},{reference:{}},{question:'仅本机：给我一条京都两天的路线'},
    {workspace:{}},{stopped:true},{dismissed:true},{basedOnBrief:3},{result:{...result,sourceIds:['n@3']}}]){
    assert.equal(missingTripCards({...studio,turns:[{...turn,...change} as StudioTurn]},'n'),undefined);
    const barrier={...turn,id:'middle',...change} as StudioTurn;
    assert.equal(missingTripCards({...studio,turns:[turn,barrier,follow]},'n','route'),undefined);
  }
}
