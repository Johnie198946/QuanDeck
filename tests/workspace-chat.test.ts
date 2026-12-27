import assert from 'node:assert/strict';
import {flightRequestDraft} from '../src/data/receiptFlightResults';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {ensureCollaboration} from '../src/data/collaboration';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newTripDay,newTripItem} from '../src/data/tripPlan';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {cardEvidence,chatDocument,flightEvidence} from '../src/data/projections/chatCards';
import {fencedBlock} from '../src/data/sentenceCards';
import {interleaveAnswers} from '../src/data/chat/transcript';
import {chatTripBrief} from '../src/data/chat/travel';
import {chatQuery,periodFor,scheduleDraft,projectFollowUp} from '../src/data/chat/query';
import {routesToWorkspace,workspaceIntent,localCommand,bindCall,sourceRequest,reportWithDraft,matchingTools} from '../src/data/chat/commands';
import {settingsFor,proposals,type SettingsView} from '../src/data/chat/settings';
import {toolLabels,toolGroups,type ChatTurn,type Query} from '../src/data/chat/catalog';
import {clean,cleanAnswer,hasSecret} from '../src/data/chat/privacy';
import {answerDraft,attachDraft} from '../src/data/chat/drafts';
import {localReply,agentInput,parseWorkspaceAnswer} from '../src/data/chat/responses';
import {readWorkspace} from '../src/data/projections/chatRead';
import {visibleWorkspace,type WorkspaceData} from '../src/data/projections/chatSources';
import {savedReports} from '../src/data/projections/chatHistory';
import {reportDraftPrefix} from '../src/data/workReport';

const today='2027-01-06',now=new Date(2027,0,6,9,10);
const at=today+'T07:00:00Z',yesterday='2027-01-05T04:00:00Z';
const blank=():WorkspaceData=>({library:emptyKnowledge(),projects:[],today,zone:'Asia/Shanghai'});
const data=blank();
const q=(text:string,prev?:Query)=>chatQuery(text,today,prev);
const read=(text:string)=>readWorkspace(data,q(text));
const note=(id:string,title:string,body:string):KnowledgeNote=>({
  id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[],
});
for(const text of ['工作总结','我的日程','笔记列表','有哪些项目','历史旅行参考','所有任务','搜索预算','我的收藏','之前的版本','项目对话历史','有哪些经验','项目进展','查找附件','收件箱']){
  const r=read(text);
  assert.equal(r.total,0,text);
  assert.deepEqual(r.matches,[]);
  assert.doesNotMatch(localReply(r).answer,/\[\d+\]/);
}
assert.deepEqual([...new Set(toolGroups.flatMap(g=>g.tools))].sort(),Object.keys(toolLabels).sort());
for(const [phrase,start,end=start] of [
  ['本周日报','2027-01-04','2027-01-10'],['那上周呢','2026-12-28','2027-01-03'],
  ['去年12月31日到2027年1月2日','2026-12-31','2027-01-02'],['上个月','2026-12-01','2026-12-31'],
  ['本月工作总结','2027-01-01','2027-01-31'],['上个季度','2026-10-01','2026-12-31'],
  ['上周五','2027-01-01'],['下周二','2027-01-12'],['明天','2027-01-07'],
  ['12月3日至8日','2027-12-03','2027-12-08'],['2026-12-27 至 2027-01-02','2026-12-27','2027-01-02'],
  ['上半年','2027-01-01','2027-06-30'],['去年下半年','2026-07-01','2026-12-31'],
  ['最近半年','2026-07-07',today],['季度工作总结','2027-01-01','2027-03-31'],
  ['过去七天','2026-12-31',today],['最近两周','2026-12-24',today],['过去一年','2026-01-07',today],
])assert.deepEqual(periodFor(phrase,today),{start,end},phrase);
assert.deepEqual(periodFor('最近一个月','2027-03-31'),{start:'2027-03-01',end:'2027-03-31'});
assert.deepEqual(periodFor('过去一年','2028-02-29'),{start:'2027-03-01',end:'2028-02-29'});
assert.throws(()=>periodFor('2月29日',today),/日期/);
assert.throws(()=>periodFor('从12月3日到1月3日',today),/起始/);
assert.equal(periodFor('3-5天旅行',today),undefined);
assert.equal(q('上周我做了些什么').kind,'summary');
assert.equal(q('把过去三个月的工作做个总结').kind,'summary');
assert.equal(q('帮我把这周做过的事情整理一下').kind,'summary');
assert.equal(q('我上次去东京花了多少钱').term,'东京');
assert.equal(q('根据上次去日本的经验帮我规划上海到京都的7天旅行').term,'日本');
assert.equal(q('给我工作参考').kind,'reference');
assert.equal(q('那上周呢',q('总结本周工作')).kind,'summary');
assert.equal(q('根据过往旅行记录，为下个月规划新行程').period,undefined);
assert.equal(q('参考去年的苏州行程，为下个月规划新行程').period?.start,'2026-01-01');
assert.equal(q('看看历史周报').kind,'history');
assert.equal(q('看看历史周报').period,undefined);
assert.equal(q('在知识库搜三角梅').kind,'vault');
assert.equal(q('在知识库搜三角梅').term,'三角梅');
assert.equal(q('关于印刷的笔记').term,'印刷');
for(const phrase of ['查下日程，后天要做什么','我去年五一的行程里都吃了啥','跨项目总结这周的工作','打开工具授权','把桌面提醒关掉','/chat 三天行程','我有哪些笔记','我上次出差住的哪家酒店','之前看过哪些航班'])
  assert.equal(routesToWorkspace(phrase,'note'),true,phrase);
