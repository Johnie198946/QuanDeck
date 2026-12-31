import assert from 'node:assert/strict';
import {full,partial,reject,quota,setup,until} from './parallel-fixture';
import {currentRelayReply} from '../src/data/relayReply';
import {parallelMilestones} from '../src/data/projections/taskExecutionStream';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';


const goal='核算活动预算；核实会场容量；评估交通条件，最后汇总为一份建议';
const strategy={
  objective:goal,actions:'核实成本、座位和交通',method:'以正式报价和时刻表复核',overlap:'同名报价表逐份对照',
  criteria:['总预算不得超过四千元','核查会场容量与交通证据'],
  assignments:[
    {agent:'A3',instruction:'汇总各项支出并核实费率',quote:'核算活动预算'},
    {agent:'A1',instruction:'确认可用座位和日期',quote:'核实会场容量'},
    {agent:'A2',instruction:'比较路线与耗时',quote:'评估交通条件'},
  ].map(a=>({...a,boundary:'只处理本项，保留独立版本'})),
};
const wait=()=>new Promise(resolve=>setTimeout(resolve,350));


async function team(){
  const c=await setup(goal);
  const {api,driver,projectId,taskId,read}=c;
  assert((await api.registerAgent({id:'claude',name:'Claude',short:'Claude',color:'#123456'})).ok);
  assert((await api.bindRuntimeConnection('claude',{tool:'claude',connectionId:'test-claude',projectPath:'/test'})).ok);
  driver.inspectParallelOutputs=async row=>{
    const snap=await read();
    const session=Object.values(snap.sessions).find(s=>s.runtime?.runId===row.runId)!;
    const run=driver.records.find(s=>s.runId===row.runId)!;
    assert(session.runtime?.stoppedConfirmed && run.stoppedConfirmed);
    assert.equal(row.memberId,run.workItemId);
    assert.equal(row.dispatchId,run.dispatchId);
    assert.equal(row.groupId,run.parallelGroupId);
    return {names:run.agentId==='claude'?['./报价.xlsx','budget.md']:['报价.xlsx'],incomplete:run.agentId==='codex'};
  };
  const result=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert(result.groupId,result.message);
  await c.decide(strategy);
  await c.phase('nodes');
  const initial=await read(),task=initial.tasks[taskId];
  assert.deepEqual(task.routing?.criteria,strategy.criteria);
  assert(task.routing?.handoffDisabled);
  assert.equal(task.routing?.memoryHash,task.parallel?.memoryHash);
  assert.equal(driver.turns.length,0);
  assert.equal(driver.concurrent,3);
  assert.deepEqual(driver.records.map(r=>r.agentId),['codex','claude','codex','antigravity']);
  assert.deepEqual(task.parallel!.members.map(m=>m.instruction),strategy.assignments.map(r=>r.instruction));
  assert(driver.records[0].prompt.includes(goal));
  assert(driver.records[0].prompt.includes('预算不超过四千元'));
  for(const [index,run] of driver.records.slice(1).entries()) {
    assert(!run.prompt.includes(goal));
    assert(!run.prompt.includes('预算不超过四千元'));
    strategy.assignments.forEach((row,j)=>assert.equal(run.prompt.includes(row.instruction),index===j));
  }
  const workspace=async()=>{
    await api.flushRuntime();
    c.base.mutateRuntimeProject(projectId,d=>{
      for(const id of d.tasks[taskId].sessionIds) {
        const rt=d.sessions[id].runtime!;
        if(!rt.workItemId || rt.taskWorkspace)continue;
        rt.taskWorkspace={role:'code',directory:'/outputs/'+rt.workItemId,branch:'branch-'+rt.workItemId,source:'/test',baseSha:'b'.repeat(40)};
      }
    });
  };
  await workspace();
  return {...c,workspace};
}

