import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {emptyKnowledge,type KnowledgeNote} from '../src/data/knowledgeNotes';
import {hashText} from '../src/data/contentHash';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {linkedTripNote,projectTripNote} from '../src/data/projections/projectSpaceCollection';
import {projectPlanContext} from '../src/data/projections/projectPlanContext';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {tripBrief} from '../src/data/tripBrief';
import {matchingTrip} from '../src/data/tripProject';
import {emptyTripPlan} from '../src/data/tripPlan';
import {itineraryAction,tripCollection,tripMemory,tripOwner,sameTripOwner} from '../src/data/tripContinuity';
import {studioContext,moreIdeasQuestion,type Studio,type StudioTurn,type StudioResult} from '../src/data/travelStudio';
import {checkMessage,checkReference,referenceContext} from '../src/data/noteDiscussion';
import {studioRoute} from '../src/data/studioIntents';

const at='2030-09-01T06:00:00.000Z';
const result=(question:string,mode:StudioTurn['mode']='note'):StudioTurn=>({
  id:crypto.randomUUID(),mode,question,at,result:{mode,shape:{
    answer:'回复中的**夜市**。',area:'海湾',places:[],profiles:[],sources:[],days:[],flights:[],tables:[],legs:[]}
  } as unknown as StudioResult,
});
const root=createEmptySnapshot({id:'bay',name:'海湾旅行计划'});
const elsewhere=createEmptySnapshot({id:'inland',name:'山城旅行计划'});
const studio:Studio={kind:'travel',seed:'我想去海湾',favorites:[],clips:[],
  work:{owner:{project:'bay'},refs:[]},turns:[
    result('想逛寺庙和夜市'),result('待四天吧'),result('我喜欢看高棉建筑'),
    {...result('想去其他项目的关西机场'),workspace:{localOnly:false}},
    {...result('我想去另一处海滩'),tripOwner:'["inland",""]'},
    {...result('我个人的私密批注'),reference:{kind:'passage',selection:{quote:'私密'} as never}},
    ...Array.from({length:9},()=>result(moreIdeasQuestion,'ideas')),
  ]};
const note:KnowledgeNote={studio,id:'n',title:studio.seed,body:'未分享的私人正文',revision:1,createdAt:at,updatedAt:at,
  attachments:[],expansions:[],history:[]};
const library={...emptyKnowledge(),notes:[note]};
for(const s of [tripMemory(studio),studioContext(note,'ideas'),studioContext(note,'consult')]){
  assert.match(s,/寺庙和夜市/);
  assert.match(s,/高棉建筑/);
  assert.doesNotMatch(s,/关西|另一处海滩|私密/);
}
assert.equal(tripBrief(studio).days,4);
const ranged={...studio,turns:[...studio.turns,result('1月1-4日出去玩')]};
assert.equal(tripBrief(ranged).start,'2031-01-01');
assert.equal(tripBrief(ranged).days,4);
const other={...studio,trip:{destination:'另一地',when:'下月',companions:'待定'},briefRevision:1};
assert.doesNotMatch(tripMemory(other),/夜市|寺庙|高棉/);
assert.equal(sameTripOwner({...studio,membershipRevision:2},{...studio.turns[0],tripOwner:tripOwner(studio)}),false);
assert.equal(tripCollection('我收藏的这些够了吗？怎么安排合理一点'),true);
assert.equal(tripCollection('跨项目查找收藏的笔记'),false);
assert.equal(itineraryAction('我收藏的这些够了吗？怎么安排合理一点',true),'preview');
for(const q of ['然后帮我排一下','直接把收藏排进行程','帮我做四天行程','请帮我生成一份旅行计划','帮我安排一下吧',
  '帮我生成两天的行程。第一天 09:00 参观钟楼，中午我自己安排，10:30 到 13:30 留空。食宿自理，先不订票。']){
  assert.equal(itineraryAction(q,true),'fill',q);
  assert.equal(studioRoute(q,studio).mode,'plan',q);
}
for(const q of ['能否先看看安排？','不要排行程','我想知道如何生成行程','帮我排版行程','先别改行程','只给我建议，别动行程',
  '比较所有项目收藏再排一下','把“帮我排行程”翻译成日语','订票后怎么安排？','生成行程需要多久','帮我生成行程，顺便订票',
  '暂时不订票，也不要生成行程','帮我生成行程，先不订票，只给建议'])
  assert.notEqual(itineraryAction(q,true),'fill',q);

const t=studio.turns[0];
const message={turnId:t.id,role:'answer' as const,offset:4,version:hashText(t.result!.shape.answer),quote:'夜市'};
checkMessage(note,message);
assert.throws(()=>checkMessage(note,{...message,turnId:'not-in-this-note'}));
assert.throws(()=>checkMessage(note,{...message,version:'outdated'}));
assert.match(referenceContext('本次旅行',{kind:'message',message}),/夜市/);
assert.throws(()=>checkReference(note,{kind:'annotation',message,annotationId:'deleted',text:'变更'}));

const brief=tripBrief(studio);
assert.equal(matchingTrip(brief,[root,elsewhere],[])?.id,'bay');
assert.equal(matchingTrip(brief,[elsewhere],[]),undefined);
assert.equal(matchingTrip(brief,[root,createEmptySnapshot({id:'two',name:'海湾行程'})],[]),undefined);
assert.equal(matchingTrip(brief,[root],[{...note,studio:ranged}]),undefined);
const plan=emptyTripPlan('海湾的四天');
plan.days[0].title='码头散步';
note.projectTripPlan=plan;
assert.equal(linkedTripNote(library,'bay'),note);
assert.equal(projectTripNote(library,'bay')?.projectTripPlan,plan);
assert.equal(projectTripNote(library,'inland'),undefined);
assert.equal(projectTripNote(library,'bay')?.studio,undefined);
assert.match(JSON.stringify(projectPlanContext(library,root)),/码头散步/);
const memory=savedProjectDiscussion(root,library.notes);
assert.match(JSON.stringify(memory.ledger.notebook.projectPlan),/码头散步/);
assert.doesNotMatch(JSON.stringify(memory.ledger.notebook.projectPlan),/私人正文|高棉|关西/);
assert.ok(memory.sourceNoteIds.includes('n'));
assert.equal(savedProjectDiscussion(elsewhere,library.notes).ledger.notebook.projectPlan,undefined);
const legacy={...note,id:analysisNoteId('bay'),studio:undefined,projectTripPlan:emptyTripPlan('原有手排')};
assert.equal(projectTripNote({...library,notes:[legacy,note]},'bay')?.projectTripPlan,legacy.projectTripPlan);
assert.equal(linkedTripNote({...library,notes:[note,{...note,id:'two'}]},'bay'),undefined);
assert.equal(linkedTripNote({...library,notes:[{...note,archivedAt:at}]},'bay'),undefined);
console.log('Travel continuity: interest retention, quote versions, request boundaries, project ownership and plan memory passed');
