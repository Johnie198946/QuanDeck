import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {studioClock,studioWaitLabel,timingLabel} from '../src/data/studioProgress';
import {attachDirectNoteReply} from '../src/data/directNoteReply';
import type {StudioRequest,StudioResult,StudioTurn} from '../src/data/travelStudio';

const note=blankNote('personal');
const request:StudioRequest={noteId:note.id,requestId:'pending',mode:'note',direct:true,revision:1,question:'  继续写  '};
const question:StudioTurn={mode:'note',direct:true,id:request.requestId,at:note.createdAt,question:request.question,memoryScope:''};
const failed={...question,id:'earlier',error:'原提问未发送'};
note.body='保留笔记正文';
note.studio={kind:'note',turns:[failed,question],seed:note.body,clips:[],favorites:[]};
const answer='原会话的回复';
const reply:StudioResult={mode:'note',noteId:note.id,revision:1,requestId:question.id,sourceIds:[note.id+'@1'],
  at:new Date(Date.now()+1000).toISOString(),stats:[],raw:answer,shape:{answer,title:'',area:'',document:'',
    assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}};
const admitted=structuredClone(note);
for(const change of [{archivedAt:note.createdAt},{revision:0},{id:'other'},{specProjectId:'other'}])
  assert.equal(attachDirectNoteReply({...note,...change},request,reply,admitted),false);
for(const change of [{stopped:true},{error:'未发送'},{dismissed:true},{direct:false},{question:question.question.trim()},
  {id:'other'},{at:'different'},{memoryScope:'other'},{candidates:reply}]){
  const studio={...note.studio,turns:[failed,{...question,...change}]};
  assert.equal(attachDirectNoteReply({...note,studio},request,reply,admitted),false);
}
for(const change of [{noteId:'other'},{sourceIds:[]},{sourceIds:[note.id+'@1','other@1']},{requestId:'earlier'},
  {raw:'不一致'},{revision:2}])
  assert.equal(attachDirectNoteReply(note,request,{...reply,...change},admitted),false);
assert.equal(attachDirectNoteReply(note,request,reply,{...admitted,revision:2}),false);
assert.equal(attachDirectNoteReply({...note,studio:{...note.studio,membershipRevision:1}},request,reply,admitted),false);
assert.equal(attachDirectNoteReply({...note,studio:{...note.studio,work:{owner:{project:'other'},refs:[]}}},request,reply,admitted),false);
assert.deepEqual(note,admitted);
const edited={...structuredClone(note),body:'输入期间的改动',revision:2};
// Both the desktop direct writer and the renderer persist only numeric offsets.
let time=10;
const timer=studioClock(()=>time);
timer.observe({stage:'searching',source:'restoring'});
time+=2;timer.observe({stage:'searching',sent:{id:'s',text:'only in memory',images:0}});
time+=6;timer.observe({stage:'searching',source:'reconnecting'});
time+=3;timer.observe({stage:'searching',source:'retrying'});
time+=1;timer.observe({stage:'searching',source:'https'});
assert.deepEqual(timer.finish(),{acceptedMs:2,retries:2,firstRetryMs:8,httpsMs:12,receivedMs:12});
time+=1;timer.observe({stage:'searching',source:'responding'});
time+=2;timer.observe({stage:'searching',source:'output'});
time+=1;timer.observe({stage:'searching',text:'  ',outline:['目录']});
time+=2;timer.observe({stage:'searching',excerpt:{kind:'draft',text:'仅预读'}});
time+=8;timer.observe({stage:'checking',source:'accepted',text:'后续段落'});
const timing=timer.finish();
assert.deepEqual(timing,{acceptedMs:2,retries:2,firstRetryMs:8,httpsMs:12,firstActivityMs:13,firstOutputMs:15,firstTextMs:18,receivedMs:26});
assert.match(studioWaitLabel({stage:'searching',source:'reconnecting',text:'已收到的部分'})!,/重连/);
assert.equal(studioWaitLabel({stage:'searching',source:'output',text:'回复'}),undefined);
assert.equal(studioWaitLabel({stage:'checking',source:'accepted'}),undefined);
assert.deepEqual(studioClock(()=>42).finish(),{receivedMs:0});
const relayClock=studioClock(()=>time);
relayClock.observe({stage:'searching',source:'connecting'});
time+=8;relayClock.observe({stage:'searching',source:'dispatching',sourceSetup:'reused'});
assert.equal(relayClock.finish().acceptedMs,undefined);
time+=2;relayClock.observe({stage:'searching',source:'accepted'});
time+=15;relayClock.observe({stage:'searching',source:'output',text:'第一段'});
assert.match(timingLabel(relayClock.finish()),/沿用会话用时 8 毫秒.*发出后 17 毫秒 收到首段/);
assert.match(studioWaitLabel({stage:'searching',source:'dispatching'})!,/等待.*接收/);
assert.match(studioWaitLabel({stage:'searching',source:'opening'})!,/尚未发送/);
const connecting=studioClock(()=>time);
connecting.observe({stage:'searching',source:'connecting'});
time+=3;connecting.observe({stage:'searching',source:'opening'});
time+=11;connecting.observe({stage:'searching',source:'opened'});
time+=1;connecting.observe({stage:'searching',source:'dispatching',sourceSetup:'opened'});
assert.match(timingLabel(connecting.finish()),/准备连接用时 15 毫秒.*其中打开会话 11 毫秒/);
assert.equal(connecting.finish().acceptedMs,undefined);
assert.match(studioWaitLabel({stage:'searching',source:'reconnecting',proxyHint:true})!,/系统代理/);
const tripClock=studioClock(()=>time);
const planning={total:2,selected:1,scheduled:0,fixed:0,sourced:0,flexible:true,sample:false,area:'',companions:'',
  sources:'running',route:'waiting',costs:'waiting'} as const;
