import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {ensureCollaboration} from '../src/data/collaboration';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {newTripDay,newTripItem} from '../src/data/tripPlan';
import {chatQuery,historySubject} from '../src/data/chat/query';
import {localReply,agentInput} from '../src/data/chat/responses';
import {clean} from '../src/data/chat/privacy';
import {planOverlaps} from '../src/data/chat/itineraryEvidence';
import {answerDraft} from '../src/data/chat/drafts';
import {readWorkspace} from '../src/data/projections/chatRead';
import type {WorkspaceData} from '../src/data/projections/chatSources';

const today='2027-04-09',at=today+'T01:30:00Z',monday='2027-04-05T09:00:00Z';
const next='2027-04-14T06:00:00Z';
const fixture=():WorkspaceData=>({projects:[],library:emptyKnowledge(),today,zone:'Asia/Shanghai'});
const note=(id:string,title:string,body:string):KnowledgeNote=>({
  id,title,body,createdAt:monday,updatedAt:at,revision:1,attachments:[],history:[],expansions:[],
});
const project=(id:string,name:string,title:string,progress:string)=>{
  const p=createEmptySnapshot({id,name});
  p.tasks[id]={id,title,createdAt:monday,manualLock:true,completion:null,sessionIds:[],
    inputs:Array.from({length:63},(_,i)=>({id:id+i,at:monday,text:'素材版本 '+i})),
    personalRecords:[{id:'public',at,text:progress,progressOrigin:{kind:'home'}},
      {id:'private',at,text:'不能出现在总结中'}]};
  ensureCollaboration(p);
  return p;
};
const data=fixture();
const work=project('print','春季书展','确定插画样张','议定使用再生纸，等待印刷打样');
work.tasks.print.manualClosure={manual:'complete',at};
const trip=project('trip','苏州旅行','在河边散步','散步后乘船往返');
const art=project('art','画册','册页交接','收到书脊样品，未验收');
data.projects=[trip,work,art];
const follow=note('plan','出版事项','补交样张\n约设计评审\n清点库存\n下月才创建\n校样\n42');
follow.todos=[
  {id:'next',text:'补交样张',lineIndex:0,dueAt:next,createdAt:monday},
  {id:'review',text:'约设计评审',lineIndex:1,dueAt:next,createdAt:'2027-03-09T02:00:00Z',
    progress:[{id:'old',at:monday,text:'备选场地已选'},{id:'latest',at,text:'改为线上评审'}]},
  {id:'later',text:'清点库存',lineIndex:2,dueAt:next,createdAt:'2027-02-20T02:00:00Z'},
  {id:'future',text:'下月才创建',lineIndex:3,dueAt:next,createdAt:'2027-05-02T00:00:00Z'},
  {id:'checked',text:'校样',lineIndex:4,dueAt:at,createdAt:monday,completedAt:at,
    outcome:{at,text:'已校对封底文字'}},
  {id:'num',text:'42',lineIndex:5,dueAt:at,createdAt:at},
];
const sample=note('notes','展览复盘','样张的纸质需要提前核对，上一版使用了再生纸。');
const old=note('port','泉州旅行','钟楼附近留出午休时间');
old.projectTripPlan={revision:1,title:'泉州两日',ideas:[],days:[
  {...newTripDay('城南'),items:[{...newTripItem('旧车站'),confirmedBooking:true}]},newTripDay('未排')],
  schedule:{startDate:'2026-04-02',dayCount:2,automaticIds:[],heldIdeaIds:[]}};
const nextPlan=note('island','海岛旅行','两天看海');
nextPlan.projectTripPlan={revision:1,title:'海岛周末',ideas:[newTripItem('星光沙滩')],days:[newTripDay(),newTripDay()],
  schedule:{startDate:'2027-06-02',dayCount:2,automaticIds:[],heldIdeaIds:[]}};