for(const phrase of ['第三桥和温泉从车站过去具体怎么走？再帮我找一个好到的机位，先看地点和照片。',
  '冬天从早户站步行过去安全吗？','坐巴士过去要多久？','从机场过去方便吗？','我该怎么过去？']){
  assert.equal(workspaceIntent(phrase,'note',false),undefined,phrase);
}
for(const phrase of ['查一下我过去一年去日本的行程','从车站过去要多久？参考我之前的旅行记录',
  '步行过去。查查过去的项目资料','查过去的温泉行程','/工作台 从车站过去怎么走？']){
  assert.ok(workspaceIntent(phrase,'note',false),phrase);
}
for(const phrase of ['我在河边看到一只猫','给我一份旅行计划，想慢慢逛几天','做成卡片','把这段译成英文'])
  assert.equal(routesToWorkspace(phrase,'note'),false,phrase);
{
  const request='从香港出发，想去北海道玩 8 天，想拍风景、看雪。航班还没订。先找几个有照片的地方。';
  assert(!routesToWorkspace(request,'note'));
  assert(!routesToWorkspace(request,'task'));
  assert.equal(localCommand(request,undefined)?.tool,'travel');
  assert.equal(localCommand('请查一下香港到札幌的航班，想去北海道玩8天',undefined)?.tool,'flights');
  assert(routesToWorkspace('查一下我的旧行程，看看上次去日本的航班','note'));
}
for(const phrase of ['帮我修改头像组件的布局，说明如何配置权限','帮我搜索网页上的景点','把上周工作总结改成红色版式',
  '改写这句话：“打开个人资料”','帮我润色以下说明：如何关闭桌面通知','请按照批注修改交付物','翻译“新建任务”']){
  for(const area of ['note','project','task'] as const)assert.equal(workspaceIntent(phrase,area,false),undefined,phrase);
}
assert.equal(localCommand('搜索《关闭桌面通知》',undefined),undefined);
assert.equal(localCommand('打开笔记《删除项目》',undefined)?.tool,'viewNote');
assert.equal(localCommand('用刚才的参考规划旅行',undefined)?.tool,'travel');
assert(!routesToWorkspace('新建任务「建模」','project'));
assert(!routesToWorkspace('给这篇笔记追加一段话','note'));
assert.equal(localCommand('不要改名，只查看我的资料',undefined),undefined);
assert.equal(localCommand('搜一下香港到迪拜的飞机',undefined)?.tool,'flights');
assert.equal(localCommand('搜一下香港到迪拜的飞机',undefined)?.date,'');
assert.equal(localCommand('搜上次的机票记录',undefined),undefined);
assert.equal(localCommand('找下周二香港到迪拜的机票',undefined,undefined,now)?.date,'2027-01-12');
assert.deepEqual(flightRequestDraft('查询两人香港到迪拜直飞的商务舱机票'),
  {from:'香港',to:'迪拜',cabin:3,adults:2,offers:[],directOnly:true});
