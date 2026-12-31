import assert from 'node:assert/strict';
import {setup,plan,full,partial,quota,until} from './parallel-fixture';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {buildProjectRelayMemory,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {coordinationLines} from '../src/data/projections/masterRecord';
import {parallelMilestones} from '../src/data/projections/taskExecutionStream';
import {currentRelayReply} from '../src/data/relayReply';
import {memberReading,parallelReply,taskReplyHistory} from '../src/data/projections/taskReplyHistory';
import type {RuntimeEvent} from '../src/data/runtimeContracts';

const crash:Partial<RuntimeEvent>={status:'failed',error:'测试进程退出，内部诊断样本',stoppedConfirmed:true,
  incident:{...quota.incident!,code:'process',title:'进程退出',message:'内部诊断样本',processExited:true}};
async function active(){
  const c=await setup();
  const sent=await c.send(c.start);
  assert(sent.ok,sent.message);
  await c.assign();await c.phase('nodes');
  return c;
}

async function simultaneous(){
  const title='按原件核对三千元预算、六十席容量与十个车位。只给建议，不代订。';
  const {api,driver,base,read,taskId,projectId,send,start,decide,master,view,phase,evaluate}=await setup(title);
  assert((await api.registerAgent({id:'custom-reader',name:'查证',short:'查',color:'#123456'})).ok);
  assert((await api.bindRuntimeConnection('custom-reader',{tool:'codex',connectionId:'test-reader',projectPath:'/test'})).ok);
  const jobs=[...plan.assignments,{agentId:'custom-reader',instruction:'只核对车位'}];
  assert((await send({...start,plan:{...plan,assignments:jobs},reference:'只供主责查阅'})).ok);
  const pool=(await read()).tasks[taskId].routing!.pool;
  const evidence=['三千元预算','六十席容量','十个车位'];
  await decide({objective:title,actions:'各自核对',method:'查证原件',criteria:['依据明确'],overlap:'不交叉',
    assignments:jobs.map((a,i)=>({agent:'A'+(pool.findIndex(p=>p.id===a.agentId)+1),
      instruction:a.instruction,boundary:'仅限本项，不代订',quote:evidence[i],evidence:[evidence[i]]}))});
  await phase('nodes');
  const owner=await master(),before=await view();
  base.mutateRuntimeProject(projectId,d=>{
    d.project.description='项目已更新为春季场次';
    d.project.goalRevision=(d.project.goalRevision??0)+1;
    d.project.goalSource='human';
  });
  driver.emit('run-3',crash);
  driver.emit('run-4',{...crash,incident:{...crash.incident!,code:'login',processExited:undefined}});
  driver.emit('run-3',crash);
  await until(async()=>driver.records.length===6,'两个停机节点各接管一次');
  await phase('nodes');
  assert.equal(driver.turns.length,0);
  assert.deepEqual(await master(),owner);
  const now=await view();
  assert.equal(now.rows[0].member.sessionId,before.rows[0].member.sessionId);
  assert.equal(now.rows[0].session?.status,'running');
  assert.equal(new Set(driver.records.map(r=>r.sessionId)).size,6);
  assert.equal(new Set(driver.records.map(r=>r.dispatchId)).size,6);
  assert.equal(new Set(driver.records.slice(1).map(r=>r.workItemId)).size,5);
  const snapshot=await read();
  for(const i of [1,2]){
    const member=now.rows[i].member, prior=before.rows[i].member;
    const old=snapshot.sessions[prior.sessionId], next=driver.records.find(r=>r.runId===now.rows[i].session?.runtime?.runId)!;
    assert.equal(member.id,prior.id);
    assert.equal(member.agentId,owner.agentId);
    assert.equal(member.initialAgentId,prior.agentId);
    assert.equal(member.round,2);
    assert.equal(member.takeovers?.length,1);
    assert.equal(member.takeovers![0].sessionId,prior.sessionId);
    assert.equal(member.takeovers![0].itemId,next.workItemId);
    assert.equal(member.takeovers![0].reason,i===1?'执行失败':'登录失效');
    assert(old.linkedAsHistory && old.runtime?.nodeReleased && old.runtime.stoppedConfirmed);
    assert.equal(old.runtime.context.prompt,'');
    assert.equal(next.connectionId,driver.records[0].connectionId);
    assert.equal(next.masterTurn,undefined);
    assert.equal(next.sourceSessionId,undefined);
    assert.match(next.prompt,/接手本份分工/);
    assert.match(next.prompt,/项目已更新为春季场次/);
    assert.match(next.prompt,/仅限本项，不代订/);
    assert(next.prompt.includes(jobs[i].instruction) && next.prompt.includes(evidence[i]));
    assert(!evidence.some((line,j)=>j!==i && next.prompt.includes(line)));
    assert.doesNotMatch(next.prompt,/内部诊断样本|只供主责查阅|另一个项目|任务卡公开说明|核算独立预算/);
    assert(!(await api.controlSession(old.id,'resume')).ok);
    assert(!(await api.retryDispatch(old.id)).ok);
  }
  const history=parallelMilestones(snapshot,now).filter(e=>e.kind==='transfer');
  assert.equal(history.length,2);
  assert.equal(new Set(history.map(h=>h.key)).size,2);
  driver.reply(2,'迟到的过时容量');
  driver.reply(3,'迟到的过时停车位');
  driver.reply(5,'十个车位已核对');
  driver.reply(1,'三千元已核对');
  driver.reply(4,'六十席已核对');
  await evaluate([full(1),full(2),full(3)]);
  await phase('delivery');
  const delivery=driver.turns.at(-1)!;
  assert.equal(delivery.runId,driver.records[0].runId);
  assert.equal(delivery.sourceSessionId,driver.records[0].sessionId);
  assert.match(delivery.prompt,/三千元已核对.*六十席已核对.*十个车位已核对/);
  assert.doesNotMatch(delivery.prompt,/过时|内部诊断样本/);
  driver.reply(0,'三千元，六十席，十个车位。');
  await api.flushRuntime();
  const reload=(await new LocalWorkdeckDataSource().getProjectSnapshot(projectId))!;
  assert.equal(currentRelayReply(reload,taskId)?.session.id,owner.sessionId);
  const editions=taskReplyHistory(reload,taskId);
  assert.equal(editions.length,1);
  const follow={...editions[0],current:true,roundId:'later',text:'同一主会话的追问'};
  assert(!parallelReply(reload,taskId,[follow]));
  assert(!parallelReply(reload,taskId,[{...editions[0],runId:'late'}]));
  assert(!parallelReply(reload,taskId,[{...editions[0],text:'被替换的汇总'}]));
  const result=parallelReply(reload,taskId,[follow,{...editions[0],current:false}])!;
  assert.equal(result.reply.text,'三千元，六十席，十个车位。');
  const sources=result.view.rows.map(row=>memberReading(reload,taskId,row));
  assert.deepEqual(sources.map(m=>m.agentId),[owner.agentId,owner.agentId,owner.agentId]);
  assert.deepEqual(sources.map(m=>m.source?.reply.reply),['三千元已核对','六十席已核对','十个车位已核对']);
  assert.equal(new Set(sources.map(m=>m.source?.runId)).size,3);
  assert.equal(sources[1].takeover?.reason,'执行失败');
  const old=memberReading(reload,taskId,result.view.rows[2],1);
  assert.equal(old.receipt?.reason,'登录失效');
  assert(!old.source);
  assert(!memberReading(reload,'other-task',result.view.rows[1]).source);
  const changed=structuredClone(reload);
  const group=changed.tasks[taskId].parallel!;
  const row=parallelReply(changed,taskId,editions)!.view.rows[1];
  changed.sessions[row.member.sessionId].rounds.at(-1)!.reply='其它执行的迟到文本';
  assert(!memberReading(changed,taskId,row).source);
  group.members[2].id=group.members[1].id;
  assert(!parallelReply(changed,taskId,editions));
  const {ledger,blackboard}=buildProjectRelayMemory(reload,projectId);
  const trace=ledger.tasks.find(t=>t.key===taskId)!.coordination!;
  assert.equal(trace.reviews?.length,1);
  assert.equal(trace.attempts.length,5);
  assert(trace.attempts.every(a=>a.disposed && a.stopped));
  assert.equal(trace.merge?.sources.length,3);
  assert.equal(trace.nodes?.[1].takeovers?.[0].agentId,'antigravity');
  assert.equal(trace.board.nodes?.[2].takeover?.from,'custom-reader');
  assert.deepEqual(trace.board,blackboard.tasks.find(t=>t.key===taskId)!.coordination);
  assert.equal(coordinationLines(reload,trace).filter(line=>line.includes('安排主 Agent')).length,2);
  assert(!JSON.stringify(projectDispatchRecords(reload,taskId)).includes(owner.groupId));
  api.dispose();
}

async function correction(crashAgain:boolean){
  const {api,driver,phase,view,evaluate,master,decide,read,taskId}=await active();
  driver.reply(1,'甲项核验三千元');
  driver.reply(2,'固定席位四十个，临时席位九百个');
  await evaluate([full(1),partial(2,['固定席位四十个'],'只补临时席位的凭证')]);
  await phase('nodes');
  driver.emit('run-4',crash);
  await until(async()=>driver.records.length===5,'整改中断后接管第三轮');
  await phase('nodes');
  const third=driver.records[4];
  assert.equal(third.agentId,'codex');
  assert.match(third.prompt,/轮次":3/);
  assert.match(third.prompt,/只补临时席位的凭证/);
  assert.doesNotMatch(third.prompt,/四十个|九百个|三千元|内部诊断样本/);
  assert.equal(driver.turns.length,1);
  if(crashAgain){
    driver.emit('run-5',crash);
    await phase('reviewing');
    await decide({overall:'试图启动第四轮',assessments:[],redispatch:[{source:2,agent:'A1',instruction:'再核对'}]});
    await until(async()=>!!(await master()).repair,'不能启动第四轮');
    await decide({overall:'按原件补足，缺少的证据单列',assessments:[],redispatch:[]});
  }else{
    driver.reply(4,'临时席位二十个');
    await evaluate([full(2)]);
  }
  await phase('delivery');
  assert.equal(driver.records.length,5);
  const final=driver.turns.at(-1)!.prompt;
  assert.match(final,/四十个/);
  assert.match(final,/三千元/);
  assert.doesNotMatch(final,/九百个|内部诊断样本/);
  assert.match(final,crashAgain?/已达上限":true/:/临时席位二十个/);
  const group=(await view()).group;
  assert.equal(group.merge?.pending?.length,crashAgain?1:0);
  assert.equal(group.merge?.sources.length,crashAgain?2:3);
  driver.reply(0,crashAgain?'固定席位四十个，临时席位待核实':'共六十席');
  await api.flushRuntime();
  const delivered=await read();
  const editions=taskReplyHistory(delivered,taskId);
  assert.equal(editions.length,1);
  const row=parallelReply(delivered,taskId,editions)!.view.rows[1];
  const first=memberReading(delivered,taskId,row,1);
  assert.equal(first.source?.reply.reply,'固定席位四十个，临时席位九百个');
  assert.equal(first.review?.verdict,'partial');
  assert(!memberReading(delivered,taskId,row,2).source);
  assert.equal(memberReading(delivered,taskId,row).source?.reply.reply,crashAgain?undefined:'临时席位二十个');
  assert(!memberReading(delivered,taskId,row,4).source);
  assert(!editions[0].text.includes('九百个'));
  first.review!.source.hash='stale';
  assert(!memberReading(delivered,taskId,row,1).source);
  assert(!memberReading(delivered,taskId,row,1).review);
  api.dispose();
}

async function delayedStop(automatic:boolean){
  const {api,driver,master,send,view,phase}=await active();
  driver.stopOk=false;
  driver.emit('run-3',{...crash,stoppedConfirmed:false});
  await until(async()=>!!(await master()).issue,'等待原节点停止凭据');
  assert.equal(driver.records.length,3);
  assert(!(await view()).rows[1].session?.runtime?.nodeReleased);
  const m=await master(),retry={kind:'continue',turn:m.turn,groupId:m.groupId} as const;
  driver.stopOk=true;
  if(automatic){
    driver.emit('run-3',{status:'failed',stoppedConfirmed:true,reply:{id:'too-late',text:'过时结果'}});
    await api.flushRuntime();
    assert(!(await view()).rows[1].session?.runtime?.stoppedConfirmed);
    driver.emit('run-3',{status:'failed',stoppedConfirmed:true});
  }else assert((await send(retry)).ok);
  await until(async()=>driver.records.length===4,'补齐停止凭据后仍能接手');
  await phase('nodes');
  assert.equal((await view()).rows[1].member.takeovers?.[0].reason,'执行失败');
  assert(!(await send(retry)).ok);
  assert.equal(driver.records.length,4);
  api.dispose();
}

async function uncertain(){
  const {api,driver,read,base,send,start,assign,phase,view,taskId}=await setup();
  driver.block.add('antigravity');
  assert((await send(start)).ok);
  await assign();await phase('nodes');
  const original=(await view()).rows[1].member.sessionId;
  driver.reply(1,'其他工作已核实');
  await until(async()=>!!(await view()).rows[0].session?.runtime?.nodeReleased,'其他工作先结束');
  assert.equal(driver.records.length,3);
  assert(!(await api.reconcile(original)).ok);
  const unknown=driver.records[2];
  Object.assign(unknown,{acceptance:'rejected',sessionId:'',acceptedAt:'',stoppedConfirmed:true});
  assert((await api.reconcile(original)).ok);
  await until(async()=>driver.records.length===4,'核对未受理回执后无需额外事件即可接管');
  await phase('nodes');
  const current=(await view()).rows[1].member;
  assert.equal(current.agentId,'codex');
  api.dispose();
  const restored=createRuntimeDataSource(base,driver);
  assert((await restored.syncRuntime()).ok);
  assert((await restored.syncRuntime()).ok);
  assert.equal((await read()).tasks[taskId].parallel!.members[1].sessionId,current.sessionId);
  driver.reply(3,'补证完毕');
  await until(async()=>driver.turns.length===1,'重启后沿用原主会话评估');
  assert.equal(driver.records.length,4);
  assert.equal(driver.turns[0].sourceSessionId,driver.records[0].sessionId);
  restored.dispose();
}

async function guardChangedScope(){
  const {api,base,driver,read,projectId,taskId,view,master}=await active();
  base.mutateRuntimeProject(projectId,d=>{d.tasks[taskId].title='变更后的证据核实范围';d.tasks[taskId].originalTitle='变更后的证据核实范围';});
  driver.emit('run-3',crash);
  await until(async()=>!!(await master()).issue,'范围变化暂停接管');
  assert.equal(driver.records.length,3);
  assert(!(await view()).rows[1].member.takeovers?.length);
  assert(!(await read()).tasks[taskId].parallel?.merge);
  api.dispose();
}

async function noFalseAlarm(){
  const {api,driver,view,phase,evaluate}=await active();
  driver.emit('run-3',{incident:{...crash.incident!,kind:'attention',code:'idle',processExited:undefined}});
  driver.emit('run-3',{status:'waiting_permission',request:{kind:'permission',id:'ask',prompt:'允许读取座位清单吗'}});
  driver.reply(1,'报价已核实');
  await until(async()=>!!(await view()).rows[0].session?.runtime?.nodeReleased,'等待授权时仅释放其他节点');
  assert.equal(driver.records.length,3);
  assert.equal((await view()).rows[1].session?.runtime?.request?.id,'ask');
  driver.emit('run-3',{requestResolved:'ask',status:'running'});
  driver.emit('run-3',{status:'cancelled',stoppedConfirmed:true});
  await evaluate([full(1)]);await phase('delivery');
  assert.equal(driver.records.length,3);
  assert.equal((await view()).group.reviews?.[0].missing?.[0].reason,'已取消');
  api.dispose();
}

async function independentStops(){
  const {api,driver,master,send,view,phase,evaluate}=await active();
  driver.stopOk=false;
  driver.emit('run-2',{...crash,stoppedConfirmed:false});
  await until(async()=>!!(await master()).issue,'第一份缺停止回执');
  driver.emit('run-3',crash);
  await until(async()=>driver.records.length===4,'第二份不受第一份的停止回执影响');
  let rows=(await view()).rows;
  assert.equal(rows[0].member.round,1);
  assert.equal(rows[1].member.round,2);
  assert.match(driver.records[3].prompt,/现场容量/);
  const paused=await master();
  assert(paused.issue);
  driver.stopOk=true;
  driver.reply(3,'三十席');
  await until(async()=>!!(await view()).rows[1].session?.runtime?.nodeReleased,'已接手的另一份继续回收');
  assert.equal(driver.turns.length,0);
  assert((await send({kind:'continue',turn:paused.turn,groupId:paused.groupId})).ok);
  await phase('nodes');
  rows=(await view()).rows;
  assert.deepEqual(rows.map(r=>r.member.round),[2,2]);
  assert.equal(driver.records.length,5);
  driver.reply(4,'三千元');
  await evaluate([full(1),full(2)]);
  await phase('delivery');
  assert.match(driver.turns.at(-1)!.prompt,/三千元.*三十席/);
  api.dispose();
}

async function masterInterrupted(){
  const {api,driver,master,send,phase,view,evaluate}=await active();
  const initial=await master();
  driver.emit('run-1',{status:'paused',stoppedConfirmed:true,executionInterrupted:true});
  driver.emit('run-3',crash);
  await until(async()=>!!(await view()).rows[1].session?.runtime?.nodeReleased,'主会话中断时先回收节点');
  const halted=await master();
  assert(halted.interrupted && halted.issue);
  assert.equal(driver.records.length,3);
  assert((await send({kind:'continue',turn:halted.turn,groupId:halted.groupId})).ok);
  await phase('nodes');
  assert.equal(driver.records.length,4);
  assert.equal(driver.records[3].agentId,initial.agentId);
  assert.equal(driver.records[3].masterTurn,undefined);
  driver.reply(1,'场租有效');
  driver.reply(3,'容量有效');
  await evaluate([full(1),full(2)]);
  await phase('delivery');
  assert.equal((await master()).sessionId,initial.sessionId);
  assert.equal(driver.records.filter(r=>!r.workItemId).length,1);
  assert.match(driver.turns[0].prompt,/在原主会话继续中断的工作/);
  assert(driver.turns.every(r=>r.sourceSessionId===driver.records[0].sessionId));
  api.dispose();
}

async function cleanupReceipt(){
  const {api,driver,view,send,master,phase,evaluate}=await active();
  let calls=0;
  Object.assign(driver,{releaseNode:async({runId}:{runId:string})=>{
    if(runId==='run-3' && ++calls===1)throw Error('运行端尚未确认释放');
  }});
  driver.reply(1,'预算有效');
  driver.emit('run-3',crash);
  await until(async()=>!!(await master()).waitingForRelease,'等待运行端释放');
  const m=await master();
  assert.match(m.issue!,/尚未确认释放/);
  assert.equal(driver.records.length,3);
  assert.equal(driver.turns.length,0);
  assert((await send({kind:'continue',turn:m.turn,groupId:m.groupId})).ok);
  await phase('nodes');
  assert.equal(calls,2);
  assert.equal((await view()).rows[1].member.round,2);
  assert(!(await master()).waitingForRelease);
  driver.reply(3,'接手后核实容量');
  await evaluate([full(1),full(2)]);
  await phase('delivery');
  assert.equal(driver.records.length,4);
  api.dispose();
}

async function pendingTakeover(){
  const {api,base,driver,read,taskId,view}=await active();
  driver.block.add('codex');
  driver.emit('run-3',crash);
  await until(async()=>(await view()).rows[1].session?.dispatchPhase==='unknown','接手会话受理状态未知');
  const pending=(await view()).rows[1].member.sessionId;
  driver.reply(1,'场租已核实');
  await until(async()=>!!(await view()).rows[0].session?.runtime?.nodeReleased,'其他节点结束');
  api.dispose();
  const restored=createRuntimeDataSource(base,driver);
  await restored.syncRuntime();
  assert(!(await restored.retryDispatch(pending)).ok);
  assert(!(await restored.reconcile(pending)).ok);
  assert.equal(driver.turns.length,0);
  assert.equal(driver.records.length,4);
  Object.assign(driver.records[3],{acceptance:'acknowledged',acceptedAt:new Date(driver.clock++).toISOString(),
    status:'running',stoppedConfirmed:false});
  assert((await restored.reconcile(pending)).ok);
  driver.reply(3,'接管结果');
  await until(async()=>driver.turns.length===1,'原接手会话回执补齐');
  assert.equal(driver.records.length,4);
  assert.equal((await read()).tasks[taskId].parallel?.members[1].sessionId,pending);
  restored.dispose();
}

void (async()=>{
  await simultaneous();await correction(false);await correction(true);
  await noFalseAlarm();await guardChangedScope();await delayedStop(true);await delayedStop(false);await uncertain();
  await independentStops();await masterInterrupted();await cleanupReceipt();await pendingTakeover();
  console.log('PASS direct master takeover, isolated parallel sessions, receipt gates, restart and three-round limit.');
})().catch(error=>{console.error(error);process.exitCode=1;});
