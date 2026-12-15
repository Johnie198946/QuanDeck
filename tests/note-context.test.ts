import assert from 'node:assert/strict';
import {dispatchProjectMemory} from '../src/data/collaboration';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import type {ChatNote} from '../src/data/projectChatRecords';
import {projectDiscussionRecords} from '../src/data/projectRelayMemory';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {emptyTripPlan} from '../src/data/tripPlan';
import {savedFlightFields} from '../ui/workbench/flightItinerary';

const projectId='coast', taskId='tickets', at='2033-03-01T01:00:00Z', later='2033-03-01T02:00:00Z';
const snapshot=createEmptySnapshot({id:projectId,name:'海滨周末'});
const outbound={airline:'示例航空',number:'QX101',from:'ICN',to:'PVG',departure:'2033-03-06T23:15',arrival:'2033-03-07T01:30'};
const returning={airline:'示例航空',number:'QX102',from:'PVG',to:'ICN',departure:'2033-03-10T14:00',arrival:'2033-03-10T17:30'};
const ticket=savedFlightFields({
  version:1,outbound:{segments:[outbound]},returning:{segments:[returning]},
  fare:{provider:'示例',name:'往返',currency:'CNY',price:2200,baggage:[]},
},{sourceProjectId:projectId,sourceTaskId:taskId,collectedAt:later,collectionStatus:'saved',internal:'PRIVATE_TICKET_FIELD'});
const tripItem={id:'pair',title:'往返',body:'',images:[],flight:ticket};
const owner:ChatNote={
  id:analysisNoteId(projectId),title:'海滨周末',body:'',createdAt:at,updatedAt:later,revision:1,
  attachments:[],history:[],expansions:[],projectFlights:[
    {id:tripItem.id,revision:'1',fields:ticket},
    {id:'wrong-project',revision:'1',fields:{...ticket,sourceProjectId:'other'}},
    {id:'draft',revision:'1',fields:{...ticket,collectionStatus:'draft'}},
    {id:'broken',revision:'1',fields:{...ticket,itinerary:'invalid'}},
  ],
};
const foreign:ChatNote={...owner,id:analysisNoteId('other'),body:'OTHER_PROJECT_BODY'};
const source:ChatNote={...owner,id:'travel-note',projectFlights:[],body:'UNSHARED_NOTE_TEXT'};
const notes=[source,foreign,owner];
const initial=projectDiscussionRecords(projectId,notes);
assert.equal(initial.savedFlights?.length,1);
const choice=initial.savedFlights![0];
assert.equal(choice.noteId,owner.id);
assert.equal(choice.taskId,taskId);
assert.match(choice.text,/QX101.*2033-03-07 01:30 PVG/);
assert.match(choice.text,/QX102.*ICN/);
assert.match(choice.text,/CNY 2200.*已收藏 · 未预订/);
assert.deepEqual(savedProjectDiscussion(snapshot,notes).sourceNoteIds,[owner.id]);

// Moving a saved ticket between collection, ideas and scheduled days keeps one identity.
const plan=emptyTripPlan(owner.title);
owner.projectTripPlan=plan;
plan.ideas.push(tripItem);
plan.days[0].items.push(tripItem);
assert.deepEqual(projectDiscussionRecords(projectId,notes),initial);
owner.projectFlights=[];
assert.deepEqual(projectDiscussionRecords(projectId,notes),initial);
plan.ideas=[];
assert.deepEqual(projectDiscussionRecords(projectId,notes),initial);
assert.equal(projectDiscussionRecords(projectId,[{...owner,archivedAt:later},foreign]).savedFlights,undefined);
assert.equal(projectDiscussionRecords(projectId,[foreign,source]).savedFlights,undefined);

// Only a final public relay tied to this task, project and note input is admissible.
snapshot.tasks[taskId]={id:taskId,title:'比较航班',createdAt:at,manualLock:false,completion:null,sessionIds:['primary'],
  inputs:[{id:'selection',at,text:'列出可选航班',noteSource:{noteId:source.id,lineIndex:0}}]};
const runtime={runId:'turn',dispatchId:'request',purpose:'execution' as const,projectId,taskId,relay:true,
  context:{taskTitle:'航班',prompt:'PRIVATE_PROMPT',capturedAt:at},sequence:1,eventIds:[],
  connection:{tool:'codex' as const,connectionId:'example',projectPath:''},
  taskInputIds:['selection'],publicReplyIds:['first'],finalReplyId:'last',confirmedReplyId:'last'};
const reply='另有一班清晨抵达的备选方案。';
snapshot.sessions.primary={id:'primary',agentId:'codex',origin:'dispatch',taskId,status:'waiting_reply',title:'航班',
  startedAt:at,lastActivity:later,step:null,tokens:null,subAgents:[],runtime,dispatchPhase:'acknowledged',
  rounds:[{id:'first',at,reply:'OLDER_PUBLIC_REPLY'},{id:'partial',at,reply:'PRIVATE_DRAFT'},
    {id:'last',at:later,reply,travelCards:[{kind:'flights',from:'ICN',to:'PVG',date:'2033-03-07',offers:[{
      airline:'示例航空',segments:[{...outbound,number:'QX103',departure:'2033-03-07T03:30',arrival:'2033-03-07T05:45'}],
    }]}]}]};
const records=projectDiscussionRecords(projectId,notes);
snapshot.project.notebookMemory=records;
const discussion=savedProjectDiscussion(snapshot,notes,'如果按刚才那班，落地后怎么走？');
assert.deepEqual(discussion.ledger.notebook,records);
const recent=discussion.ledger.recentNoteReplies!;
assert.equal(recent.length,1);
assert.equal(recent[0].sourceNoteId,source.id);
assert.equal(recent[0].answer,reply);
assert.equal(recent[0].confirmed,true);
assert.equal(recent[0].flights?.[0].segments[0].arrival,'2033-03-07T05:45');
for(const prompt of [JSON.stringify(discussion),dispatchProjectMemory(snapshot)]) {
  assert.match(prompt,/QX101/);
  assert.match(prompt,/QX103/);
  assert.ok(prompt.includes(reply));
  assert.doesNotMatch(prompt,/OTHER_PROJECT_BODY|UNSHARED_NOTE_TEXT|PRIVATE_|OLDER_PUBLIC_REPLY/);
}
for(const change of [{projectId:'other'},{taskInputIds:['unrelated']},{workItemId:'child'}]) {
  const invalid=structuredClone(snapshot);
  Object.assign(invalid.sessions.primary.runtime!,change);
  assert.equal(savedProjectDiscussion(invalid,notes).ledger.recentNoteReplies,undefined);
  assert.doesNotMatch(dispatchProjectMemory(invalid),/QX103/);
}

// Removing the ticket invalidates both the live notebook projection and future task relay.
plan.days[0].items=[];
snapshot.project.notebookMemory=projectDiscussionRecords(projectId,notes);
assert.equal(snapshot.project.notebookMemory.savedFlights,undefined);
assert.equal(savedProjectDiscussion(snapshot,notes).ledger.notebook.savedFlights,undefined);
assert.doesNotMatch(dispatchProjectMemory(snapshot),/QX101|QX102/);
assert.match(dispatchProjectMemory(snapshot),/QX103/);
console.log('PASS project note context, saved flight identity, removal, public replies and dispatch scope.');
