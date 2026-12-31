import assert from 'node:assert/strict';
import {beginChatTurn,chatHistory,updateChatTurn,undoChatItinerary,type ProjectChatTurn} from '../ui/workbench/projectChatStore';
import {ensureAnalysisNote,analysisNoteId} from '../ui/workbench/projectAnalysisNotes';
import {readKnowledge,mutateKnowledge} from '../src/data/knowledgeStore';
import {emptyTripPlan,newTripItem} from '../src/data/tripPlan';
import {tripMapOverview,dayMapRoute} from '../src/data/maps/studioRoute';
import {mapNodes} from '../src/data/noteMap';
import {projectTripInstruction} from '../src/data/tripChatContext';
import {newStudio} from '../src/data/travelStudio';
import {blankNote} from '../src/components/knowledge/noteDraft';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const question='请输出海湾两天旅行路线图';
const days=[
  {n:1,name:'海港',events:[['09:00','09:45','train','抵达','松岛站','河口站','时间待核','松岛','河口'],['10:00','11:00','visit','参观','','河口展馆','看展','','河口']]},
  {n:2,name:'回港',events:[['10:00','12:00','boat','回程','河口码头','松岛港','船期待核','河口','松岛']]},
];
const block=(d=days)=>'沿海两日游。\n\x60\x60\x60quandeck-itinerary\n'+JSON.stringify({days:d})+'\n\x60\x60\x60';
let n=0;
const request=(change:Partial<ProjectChatTurn>={}):ProjectChatTurn=>({id:'t'+ ++n,attempt:'r'+n,question,status:'working',at:'2030-01-01T00:00:00Z',tripMode:true,...change});
const read=async(project:string)=>(await readKnowledge()).notes.find(v=>v.id===analysisNoteId(project))!;
const last=async(project:string)=>chatHistory(await read(project)).at(-1)!;
const accept=(p:string,t:ProjectChatTurn,text=block())=>updateChatTurn(p,t.id,t.attempt,{status:'answered',reply:{source:'desktop',text}});
async function run(){
  const p='north',q='south';
  await ensureAnalysisNote(p,'北岸');await ensureAnalysisNote(q,'南岸');
  const first=request();
  await beginChatTurn(p,first);
  const recorded=await last(p);
  assert.equal(recorded.question,question);
  assert.equal(recorded.itineraryRequest?.days,2);
  assert.match(projectTripInstruction(recorded),/quandeck-itinerary/);
  assert.equal((await read(p)).projectTripPlan,undefined);
  await accept(p,first);
  const saved=await read(p),t=await last(p),plan=saved.projectTripPlan!;
  assert.equal(t.itineraryResult?.state,'filled');
  assert.equal(t.itineraryResult?.revision,plan.revision);
  assert.deepEqual(plan.days.map(d=>d.items.length),[2,1]);
  assert.deepEqual(plan.days[0].items[0].visitTime,{start:'09:00',minutes:45});
  assert.equal(dayMapRoute(plan.days[1].items)?.legs?.[0].crossing,'ferry');
  assert.deepEqual(mapNodes(tripMapOverview(plan.days)!).map(n=>n.label),['松岛','河口','河口','松岛']);
  assert.match(t.reply!.text,/Day 2/);assert.doesNotMatch(t.reply!.text,/quandeck-itinerary/);
  assert.equal((await read(q)).projectTripPlan,undefined);
  await accept(p,first,'重复投递');
  assert.deepEqual((await read(p)).projectTripPlan,plan);
  assert.deepEqual((await last(p)).reply,t.reply);
  const later=request();
  await beginChatTurn(p,later);
  assert.equal((await last(p)).itineraryRequest,undefined);
  assert.equal((await last(p)).itineraryView?.owner,saved.id);
  assert.match(projectTripInstruction(await last(p)),/按已保存的行程/);
  await accept(p,later);
  assert.deepEqual((await read(p)).projectTripPlan,plan);
  await undoChatItinerary(p,first.id,first.attempt);
  await accept(p,first);
  assert.equal((await read(p)).projectTripPlan,undefined);
  for(const requestText of ['给我两日游路线建议，先不要保存','帮我输出技术路线图','翻译“输出海湾两天旅行路线图”','只查下一班车','请输出第3天的旅行路线图','请规划第3到4天的路线图','仅本机：输出海湾旅行路线图']){
    const row=request({question:requestText});
    await beginChatTurn(p,row);
    assert.equal((await last(p)).itineraryRequest,undefined);
    assert.doesNotMatch(projectTripInstruction(await last(p)),/quandeck-itinerary/);
    await accept(p,row);
    assert.equal((await read(p)).projectTripPlan,undefined);
  }
  const invalid=structuredClone(days);
  invalid[0].events[1][0]='09:10';
  for(const text of [block(days.slice(1)),block(invalid),block().slice(0,-1),block()+block(),'## Day 1\n只是一段文字']){
    const row=request();
    await beginChatTurn(p,row);
    await accept(p,row,text);
    assert.equal((await last(p)).itineraryResult?.state,'incomplete');
    assert.equal((await read(p)).projectTripPlan,undefined);
  }
  const cancelled=request();
  await beginChatTurn(p,cancelled);
  await updateChatTurn(p,cancelled.id,cancelled.attempt,{status:'stopped'});
  await accept(p,cancelled);
  assert.equal((await last(p)).status,'stopped');
  const paused=request(),newer=request({question:'只查天气'});
  await beginChatTurn(p,paused);await beginChatTurn(p,newer);
  await accept(p,paused);
  assert.equal((await read(p)).projectTripPlan,undefined);
  const changed=request();
  await beginChatTurn(p,changed);
  await mutateKnowledge(lib=>{
    const item=newTripItem('手排的活动');item.timeLocked=true;
    const plan=emptyTripPlan('保留我的行程');plan.days[0].items=[item];
    lib.notes.find(n=>n.id===analysisNoteId(p))!.projectTripPlan=plan;
  });
  await accept(p,changed);
  assert.equal((await last(p)).itineraryResult?.state,'changed');
  assert.equal((await read(p)).projectTripPlan?.days[0].items[0].title,'手排的活动');
  await mutateKnowledge(lib=>lib.notes.push({...blankNote('travel'),studio:{...newStudio('海湾旅行',true),work:{owner:{project:q},refs:[]}}}));
  const linked=request();
  await beginChatTurn(q,linked);
  assert.equal((await last(q)).itineraryRequest?.owner,'travel');
  await accept(q,linked);
  const linkedNote=async()=>(await readKnowledge()).notes.find(n=>n.id==='travel')!;
  assert.equal((await linkedNote()).projectTripPlan?.days.length,2);
  assert.equal((await read(q)).projectTripPlan,undefined);
  await mutateKnowledge(lib=>{lib.notes.find(n=>n.id==='travel')!.projectTripPlan!.days[0].items[0].title='调整后的安排'});
  await assert.rejects(undoChatItinerary(q,linked.id,linked.attempt),/更改/);
  assert.equal((await linkedNote()).projectTripPlan?.days[0].items[0].title,'调整后的安排');
  console.log('Project trip route receipt, source revision, rejection, duplicate, undo, linkage and concurrent edits passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