async function orders(){
  for(const order of ['012','021','102','120','201','210']){
    const {driver,api,view,evaluate,phase,taskId,read,master}=await team();
    const planning=(await master()).turn;
    for(const key of order)driver.reply(Number(key)+1,['报价来源甲','座位来源乙','路线来源丙'][Number(key)]);
    await evaluate([full(1),full(2),full(3)]);
    await phase('delivery');
    assert.equal(driver.records.length,4);
    assert.equal(driver.turns.length,2);
    assert(driver.turns.every(input=>input.runId==='run-1' && input.sourceSessionId==='source-1'));
    const review=driver.turns[0].prompt;
    assert.match(review,/清单不完整":true/);
    assert.match(review,/"文件":"报价.xlsx","来源":\[1,2,3\]/);
    const merged=driver.turns[1];
    assert.match(merged.prompt,/报价来源甲.*座位来源乙.*路线来源丙/s);
    assert.match(merged.prompt,/共同起点.*删除.*共享在线文档.*最新版本/s);
    assert.match(merged.prompt,/"起点":"b{40}"/);
    assert.deepEqual((await view()).group.merge?.overlaps,['报价.xlsx']);
    driver.reply(1,'已归档会话迟到的修改');
    driver.emit('run-1',{masterTurn:planning,status:'waiting_reply',turnCompleted:true,reply:{id:'stale',text:'迟到的分工 JSON'}});
    const locked=await view();
    assert.equal(locked.rows[0].round?.reply,'报价来源甲');
    assert.deepEqual(locked.sources,locked.group.merge?.sources);
    assert(!currentRelayReply(await read(),taskId));
    driver.emit('run-1',{status:'waiting_reply',reply:{id:'last',text:'唯一结果 '+order}});
    await api.flushRuntime();
    assert(!currentRelayReply(await read(),taskId));
    driver.emit('run-1',{status:'waiting_reply',turnCompleted:true});
    await api.flushRuntime();
    const answer=currentRelayReply(await read(),taskId)!;
    assert.equal(answer.round.reply,'唯一结果 '+order);
    assert(!answer.confirmed);
    api.dispose();
  }
}

async function correction(){
  const {api,driver,taskId,view,read,base,phase,evaluate,workspace,master}=await team();
  const old=await view(),first=old.rows[0].session!,dir=first.runtime!.taskWorkspace!.directory;
  driver.reply(3,'地铁直达');
  driver.reply(2,'会场可坐 60 人');
  driver.reply(1,'预算 5600 元，符合 4000 元上限');
  await evaluate([reject(1,'开支超出上限，请重新核实含税报价和优惠凭证。'),full(2),full(3)]);
  await phase('nodes');
  assert.equal(driver.turns.length,1);
  assert.match(driver.turns[0].prompt,/预算 5600 元/);
  const follow=driver.records[4];
  assert.equal(follow.agentId,'claude');
  assert.notEqual(follow.workItemId,driver.records[1].workItemId);
  assert(!follow.prompt.includes(dir));
  assert.match(follow.prompt,/重新核实含税报价/);
  assert.doesNotMatch(follow.prompt,/地铁直达|会场可坐 60 人|5600/);
  const progress=await view();
  assert(!progress.group.merge && !currentRelayReply(await read(),taskId));
  assert.deepEqual(progress.rows.slice(1).map(r=>r.source!.runId),['run-3','run-4']);
  assert.equal(progress.rows[0].member.id,old.rows[0].member.id);
  assert.equal(progress.rows[0].member.revision?.source?.runId,'run-2');
  assert((await read()).sessions[first.id].linkedAsHistory);
  assert(parallelMilestones(await read(),progress).some(row=>row.label.includes('已收到补做要求')));
  await workspace();
  driver.reply(1,'过期的 9999 元版本');
  driver.reply(2,'这份座位报告已归档，不应覆盖');
  await api.flushRuntime();
  api.dispose();
  const client=createRuntimeDataSource(base,driver);
  assert((await client.syncRuntime()).ok);
  driver.reply(4,'含税报价 3800 元，凭证附件 3');
  await phase('reviewing');
  const turn=(await master()).turn;
  driver.reply(0,JSON.stringify({turn,overall:'逐项比对',assessments:[full(1)]}));
  await client.flushRuntime();
  await phase('delivery');
  assert.equal(driver.records.length,5);
  const merged=driver.turns.at(-1)!;
  assert.match(merged.prompt,/含税报价 3800 元/);
  assert.match(merged.prompt,/地铁直达/);
  assert.match(merged.prompt,/会场可坐 60 人/);
  assert.doesNotMatch(merged.prompt,/5600 元|9999 元|这份座位报告已归档/);
  driver.reply(0,'可选 3800 元方案');
  await client.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'可选 3800 元方案');
  assert.equal((await read()).tasks[taskId].completion,null);
  client.dispose();
}

