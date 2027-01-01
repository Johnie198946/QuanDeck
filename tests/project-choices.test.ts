import assert from 'node:assert/strict';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {indexDiscussionNotes,projectDiscussionRecords,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {projectSources,projectPlanContext} from '../src/data/projections/projectPlanContext';
import {applyCollectionChoice,applyProjectOutcome,changedOutcomeProjects,guideChapterKey,guideOwner,guideSourceHash} from '../src/data/projectOutcome';
import {hashText} from '../src/data/contentHash';
import {appliedChoices,collectionReview,materialBasis,optionId,readComparisons,unresolved} from '../src/data/collectionChoices';
import {outcomeGuideRequest,outcomeGuideSources,readOutcomeGuide} from '../src/data/outcomeGuide';
import {planningContext} from '../src/data/projectOutlines';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {createEmptySnapshot} from '../src/data/projectStorage';
import type {ChatNote} from '../src/data/projectChatRecords';
import {stayClaims,stayDates} from '../src/data/stayChoices';
import {itineraryChapter} from '../src/data/guideChapter';
import {bindOutcomeDays} from '../src/data/travelOutcome';
import {newTripItem} from '../src/data/tripPlan';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';

const id='project-A',at='2030-04-05T08:00:00Z', project={id,name:'春季旅行'};
const s=createEmptySnapshot(project);
const library=emptyKnowledge();
const owner:ChatNote=guideOwner(library,s.project);
const source={id:'notes-1',title:'度假笔记',createdAt:at,updatedAt:at,revision:1,
  body:'PRIVATE unrelated note text',history:[],attachments:[],expansions:[],records:[
    {id:'old',project,title:'两晚安排',createdAt:at,body:'**选择 JR 大阪站附近**，方便拖行李。以下报价按 2031 年 3 月 5 日入住至 7 日退房。'},
    {id:'other',project:{...project,id:'another'},title:'同名项目',createdAt:at,body:'首晚住奈良。FOREIGN'},
    {id:'new',project,title:'改住京都',createdAt:'2030-04-06T01:01:00Z',body:'落地先游览大阪，第一晚住京都站附近；3 月 14 日转住大阪购物。'},
  ]};
library.notes.push(source,{...source,id:'archived',archivedAt:at,records:[{...source.records[0],body:'ARCHIVED 首晚住横滨'}]});
const flight={version:1,outbound:{segments:[{number:'XX012',airline:'示例航空',from:'HKG',to:'KIX',departure:'2031-03-05T03:00',arrival:'2031-03-05T08:20'}]},
  returning:{segments:[{number:'XX013',airline:'示例航空',from:'KIX',to:'HKG',departure:'2031-03-15T16:00',arrival:'2031-03-15T19:00'}]}};
owner.projectFlights=[{id:'roundtrip',revision:'v1',fields:{collectionStatus:'saved',sourceProjectId:id,collectedAt:at,
  itinerary:JSON.stringify(flight),private:'NEVER_SEND'}}];
const travel=bindOutcomeDays(owner,project.name,{startDate:'2031-03-04',dayCount:12,days:[
  {day:2,text:'机场接驳和大阪住宿为候选'}, {day:12,text:'从关西返程'},
]});
owner.projectOutcome={id:'original',title:'春季十二日',at,template:'travel',body:'旧版原文',sources:[],travel};
owner.projectGuideEdits={[guideChapterKey(undefined,'organized-outcome')]:{
  sourceHash:guideSourceHash({title:'春季十二日',text:'旧版原文'}),title:'我整理的计划',text:'希望少拖行李，次日去东山',revision:'v1'}};
const customDay=itineraryChapter(owner.projectTripPlan!,11,travel);
owner.projectGuideEdits[guideChapterKey(undefined,customDay.id)]={title:customDay.title,text:'我已安排好返程接送',
  revision:'edited-day',sourceHash:guideSourceHash(customDay)};
owner.projectTripPlan!.days[2].items.push(newTripItem('手动安排 · 上午参观'));
const context=planningContext(s,library);
assert.ok(context.revision);
const plan=context.projectPlan!;
assert.equal(plan.outcome?.body,'希望少拖行李，次日去东山');
assert.deepEqual(plan.days?.map(d=>[d.day,d.date]),[[2,'2031-03-05'],[3,'2031-03-06'],[12,'2031-03-15']]);
assert.match(plan.days![1].arranged,/上午参观/);
assert.equal(plan.dates?.first,'2031-03-05');
assert.equal(plan.dates?.last,'2031-03-14');
assert.match(context.savedFlights![0].text,/XX012.*08:20/);
assert.match(context.savedFlights![0].text,/未预订/);
assert.equal(plan.choices.length,1);
assert.equal(plan.choices[0].night,'2031-03-05');
assert.deepEqual(plan.choices[0].options,['大阪','京都']);
assert.doesNotMatch(JSON.stringify(context),/FOREIGN|PRIVATE|ARCHIVED|旧版原文|NEVER_SEND/);
function checkBatch(current:typeof library) {
  const index=indexDiscussionNotes(current.notes);
  for (const snapshot of [s,createEmptySnapshot({id:'another',name:project.name})]) {
    const records=projectDiscussionRecords(snapshot.project.id,index,snapshot);
    assert.deepEqual(records,projectDiscussionRecords(snapshot.project.id,current.notes,snapshot));
    assert.deepEqual(records.projectPlan,projectPlanContext(current,snapshot));
  }
}
checkBatch(library);
const review=()=>projectSources(library,s);
const first=review().issues[0];
assert.ok(first && unresolved(first));
assert.match(first.advice,/08:20/);
assert.match(first.advice,/连住/);

const claims=(text:string)=>stayClaims(text,review().dates).map(row=>[row.night,row.place]);
assert.deepEqual(claims('大阪住宿两天'),[['2031-03-05','大阪'],['2031-03-06','大阪']]);
assert.deepEqual(claims('第一天改成直接去京都住宿，最后一天到大阪/东京购物'),[['2031-03-05','京都']]);
assert.deepEqual(claims('第一晚住大阪，第二晚住京都'),[['2031-03-05','大阪'],['2031-03-06','京都']]);
assert.deepEqual(claims('第一天白天去京都，晚上回大阪住'),[['2031-03-05','大阪']]);
assert.deepEqual(claims('首晚住東京都'),[['2031-03-05','东京']]);
assert.deepEqual(claims('Day 2 住宿：梅田站附近'),[['2031-03-05','大阪']]);
assert.deepEqual(claims('返程前一晚住东京'),[['2031-03-14','东京']]);
assert.deepEqual(claims('3月6日去京都购物。首晚大阪还是京都？首晚不住大阪。首晚住大阪或京都。'),[]);
assert.deepEqual(claims('首晚住京都。首晚住大阪。'),[]);
assert.deepEqual(claims('第一天入住时间未定'),[]);
assert.deepEqual(claims('2031年2月30日住京都'),[]);
assert.deepEqual(claims('2031-02-30 住京都'),[]);
assert.deepEqual(claims('3 月 5 日入住大阪，3 月 7 日退房'),[['2031-03-05','大阪'],['2031-03-06','大阪']]);
assert.deepEqual(claims('2031-03-05 至 2031-03-07 住大阪'),[['2031-03-05','大阪'],['2031-03-06','大阪']]);
assert.deepEqual(claims('第一晚住四条河原町'),[['2031-03-05','京都']]);
assert.deepEqual(claims('若首晚住东京需要行李寄存。第一晚不想住大阪。第一晚住宿费用另计。原计划首晚住大阪。中途大阪住两晚。'),[]);
assert.deepEqual(claims('大阪住两晚，改到京都住两晚'),[]);
assert.deepEqual(claims('首晚入住大阪，末晚住京都'),[['2031-03-05','大阪'],['2031-03-14','京都']]);
assert.deepEqual(stayClaims('12月31日入住大阪，1月2日退房',{first:'2031-12-31',last:'2032-01-05'})
  .map(row=>row.night),['2031-12-31','2032-01-01']);
const ticket=review().items.find(i=>i.flight)!;
{
  // Flight evidence and repeated source IDs still contribute to the exact
  // material version, even when they are absent from the choice lookup.
  const item=review().items.find(i=>!i.flight)!;
  const inputs=[ticket,item,{...item,text:'另一份说明'}];
  const result=collectionReview(inputs,owner);
  assert.equal(result.stamps.has(ticket.id),false);
  assert.equal(result.basis,hashText(JSON.stringify([materialBasis(inputs,owner),result.dates])));
}
const later={...ticket,flight:{...ticket.flight,itinerary:JSON.stringify(flight).replaceAll('03-05','03-06')}};
assert.equal(stayDates([ticket,later],'2031-03-04').first,undefined);
assert.equal(stayDates([ticket,later]).arrival,undefined);
assert.equal(stayDates([ticket,later]).last,'2031-03-14');
const getInput=()=>outcomeGuideSources(s,library);
const initialInput=getInput();
assert.match(outcomeGuideRequest(s.project,initialInput).prompt,/pending/);
const originalBody=JSON.stringify(source.records);
const held=applyProjectOutcome(library,s,'original',{id:'premature',title:'未决定',at,sourceKey:initialInput.sourceKey,
  template:'travel',travel,body:'试图直接覆盖原本的报告',sources:[]});
assert.equal(held.reviewPending,true);
assert.equal(owner.projectOutcome?.id,'original');
assert.equal(owner.projectOutcome.body,'旧版原文');
const before=structuredClone(library);
const choose=optionId(first.options.find(o=>o.value==='京都')!);
assert.throws(()=>applyCollectionChoice(library,s,first,'invalid'),/当前方案/);
applyCollectionChoice(library,s,first,choose);
assert.deepEqual(changedOutcomeProjects(before,library,new Map([[analysisNoteId(id),id]])),[id]);
assert.throws(()=>applyCollectionChoice(library,s,first,choose),/已更新/);
assert.equal(review().issues[0].selected?.value,'京都');
const input=getInput();
assert.notEqual(initialInput.sourceKey,input.sourceKey);
assert.equal(input.pending.length,0);
assert.equal(input.choices[0].selected,'京都');
assert.match(outcomeGuideRequest(s.project,input).prompt,/仅此项生效/);
assert.equal(JSON.stringify(source.records),originalBody);
assert.equal(owner.projectTripPlan!.days[2].items[0].title,'手动安排 · 上午参观');
assert.throws(()=>applyProjectOutcome(library,s,'original',{...held,id:'late',sourceKey:initialInput.sourceKey}),/更新/);
assert.throws(()=>applyProjectOutcome(library,s,'original',{id:'wrong',title:'无视已选方案',at,
  sourceKey:input.sourceKey,template:'travel',travel:{...travel,days:[{day:2,text:'- **住宿**　大阪站附近 [S1]'}]},
  body:'写入了相反的地点',sources:[]}),/与已选的京都不符/);
assert.equal(owner.projectOutcome.id,'original');
applyProjectOutcome(library,s,'original',{id:'chosen',title:'已核对',at,sourceKey:input.sourceKey,
  template:'travel',travel:{...travel,days:[{day:2,text:'首晚已选京都'}]},body:'根据选择，首晚改住京都。',sources:[]});
assert.equal(planningContext(s,library).projectPlan?.days?.at(-1)?.report,'我已安排好返程接送');
assert.equal(planningContext(s,library).projectPlan?.days?.at(-1)?.edited,true);
assert.equal(owner.projectOutcome?.id,'chosen');
assert.ok(owner.projectOutcome.appliedChoices);
assert.equal(owner.projectOutcome.appliedChoices,appliedChoices(review().issues));
assert.equal(getInput().sourceKey,owner.projectOutcome?.sourceKey);
assert.equal(planningContext(s,library).projectPlan?.outcome?.body,'希望少拖行李，次日去东山');
s.project.notebookMemory=projectDiscussionRecords(id,library.notes,s);
const task=projectDispatchRecords(s), chat=savedProjectDiscussion(s,library.notes);
assert.deepEqual(task.ledger.notebook.projectPlan,chat.ledger.notebook.projectPlan);
assert.deepEqual(task.blackboard.collectionChoices,planningContext(s,library).blackboard?.collectionChoices);
assert.equal(task.blackboard.collectionChoices?.[0].selected,'京都');
assert.notEqual(planningContext(s,library).revision,context.revision);
assert.ok(chat.sourceNoteIds.includes(source.id));
const droppedFlight=structuredClone(library);
const flightOwner=droppedFlight.notes.find(note=>note.id===owner.id)!;
flightOwner.projectFlights=[];
assert.equal(projectPlanContext(droppedFlight,s)?.outcome,undefined);
assert.equal(planningContext(s,droppedFlight).savedFlights,undefined);
assert.doesNotMatch(JSON.stringify(projectPlanContext(droppedFlight,s)),/08:20|XX012/);
const changedSource=structuredClone(library);
changedSource.notes.find(n=>n.id===source.id)!.records![2].body='首晚先去神户';
assert.equal(projectPlanContext(changedSource,s)?.outcome,undefined);
checkBatch(library);
checkBatch(droppedFlight);
checkBatch(changedSource);
const active=review().issues[0];
applyCollectionChoice(library,s,active,'reopen');
assert.ok(unresolved(review().issues[0]));
applyCollectionChoice(library,s,review().issues[0],'parallel');
assert.equal(review().issues[0].parallel,true);
assert.equal(getInput().pending.length,0);
assert.equal(getInput().choices[0].selected,undefined);
const pair=review().issues[0];
source.records[2].body='第一晚住奈良';
assert.ok(unresolved(review().issues[0]));
assert.throws(()=>applyCollectionChoice(library,s,pair,'parallel'),/已更新/);
source.records.splice(2,1);
assert.equal(review().issues.length,0);
owner.projectOutcome.sources=[{id:'S1',title:'已删除的资料',materialId:'record:gone',status:'收藏',at}];
assert.equal(projectPlanContext(library,s)?.outcome,undefined);

// Non-travel: resolve issue against the exact material and wording, not a transient S number.
const other=createEmptySnapshot({id:'work',name:'会场',outcomeNoteTemplate:'notebook'});
const work=emptyKnowledge(),note=guideOwner(work,other.project);
note.records=['会场定在南馆','会场定在北馆'].map((body,i)=>({project:other.project,id:'hall-'+i,title:'会场',body,createdAt:at}));
const materials=outcomeGuideSources(other,work);
const options=materials.sources.map(source=>({id:source.id,quote:source.body,value:source.body.slice(-2)}));
const comparison={topic:'4 月主会场',night:'',advice:'请先核对两份排期的落款与生效日期。',options};
assert.equal(readComparisons([{...comparison,options:[options[0],{...options[1],quote:'虚构会场北馆'}]}],materials.sources,materials.stamps).length,0);
assert.equal(readComparisons([{...comparison,options:[options[0],options[0]]}],materials.sources,materials.stamps).length,0);
const answer=readOutcomeGuide({template:'notebook',title:'会议准备',body:'会场待定',sourceIds:['S1','S2'],comparisons:[comparison]},'hall',materials);
applyProjectOutcome(work,other,undefined,answer);
const hall=projectSources(work,other).issues[0];
assert.ok(unresolved(hall));
applyCollectionChoice(work,other,hall,optionId(hall.options[1]));
note.records.unshift({project:other.project,id:'extra',title:'其他',body:'菜单',createdAt:'2035-01-19T00:00:00Z'});
assert.equal(outcomeGuideSources(other,work).choices[0].selected,options[1].value);
note.records[1].body='档期已取消';
assert.equal(projectSources(work,other).issues.length,0);
console.log('PASS • project plan reuse • dated comparisons • linked quotes • selected vs pending • revisions • ledger, board, dispatch, outcome');