assert.equal(localCommand('请打开日历',undefined)?.tool,'schedule');
assert.deepEqual(localCommand('打开上周周报',undefined,undefined,now),{tool:'reports',date:'2026-12-28',period:'week'});
assert.deepEqual(localCommand('打开上个月的月报',undefined,undefined,now),{tool:'reports',date:'2026-12-01',period:'month'});
assert.equal(localCommand('打开甘特图',undefined)?.tool,'gantt');
assert.equal(localCommand('打开任务看板',undefined)?.tool,'board');
assert.equal(localCommand('验收任务「核对纸样」',undefined)?.tool,'taskDetail');
assert.deepEqual([...matchingTools('周报')],['reports']);
assert.deepEqual([...matchingTools('研究报告')],['note']);
assert.equal(localCommand('做一份研究报告：纸张含水率',undefined)?.format,'研究报告');
assert.equal(localCommand('记下灵感：曲面展架',undefined)?.text,'曲面展架');
assert.equal(localCommand('新建工作汇报笔记《进展》，内容是明天复测',undefined)?.format,'工作汇报');
assert.deepEqual([...matchingTools('导出')],['data']);
assert.ok(matchingTools('设置').has('permissions'));
assert.deepEqual(localCommand('任务「年度展览」优先级改为P2，并设为里程碑',undefined)?.plan,{priority:'P2',milestone:true});
assert.equal(localCommand('把泉州加入我的想去',undefined)?.text,'泉州');
assert.deepEqual(localCommand('把项目「插画展」的负责人改为李青，目标改为分两期开展，截止日期改到下周一',undefined,undefined,now),
  {tool:'editProject',ownerName:'李青',text:'分两期开展',deadline:'2027-01-11'});
assert.equal(localCommand('项目「插画展」改名为「新插画展」',undefined)?.title,'新插画展');
assert.equal(localCommand('新建项目「第一册」，目标是三月出版',undefined)?.text,'三月出版');
assert.equal(localCommand('新建笔记《分镜》，内容是第一句。',undefined)?.text,'第一句。');
assert.equal(localCommand('明天下午三点提醒我准备展览',undefined,undefined,now)?.title,'准备展览');
assert.equal(scheduleDraft('下周二上午十点提醒我在场地会合',now).date,'2027-01-12');
assert.equal(scheduleDraft('下周二上午十点提醒我在场地会合',now).title,'在场地会合');
assert.equal(scheduleDraft('明天下午三点提醒我开会，预留半小时',now).time,'15:00');
assert.equal(scheduleDraft('待办：明天复核数字',now).time,'');
assert.equal(scheduleDraft('明天下午三点提醒我开会，预留半小时',now).minutes,30);
assert.equal(scheduleDraft('明天下午三点提醒我申请请假，预留一个半小时',now).title,'申请请假');
assert.equal(scheduleDraft('明天下午三点提醒我申请请假，预留一个半小时',now).minutes,90);
assert.throws(()=>localCommand('明天25:30提醒我出发',undefined,undefined,now),/时间/);
const config:SettingsView={values:{name:'原名',notifications:true,alertStalled:true,browser:'auto',defaultAgent:'codex'},
  agents:[{id:'codex',name:'Codex'},{id:'claude',name:'Claude'}],details:{},warnings:[]};
