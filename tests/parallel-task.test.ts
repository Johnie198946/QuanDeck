import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {deriveProjectActivity,activityTaskTarget} from '../src/data/projectActivity';
import {currentTaskExecution,sendProjectSpaceTaskInput} from '../src/data/projectTaskInput';
import type {RuntimeDriver} from '../src/data/runtimeContracts';
import {taskInputDeliveryState} from '../src/data/projections/projectSpaceTaskActivity';
import {noteResultFiles} from '../src/data/projections/noteResultFiles';
import {projectNoteReceipts} from '../src/data/noteReceipts';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {parallelView,validateParallelPlan} from '../src/data/parallelTask';
import {currentRelayReply,relayTaskProgress} from '../src/data/relayReply';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {homeBoardCards} from '../src/data/projections/homeBoardData';
import {inboxRows} from '../src/data/projections/agentInboxData';
import {projectDispatchRecords} from '../src/data/projectRelayMemory';
import {analysisAdmission} from '../src/data/projections/analysisTaskExecution';
import {setup,plan,until,quota,full as approved} from './parallel-fixture';

async function full() {
  const {api,driver,projectId,taskId,send,start,view,read,merge,assign,phase,evaluate}=await setup();
  const [a,b]=await Promise.all([send(start),send(start)]);
  assert(a.ok,a.message);assert.deepEqual(a,b);assert.equal(driver.concurrent,1);
  await assign();await phase('nodes');
  assert.equal(driver.concurrent,2);
  const [root,left,right]=driver.records;
  assert.notEqual(left.workItemId,right.workItemId);assert.equal(left.parallelGroupId,right.parallelGroupId);
  assert.deepEqual(driver.records.map(row=>row.connectionId),['test-codex','test-codex','test-antigravity']);
  assert.match(root.prompt!,/预算不超过四千元/);
  assert.match(root.prompt!,/任务卡公开说明/);
  assert.equal(root.prompt!.split('项目台账（').length,2);
  for(const run of [left,right]){
    assert.match(run.prompt!,/春季会议方案/);
    assert.doesNotMatch(run.prompt!,/预算不超过四千元|任务卡公开说明|另一个项目的私有目标|项目台账（/);
    assert(!run.prompt!.includes('默认只给最终正文'),'members still return evidence to the coordinator');
  }
  assert.match(left.prompt!,/核算独立预算/);assert.doesNotMatch(left.prompt!,/核实现场容量/);
  assert.match(right.prompt!,/核实现场容量/);assert.doesNotMatch(right.prompt!,/核算独立预算/);
  const live=await view();assert.notEqual(live.rows[0].session!.runtime!.projectInputPin!.indexHash,live.group.memoryHash);
  assert.deepEqual(live.rows[0].session!.runtime!.projectInputPin,live.rows[1].session!.runtime!.projectInputPin);
  const activeProject=await read();
  const entries=deriveProjectActivity(activeProject).entries.filter(entry=>entry.taskId===taskId);
  assert.equal(entries.filter(row=>row.itemId).length,2);
  for(const {member} of live.rows){
    const entry=entries.find(e=>e.sessionId===member.sessionId)!;
    assert.equal(entry.itemId,member.id,'activity receipts retain the runtime work item');
    const expected={projectId,taskId,memberId:member.id};
    assert.deepEqual(activityTaskTarget(activeProject,entry),expected);
    assert.deepEqual(activityTaskTarget(activeProject,{...entry,parentSessionId:member.sessionId,sessionId:'tool'}),expected);
    const copy=structuredClone(activeProject);
    const revised=copy.tasks[taskId].parallel!.members.find(m=>m.id===member.id)!;
    revised.revision={itemId:'revised',instruction:'再次核对',source:{memberId:member.id,sessionId:member.sessionId,runId:'previous',roundId:'one',hash:'hash'}};
    copy.sessions[member.sessionId].runtime!.workItemId='revised';
    assert.deepEqual(activityTaskTarget(copy,{...entry,itemId:'revised'}),expected);
    copy.sessions[member.sessionId].runtime!.parallelGroupId='changed';
    assert.equal(activityTaskTarget(copy,entry)?.memberId,undefined);
    assert.equal(activityTaskTarget(copy,entry)?.itemId,undefined);
  }
  assert.deepEqual(activityTaskTarget(activeProject,{...entries[0],sessionId:undefined,itemId:'child'}),{projectId,taskId,itemId:'child'});
  assert.equal((await api.dispatchProjectTask(projectId,taskId,'codex')).ok,false);
  assert.equal((await send(start)).ok,false);
  driver.reply(2,'容量报告：可接待四十人\n\n[现场版](./现场 复核.pptx)\n\n`[示例](./sample.pdf)`');
  await api.flushRuntime();
  const partial=await read();
  assert.deepEqual(relayTaskProgress(partial,taskId)?.receipts,[false,true],'keep original assignment order when the second reply arrives first');
  const card=homeBoardCards([partial],[],new Map(),Date.now()).find(row=>row.taskId===taskId);
  assert.deepEqual(card?.parallelReceipts,[false,true]);
  assert.equal((await merge(true)).ok,false);
  driver.reply(1,'预算报告：两千元\n\n[预算版](/demo/space one/budget.pptx)\n\n[无权发布](/demo/others/unrelated.svg)');
  const ready=await view(), draft=await read();
  assert(!analysisAdmission(draft,draft.tasks[taskId]).mayStart);
  assert.equal(ready.label,'正在整理结果');
  assert.equal(buildProjectBranches(draft).find(row=>row.taskId===taskId)?.status,'正在整理结果');
  assert.match(relayTaskProgress(draft,taskId)!.label,/正在整理结果/);
  assert.deepEqual(relayTaskProgress(draft,taskId)!.receipts,[true,true]);
  assert(!currentRelayReply(draft,taskId));
  assert.doesNotMatch(JSON.stringify(projectDispatchRecords(draft,taskId)),/容量报告|预算报告/);
  assert.equal(Object.keys(draft.tasks).length,1);
  assert.equal((await send({kind:'merge',groupId:ready.group.id,coordinatorId:'codex',expectedSources:'stale'})).ok,false);
  assert.equal(driver.records.length,3);
  const [one,two]=await Promise.all([merge(),merge()]);
  assert(one.ok,one.message);assert.deepEqual(one,two);assert.equal(driver.records.length,3);
  await evaluate([approved(2),approved(1)]);
  await phase('delivery');
  const result=driver.turns.at(-1)!;
  assert.equal(result.sourceSessionId,root.sessionId);assert.equal(result.runId,root.runId);
  assert.match(result.prompt!,/默认只给最终正文/);
  assert(result.prompt!.indexOf('预算报告')<result.prompt!.indexOf('容量报告'));
  assert.equal(result.prompt!.split('容量报告').length,2);
  assert.equal((await merge()).ok,false);
  driver.reply(0,'汇总结果待确认');
  const done=await view();
  assert.equal(done.group.merge?.sources.length,2);
  const snapshot=await read();
  assert.equal(currentRelayReply(snapshot,taskId)?.round.reply,'汇总结果待确认');
  // The coordinator did not repeat either file in the public summary.
  // Resolve only the pinned public member rounds, never adjacent directories.
  const merged=structuredClone(snapshot);
  const summary=parallelView(merged,merged.tasks[taskId])!.merge!;
  const receipt={id:'result',projectId,taskId,projectName:'春季会议',title:'汇总',text:'汇总结果待确认',
    kind:'回复' as const,at:summary.lastActivity,replyTurn:{confirmed:false,sessionId:summary.id,runId:summary.runtime!.runId!,roundId:summary.rounds.at(-1)!.id}};
  for(const [i,row] of done.rows.entries()){
    const s=merged.sessions[row.session!.id];
    s.runtime!.taskWorkspace={role:'folder',directory:i?'/demo/field':'/demo/space one',source:'/demo'};
    s.rounds.push({id:'late',at:summary.lastActivity,reply:'[迟到](./late.pptx)'});
  }
  const inline=noteResultFiles(merged,{...receipt,text:'![插图](./preview.jpg) ![图形](./editable.svg) [原图](./photo.png)'});
  assert.deepEqual(inline.map(f=>f.name),['图形','原图']);
  const docs=noteResultFiles(merged,receipt);
  assert.deepEqual(docs.map(d=>d.name),['预算版','现场版']);
  assert.deepEqual(docs.map(d=>d.path),['/demo/space one/budget.pptx','/demo/field/现场 复核.pptx']);
  assert.deepEqual(docs.map(d=>d.runId),done.rows.map(r=>r.source!.runId));
  assert.equal(noteResultFiles(merged,{...receipt,projectId:'other'}).length,0);
  assert.equal(noteResultFiles(merged,{...receipt,replyTurn:{...receipt.replyTurn,discarded:true}}).length,0);
  assert.equal(noteResultFiles(merged,{...receipt,replyTurn:{...receipt.replyTurn,roundId:'wrong'}}).length,0);
  const restricted=structuredClone(merged);
  const verdicts=restricted.tasks[taskId].parallel!.reviews!.flatMap(r=>r.assessments);
  const budget=verdicts.find(a=>a.source.sessionId===done.rows[0].session!.id)!;
  budget.verdict='partial';
  budget.keep=[{start:0,end:'预算报告：两千元'.length}];
  assert.deepEqual(noteResultFiles(restricted,receipt).map(d=>d.name),['现场版']);
  budget.keep=[{start:0,end:19},{start:19,end:done.rows[0].round!.reply.length-1}];
  assert.deepEqual(noteResultFiles(restricted,receipt).map(d=>d.name),['现场版']);
  budget.verdict='reject';
  assert.deepEqual(noteResultFiles(restricted,receipt).map(d=>d.name),['现场版']);
  delete restricted.tasks[taskId].parallel!.reviews;
  assert.deepEqual(noteResultFiles(restricted,receipt),[]);
  delete restricted.tasks[taskId].routing;
  assert.deepEqual(noteResultFiles(restricted,receipt),docs,'legacy public merges still resolve their pinned files');
  const edited=merged.sessions[done.rows[0].session!.id].rounds.find(r=>r.id===done.rows[0].round!.id)!;
  edited.reply+=' 已在汇总后更改';
  assert.deepEqual(noteResultFiles(merged,receipt).map(d=>d.name),['现场版']);
  assert.equal(currentRelayReply(snapshot,taskId)?.confirmed,false);
  assert.equal(snapshot.tasks[taskId].completion,null);
  assert.equal(snapshot.collaboration!.tasks[taskId].status,'ready');
  assert.equal((await api.controlSession(done.rows[0].session!.id,'reply',{prompt:'重复修改'})).ok,false);
  const reopened=await new LocalWorkdeckDataSource().getProjectSnapshot(projectId);
  assert.deepEqual(reopened?.tasks[taskId].parallel,done.group);
  const executor=currentTaskExecution(snapshot,taskId);
  assert.equal(executor.session?.id,summary.id);
  const inputId='revise-slide',question='关于《现场版》第 2 页，请保留标题，删掉重复的场次。';
  const captured:{runId:string;prompt:unknown}[]=[];
  const original=driver.control.bind(driver);
  (driver as RuntimeDriver).control=async(runId,action,payload)=>{
    if(action==='reply'){
      const pending=await read();
      assert.equal(pending.tasks[taskId].inputs.find(i=>i.id===inputId)?.text,question);
      captured.push({runId,prompt:payload?.prompt});
    }
    return original(runId,action,payload);
  };
  assert((await api.addTaskInput(projectId,taskId,question,inputId,[])).ok);
  await sendProjectSpaceTaskInput(api,projectId,taskId,undefined,inputId,executor.identity);
  await sendProjectSpaceTaskInput(api,projectId,taskId,undefined,inputId,executor.identity);
  assert.equal(captured.length,1);
  assert.equal(captured[0].runId,summary.runtime!.runId);
  assert.match(String(captured[0].prompt),/第 2 页，请保留标题/);
  assert.equal(taskInputDeliveryState(await read(),taskId,undefined,inputId),'accepted');
  driver.reply(0,'现场版第二页只保留一组场次。');
  await view();
  const continued=await read();
  const revision=currentRelayReply(continued,taskId)!.round;
  assert.equal(revision.reply,'现场版第二页只保留一组场次。');
  assert.deepEqual(noteResultFiles(continued,{...receipt,text:revision.reply,
    replyTurn:{...receipt.replyTurn,roundId:revision.id}}),[],'follow-ups must not re-issue previous decks');
  const history=structuredClone(merged);
  history.sessions[summary.id]=continued.sessions[summary.id];
  assert.deepEqual(noteResultFiles(history,receipt).map(d=>d.name),['现场版'],'history keeps the unmodified sources');
  api.dispose();
}
async function failure(retry:boolean) {
  const {driver,api,send,start,view,merge,taskId,projectId,read,assign,phase,decide,evaluate}=await setup();
  driver.reject.add('antigravity');
  assert((await send(start)).ok);
  await assign();await phase('nodes');
  driver.reply(1,'已到的公开材料');
  const old=await view();
  assert.equal(old.omitted.length,1);assert(old.ready);assert(!old.rows[0].retryable);
  assert.equal((await merge()).ok,false);
  assert.equal((await api.retryDispatch(old.rows[1].session!.id)).ok,false);
  driver.reject.clear();
  await phase('reviewing');
  await decide({overall:'核对缺口',assessments:[approved(1)],
    redispatch:retry?[{source:2,agent:'A2',instruction:'补回座位证明'}]:[]});
  if(retry) {
    await phase('nodes');
    assert.equal(driver.records.length,4);
    assert.notEqual(driver.records[3].workItemId,driver.records[2].workItemId);
    assert.notEqual(driver.records[3].dispatchId,driver.records[2].dispatchId);
    assert.doesNotMatch(driver.records[3].prompt!,/已到的公开材料/);
    assert.equal((await api.retryDispatch(old.rows[1].session!.id)).ok,false);
    driver.reply(3,'重试收到了');
    await evaluate([approved(2)]);
    await phase('delivery');
    assert.equal((await view()).group.merge!.omitted.length,0);
  } else {
    await phase('delivery');
    assert.match(driver.turns.at(-1)!.prompt,/未取得有效结果/);
    assert.equal((await view()).group.merge!.omitted.length,1);
    const note=blankNote();
    const receipts=async()=>{
      const s=structuredClone(await read()),at=s.tasks[taskId].createdAt;
      s.tasks.source={id:'source',title:'场地',createdAt:at,manualLock:false,completion:null,sessionIds:[],
        inputs:[{id:'anchor',at,text:'场地',noteSource:{noteId:note.id,lineIndex:0,prepared:true}}]};
      s.tasks[taskId].followUp={projectId,taskId:'source'};
      return projectNoteReceipts([s],[note]).get(note.id)?.flatMap(a=>a.receipts.filter(r=>r.kind==='回复').map(r=>r.text));
    };
    assert.deepEqual(await receipts(),[],'member material stays in the task until a public merge');
    driver.reply(0,'场地容量仍待核对，先按上午一场规划。');
    await view();
    assert.deepEqual(await receipts(),['场地容量仍待核对，先按上午一场规划。']);

  }
  api.dispose();
}

