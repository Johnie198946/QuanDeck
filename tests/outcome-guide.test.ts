import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {bindOutcomeDays} from '../src/data/travelOutcome';
import {newTripItem,emptyTripPlan} from '../src/data/tripPlan';
import type {ChatNote} from '../src/data/projectChatRecords';
import assert from 'node:assert/strict';
import {briefingSections} from '../src/data/leadershipBriefing';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {outcomeGuideRequest,outcomeGuideSources,readOutcomeGuide} from '../src/data/outcomeGuide';
import {applyCollaboration} from '../src/data/collaboration';
import type {KnowledgeLibrary} from '../src/data/knowledgeNotes';

const project=createEmptySnapshot({id:'outcome',name:'研究计划',outcomeNoteTemplate:'research'});
const other=createEmptySnapshot({id:'other',name:'其他项目'});
const task=applyCollaboration(project,{projectId:project.project.id,idempotencyKey:'task',type:'create_task',
  payload:{title:'核对地点',goal:'核对开放时间',owner:'me'}},{kind:'human'});
assert.ok(task.ok && task.resourceId);
const submitted=applyCollaboration(project,{projectId:project.project.id,taskId:task.resourceId!,
  expectedVersion:project.collaboration!.tasks[task.resourceId!].version,idempotencyKey:'submit',type:'submit',
  payload:{title:'地点回执',body:'开放时间需要二次确认。'}},{kind:'human'});
assert.ok(submitted.ok,submitted.message);

const at='2026-12-10T10:00:00Z';
const library:KnowledgeLibrary={schema:1,decisions:[],notes:[{
  id:'notes',title:'背景摘录',body:'周末先核对场地。',revision:1,createdAt:at,updatedAt:at,history:[],attachments:[],expansions:[],
  projectQuotes:[
    {id:'quote',projectId:project.project.id,text:'周末先核对场地。',lineIndex:0,at},
    {id:'separate',projectId:other.project.id,text:'另一个项目的资料。',lineIndex:0,at},
  ],
}]};
const input=outcomeGuideSources(project,library);
assert.equal(input.template,'research');
assert.equal(input.sources.length,2);
assert.match(input.sources[0].body,/周末/);
assert.equal('taskId' in input.sources[1] && input.sources[1].taskId,task.resourceId);
assert.equal(input.sources[1].status,'待核对');
const result=readOutcomeGuide({title:'场地研究',body:'先核实开放时间。 [S1] [S2]',sourceIds:['S1','S2']},'draft',input);
assert.deepEqual(result.sources.map(({id,status})=>[id,status]),[['S1','收藏资料'],['S2','待核对']]);
assert.equal(project.integration?.versions.length??0,0);
assert.throws(()=>readOutcomeGuide({title:'虚假出处',body:'正文',sourceIds:['S3']},'draft',input),/有效来源/);
console.log('Outcome draft uses scoped collection and pending task results while preserving acceptance and publication.');

const untitled=outcomeGuideSources({...project,project:{...project.project,outcomeNoteTemplate:undefined}},library);
assert.equal(untitled.fixedTemplate,undefined);
assert.throws(()=>readOutcomeGuide({template:'briefing',title:'进展汇报',body:'## 已取得成果',sourceIds:['S1']},'new',untitled),/六部分/);
const body=briefingSections.map(({title},i)=>'## 0'+(i+1)+' '+title+'\n\n测试内容 [S1]').join('\n\n');
assert.equal(readOutcomeGuide({template:'briefing',title:'进展汇报',body,sourceIds:['S1']},'new',untitled).template,'briefing');
const report={...project,project:{...project.project,name:'TokenOps 试点',outcomeNoteTemplate:'briefing' as const}};
const withOptions=structuredClone(library);
const defaultInput=outcomeGuideSources(report,withOptions);
assert.match(defaultInput.briefing!,/部门领导/);
// A valid source list cannot make a dangling inline reference safe to open.
const invalidCitation={title:'进展汇报',body:body.replace('[S1]','[S98]'),sourceIds:['S1']};
assert.throws(()=>readOutcomeGuide(invalidCitation,'next',defaultInput),/业务汇报引用了不存在的来源 \[S98\]/);
assert.throws(()=>readOutcomeGuide({...invalidCitation,template:'briefing'},'next',untitled),/不存在的来源/);
const cited=readOutcomeGuide({...invalidCitation,body:body+' [S2] [S2]'},'next',defaultInput);
assert.deepEqual(cited.sources.map(source=>source.id),['S1','S2']);
withOptions.notes[0].id=analysisNoteId(project.project.id);
withOptions.notes[0].projectBriefing={revision:'1',audience:'executive',innovation:false};
const changedInput=outcomeGuideSources(report,withOptions);
assert.match(changedInput.briefing!,/公司高层/);
assert.notEqual(defaultInput.sourceKey,changedInput.sourceKey);
withOptions.notes[0].projectBriefing.presentation={name:'example.html',html:'PRIVATE_PRESENTATION'};
assert.equal(changedInput.sourceKey,outcomeGuideSources(report,withOptions).sourceKey);
assert.doesNotMatch(JSON.stringify(outcomeGuideSources(report,withOptions)),/PRIVATE_PRESENTATION/);
assert.equal(readOutcomeGuide({template:'notebook',title:'项目记录',body:'## 成果概览',sourceIds:['S1']},'new',untitled).template,'notebook');
assert.throws(()=>readOutcomeGuide({template:'travel',title:'类型冲突',body:'## 行程',sourceIds:['S1']},'new',input),/按格式/);