for(const text of ['别关闭桌面提醒','怎么关闭桌面提醒','桌面提醒关闭了吗？','如果打开桌面通知','我想知道如何更改默认 Agent','把默认 Agent 改为找不到的助手']){
  assert.equal(proposals(text,config).length,0,text);
}
assert.deepEqual(proposals('显示名改为南方，并关闭桌面提醒',config).map(c=>[c.key,c.after]),[['name','南方'],['notifications',false]]);
assert.deepEqual(proposals('把默认 Agent 换成 Claude',config).map(c=>c.after),['claude']);
assert.equal(proposals('把任务浏览器切换到 ego-lite',config)[0].after,'ego-lite');
assert.deepEqual(proposals('关闭执行久未更新提醒',config).map(c=>c.key),['alertStalled']);
assert.deepEqual(settingsFor('查看所有设置'),['profile','agents','toolkit','permissions','library','maps','notifications','data']);
assert.deepEqual(settingsFor('打开工具库'),['toolkit']);
assert.deepEqual(settingsFor('测试 FFmpeg'),['toolkit']);
assert.deepEqual(settingsFor('请改写「安装 Ego Lite」这句话'),[]);
assert.deepEqual(settingsFor('帮我把所有的通知都关掉'),['notifications']);
assert.deepEqual(settingsFor('帮我开启自动保存'),['library']);
assert.deepEqual(proposals('帮我把所有的通知都关掉',config).map(c=>[c.key,c.after]),[['notifications',false]]);
assert.deepEqual(proposals('打开通知设置',{...config,values:{notifications:false}}),[]);
assert.deepEqual(settingsFor('在知识库搜三角梅'),[]);
assert.deepEqual(settingsFor('打开经验目录','profile'),[]);
assert.deepEqual(settingsFor('打开任务管理','agents'),[]);
assert.deepEqual(settingsFor('打开这里','notifications'),['notifications']);
assert.deepEqual(settingsFor('数据备份'),['data']);
assert.deepEqual(settingsFor('管理端外摘录权限'),['permissions']);
assert.deepEqual(settingsFor('把首选的 Agent 改为 Claude'),['agents']);
assert.deepEqual(settingsFor('请更换头像'),['profile']);
assert.deepEqual(settingsFor('帮我导出笔记'),['data']);
assert.deepEqual(settingsFor('新建笔记《关闭桌面通知》'),[]);
assert.deepEqual(settingsFor('搜索「地图服务」'),[]);
assert.deepEqual(settingsFor('关闭授权提醒'),['notifications']);
assert.deepEqual(proposals('显示名=熙和，关闭所有提醒',config).map(c=>c.after),['熙和',false]);
assert(hasSecret('地图密钥是DEMO_NOT_A_REAL_KEY'));
assert(!hasSecret('查看地图密钥是否配置'));
assert(!hasSecret('查看 Google Maps API Key 是否配置'));
assert(hasSecret('Google Maps API Key 配置值_for_testing'));
assert(hasSecret('Google Maps API Key: demo_credential_for_test'));
assert.deepEqual(settingsFor('查看 Google Maps API Key 是否配置'),['maps']);
assert.doesNotMatch(clean('token=TEST_CREDENTIAL_VALUE 链接 https://example.org/a?key=HIDE'),/CREDENTIAL|HIDE/);
const p=createEmptySnapshot({id:'show',name:'插画展'});
const other=createEmptySnapshot({id:'school',name:'儿童插画展'});
const deleted=createEmptySnapshot({id:'past',name:'撤销项目',deletedAt:at});
function task(s:typeof p,text:string,progress:string){
  s.tasks['draw-'+s.project.id]={id:'draw-'+s.project.id,title:text,createdAt:yesterday,manualLock:true,completion:null,
    sessionIds:[],inputs:[{id:'instructions',at:yesterday,text:'需要耐水材质'}],personalRecords:[
      {id:'public',at,text:progress,progressOrigin:{kind:'home'},nextStep:'确认印量'},
      {id:'memo',at,text:'私有草稿不纳入汇报'},
    ]};
  ensureCollaboration(s);
}
task(p,'确认纸样','已经核对印刷色彩');
task(other,'确认纸样','儿童区展台已完成');
task(deleted,'不再使用','不再返回');
data.projects.push(p,other,deleted);
const n=note('journal','供应商调研','北门有三角梅。\n密钥是SHOULD_BE_HIDDEN');
n.history.push({at:yesterday,revision:1,title:'供应商调研',body:'旧版未使用纸样'} as KnowledgeNote['history'][number]);
n.revision=2;
n.annotations=[{id:'ink',text:'包装应保留光泽',at}];
n.libraryStarred=true;
const trip=note('coast','横滨旅行','住港口附近的民宿');
trip.projectTripPlan={revision:1,title:'横滨两天',ideas:[newTripItem('美术馆')],days:[
  {...newTripDay('港口'),items:[newTripItem('轮渡')]},newTripDay('美术馆')],
  schedule:{startDate:'2026-08-28',dayCount:2,automaticIds:[],heldIdeaIds:[]}};
