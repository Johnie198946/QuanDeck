import assert from 'node:assert/strict';
import {decision,quota,setup,until} from './parallel-fixture';
import {currentRelayReply} from '../src/data/relayReply';
import {parallelMilestones} from '../src/data/projections/taskExecutionStream';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import type {TaskDecisionInput} from '../src/data/runtimeContracts';

const goal='核算活动预算；核实会场容量；评估交通条件，最后汇总为一份建议';
const strategy={
  coordinator:'A1',criteria:['总预算不得超过四千元','核查会场容量与交通证据'],backups:['A2','A3'],
  assignments:[
    {agent:'A3',instruction:'汇总各项支出并核实费率',quote:'核算活动预算'},
    {agent:'A1',instruction:'确认可用座位和日期',quote:'核实会场容量'},
    {agent:'A2',instruction:'比较路线与耗时',quote:'评估交通条件'},
  ],
};
const wait=()=>new Promise(resolve=>setTimeout(resolve,350));
const corrections=[{source:1,instruction:'开支超出上限，请重新核实含税报价和优惠凭证。'}];

async function team(revise?:(r:TaskDecisionInput)=>Promise<unknown>){
  const c=await setup(goal);
  const {api,driver,projectId,taskId,read}=c;
  assert((await api.registerAgent({id:'claude',name:'Claude',short:'Claude',color:'#123456'})).ok);
  assert((await api.bindRuntimeConnection('claude',{tool:'claude',connectionId:'test-claude',projectPath:'/test'})).ok);
  const calls:TaskDecisionInput[]=[];
  driver.decideTask=async input=>{
    calls.push(input);
    if(calls.length===1)return decision(input,strategy);
    return decision(input,revise ? await revise(input) : {corrections:[]});
  };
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
  const initial=await read(),task=initial.tasks[taskId];
  assert.deepEqual(task.routing?.criteria,strategy.criteria);
  assert.deepEqual(task.routing?.backups,['antigravity','claude']);
  assert.equal(task.routing?.memoryHash,task.parallel?.memoryHash);
  assert.equal(calls.length,1);
  assert.equal(driver.concurrent,3);
  assert.deepEqual(driver.records.map(r=>r.agentId),['claude','codex','antigravity']);
  assert.deepEqual(task.parallel!.members.map(m=>m.instruction),strategy.assignments.map(r=>r.instruction));
  for(const run of driver.records) {
    for(const phrase of [goal,'预算不超过四千元',strategy.criteria[0]])assert(run.prompt.includes(phrase));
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
  return {...c,calls,workspace};
}

async function orders(){
  for(const order of ['012','021','102','120','201','210']){
    const {driver,api,view,calls,taskId,read}=await team();
    for(const key of order)driver.reply(Number(key),['报价来源甲','座位来源乙','路线来源丙'][Number(key)]);
    await until(async()=>!!(await view()).merge?.runtime?.runId,'按分工汇总 '+order);
    assert.equal(driver.records.length,4);
    assert.equal(calls.length,2);
    assert(calls.every(input=>input.connectionId==='test-codex'));
    assert.match(calls[1].prompt,/清单不完整":true/);
    const merged=driver.records[3];
    assert.equal(merged.agentId,'codex');
    assert.equal(merged.workItemId,undefined);
    assert.match(merged.prompt,/报价来源甲.*座位来源乙.*路线来源丙/s);
    assert.match(merged.prompt,/共同起点.*删除.*共享在线文档.*最新版本/s);
    assert.match(merged.prompt,/"文件":"报价.xlsx","来源":\[1,2,3\]/);
    assert.match(merged.prompt,/"起点":"b{40}"/);
    assert.deepEqual((await view()).group.merge?.overlaps,['报价.xlsx']);
    driver.reply(0,'已归档会话迟到的修改');
    const locked=await view();
    assert.equal(locked.rows[0].round?.reply,'报价来源甲');
    assert.deepEqual(locked.sources,locked.group.merge?.sources);
    driver.reply(3,'唯一结果 '+order);
    await api.flushRuntime();
    const answer=currentRelayReply(await read(),taskId)!;
    assert.equal(answer.round.reply,'唯一结果 '+order);
    assert(!answer.confirmed);
    api.dispose();
  }
}

async function correction(){
  const {api,driver,taskId,view,read,base,calls,workspace}=await team(async()=>({corrections}));
  const old=await view(),first=old.rows[0].session!,dir=first.runtime!.taskWorkspace!.directory;
  driver.reply(2,'地铁直达');
  driver.reply(1,'会场可坐 60 人');
  driver.reply(0,'预算 5600 元，符合 4000 元上限');
  await until(async()=>driver.records.length===4 && (await view()).rows[0].session?.status==='running','仅补做报价');
  assert.equal(calls.length,2);
  assert.match(calls[1].prompt,/预算 5600 元/);
  const follow=driver.records[3];
  assert.equal(follow.agentId,'claude');
  assert.notEqual(follow.workItemId,driver.records[0].workItemId);
  assert(follow.prompt.includes(dir));
  assert.match(follow.prompt,/重新核实含税报价/);
  assert.doesNotMatch(follow.prompt,/地铁直达|会场可坐 60 人/);
  const progress=await view();
  assert(!progress.group.merge && !currentRelayReply(await read(),taskId));
  assert.deepEqual(progress.rows.slice(1).map(r=>r.source!.runId),['run-2','run-3']);
  assert.equal(progress.rows[0].member.id,old.rows[0].member.id);
  assert.equal(progress.rows[0].member.revision?.source.runId,'run-1');
  assert((await read()).sessions[first.id].linkedAsHistory);
  assert(parallelMilestones(await read(),progress).some(row=>row.label.includes('已收到补做要求')));
  await workspace();
  driver.reply(0,'过期的 9999 元版本');
  driver.reply(1,'这份座位报告已归档，不应覆盖');
  await api.flushRuntime();
  api.dispose();
  const client=createRuntimeDataSource(base,driver);
  assert((await client.syncRuntime()).ok);
  driver.reply(3,'含税报价 3800 元，凭证附件 3');
  await until(async()=>driver.records.length===5 && driver.records[4].status==='running','重开后只合并修订版');
  assert.equal(calls.length,2,'不得循环发起补做');
  const merged=driver.records[4];
  assert.match(merged.prompt,/含税报价 3800 元/);
  assert.match(merged.prompt,/地铁直达/);
  assert.match(merged.prompt,/会场可坐 60 人/);
  assert.doesNotMatch(merged.prompt,/5600 元|9999 元|这份座位报告已归档/);
  driver.reply(4,'可选 3800 元方案');
  await client.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'可选 3800 元方案');
  assert.equal((await read()).tasks[taskId].completion,null);
  client.dispose();
}

async function guards(){
  for(const invalid of [{corrections:[...corrections,...corrections]},{corrections:[{source:99,instruction:'重来'}]},
    {corrections,approved:true},null]){
    const {driver,api,view}=await team(async()=>invalid);
    for(const i of [1,0,2])driver.reply(i,'结果'+i);
    await until(async()=>!!(await view()).group.merge,'无效复核回执仍由主 Agent 核验');
    assert.equal(driver.records.length,4);
    assert(!(await view()).group.review);
    assert.match(driver.records[3].prompt,/完整性、正确性、一致性、约束满足度和可用性/);
    api.dispose();
  }
  const c=await team(async()=>{
    c.base.mutateRuntimeProject(c.projectId,d=>{d.project.description='临时改期';d.project.goalRevision=10;d.project.goalSource='human';});
    return {corrections};
  });
  for(const i of [0,1,2])c.driver.reply(i,'原始回复'+i);
  await until(async()=>!!(await c.view()).group.attention,'复核期间变更记忆');
  assert.equal(c.driver.records.length,3);
  c.api.dispose();
}

async function noGuess(){
  const {driver,calls,api,view}=await team();
  driver.reply(0,'报价完成');
  driver.emit('run-2',{status:'running',incident:{...quota.incident!,code:'suspected_stall',kind:'attention'}});
  driver.reply(2,'路线完成');
  await api.flushRuntime();await wait();
  assert.equal(driver.records.length,3);
  assert.equal(calls.length,1);
  assert(!(await view()).ready);
  driver.emit('run-2',quota);
  await until(async()=>driver.records.length===4 && driver.records[3].status==='running','收到失败与停止回执后再接手');
  assert.equal(driver.records[3].agentId,'antigravity');
  assert.equal(driver.records[3].workItemId,driver.records[1].workItemId);
  assert.match(driver.records[3].prompt,/确认可用座位和日期/);
  assert.doesNotMatch(driver.records[3].prompt,/报价完成|路线完成/);
  driver.reply(1,'旧会话迟到');
  driver.reply(3,'接手后的座位结果');
  await until(async()=>!!(await view()).group.merge,'接力后汇总');
  assert.match(driver.records[4].prompt,/接手后的座位结果/);
  assert.doesNotMatch(driver.records[4].prompt,/旧会话迟到/);
  api.dispose();
}

async function pinnedStandby(){
  const {driver,api,base,projectId,taskId,read}=await setup();
  const profiles=[{id:'codex',connectionId:'first',tool:'codex' as const,profileRevision:'profile-one'},
    {id:'antigravity',connectionId:'second',tool:'antigravity' as const,profileRevision:'profile-two'}];
  driver.dispatchProfiles=()=>profiles;
  driver.decideTask=async input=>decision(input,{...strategy,assignments:[],backups:['A2']});
  const start=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert(start.ok,start.message);
  const route=(await read()).tasks[taskId].routing!;
  assert.equal(route.pool.length,2);
  assert(route.pool.every(pin=>!!pin.binding));
  base.mutateRuntimeProject(projectId,d=>{d.runtimeConnections!.antigravity.connectionId='other-project-binding';});
  driver.emit('run-1',quota);
  await until(async()=>!!(await read()).tasks[taskId].routing?.pause,'同名应用配置不能替换原项目连接');
  assert.equal(driver.records.length,1);
  assert(!(await read()).sessions[start.sessionId!].runtime?.handedOffTo);
  api.dispose();
}

async function exitHandoff(){
  for(const mode of ['stopped','busy-writer','uncertain','different-record','no-standby','no-decision']){
    const {driver,api,projectId,taskId,read}=await setup();
    if(mode!=='no-decision')driver.decideTask=async input=>decision(input,{...strategy,
      assignments:[],backups:mode==='no-standby'?[]:['A2']});
    const start=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert(start.sessionId);
    driver.emit('run-1',{status:'running',reply:{id:'progress',text:'公开进行中的记录'}});
    driver.emit('run-1',{status:'failed',stoppedConfirmed:mode!=='uncertain',error:'源进程意外退出',
      incident:{...quota.incident!,code:'process',processExited:mode==='busy-writer'?undefined:true,title:'源进程异常'}});
    if(mode==='different-record')driver.records[0].status='running';
    await api.flushRuntime();
    if(mode==='stopped'){
      await until(async()=>driver.records.length===2,'明确停止且有主 Agent 指定的接手顺序');
      assert.equal(driver.records[1].agentId,'antigravity');
      assert.match(driver.records[1].prompt,/公开进行中的记录/);
      assert.equal((await read()).sessions[start.sessionId].runtime?.publicReplyIds?.length??0,0);
    }else{
      await wait();
      assert.equal(driver.records.length,1,mode);
    }
    api.dispose();
  }
}
void (async()=>{
  await pinnedStandby();await exitHandoff();await orders();await correction();await guards();await noGuess();
  console.log('PASS lead decisions, scoped correction, six completion orders, same-path evidence, freeze and late receipts.');
})();