data.library.notes=[follow,sample,old,nextPlan,note('report','展览周报','本周概览不计为完成')];
const copy=structuredClone(data);
const q=(text:string)=>chatQuery(text,today);
const read=(text:string,n=48,offset=0)=>readWorkspace(data,q(text),n,offset);
const weekly=read('本周工作总结');
const answer=localReply(weekly);
assert.equal(weekly.query.period?.start,'2027-04-05');
assert.equal(weekly.query.period?.end,today);
assert.match(answer.answer,/手动结束，未验收.*\n.*议定使用再生纸/);
assert.match(answer.answer,/收到书脊样品/);
assert.match(answer.answer,/校对封底文字/);
assert.match(answer.answer,/2027-04-14 14:00 · 补交样张/);
assert.match(answer.answer,/改为线上评审/);
assert.doesNotMatch(answer.answer,/散步后乘船|泉州|星光沙滩|不能出现在总结中/);
assert.deepEqual(weekly.matches.filter(r=>r.status==='open').map(r=>r.title).sort(),['约设计评审','补交样张'].sort());
assert.equal(weekly.matches.filter(r=>r.status==='manual').length,1);
assert.equal(weekly.matches.filter(r=>r.status==='accepted').length,0);
assert.match(answerDraft(answer),/参考来源/);
assert.match(localReply(read('总结苏州旅行项目本周工作')).answer,/散步后乘船/);
assert.match(localReply(read('工作总结，包括所有记录')).answer,/散步后乘船/);
for(const text of ['本周工作总结，按项目写清已经完成、进行中、待跟进和下周计划','总结这周的工作，已完成和未完成各有哪些','总结本周工作，列出受阻、进行中和已经完成']){
  const inspected=read(text);
  assert.equal(inspected.query.status,undefined,text);
  assert.deepEqual(inspected.matches,weekly.matches,text);
}
assert.equal(read('本周未完成的工作总结').query.status,'open');
assert.equal(read('本周已经完成的工作总结').query.status,'done');
assert.ok(read('本周进行中的工作总结').matches.some(m=>m.status==='progress'));
assert.doesNotMatch(JSON.stringify(agentInput(data,weekly,'本周工作总结','test',[],false)),/散步后乘船|不能出现在总结中/);
assert.equal(historySubject('根据过去的项目，给新方案一些参考'),'根据过去的项目');
assert.equal(q('根据以前的项目给我做新的工作参考').term,undefined);
const ref=read('根据以前的项目和工作记录，给我一些新的工作参考');
assert.ok(ref.matches.some(r=>r.project==='art'));
assert.ok(ref.matches.some(r=>r.project==='print'));
assert.ok(!ref.matches.some(r=>r.project==='trip'||r.kind==='trip'));
const travel=read('根据以前的旅行记录，给我一些新的旅行参考');
assert.match(localReply(travel).answer,/0\/2 天有安排.*0 项标记已预订/);
assert.match(localReply(travel).answer,/1\/2 天有安排.*1 项标记已预订/);
assert.match(localReply(travel).answer,/星光沙滩/);
assert.doesNotMatch(localReply(travel).answer,/已去过|已经到访|已确定出行/);
const multiple=read('参考我以前的泉州和苏州旅行计划，为最近在考虑的海岛旅行做一份新行程参考');
assert.equal(multiple.query.period,undefined);
assert.ok(multiple.matches.some(r=>r.title==='星光沙滩'&&r.destination));
assert.ok(multiple.matches.some(r=>r.project==='trip'));
assert.match(localReply(multiple).answer,/旧车站/);
assert.equal(read('看看上次去小洋湾的行程').total,0);
const together='本周工作总结，再根据以前的项目和旅行记录给我做新的工作和旅行参考';
const combined=read(together);
assert.deepEqual(combined.parts?.map(p=>p.query.kind),['summary','reference','travel']);
assert.ok(combined.parts?.every(p=>p.matches.length));
assert.equal(combined.parts?.at(-1)?.query.period,undefined);
const result=localReply(combined);
for(const title of ['工作总结','新工作参考','旅行参考'])assert.match(result.answer,new RegExp('## '+title));
const refs=Array.from(result.answer.matchAll(/\[(\d+)\]/g),m=>result.citations[Number(m[1])-1]);
assert.ok(refs.every(Boolean));
assert.ok(refs.some(r=>r.title==='星光沙滩'));
assert.ok(refs.some(r=>r.title==='补交样张'));
const fromNext=read(together,48,48);
assert.equal(fromNext.matches.length,48);
assert.notDeepEqual(combined.matches.map(r=>r.id),fromNext.matches.map(r=>r.id));
assert.equal(q('本周工作总结，说明下周计划').kind,'summary');
assert.equal(q('参考这一份工作总结').kind,'summary');
assert.equal(clean('[西岸图](</Users/demo/Library/Application Support/Private Editor/cache/me.jpg>)'),'西岸图 [本机文件]');
assert.doesNotMatch(clean('查看 /Users/demo/Library/Application Support/Private Editor/data/a.jpg'),/Support|Private Editor|a.jpg/);
const overlapping=fixture();
const route=note('route','沿河路线','前一天记录，建议继续核对。');
overlapping.library.notes=[route];
overlapping.extra=Array.from({length:80},(_,i)=>({kind:'clip',title:'资料 '+i,body:'展馆交通路线 '+i,travel:true,
  id:'both:'+i,date:today,target:{page:'notes',id:route.id}}));
