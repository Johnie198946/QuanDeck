import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {mutateKnowledge,readKnowledge} from '../src/data/knowledgeStore';
import {collectedFlight} from '../src/data/receiptFlightCollection';
import {projectTripNote} from '../src/data/projections/projectSpaceCollection';
import {emptyTripPlan} from '../src/data/tripPlan';
import {savedFlightFields} from '../ui/workbench/flightItinerary';
import {receiptChoiceId,saveReceiptChoice} from '../ui/workbench/receiptFlightStore';
import {updateProjectFlight} from '../ui/workbench/projectGuideEdits';
import {getProjectSpaceCollection} from '../ui/workbench/projectSpaceCollectionData';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const snapshot=createEmptySnapshot({id:'project',name:'报价对比',outcomeNoteTemplate:'notebook'});
const at='2032-01-01T10:00:00Z';
snapshot.tasks.task={id:'task',title:'比较航班',createdAt:at,manualLock:false,completion:null,sessionIds:['session']};
const runtime={runId:'current',dispatchId:'test',purpose:'execution' as const,projectId:'project',taskId:'task',relay:true,
  context:{taskTitle:'航班',prompt:'查询报价',capturedAt:at},sequence:1,eventIds:[],
  connection:{tool:'codex' as const,connectionId:'fixture',projectPath:''}};
snapshot.sessions.session={id:'session',agentId:'codex',origin:'dispatch',taskId:'task',status:'paused',title:'航班',startedAt:at,
  lastActivity:at,step:null,tokens:null,subAgents:[],runtime,dispatchPhase:'acknowledged',
  rounds:[{id:'previous',at,reply:'报价'},{id:'next',at,reply:'追问'}],
  previousTurns:[{runtime:{...runtime,runId:'first',finalReplyId:'previous'},dispatchPhase:'acknowledged'}]};
const receipt={id:'answer',projectId:'project',taskId:'task',
  replyTurn:{sessionId:'session',roundId:'previous',runId:'first',confirmed:false}};
function plan(airport:string,price:number){
  return {receipt,fields:savedFlightFields({version:1,
    outbound:{segments:[{airline:'示例',number:'XY101',from:'ICN',to:'PVG',departure:'2032-01-03T10:00',arrival:'2032-01-03T11:30'}]},
    returning:{segments:[{airline:'示例',number:'XY102',from:airport,to:'ICN',departure:'2032-01-05T22:00',arrival:'2032-01-06T01:15'}]},
    fare:{name:'往返',currency:'CNY',price,provider:'示例',baggage:[]},
    quote:{notes:['可选不同返程'],caveats:['未锁价'],sources:[{label:'来源',url:'https://example.org/quote'}]},
  })};
}
async function run(){
  const a=plan('PVG',2100), b=plan('PEK',2100), revised=plan('PEK',2400);
  const owner=async()=>projectTripNote(await readKnowledge(),'project')!;
  await Promise.all([a,a,b].map(input=>saveReceiptChoice(snapshot,input)));
  const initial=await owner();
  assert.equal(initial.projectTripPlan,undefined);
  assert.equal(initial.projectFlights?.length,2);
  assert.equal(collectedFlight(initial,receiptChoiceId(a)!),'成果笔记');
  const stored=initial.projectFlights!.find(item=>item.id===receiptChoiceId(b))!;
  assert.equal(stored.fields.itinerary,b.fields.itinerary);
  assert.equal(stored.fields.sourceRunId,'first');
  assert.equal(stored.fields.collectionStatus,'saved');
  assert.equal(snapshot.sessions.session.runtime?.confirmedReplyId,undefined);
  await updateProjectFlight(snapshot.project,stored.id,stored.revision);
  assert.equal(collectedFlight(await owner(),stored.id),undefined);
  snapshot.project.outcomeNoteTemplate='travel';
  await mutateKnowledge(library=>{
    const plan=emptyTripPlan('行程');
    plan.schedule={startDate:'2032-01-03',automaticIds:[],heldIdeaIds:[]};
    projectTripNote(library,'project')!.projectTripPlan=plan;
  });
  await Promise.all([a,b,b,revised].map(input=>saveReceiptChoice(snapshot,input)));
  const travel=await owner();
  assert.equal(travel.projectFlights?.length,1,'An existing choice never duplicates when a trip starts later.');
  assert.deepEqual(travel.projectTripPlan?.days[0].items.map(item=>item.flight?.price),['2100','2400']);
  assert.equal(travel.projectTripPlan?.revision,2);
  assert.equal(collectedFlight(travel,stored.id),'Day 1');
  const memo={receipt,material:{title:'备选',body:'中转待核实'}};
  await Promise.all([memo,memo].map(input=>saveReceiptChoice(snapshot,input)));
  const collection=getProjectSpaceCollection(await readKnowledge(),'project',snapshot);
  assert.equal(collection.filter(item=>item.title==='备选').length,1);
  assert.equal((await owner()).projectTripPlan?.revision,2);
  await assert.rejects(saveReceiptChoice(snapshot,{...a,receipt:{...receipt,projectId:'other'}}),/原项目/);
  await assert.rejects(saveReceiptChoice(snapshot,{...a,receipt:{...receipt,replyTurn:{...receipt.replyTurn,runId:'unknown'}}}),/任务回复/);
  await assert.rejects(saveReceiptChoice(snapshot,{...a,fields:{itinerary:'invalid'}}),/航班信息不完整/);
  await mutateKnowledge(library=>{projectTripNote(library,'project')!.archivedAt=at;});
  await assert.rejects(saveReceiptChoice(snapshot,a),/已移除/);
  assert.equal(await owner(),undefined);
  console.log('Receipt flight choices, project scope, historical replies, CAS retries and reference memos passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
