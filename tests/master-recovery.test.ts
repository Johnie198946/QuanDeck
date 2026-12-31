import assert from 'node:assert/strict';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {currentRelayReply} from '../src/data/relayReply';
import {setup,full,until,quota} from './parallel-fixture';

async function rejected(){
  const {driver,api,start,send,master,read,assign,phase}=await setup();
  driver.reject.add('codex');
  const first=await send(start);
  assert(!first.ok);
  const m=await master(),old=(await read()).sessions[m.sessionId];
  assert.equal(old.dispatchPhase,'rejected');
  assert(!old.source?.sessionId);
  driver.reject.clear();
  const [a,b]=await Promise.all([api.retryDispatch(m.sessionId),api.retryDispatch(m.sessionId)]);
  assert(a.ok,a.message);
  assert.deepEqual(a,b);
  const now=(await read()).sessions[m.sessionId];
  assert.equal(now.dispatchPhase,'acknowledged');
  assert.notEqual(now.dispatchId,old.dispatchId);
  assert.equal(driver.records.length,2);
  assert.equal(driver.records[0].prompt,driver.records[1].prompt);
  assert.equal((await master()).rejections?.[0].dispatchId,old.dispatchId);
  await assign();
  await phase('nodes');
  assert(!(await api.retryDispatch(m.sessionId)).ok);
  api.dispose();
}

async function unknown(){
  const {driver,api,start,send,master}=await setup();
  driver.block.add('codex');
  const first=await send(start);
  assert(!first.ok);
  const m=await master();
  driver.block.clear();
  assert(!(await api.reconcile(m.sessionId)).ok);
  assert(!(await api.retryDispatch(m.sessionId)).ok);
  assert.equal(driver.records.length,1);
  api.dispose();
}

async function recovery(accepted:boolean){
  const {api,driver,projectId,taskId,base,start,send,assign,phase,master,read}=await setup();
  assert((await send(start)).ok);
  await assign();await phase('nodes');
  driver.reply(1,'三千元');driver.reply(2,'六十席');
  await phase('reviewing');
  const m=await master();
  await api.flushRuntime();
  api.dispose();
  base.mutateRuntimeProject(projectId,d=>{
    d.tasks[taskId].routing!.master!.sending={id:m.turn,hash:'queued',at:new Date().toISOString()};
  });
  const run=driver.records[0];
  if(!accepted)delete run.events!.at(-1)!.status; // local system message alone
  const restored=createRuntimeDataSource(base,driver);
  assert((await restored.syncRuntime()).ok);
  assert((await restored.syncRuntime()).ok);
  assert.equal(!!(await master()).uncertain,!accepted);
  assert.equal(!!(await master()).sending,!accepted);
  if(!accepted)assert(!(await restored.runParallelTask(projectId,taskId,{kind:'continue',turn:m.turn,groupId:m.groupId})).ok);
  assert.equal(driver.turns.length,1);
  driver.reply(0,JSON.stringify({turn:m.turn,overall:'收到原会话回执，已核验',assessments:[full(1),full(2)]}));
  await restored.flushRuntime();
  await phase('delivery');
  const next=await master();
  assert(!next.uncertain);
  assert.equal(driver.turns.length,2);
  assert(!(await restored.controlSession(next.sessionId,'reply',{prompt:'绕开尚未完成的交付'})).ok);
  driver.emit(run.runId,{status:'waiting_reply',turnCompleted:true});
  await until(async()=>!!(await master()).emptyDelivery,'确认空白答复');
  assert(!currentRelayReply(await read(),taskId));
  const again=await restored.runParallelTask(projectId,taskId,{kind:'continue',turn:next.turn,groupId:m.groupId});
  assert(again.ok,again.message);
  assert.equal(driver.turns.length,3);
  assert.equal(driver.records.length,3);
  driver.reply(0,'三千元，六十席。');
  await restored.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'三千元，六十席。');
  restored.dispose();
}