assert.equal(outcomeGuideSources(project,structuredClone(library)).sourceKey,input.sourceKey);
const changed=structuredClone(library);
changed.notes[0].projectQuotes![0].text+=' 新增来源信息。';
assert.notEqual(outcomeGuideSources(project,changed).sourceKey,input.sourceKey);
assert.equal(result.sourceKey,input.sourceKey);

const journey=createEmptySnapshot({id:'journey',name:'合成行程',outcomeNoteTemplate:'travel'});
const plan=emptyTripPlan('已排好的行程');
plan.days[0].items.push({...newTripItem('湖畔'),visitTime:{start:'11:30',minutes:45},
  flight:{from:'AAA',to:'BBB',date:'2027-02-04',private:'不要发给 Agent'}});
plan.ideas.push(newTripItem('温泉候选'));
plan.schedule={startDate:'2027-02-04',dayCount:3,heldIdeaIds:[],automaticIds:[]};
const owner:ChatNote={...library.notes[0],id:analysisNoteId(journey.project.id),projectTripPlan:plan,
  projectFlights:[{id:'booking',revision:'1',fields:{from:'BBB',to:'AAA',itinerary:'回程航段'}}]};
const travelLibrary:KnowledgeLibrary={schema:1,decisions:[],notes:[owner]};
const trip=outcomeGuideSources(journey,travelLibrary);
const request=outcomeGuideRequest(journey.project,trip);
assert.ok(request.outputSchema.required.includes('travel'));
assert.ok(!outcomeGuideRequest(project.project,input).outputSchema.required.includes('travel'));
assert.match(request.prompt,/湖畔.*11:30.*AAA.*温泉候选.*回程航段/);
assert.doesNotMatch(request.prompt,/不要发给 Agent/);
assert.match(request.prompt,/查询条件/);
plan.revision++;
assert.equal(outcomeGuideSources(journey,travelLibrary).sourceKey,trip.sourceKey);
plan.days[0].items[0].visitTime!.minutes++;
assert.notEqual(outcomeGuideSources(journey,travelLibrary).sourceKey,trip.sourceKey);
plan.days[0].items[0].visitTime!.minutes--;
const full={destination:'湖畔 [S1]',food:'山菜面',transport:'巴士',activities:'环湖散步',stay:'森林旅舍'};
const empty={destination:'',food:'',transport:'',activities:'',stay:''};
const guideData={title:'湖畔三日',body:'## 已有安排\n湖畔游览 [S1]',sourceIds:['S1'],template:'travel'};
const travel={dayCount:3,startDate:'',highlights:full,days:[{...full,day:2,food:'待补充'},{...full,day:1}],suggestions:['确认第二天午餐营业时间']};
const organized=readOutcomeGuide({...guideData,travel},'trip',trip);
assert.equal(organized.travel!.startDate,plan.schedule.startDate);
assert.deepEqual(organized.travel!.days.map(row=>row.day),[1,2]);
assert.match(organized.travel!.days[0].text,/目的地.*湖畔.*\n.*游玩.*散步\n.*餐饮.*面\n.*住宿.*旅舍\n.*交通.*巴士/);
assert.match(organized.travel!.days[1].text,/待补充　餐饮/);
assert.match(organized.body,/吃住行玩特色/);
assert.match(organized.body,/攻略缺项[\s\S]*餐饮.*Day 2–3[\s\S]*建议与待核实事项[\s\S]*第二天午餐/);
assert.doesNotMatch(organized.body,/出发日期|旅行天数/);
const visits=structuredClone(plan.days[0]);
const bound=bindOutcomeDays(owner,journey.project.name,organized.travel!);
assert.equal(owner.projectTripPlan!.days.length,3);
assert.equal(bound.days[1].dayId,owner.projectTripPlan!.days[1].id);
assert.deepEqual(owner.projectTripPlan!.days[0],visits);
const revision=owner.projectTripPlan!.revision;
assert.deepEqual(bindOutcomeDays(owner,journey.project.name,organized.travel!),bound);
assert.equal(owner.projectTripPlan!.revision,revision);
const step={time:'10:00',from:'车站',to:'旅舍',activity:'寄存行李',transit:'步行 15 分钟',cost:'免费',note:'[S1]',
  navigation:'https://example.org/map',booking:'https://example.org/booking'};