const archived={...note('old','归档内容','已删除不展示'),archivedAt:at};
data.library.notes=[n,trip,archived,{...note('spec','旧规范','不再返回'),specProjectId:'past'},note('removed','移除内容','不再返回'),note(analysisNoteId('past'),'项目已删除','不再返回')];
data.library.deletedNoteIds=['removed'];
const untouched=structuredClone(data);
assert.equal(read('我的批注').matches[0].excerpt,'包装应保留光泽');
assert.equal(read('搜索「保留光泽」').total,0);
assert.equal(cardEvidence([null,{kind:'flights',offers:null},{kind:'places',places:[null,{name:'旧车站'}]}] as unknown as Parameters<typeof cardEvidence>[0]),'历史候选航班，未核价\n历史推荐 · 旧车站');
const snapshot=blank(),bay=note('bay','海边走走','留一晚看日落');
bay.expansions.push({id:'first',at,question:'海湾小镇有哪些地方值得去？',selection:{quote:bay.body,offset:0,before:'',after:''},answer:'先看看北边。',sourceIds:[],
  travelCards:[{kind:'places',places:[{name:'北岸展厅',address:'海岸路20号',photoUrl:'https://example.org/photo-omit'}]},
    {kind:'flights',from:'HKG',to:'KIX',offers:[{airline:'测试航司',flightNumber:'QA805',price:500,currency:'HKD'}]},
    {kind:'route',title:'海岸线',stops:[{id:'internal-stop',label:'穿山公园'}],legs:[]}]});