async function guards(){
  const valid=[full(1),full(2),full(3)];
  for(const invalid of [[full(1),full(2),full(2)],[full(1),full(2),full(99)],valid.slice(1),
    [partial(1,['虚构片段'],'补凭证'),full(2),full(3)],[partial(1,['结果1'],'整个照搬'),full(2),full(3)],
    [partial(1,['结果','果1'],'重叠引文'),full(2),full(3)],[{...full(1),approved:true},...valid.slice(1)],null]){
    const c=await team();
    for(const i of [2,1,3])c.driver.reply(i,'结果'+i);
    await c.phase('reviewing');
    for(let i=0;i<2;i++){
      await c.decide({overall:'越权校验',assessments:invalid});
      await until(async()=>i===0?!!(await c.master()).repair:!!(await c.master()).issue,'拒绝无效复核');
    }
    assert.equal(c.driver.records.length,4);
    assert.equal(c.driver.turns.length,2);
    assert.equal((await c.view()).group.reviews?.length,0);
    assert(!(await c.view()).group.merge);
    assert(!currentRelayReply(await c.read(),c.taskId));
    c.api.dispose();
  }
  const c=await team();
  for(const i of [1,2,3])c.driver.reply(i,'原始回复'+i);
  await c.phase('reviewing');
  c.base.mutateRuntimeProject(c.projectId,d=>{d.project.description='临时改期';d.project.goalRevision=10;d.project.goalSource='human';});
  await c.decide({overall:'原计划核验',assessments:valid});
  await until(async()=>!!(await c.master()).issue,'复核期间记忆变更');
  assert.equal(c.driver.records.length,4);
  assert(!(await c.view()).group.merge);
  c.api.dispose();
}

async function noGuess(){
  const {driver,api,view,phase,evaluate}=await team();
  driver.reply(1,'报价完成');
  driver.emit('run-3',{status:'running',incident:{...quota.incident!,code:'suspected_stall',kind:'attention'}});
  driver.reply(3,'路线完成');
  await api.flushRuntime();await wait();
  assert.equal(driver.records.length,4);
  assert.equal(driver.turns.length,0);
  assert(!(await view()).ready);
  driver.emit('run-3',quota);
  await phase('reviewing');
  assert(driver.records[2].stoppedConfirmed);
  assert.match(driver.turns[0].prompt,/"缺失":\[2\]/);
  driver.reply(2,'旧会话迟到');
  await evaluate([full(1),full(3)]);
  await phase('delivery');
  assert.equal(driver.records.length,4);
  assert.match(driver.turns[1].prompt,/未取得有效结果/);
  assert.doesNotMatch(driver.turns[1].prompt,/旧会话迟到/);
  api.dispose();
}

async function pinnedStandby(){
  const c=await setup();
  const {driver,api,base,projectId,taskId,read}=c;
  const profiles=[{id:'codex',connectionId:'first',tool:'codex' as const,profileRevision:'profile-one'},
    {id:'antigravity',connectionId:'second',tool:'antigravity' as const,profileRevision:'profile-two'}];
  driver.dispatchProfiles=()=>profiles;
  const start=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert(start.ok,start.message);
  assert((await read()).tasks[taskId].routing!.pool.every(pin=>!!pin.binding));
  base.mutateRuntimeProject(projectId,d=>{d.runtimeConnections!.antigravity.connectionId='other-project-binding';});
  await c.assign();
  await until(async()=>!!(await c.master()).issue,'同名应用配置不能替换原项目连接');
  assert.equal(driver.records.length,1);
  assert(!(await read()).sessions[start.sessionId!].runtime?.handedOffTo);
  api.dispose();
}

async function exitHandoff(){
  for(const mode of ['stopped','busy-writer','uncertain','different-record']){
    const {driver,api,projectId,taskId,read,master}=await setup();
    const start=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert(start.sessionId);
    driver.emit('run-1',{status:'running',reply:{id:'progress',text:'规划中的内部记录'}});
    driver.emit('run-1',{status:'failed',stoppedConfirmed:mode!=='uncertain',error:'源进程意外退出',
      incident:{...quota.incident!,code:'process',processExited:mode==='busy-writer'?undefined:true,title:'源进程异常'}});
    if(mode==='different-record')driver.records[0].status='running';
    await api.flushRuntime();await wait();
    assert.equal(driver.records.length,1,mode);
    assert((await master()).issue);
    assert.equal((await read()).sessions[start.sessionId].rounds.length,0);
    api.dispose();
  }
}
void (async()=>{
  await pinnedStandby();await exitHandoff();await orders();await correction();await guards();await noGuess();
  console.log('PASS pinned master, deterministic reviews, source checks, stopped failures and disposable revisions.');
})();
