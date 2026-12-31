import assert from 'node:assert/strict';
import {setup,until,full,plan,quota} from './parallel-fixture';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {parallelScope} from '../src/data/parallelTask';
import {currentRelayReply} from '../src/data/relayReply';
import {confirmRelayReplyCommand} from '../src/data/collaboration';
import {buildProjectRelayMemory,projectDispatchRecords} from '../src/data/projectRelayMemory';

async function active(){
  const c=await setup();
  const sent=await c.send(c.start);
  assert(sent.ok,sent.message);
  await c.assign();await c.phase('nodes');
  return c;
}

async function cancelAndReopen(){
  const {driver,api,read,master,projectId,taskId,view,send,assign,phase}=await active();
  const owner=await master();
  const parts=(await view()).rows;
  driver.reply(1,'已回收的有效公开证据');
  await until(async()=>!!(await view()).rows[0].session?.runtime?.nodeReleased,'单份先回收');
  driver.stopOk=false;
  const pending=await api.controlSession(owner.sessionId,'cancel');
  assert(!pending.ok);
  assert((await master()).halted);
  assert(!(await master()).stopped);
  assert(!driver.turns.length);
  driver.stopOk=true;
  const stopped=await api.controlSession(owner.sessionId,'cancel');
  assert(stopped.ok,stopped.message);
  assert((await master()).stopped);
  assert(driver.records.every(r=>r.stoppedConfirmed));
  const snap=await read();
  assert(parts.every(r=>snap.sessions[r.member.sessionId].runtime?.nodeReleased));
  assert.equal(snap.sessions[parts[0].member.sessionId].rounds[0].reply,'已回收的有效公开证据');
  assert(!(await api.retryDispatch(owner.sessionId)).ok);
  const end=await api.collaborate({projectId,taskId,type:'end_task',expectedVersion:snap.collaboration!.tasks[taskId].version,
    idempotencyKey:'close-stopped-task',payload:{manual:'discard'}});
  assert(end.ok,end.message);
  const closed=await read();
  const reopen=await api.collaborate({projectId,taskId,type:'reopen',expectedVersion:closed.collaboration!.tasks[taskId].version,
    idempotencyKey:'new-task-generation',payload:{reason:'按新要求再核对一次'}});
  assert(reopen.ok,reopen.message);
  const fresh=await read();
  assert.equal(fresh.tasks[taskId].pastCoordination?.[0].routing.master?.groupId,owner.groupId);
  assert(!fresh.tasks[taskId].parallel && !fresh.tasks[taskId].routing);
  assert(fresh.sessions[owner.sessionId].runtime?.retiredOnReopen);
  const prior=buildProjectRelayMemory(fresh,projectId).ledger.tasks.find(t=>t.key===taskId)?.pastCoordination;
  assert.equal(prior?.[0].record?.board.phase,'已结束');
  assert(!JSON.stringify(projectDispatchRecords(fresh,taskId)).includes(owner.groupId));
  assert(!(await api.controlSession(owner.sessionId,'resume')).ok);
  const next=await send({kind:'start',plan,expectedScope:parallelScope(fresh,fresh.tasks[taskId])});
  assert(next.ok,next.message);
  assert.notEqual(next.groupId,owner.groupId);
  assert.notEqual(next.sessionId,owner.sessionId);
  driver.reply(0,'上次主会话的迟到答复');
  driver.reply(2,'过时的分工答复');
  await api.flushRuntime();
  assert(!currentRelayReply(await read(),taskId));
  await assign();await phase('nodes');
  assert.equal(driver.records.length,6);
  api.dispose();
}

async function limits(){
  const {driver,api,view,master,phase,decide,taskId,read}=await active();
  driver.reply(2,'通过的任务');
  for(let i=1;i<=3;i++){
    const id=(await view()).rows[0].session!.runtime!.runId!;
    driver.reply(driver.records.findIndex(r=>r.runId===id),'');
    await phase('reviewing');
    const row=(await view()).rows[0];
    assert(row.session!.runtime?.nodeReleased);
    assert.equal(row.member.round,i);
    await decide({overall:'其余独立核验，未取得的文件由主责补足',assessments:i===1?[full(2)]:[],
      redispatch:[{source:1,agent:'A1',instruction:'仅核实场租'}]});
    if(i<3)await phase('nodes');
  }
  await until(async()=>!!(await master()).repair,'拒绝第 4 次重跑');
  assert.equal(driver.records.length,5);
  await decide({overall:'已达上限，由主责核实场租',assessments:[],redispatch:[]});
  await phase('delivery');
  assert.equal((await view()).group.reviews?.length,3);
  assert.match(driver.turns.at(-1)!.prompt,/"已达上限":true/);
  assert.equal(driver.records.length,5);
  assert(!currentRelayReply(await read(),taskId));
  api.dispose();
}