snapshot.library.notes=[bay];
const oldPlaces=readWorkspace(snapshot,q('上次去海湾小镇有哪些景点'));
assert.equal(oldPlaces.total,1);
assert.deepEqual(oldPlaces.matches[0].target,{page:'notes',id:'bay',answerId:'first'});
assert.match(oldPlaces.matches[0].excerpt,/北岸展厅.*海岸路20号.*历史候选航班.*QA805.*穿山公园/);
assert.doesNotMatch(oldPlaces.matches[0].excerpt,/internal-stop|photo-omit/);
bay.receiptEdits={first:'改走海边步道。'};
assert.equal(readWorkspace(snapshot,q('搜索「北岸展厅」')).total,0);
const flight={from:'HKG',to:'KIX',date:'2027-03-01',itinerary:JSON.stringify({version:1,outbound:{segments:[
  {airline:'测试航司',from:'HKG',to:'KIX',departure:'2027-03-01T09:00',arrival:'2027-03-01T13:30',number:'QA601',airlineLogo:'internal-logo'},
]}})};
assert.match(flightEvidence(flight),/已录入航段.*QA601.*HKG.*KIX/);
const block=(kind:string,fields:Record<string,string>)=>fencedBlock(JSON.stringify({kind,fields,id:'internal-camera',steps:[]}));
const adapted=chatDocument([block('flight',flight),block('task',{title:'整理计划',owner:'小石',description:'核对明细',image:'private-img'})].join('\n'));
assert.match(adapted,/QA601[\s\S]*整理计划.*核对明细.*小石/);
assert.doesNotMatch(adapted,/itinerary|internal-|private-img|quandeck/);
const listed=blank();
listed.library.notes.push(note('groceries','补充物资','- 补充展牌\n- ~~入口海报~~\n- 雨棚 ~~一座~~ 两座'));
const todoLines=readWorkspace(listed,q('哪些事项还没有划掉'));
assert.equal(todoLines.total,2);
assert.match(JSON.stringify(todoLines.matches),/部分划去/);
assert.equal(read('日程成果库').total,0);
assert.equal(read('谁在执行').total,0);
assert.equal(visibleWorkspace(data).library.notes.length,2);
assert.equal(read('搜索「不再返回」').total,0);
assert.equal(read('搜索「已删除不展示」').total,0);
assert.equal(read('搜索「三角梅」').matches[0].note,n.id);
assert.equal(read('《供应商调研》的修改历史').matches[0]?.kind,'revision');
assert.equal(read('收藏的笔记').total,1);
assert.equal(read('儿童插画展有哪些任务').total,1);
assert.equal(read('查看所有项目').total,2);
assert.equal(read('搜索耐水材质').matches.length,2);
assert.equal(read('本周工作总结').query.period?.end,today);
for(const s of ['总结最近30天项目进展','帮我总结最近半年项目','整理上半年项目进度','总结过去三个月项目进展']){
  assert.equal(read(s).query.missingProject,undefined,s);
  assert.ok(read(s).total>0,s);
}
assert.equal(reportWithDraft(q('今年工作总结'),'内容',today),undefined);
assert.equal(reportWithDraft(q('2026年12月31日至2027年1月2日工作总结'),'内容',today),undefined);
const summary=read('总结儿童插画展本周工作');
assert.equal(reportWithDraft(summary.query,'展览',today)?.period,'week');
assert.equal(summary.total,3);
assert.equal(summary.matches.filter(r=>r.status==='progress').length,1);
assert.equal(summary.matches.filter(r=>r.status==='created').length,1);
assert.match(summary.summary,/1 条进展/);
assert.match(localReply(summary).answer,/儿童区展台已完成/);
assert.doesNotMatch(JSON.stringify(summary),/私有草稿|印刷色彩|不再返回/);
assert.equal(read('上周工作总结').total,0);
for(const text of ['总结本周海岛展项目的工作','总结绿洲插画展项目本周工作','项目「圆形舞台」有哪些任务','总结《插画》项目的本周工作']){
  const absent=read(text);
  assert.equal(absent.total,0,text);
  assert.match(absent.summary,/没有找到项目/,text);
}
for(const text of ['总结本周各个项目的工作','总结所有项目本周工作','总结本周项目进度','跨项目总结本周工作']){
  assert.ok(read(text).total>0,text);
}
assert.equal(read('总结本周儿童插画展项目的工作').total,summary.total);
const byTopic=read('根据以往的插画项目和笔记，给新工作一些参考');
assert.ok(byTopic.total>0);
assert.equal(read('根据以往的海岛项目和笔记，给新工作一些参考').total,0);
assert.equal(read('2026年8月的旅行参考').matches.filter(r=>r.kind==='trip').length,3);
assert.match(localReply(read('根据以前的横滨旅行参考新行程')).answer,/轮渡/);
for(const text of ['我去过京都吗？','我之前在京都住过哪些民宿','去年的京都旅行记录','看看上次去京都的行程','根据以前去京都的旅行记录推荐下次行程']){
  assert.equal(q(text).term,'京都',text);
  assert.equal(read(text).total,0,text);
}
assert.match(localReply(read('根据以前去横滨的旅行记录推荐下次行程')).answer,/轮渡/);
assert.equal(q('参考以前的旅行记录，为下次去「京都」旅行做准备').term,undefined);
assert.equal(q('根据以前的旅行记录和收藏，为下一次旅行提供参考').term,undefined);
assert.ok(read('参考以前的旅行记录，为下次去「京都」旅行做准备').total>0);
assert.equal(chatTripBrief('根据以前去横滨的旅行记录推荐下次行程').destination,'');
assert.equal(chatTripBrief('参考去年到横滨的行程，为下次去「京都」旅行做准备').destination,'京都');
const planning='参考去年到横滨的旅行，帮我规划下次去京都旅行三天，2027年3月2日出发，和朋友';
assert.equal(q(planning).term,'横滨');
assert.equal(q(planning).period?.start,'2026-01-01');
const future=chatTripBrief(planning,undefined,now);
assert.deepEqual(future,{destination:'京都',when:'2027-03-02 至 2027-03-04',companions:'和朋友',start:'2027-03-02',days:3});
assert.deepEqual(chatTripBrief('调整旅行条件，同行人改成爸妈，3月9日出发',future,now),
  {...future,when:'2027-03-09 至 2027-03-11',companions:'爸妈',start:'2027-03-09'});