const complete=readOutcomeGuide({...guideData,travel:{...travel,pictureIds:['P1','P1','unrelated'],
  guides:{budget:'车票每人 20–30 元',entry:'核对入境登记',passes:'逐段购票',transfers:'一楼出站',alternatives:'停运则改走西线'},
  days:[1,2,3].map(day=>({...full,day,steps:[step],pictureIds:['P2','unrelated']})),suggestions:[]}},'complete',
  {...trip,pictures:[{id:'P1',title:'站内图'},{id:'P2',title:'站台图'}]});
assert.deepEqual(complete.travel!.pictureIds,['P1']);
assert.deepEqual(complete.travel!.days[0].pictureIds,['P2']);
assert.match(complete.body,/行程总表[\s\S]*Day 3 · 02\/06[\s\S]*出入境指南[\s\S]*接驳与步行[\s\S]*交通票券比较[\s\S]*费用与预算[\s\S]*备选方案/);
assert.match(complete.travel!.days[0].text,/分时行程[\s\S]*车站 → 旅舍[\s\S]*步行 15 分钟[\s\S]*example.org\/map[\s\S]*example.org\/booking/);
assert.match(request.prompt,/通票[\s\S]*计费[\s\S]*停运/);
assert.doesNotMatch(request.prompt,/研究问题写清/);
assert.match(outcomeGuideRequest(project.project,input).prompt,/研究问题写清/);
assert.doesNotMatch(outcomeGuideRequest(project.project,input).prompt,/通票/);
assert.doesNotMatch(complete.body,/攻略缺项|待补充/);
// Ten-day itinerary with eight detailed days, repeated reference images and a day with only a map.
const catalog=Array.from({length:199},(_,i)=>({id:'P'+i,title:'素材 '+i}));
const dayRows=Array.from({length:8},(_,i)=>({...full,day:i+1,steps:[step],
  pictureIds:Array.from({length:i<5?34:33},(_,j)=>catalog[(34*i+j)%catalog.length].id)}));
const multiDay=readOutcomeGuide({...guideData,travel:{...travel,dayCount:10,startDate:'2027-02-10',
  days:[...dayRows,{...empty,day:9,pictureIds:['P0','outside']}] }},'ten-days',
  {...trip,trip:undefined,pictures:catalog});
assert.equal(multiDay.travel!.days.length,9);
assert.equal(multiDay.travel!.days.flatMap(day=>day.pictureIds ?? []).length,270);
assert.deepEqual(multiDay.travel!.days[8].pictureIds,['P0']);
assert.match(multiDay.travel!.days[8].text,/^待补充　目的地、游玩、餐饮、住宿、交通/);
assert.match(multiDay.body,/Day 10 · 02\/19.*待补充[\s\S]*餐饮.*Day 9–10/);

for(const days of [[{...full,day:1},{...full,day:1}],[{...full,day:4}],[{...full,day:0}]]){
  assert.throws(()=>readOutcomeGuide({...guideData,travel:{...travel,days}},'invalid',trip),/超出/);
}
assert.throws(()=>readOutcomeGuide({...guideData,travel:{...travel,days:[{...full,day:1,food:'点心 [S99]'}]}},'invalid',trip),/不存在的来源/);
assert.throws(()=>readOutcomeGuide({...guideData,travel:{...travel,startDate:'2027-02-29'}},'invalid',untitled),/出发日期无效/);
const summary=readOutcomeGuide({...guideData,travel:{dayCount:0,startDate:'',days:[],highlights:{...empty,stay:'温泉旅舍候选'},suggestions:['先确认住宿日期']}},'summary',untitled);
assert.match(summary.body,/温泉旅舍候选[\s\S]*出发日期[\s\S]*旅行天数[\s\S]*餐饮[\s\S]*每日行程[\s\S]*先确认住宿日期/);
assert.doesNotMatch(summary.body,/Day 1/);
assert.deepEqual(summary.travel!.days,[]);
const long=structuredClone(library);
long.notes[0].projectQuotes![0].text=[1,2,3].map(i=>'## Day '+i+' 第'+i+'站\n'+'资料'.repeat(3000)).join('\n');
assert.match(outcomeGuideSources({...project,project:{...project.project,outcomeNoteTemplate:'travel'}},long).sources[0].body,/第1站[\s\S]*第2站[\s\S]*第3站/);
console.log('Travel outcome preserves visits, allocates dated details, checks daily gaps and handles unscheduled leads.');