async function cancelFirst(){
  const {driver,api,send,start,view,read,taskId,phase,evaluate,assign}=await setup();
  await send(start);await assign();await phase('nodes');
  driver.reply(2,'第二份');
  const v=await view();
  assert((await api.controlSession(v.rows[0].session!.id,'cancel')).ok);
  const partial=await view();
  assert(partial.ready);
  const snapshot=await read();
  assert.equal(homeBoardCards([snapshot],[],new Map(),Date.now()).find(row=>row.taskId===taskId)?.state,'running');
  assert.equal(buildProjectBranches(snapshot).find(row=>row.taskId===taskId)?.status,'正在整理结果');
  assert(inboxRows([snapshot]).some(row=>row.task.id===taskId));
  await evaluate([approved(2)]);await phase('delivery');
  const merged=await view();
  assert((await api.controlSession(merged.merge!.id,'cancel')).ok);
  await view();
  assert(homeBoardCards([await read()],[],new Map(),Date.now()).some(row=>row.taskId===taskId));
  assert(!(await api.retryDispatch(merged.merge!.id)).ok);
  api.dispose();
}
async function recheckAfterRestart(){
  const {api,base,driver,projectId,send,start,view,taskId,assign,phase}=await setup();
  driver.block.add('antigravity');
  await send(start);await assign();await phase('nodes');
  driver.reply(1,'保留这一份结果');
  const v=await view();
  const id=v.rows[1].member.sessionId;
  const lost=driver.records.pop()!;
  base.mutateRuntimeProject(projectId,d=>{
    d.sessions[id].dispatchPhase='submitting';
    delete d.sessions[id].failure;
  });
  assert((await api.syncRuntime()).ok);
  assert.equal((await view()).rows[1].session?.dispatchPhase,'unknown');
  assert.equal((await api.retryDispatch(id)).ok,false);
  assert.equal(driver.records.length,2);
  assert.equal((await api.reconcile(id)).ok,false);
  driver.records.push({...lost,acceptance:'acknowledged',acceptedAt:new Date().toISOString(),parallelGroupId:'team-other'});
  assert.equal((await api.reconcile(id)).ok,false);
  assert.equal((await view()).rows[1].session?.dispatchPhase,'unknown');
  driver.records.pop();
  driver.records.push({...lost,acceptance:'rejected',status:'failed',sessionId:'',acceptedAt:'',stoppedConfirmed:true});
  assert((await api.reconcile(id)).ok);
  assert((await view()).rows[1].retryable);
  assert.equal((await api.handoffSession(id,'antigravity')).ok,false);
  base.mutateRuntimeProject(projectId,d=>{d.sessions[id].runtime!.projectInputPin!.taskKey='other';});
  assert.equal((await view()).ready,false);
  assert.equal((await api.runParallelTask(projectId,taskId,{kind:'retry',groupId:v.group.id,sessionId:id})).ok,false);
  api.dispose();
}
async function directoryAndMemory() {
  const {api,base,driver,send,start,view,master,phase,assign,evaluate,projectId,taskId,read}=await setup();
  assert((await send(start)).ok);
  await assign();await phase('nodes');
  driver.reply(1,'第一份');
  driver.reply(2,'第二份');
  const before=await view();
  assert.notEqual(before.rows[0].session?.runtime?.projectInputPin?.indexHash,before.group.memoryHash);
  assert.deepEqual(before.rows[0].session?.runtime?.projectInputPin,before.rows[1].session?.runtime?.projectInputPin);
  base.mutateRuntimeProject(projectId,d=>{
    d.project.description='新增要求大巴停车位';
    d.project.goalSource='human';
    d.project.goalRevision=(d.project.goalRevision??0)+1;
    d.runtimeConnections!.codex.projectPath='/another';
  });
  await until(async()=>!!(await master()).issue,'目录变更');
  assert.equal(driver.records.length,3);
  assert(driver.records.slice(1).every(r=>r.stoppedConfirmed));
  assert.equal(driver.turns.length,0);
  base.mutateRuntimeProject(projectId,d=>{d.runtimeConnections!.codex.projectPath='/test';});
  const m=await master();
  assert((await send({kind:'continue',turn:m.turn,groupId:m.groupId})).ok);
  await evaluate([approved(1),approved(2)]);
  await phase('delivery');
  assert.match(driver.turns[0].prompt,/新增要求大巴停车位/);
  const after=await view();
  assert.notEqual(after.group.reviews![0].memoryHash,before.group.memoryHash);
  driver.reply(0,'整合内容');
  await view();
  base.mutateRuntimeProject(projectId,d=>{d.sessions[after.merge!.id].runtime!.parallelGroupId='foreign';});
  const altered=await read();
  assert.equal(currentRelayReply(altered,taskId),undefined);
  assert.equal(parallelView(altered,altered.tasks[taskId])?.merge,undefined);
  api.dispose();
}
async function guards(){
  assert.throws(()=>validateParallelPlan({...plan,assignments:[plan.assignments[0],plan.assignments[0]]}),/不同/);
  const {api,driver,send,start,view,merge,projectId,taskId,assign,phase}=await setup();
  assert.equal((await send({...start,kind:'start',plan,expectedScope:'changed'})).ok,false);
  assert.equal(driver.records.length,0);
  driver.block.add('antigravity');
  await send(start);await assign();await phase('nodes');
  driver.reply(1,'独立材料');
  const unknown=await view();
  assert(!unknown.ready);assert.equal((await merge(true)).ok,false);
  assert.equal((await api.retryDispatch(unknown.rows[1].session!.id)).ok,false);
  assert.equal((await api.controlSession(unknown.rows[1].session!.id,'resume')).ok,false);
  assert.equal(driver.records.length,3);
  assert.equal((await api.runParallelTask(projectId,taskId,{kind:'retry',groupId:'invalid',sessionId:'invalid'})).ok,false);
  api.dispose();
}
async function singleTransfer(){
  const {api,driver,taskId,projectId,base,read}=await setup();
  const first=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
  assert(first.ok,first.message);
  const id=first.sessionId!;
  driver.reply(0,'已选定两处场地，尚缺容量数据。');
  driver.emit('run-1',quota);
  await api.flushRuntime();
  base.mutateRuntimeProject(projectId,d=>{
    d.sessions[id].runtime!.context.prompt='不可转交的旧内部提示';
    d.project.description='新要求：不超过四十人';
    d.project.goalSource='human';
    d.project.goalRevision=4;
  });
  driver.stopOk=false;
  assert.equal((await api.handoffSession(id,'antigravity')).ok,false);
  assert.equal(driver.records.length,1);
  driver.stopOk=true;
  const [r1,r2]=await Promise.all([api.handoffSession(id,'antigravity'),api.handoffSession(id,'antigravity')]);
  assert(r1.ok,r1.message);assert.deepEqual(r1,r2);
  assert.equal(driver.records.length,2);
  const last=driver.records.at(-1)!;
  assert.equal(last.taskId,taskId);
  assert.equal(last.agentId,'antigravity');
  assert.equal(last.connectionId,'test-antigravity');
  assert(!last.resumeFromRunId && !last.sourceSessionId);
  for (const term of ['已选定两处场地','新要求：不超过四十人','预算不超过四千元','任务卡公开说明']) assert(last.prompt.includes(term),term);
  assert.doesNotMatch(last.prompt,/不可转交的旧内部提示/);
  const d=await read();
  assert(d.sessions[id].linkedAsHistory);
  assert.equal(d.sessions[id].runtime!.handedOffTo,r1.sessionId);
  assert.equal(d.sessions[r1.sessionId!].runtime!.predecessorSessionId,id);
  assert.equal((await api.handoffSession(id,'antigravity')).sessionId,r1.sessionId);
  assert.equal(driver.records.length,2);
  api.dispose();
}
async function masterTransfer(){
  const {api,driver,view,read,assign,phase,taskId,projectId,decide,evaluate}=await setup();
  const launch=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert(launch.ok,launch.message);
  await assign();await phase('nodes');
  const first=(await view()).rows[0].member;
  driver.emit('run-2',quota);
  driver.reply(2,'现场容量已核实，容纳三十人');
  await phase('reviewing');
  assert.equal(driver.records.length,3);
  assert.match(driver.turns[0].prompt,/额度不足/);
  assert.match(driver.turns[0].prompt,/"reason":"额度不足".*"agents":\["A2"\]/);
  assert(!(await api.handoffSession(first.sessionId,'antigravity')).ok);
  await decide({overall:'报价未返回，由另一会话核实',assessments:[approved(2)],
    redispatch:[{source:1,agent:'A2',instruction:'核实含税费用'}]});
  await phase('nodes');
  const next=driver.records[3];
  assert.notEqual(next.workItemId,first.id);
  assert.equal(next.connectionId,'test-antigravity');
  const handedOff=await read();
  const active=deriveProjectActivity(handedOff).entries.find(e=>e.state==='running' && e.agentId==='antigravity')!;
  assert.deepEqual(activityTaskTarget(handedOff,active),{projectId,taskId,memberId:first.id});
  assert.match(next.prompt!,/核算独立预算/);assert.doesNotMatch(next.prompt!,/现场容量已核实/);
  driver.reply(3,'接手确认预算三千元');
  await evaluate([approved(1)]);
  await phase('delivery');
  assert.equal(driver.records.length,4);
  assert.equal((await view()).merge?.id,launch.sessionId);
  assert.match(driver.turns.at(-1)!.prompt,/接手确认预算三千元/);
  assert.match(driver.turns.at(-1)!.prompt,/现场容量已核实/);
  assert(!(await api.handoffSession(launch.sessionId!,'antigravity')).ok);
  api.dispose();
}

async function restart(){
  const {api,base,driver,send,start,view,phase,master,assign}=await setup();
  await send(start);await assign();await phase('nodes');
  api.dispose();
  const restored=createRuntimeDataSource(base,driver);
  driver.reply(2,'乙');driver.reply(1,'甲');
  await restored.syncRuntime();await restored.syncRuntime();
  await phase('reviewing');
  assert.equal(driver.turns.length,1);
  const turn=(await master()).turn;
  driver.reply(0,JSON.stringify({turn,overall:'一致',assessments:[approved(1),approved(2)]}));
  await restored.flushRuntime();await phase('delivery');
  assert.equal((await view()).group.merge!.sources.length,2);
  driver.emit('run-1',quota);
  await restored.flushRuntime();await restored.syncRuntime();
  assert.equal(driver.records.length,3);
  assert.equal(driver.turns.length,2);
  restored.dispose();
}

void (async()=>{
  await singleTransfer();await full();await masterTransfer();await restart();
  await failure(true);await failure(false);await cancelFirst();await recheckAfterRestart();await directoryAndMemory();await guards();
  console.log('PASS manual and automatic task coordination, review, restart, recovery and source binding.');
})();