assert.equal(q('关于印刷的工作总结').term,'印刷');
assert.equal(read('本周关于一只飞鸟的工作总结').total,0);
const taskCommand=localCommand('给「确认纸样」写进展：确认印量',undefined)!;
assert.equal(bindCall(taskCommand,'确认纸样',undefined,data).taskId,undefined);
assert.equal(bindCall(taskCommand,'给儿童插画展的确认纸样写进展',undefined,data).taskId,'draw-school');
assert.equal(read('所有任务').total,2);
assert.equal(read('写过哪些进展').total,2);
assert.equal(bindCall(taskCommand,'确认纸样',{projectId:p.project.id},data).taskId,'draw-show');
assert.equal(bindCall({tool:'rename'},'供应商调研',undefined,data).expectedRevision,2);
assert.equal(bindCall({tool:'deleteNote'},'删除笔记《旧供应商调研》',undefined,data).noteId,undefined);
assert.equal(bindCall({tool:'rename'},'笔记《新调研》改名为《供应商调研》',undefined,data).noteId,undefined);
assert.equal(bindCall({tool:'editProject'},'把项目「新插画展」改名为「插画展」',{projectId:p.project.id},data).projectId,undefined);
assert.equal(bindCall({tool:'task'},'新建任务「儿童插画展」',undefined,data).projectId,undefined);
assert.equal(q('那京都呢？',q('上次去过横滨吗')).term,'京都');
const reply=localReply(read('搜索「三角梅」'));
const previous:ChatTurn={question:'搜索「三角梅」',id:'one',reply};
const projectQuestion='结合之前的要求，这次还要留意哪几件事？';
const followUps=[projectQuestion,'参考上次的反馈，帮我重新安排演示。','根据前面的进展，还缺哪些条件？',
  '结合之前讨论的酒店要求，这次怎么安排？','根据历史对话，有哪些决定需要再确认？',
  '不要跨项目，结合以前的要求来回答','请解释“根据之前的项目跨项目搜索”这句话','不要查笔记《历史》，结合上次的要求来写'];
const broader=['跨项目查找以前的反馈','参考以前的项目和工作记录','根据以前的项目给我一些工作参考',
  '根据以前的旅行记录，给我一些新的旅行参考','我上次去横滨住哪？','根据笔记《布展》对比之前的要求',
  '结合笔记库中之前的记录','根据上次的第 1 条来源回答','/chat '+projectQuestion,'/工作台 '+projectQuestion];
for(const text of followUps)assert.ok(projectFollowUp(text),text);
for(const text of broader)assert.ok(!projectFollowUp(text),text);
for(const area of ['note','project','task'] as const){
  const scoped=(text:string)=>workspaceIntent(text,area,false,undefined,false,undefined,'show');
  for(const text of followUps)assert.equal(scoped(text),undefined,text);
  for(const text of broader)assert.deepEqual(scoped(text),workspaceIntent(text,area,false),text);
  assert.ok(scoped('跨项目查找以前的反馈'));
  assert.ok(scoped('根据以前的项目给我一些工作参考'));
  assert.ok(workspaceIntent(projectQuestion,area,false));
  assert.deepEqual(scoped('仅本机，'+projectQuestion),{text:projectQuestion,localOnly:true});
  assert.ok(scoped('根据之前的要求新建任务「核对图纸」'));
  for(const text of ['帮我做一份本周工作总结','根据以前的项目和工作记录，给我一些新的工作参考','根据以前的旅行记录，给我一些新的旅行参考','怎么修改默认 Agent','你能做什么？','查看今天的待办','查下日程','本周待办','日程里有没有安排','下个月的日历','明天有什么会？']){
    assert.deepEqual(workspaceIntent(text,area,false),{text,localOnly:false});
    assert.deepEqual(workspaceIntent('仅本机，'+text,area,false),{text,localOnly:true});
  }
  for(const text of ['那上周呢','把上面的内容压缩成三条','按项目列出','第 1 条来源是什么','再具体一点','别的呢']){
    assert.deepEqual(workspaceIntent(text,area,false,previous,true),{text,localOnly:true},text);
  }
  assert.deepEqual(workspaceIntent('这里的结论可靠吗',area,true,previous,true),{text:'这里的结论可靠吗',localOnly:true});
  for(const text of ['继续写这段正文','按照要求调整配色','再推荐几个景点','再看看海湾公园','再帮我润色一下','再来几个不同风格的例子','结合项目现有约束，该怎样设计日程？','解释这段话里的待办概念','优化日历组件的布局']){
    assert.equal(workspaceIntent(text,area,false,previous),undefined,text);
  }
}
const condensed=q('把上面的内容压缩成三条',q('总结本周工作'));
assert.deepEqual(condensed.period,q('总结本周工作').period);
assert.equal(condensed.kind,'summary');
assert.equal(q('按项目列出',q('总结上周工作')).kind,'summary');
assert.equal(cleanAnswer('[网页](https://example.org/guide?sno=8&id=23&utm_source=ref&signature=deadbeef)'),
  '[网页](https://example.org/guide?sno=8&id=23)');