async function pinnedQuota(){
  const {driver,api,phase,decide,view,master}=await active();
  driver.emit('run-2',quota);
  driver.reply(2,'容量已核实');
  await phase('reviewing');
  assert.match(driver.turns[0].prompt,/"reason":"额度不足".*"agents":\[\]/);
  await decide({overall:'原连接没有额度',assessments:[full(2)],
    redispatch:[{source:1,agent:'A1',instruction:'仍让原执行者核对'}]});
  await until(async()=>!!(await master()).repair,'拒绝重复投递给本任务已无额度的节点');
  await decide({overall:'保留容量，主责按原据核价',assessments:[full(2)],redispatch:[]});
  await phase('delivery');
  assert.equal(driver.records.length,3);
  assert.equal((await view()).group.merge?.omitted.length,1);
  api.dispose();
}

async function exhaustedPool(){
  const {api,driver,assign,phase,decide,view,master,projectId,taskId}=await setup();
  const sent=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert(sent.ok,sent.message);
  await assign();await phase('nodes');
  driver.emit('run-3',quota);
  driver.reply(1,'已核对报价');
  await until(async()=>driver.records.length===4,'接手无法执行的分工');
  await phase('nodes');
  assert.equal(driver.records[3].connectionId,'test-codex');
  assert.equal(driver.turns.length,0);
  driver.emit('run-4',quota);
  await phase('reviewing');
  assert.match(driver.turns.at(-1)!.prompt,/"reason":"额度不足".*"agents":\[\]/);
  await decide({overall:'不能再派回第一位',assessments:[full(1)],
    redispatch:[{source:2,agent:'A2',instruction:'再次核对容量'}]});
  await until(async()=>!!(await master()).repair,'两位均已耗尽额度，禁止循环重派');
  await decide({overall:'主责接手容量',assessments:[full(1)],redispatch:[]});
  await phase('delivery');
  assert.equal(driver.records.length,4);
  assert.match(driver.turns.at(-1)!.prompt,/已核对报价/);
  const group=(await view()).group;
  assert.equal(group.members[1].takeovers?.[0].reason,'额度不足');
  assert.deepEqual(group.reviews?.map(r=>r.missing?.[0].code),['quota']);
  api.dispose();
}

async function authority(){
  const {driver,api,master,view,phase,decide}=await active();
  const v=await view(),s=v.rows[0].session!,owner=await master();
  assert(!(await api.controlSession(s.id,'reply',{prompt:'绕过主 Agent'})).ok);
  assert(!(await api.controlSession(owner.sessionId,'reply',{origin:'master-turn',prompt:'直接交付'})).ok);
  driver.emit('run-2',{status:'waiting_permission',request:{id:'ask',prompt:'能否读取报价',kind:'permission'}});
  driver.reply(2,'第二份回执');
  await until(async()=>!!(await view()).rows[1].session?.runtime?.nodeReleased,'等待授权时其他分工仍回收');
  assert.equal(driver.turns.length,0);
  assert(!(await api.controlSession(s.id,'reply',{requestId:'fake',prompt:'越权'})).ok);
  driver.emit('run-2',{status:'running',requestResolved:'ask'});
  driver.emit('run-2',{status:'waiting_reply',turnCompleted:true,targetSessionId:'foreign',reply:{id:'unknown',text:'冒认结果'}});
  await api.flushRuntime();
  assert(!(await view()).ready);
  driver.reply(1,'本轮正式回执');
  driver.reply(1,'同会话的下一条错误回执');
  await phase('reviewing');
  assert.match(driver.turns[0].prompt,/本轮正式回执/);
  assert.doesNotMatch(driver.turns[0].prompt,/冒认结果|错误回执/);
  await decide({overall:'已核对',assessments:[full(1),full(2)]});
  await phase('delivery');
  driver.emit('run-1',{masterTurn:undefined,turnCompleted:true,reply:{id:'no-turn',text:'没有本轮标识'}});
  driver.emit('run-1',{targetSessionId:'other',turnCompleted:true,reply:{id:'child',text:'非本会话的回执'}});
  await api.flushRuntime();
  assert(!(await master()).delivered);
  api.dispose();
}