const cross=q('根据以前的项目和旅行记录给我做新的工作和旅行参考');
const all=readWorkspace(overlapping,cross,200);
const pages=Array.from({length:Math.ceil(all.total/17)},(_,i)=>readWorkspace(overlapping,cross,17,i*17));
assert.equal(new Set(pages.flatMap(page=>page.matches.map(r=>r.id))).size,all.total);
assert.equal(pages.flatMap(page=>page.matches).length,all.total);
for(const page of pages){
  const response=localReply(page);
  for(const ref of response.answer.matchAll(/\[(\d+)\]/g))assert.ok(response.citations[Number(ref[1])-1]);
}
const day=note('day','海岛旅行记录','游览顺序');
day.projectTripPlan={revision:1,title:'海岛初稿',ideas:[newTripItem('星光沙滩'),newTripItem('北岸花园')],
  days:[{...newTripDay(),items:[
    {...newTripItem('星光沙滩'),category:'activity',visitTime:{start:'10:00',minutes:45}},
    {...newTripItem('北岸花园'),category:'activity',visitTime:{start:'10:52',minutes:75}},
  ]}]};
const island=fixture();
island.library.notes=[nextPlan,day];
const routeAnswer=localReply(readWorkspace(island,q('根据以前的旅行记录，为下次去海岛旅行给些建议')));
assert.match(routeAnswer.answer,/10:00.*星光沙滩.*7 分钟/);
assert.match(routeAnswer.answer,/10:52.*北岸花园/);
assert.doesNotMatch(routeAnswer.answer,/想去清单.*星光沙滩|新行程建议 · 新\b/);
assert.match(routeAnswer.answer,/0\/2 天有安排/);
assert.match(routeAnswer.answer,/1\/1 天有安排/);
const preview=agentInput(island,readWorkspace(island,q('根据以前的旅行记录，为下次去海岛旅行给些建议')),'旅行参考','id',[],false);
assert.match(preview.summary,/到下一站仅留 7 分钟/);
assert.ok(preview.records.some(r=>/所属原计划 \[\d+\]/.test(r)));
assert.equal(planOverlaps(routeAnswer.citations).length,0,'an undated plan cannot overlap');
const second=structuredClone(nextPlan);
second.id='alternate';second.title='海岛备选';second.projectTripPlan!.title='海岛备选案';
second.projectTripPlan!.schedule!.startDate='2027-06-03';
island.library.notes.push(second);
const shared=readWorkspace(island,q('根据以前的旅行记录，给我一些新的旅行参考'));
assert.deepEqual(planOverlaps(shared.matches).map(p=>p.span),['2027-06-03']);
assert.match(localReply(shared).answer,/海岛周末.*海岛备选案.*2027-06-03 日期重叠.*\[\d+\] \[\d+\]/);
assert.match(agentInput(island,shared,'旅行参考','id',[],false).summary,/\[\d+\]\[\d+\] 在 2027-06-03 日期重叠/);
second.projectTripPlan!.schedule!.startDate='2027-06-04';
assert.equal(planOverlaps(readWorkspace(island,shared.query).matches).length,0);
const scoped=fixture();
const paper=note('guide','纸样营销策划','建议先展示纸张工艺。'+('已整理纸张分类。'.repeat(92))+'本版本仅限演示。当前不应预设用户可以注册。');
scoped.library.notes=[paper,note('ink','油墨笔记','另一批资料')];
const plans=readWorkspace(scoped,q('根据以前的纸样笔记，给新营销活动一些工作参考'));
assert.equal(plans.total,1);
assert.match(localReply(plans).answer,/本版本仅限演示|当前不应预设/);
assert.ok(plans.matches[0].excerpt.length<=550);
assert.doesNotMatch(localReply(plans).answer,/带自己的问题试用|另一批资料/);
assert.equal(readWorkspace(scoped,q('根据以前的树脂笔记，给新工作一些参考')).total,0);
const followUp={...plans.matches[0],id:'callback',title:'跟进安装材料和出差时间',excerpt:'联系供应商，确认到场时间。'};
const retrospective={...plans.matches[0],id:'event',title:'纸样工作坊',excerpt:'演示不同纸张。会后按线索来源统计预约。'};
const marketingDraft=(rows:typeof plans.matches)=>localReply({...plans,matches:[...plans.matches,...rows]}).answer.split('## 可复用的项目与笔记')[0];
assert.doesNotMatch(marketingDraft([followUp]),/对照「跟进安装材料|挑素材/);
const campaign=marketingDraft([followUp,retrospective]);
assert.match(campaign,/对照「纸样工作坊」复盘。 \[3\]/);
assert.doesNotMatch(campaign,/对照「跟进安装材料/);
assert.deepEqual(data,copy);
console.log('Chat work evidence, itinerary state, reserved sources and combined references passed');