const day={name:'公园',events:[],base:'',food:'',tip:''};
const preview:StudioResult={...reply,mode:'plan',planning,shape:{...reply.shape,days:[day]}};
time+=2;tripClock.observe({stage:'searching',sent:{id:'one',text:'not persisted',images:0}});
time+=3;tripClock.observe({stage:'searching',planning,firstActivity:['09:00','10:00','公园']});
time+=2;tripClock.observe({stage:'searching',planning,draftDays:[day]});
time+=1;tripClock.observe({stage:'searching',planning,preview});
time+=2;tripClock.observe({stage:'searching',planning,draftDays:[day,day],sent:{id:'two',text:'',images:0}});
assert.deepEqual(tripClock.finish(),{acceptedMs:2,firstPreviewMs:5,firstDayMs:8,receivedMs:10});
time+=7;tripClock.observe({stage:'checking',preview:{...preview,shape:{...preview.shape,days:[day,day]}}});
time+=9;tripClock.observe({stage:'checking',planning,preview});
assert.deepEqual(tripClock.finish(),{acceptedMs:2,firstPreviewMs:5,firstDayMs:8,allDaysMs:17,receivedMs:26});
const full={...preview,shape:{...preview.shape,days:[day,day]}};
time+=3;tripClock.observe({stage:'checking',preview:full,planning:{...planning,sources:'partial',costs:'running'}});
assert.equal(tripClock.finish().sourceReviewMs,29);
assert.equal(tripClock.finish().costReviewMs,undefined);
time+=5;tripClock.observe({stage:'checking',preview:full,planning:{...planning,sources:'partial',costs:'done'}});
assert.equal(tripClock.finish().costReviewMs,34);
time++;tripClock.observe({stage:'checking',planning:{...planning,sources:'partial',costs:'running'}});
assert.equal(tripClock.finish().costReviewMs,undefined);
time+=2;tripClock.observe({stage:'checking',preview:full,planning:{...planning,sources:'partial',costs:'partial'}});
assert.match(timingLabel(tripClock.finish()),/29 毫秒 后收到来源核验结果.*37 毫秒 后收到费用核对结果/);
const noChecks=studioClock(()=>time);
noChecks.observe({stage:'checking',preview:full,planning:{...planning,sources:'done',costs:'skipped'}});
assert.doesNotMatch(timingLabel(noChecks.finish()),/来源核验|费用核对/);
assert.equal(attachDirectNoteReply(edited,request,reply,admitted,timing),true);
assert.deepEqual(edited.studio!.turns[1].timing,timing);
assert.equal(edited.body,'输入期间的改动');
assert.equal(edited.revision,2);
assert.equal(edited.studio!.turns[1].result?.revision,1);
assert.equal(attachDirectNoteReply(note,request,reply,admitted),true);
assert.equal(attachDirectNoteReply(note,request,reply,admitted),false);
const unchanged=structuredClone(admitted);
unchanged.studio!.turns[1].result=reply;
unchanged.updatedAt=reply.at;
assert.deepEqual(note,unchanged);