async function followup(){
  const {driver,api,read,projectId,taskId,phase,master,evaluate}=await active();
  driver.reply(1,'三千元');driver.reply(2,'六十席');
  await evaluate([full(1),full(2)]);await phase('delivery');
  driver.reply(0,'三千元，六十席');
  await api.flushRuntime();
  const root=await master(),initial=root.delivered!;
  const original=(await read()).sessions[root.sessionId];
  assert.equal(original.rounds.at(-1)?.id,initial);
  const ask=await api.controlSession(root.sessionId,'reply',{prompt:'再核算每席的预算'});
  assert(ask.ok,ask.message);
  driver.emit('run-1',{status:'running',message:{role:'user',id:'follow',text:'再核算每席的预算'}});
  await api.flushRuntime();
  assert(!currentRelayReply(await read(),taskId));
  driver.reply(0,'每席五十元');
  await api.flushRuntime();
  const latest=await read(),reply=currentRelayReply(latest,taskId)!;
  assert.equal(reply.session.id,root.sessionId);
  assert.equal(reply.round.reply,'每席五十元');
  const record=(s:typeof latest)=>buildProjectRelayMemory(s,projectId).ledger.tasks.find(t=>t.key===taskId)?.coordination!;
  assert.equal(record(latest).final?.id,reply.round.id);
  assert(!record(latest).final?.confirmed);
  const confirmed=await api.collaborate(confirmRelayReplyCommand(latest,taskId,undefined,reply,true));
  assert(confirmed.ok,confirmed.message);
  const saved=await read();
  assert.equal(record(saved).final?.id,reply.round.id);
  assert.equal(record(saved).final?.confirmed,true);
  assert.deepEqual(saved.sessions[root.sessionId].rounds.map(r=>r.id),[initial,reply.round.id]);
  const reopen=await api.collaborate({projectId,taskId,type:'reopen',expectedVersion:saved.collaboration!.tasks[taskId].version,
    idempotencyKey:'review-completed-turns',payload:{reason:'核对新要求'}});
  assert(reopen.ok,reopen.message);
  const fresh=buildProjectRelayMemory(await read(),projectId).ledger.tasks.find(t=>t.key===taskId);
  assert.equal(fresh?.pastCoordination?.[0].record?.final?.id,reply.round.id);
  assert.equal(fresh?.pastCoordination?.[0].record?.final?.confirmed,true);
  assert.equal(driver.records.length,3);
  api.dispose();
}

async function stopRetry(){
  const {driver,api,send,master,phase,view}=await active();
  driver.stopOk=false;
  driver.reply(1,'结果甲');driver.reply(2,'结果乙');
  await until(async()=>!!(await master()).issue,'等待退场回执');
  assert.equal(driver.turns.length,0);
  assert(!(await view()).rows.some(r=>r.session?.runtime?.nodeReleased));
  driver.stopOk=true;
  const m=await master();
  assert(!(await send({kind:'continue',groupId:m.groupId,turn:'expired'})).ok);
  const again=await send({kind:'continue',groupId:m.groupId,turn:m.turn});
  assert(again.ok,again.message);
  await phase('reviewing');
  assert.equal(driver.turns.length,1);
  assert((await view()).rows.every(r=>r.session?.runtime?.nodeReleased));
  api.dispose();
}

async function uncertain(){
  const {driver,api,base,master,view}=await active();
  const control=driver.control.bind(driver);
  let count=0;
  driver.control=async(id,action,payload)=>{
    if(payload?.origin==='master-turn'){count++;throw Error('受理超时');}
    return control(id,action,payload);
  };
  driver.reply(1,'答复甲');driver.reply(2,'答复乙');
  await until(async()=>!!(await master()).uncertain,'等待原轮次回执');
  api.dispose();
  const client=createRuntimeDataSource(base,driver);
  await client.syncRuntime();await client.syncRuntime();
  const m=await master();
  assert(!(await client.runParallelTask(driver.records[0].projectId!,driver.records[0].taskId!,
    {kind:'continue',groupId:m.groupId,turn:m.turn})).ok);
  assert.equal(count,1);
  assert(!(await view()).group.merge);
  client.dispose();
}

void (async()=>{
  await cancelAndReopen();await limits();await pinnedQuota();await exhaustedPool();await authority();await followup();await stopRetry();await uncertain();
  console.log('PASS master cancellation, isolated reopen, turn gates, bounded recovery and uncertain receipts.');
})();