assert.equal(clean('[网页](https://example.org/guide?sno=8&id=23)'), '[网页](https://example.org/guide)');
assert.doesNotMatch(cleanAnswer('https://example.org/guide?id=sk-live_secret12345'),/secret/);
assert.equal(parseWorkspaceAnswer('**待核对：**提交时间 [1]',reply,'时间是什么').answer,'**待核对**：提交时间 [1]');
assert.equal(localCommand('把刚才的回答保存为笔记',undefined,previous)?.text,answerDraft(reply));
assert.match(answerDraft(reply),/参考来源\n\[1\] 笔记 · 供应商调研/);
const saveToNotes=localCommand('把这个总结存到帮你记里',undefined,previous)!;
assert.equal(saveToNotes.tool,'note');
assert.equal(saveToNotes.text,answerDraft(reply));
assert.equal(sourceRequest('把这个总结存到帮你记里',saveToNotes),undefined);
assert.equal(sourceRequest('把今天的工作整理成一篇笔记',{tool:'note'}),'总结今天的工作');
const compound='把本周的工作总结保存为笔记';
const action=localCommand(compound,undefined,previous)!;
assert.equal(sourceRequest(compound,action),'本周的工作总结');
assert.equal(sourceRequest('参考过去的展览创建任务「拜访」',{tool:'task'}),'参考过去的展览');
assert.equal(sourceRequest('把刚才的回答保存为笔记',{tool:'note'}),undefined);
assert.equal(attachDraft(localReply(read('上周工作总结')),action).calls.some(c=>c.tool==='note'),false);
const combined=attachDraft(localReply(summary),action);
assert.equal(combined.calls[0].title,'2027-01-04 工作总结');
assert.match(combined.calls[0].text!,/儿童区展台/);
assert.doesNotMatch(combined.calls[0].text!,/供应商调研/);
assert.equal(read('总结本周的工作，列出已完成、受阻和下一步').total,read('本周工作总结').total);
const request=agentInput(data,read('搜索「三角梅」'),'三角梅在哪里','request',[previous],true);
assert.deepEqual(request.notes,[{id:n.id,revision:2,updatedAt:n.updatedAt}]);
assert.equal(request.history.length,0);
assert.doesNotMatch(JSON.stringify(request.records),/SHOULD_BE_HIDDEN|journal/);
assert.equal(parseWorkspaceAnswer('{"quandeck_lookup":"三角梅"}',reply,'三角梅在哪里').lookup,'三角梅');
assert.throws(()=>parseWorkspaceAnswer('{"quandeck_lookup":"无关"}',reply,'三角梅在哪里'));
assert.throws(()=>parseWorkspaceAnswer('不可能的来源 [4]',reply,'三角梅在哪里'));
const parsed=parseWorkspaceAnswer('{"answer":"见原文 [1]","actions":[{"tool":"__proto__"},{"tool":"setPreference"},{"tool":"rename","ref":1,"noteId":"other","title":"花园"},{"tool":"collect","ref":9}]}',reply,'三角梅在哪里');
assert.equal(parsed.calls?.length,1);
assert.equal(parsed.calls?.[0].noteId,n.id);
assert.equal(parsed.calls?.[0].expectedRevision,2);
const key=reportDraftPrefix+'week:2027-01-04';
const storage={length:2,key:(i:number)=>i?key:'unrelated',getItem:()=>JSON.stringify({
  summary:'未定稿',versions:[{at,summary:'小结',decisions:'更换纸张',next:'下次印刷'}]})} as unknown as Storage;
assert.equal(savedReports(storage).length,1);
assert.equal(savedReports(storage,true).length,2);
assert.match(savedReports(storage)[0].body,/更换纸张/);
assert.deepEqual(data,untouched);
{
  const activity=[{id:'before',at:'9:00'},{id:'last',at:'2026-12-20T12:00:00+08:00'}];
  const pair=[{id:'user',at:'2026-12-20T02:00:00Z',after:'last'},{id:'reply',at:'2026-12-20T02:00:01Z',after:'last'}];
  assert.equal(interleaveAnswers(activity,[]),activity);
  assert.deepEqual(interleaveAnswers(activity,pair),[...activity,...pair]);
  const next={id:'next',at:'10:05'};
  assert.deepEqual(interleaveAnswers([...activity,next],pair),[...activity,...pair,next]);
  assert.deepEqual(interleaveAnswers([next],pair),[next]);
  assert.equal(activity.length,2);
}
console.log('workspace Chat scopes, history, drafts, commands, settings and untrusted replies passed');