async function adoption(){
  const {api,driver,projectId,taskId,base,start,send,assign,phase,master,read,decide}=await setup();
  assert((await send(start)).ok);
  await assign();await phase('nodes');
  driver.reply(1,'旧版独立预算');
  driver.reply(2,'旧版容量结果');
  await phase('reviewing');
  api.dispose();
  // The previous release stored only the member sessions and the fixed coordinator.
  base.mutateRuntimeProject(projectId,d=>{
    const task=d.tasks[taskId],owner=task.routing!.master!.sessionId;
    delete d.sessions[owner];
    task.sessionIds=task.sessionIds.filter(id=>id!==owner);
    delete task.routing!.master;
    delete task.parallel!.reviews;
    for(const member of task.parallel!.members){
      delete member.frozen;
      delete member.round;
      const s=d.sessions[member.sessionId],rt=s.runtime!;
      rt.finalReplyId=s.rounds[0].id;
      s.status='waiting_reply';
      delete rt.node;
      delete rt.nodeFinished;
      delete rt.nodeReleased;
    }
  });
  const client=createRuntimeDataSource(base,driver);
  await client.syncRuntime();
  await until(async()=>!!(await master())?.adopting,'旧版分工在原协调人名下接续');
  const id=(await master()).sessionId;
  await until(async()=>!!(await read()).sessions[id].runtime?.runId,'接管受理');
  await assign([]);
  await phase('reviewing');
  assert.equal(driver.records.length,4);
  assert(!driver.records[3].workItemId);
  assert.match(driver.turns.at(-1)!.prompt,/旧版独立预算/);
  assert.match(driver.turns.at(-1)!.prompt,/旧版容量结果/);
  await decide({overall:'按原始条件统一核验',assessments:[full(1),full(2)]});
  await phase('delivery');
  assert.equal(driver.records.filter(r=>r.workItemId).length,2);
  driver.reply(3,'采用旧版两项结果');
  await client.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.session.id,id);
  client.dispose();
}

async function interrupted(){
  const {api,driver,start,send,assign,phase,master,read,decide,taskId,view}=await setup();
  assert((await send(start)).ok);
  const pause={status:'paused',stoppedConfirmed:true,executionInterrupted:true} as const;
  const owner=await master(),run=driver.records[0];
  async function resume(stage:string,exhausted=false){
    const m=await master();
    assert.equal(m.phase,stage);
    driver.emit(run.runId,stage==='reviewing' ?
      {status:'failed',turnInterrupted:true,stoppedConfirmed:false,error:'源端已确认本轮失败',...exhausted&&quota} : pause);
    await api.flushRuntime();
    const stopped=await master();
    assert.equal(stopped.interrupted,true);
    if(exhausted){
      assert.match(stopped.issue!,/主 Agent 额度不足.*额度恢复后.*原会话继续/);
      assert.equal(driver.records.length,3);
      assert(!stopped.delivered);
      assert(!currentRelayReply(await read(),taskId));
    }
    const command={kind:'continue',turn:m.turn,groupId:m.groupId} as const;
    assert(!(await send({...command,turn:'stale'})).ok);
    assert.equal((await master()).turn,m.turn);
    const result=await send(command);
    assert(result.ok,result.message);
    assert(!(await send(command)).ok);
    assert.notEqual((await master()).turn,m.turn);
    assert.equal((await master()).sessionId,owner.sessionId);
    assert.equal(driver.turns.at(-1)?.sourceSessionId,run.sessionId);
    assert.match(driver.turns.at(-1)!.prompt,/不得重复执行/);
  }
  await resume('planning');
  assert.match(driver.turns.at(-1)!.prompt,/核算独立预算/);
  await assign();await phase('nodes');
  const node=driver.records[1];
  driver.emit(node.runId,{status:'paused',turnInterrupted:true,stoppedConfirmed:false});
  driver.reply(2,'六十席');
  await phase('reviewing');
  assert.equal((await view()).rows[0].session?.runtime?.nodeReleased,true);
  assert.match(driver.turns.at(-1)!.prompt,/执行中断，已确认停止/);
  assert.equal(driver.records.length,3);
  await resume('reviewing',true);
  await resume('reviewing');
  assert.match(driver.turns.at(-1)!.prompt,/六十席/);
  const agent='A'+((await read()).tasks[taskId].routing!.pool.findIndex(p=>p.id==='codex')+1);
  await decide({overall:'停止已确认，仅重查报价',assessments:[full(2)],redispatch:[{source:1,agent,instruction:'只补充未查明的报价'}]});
  await phase('nodes');
  assert.equal((await view()).rows[0].member.round,2);
  assert.notEqual(driver.records[3].sessionId,node.sessionId);
  driver.reply(1,'旧节点迟到的回复');
  driver.reply(3,'三千元');
  await phase('reviewing');
  await decide({overall:'已互相核对',assessments:[full(1)]});
  await phase('delivery');
  driver.emit(run.runId,{reply:{id:'interim',text:'尚未完成的草稿'}});
  await api.flushRuntime();
  await resume('delivery');
  assert.match(driver.turns.at(-1)!.prompt,/三千元/);
  assert.match(driver.turns.at(-1)!.prompt,/六十席/);
  assert.doesNotMatch(driver.turns.at(-1)!.prompt,/旧节点|尚未完成的草稿/);
  assert(!currentRelayReply(await read(),taskId));
  driver.reply(0,'三千元，六十席');
  await api.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'三千元，六十席');
  assert.equal(driver.records.length,4);
  assert.equal(new Set(driver.turns.map(t=>t.runId)).size,1);
  api.dispose();
}

void (async()=>{
  await interrupted();await rejected();await unknown();await recovery(true);await recovery(false);await adoption();
  console.log('PASS rejected and uncertain master admission, restart, late receipt and empty final turn.');
})();
