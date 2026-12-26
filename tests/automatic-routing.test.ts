import assert from 'node:assert/strict';
import {setup,quota,until} from './parallel-fixture';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {splitObjective,assignmentTexts,taskObjective} from '../src/data/taskRouting';
import {taskInputDeliveryState} from '../src/data/projections/projectSpaceTaskActivity';
import {currentRelayReply} from '../src/data/relayReply';
import {quotaExhausted} from '../src/data/relayHandoff';
import type {RuntimeAssistInput,RuntimeAssistReceipt} from '../src/data/runtimeContracts';

const goal='分析年度预算；评估供应链风险；核对客户需求，最后汇总为一份建议';
const wait=()=>new Promise(resolve=>setTimeout(resolve,330));
async function withThird() {
  const c=await setup();
  assert((await c.api.registerAgent({id:'claude',name:'Claude',short:'Claude',color:'#123456'})).ok);
  assert((await c.api.bindRuntimeConnection('claude',{tool:'claude',connectionId:'test-claude',projectPath:'/test'})).ok);
  return c;
}
function localPlanning(){
  for(const simple of ['翻译这段：同时研究苹果和三星','先核查参数，再编写文档','不要并发，评估成本和风险',
    '依次检查数据、生成报告','修改同一个文件，分别更新文案和表格','给客户发送邮件，同时核实价格','帮我解释接口错误',
    '请将两段文字合成一句话','调研两个场地，然后根据结果确定预算','只用 Codex 调研两个场地'])
    assert.equal(splitObjective(simple).parts.length,0,simple);
  for(const complex of [goal,'请调研苹果与三星，最后输出一张对比表','对比三个候选方案','分析成本和风险',
    '按要求分析\n1. 核实交通费用\n2. 评估场地风险\n3. 绘制路线图','research venues and assess costs',
    '请并行处理会议落地方案','帮我做一份上海三日游攻略，包含路线、住宿、预算'])
    assert(splitObjective(complex).parts.length>=2,complex);
  const split=splitObjective(goal);
  assert.equal(split.parts.length,3);
  assert(!split.parts.some(x=>/汇总/u.test(x)));
  const packed=assignmentTexts(split.parts,2);
  assert.equal(packed.length,2);
  for(const part of split.parts)assert(packed.some(one=>one.includes(part)));
}

async function parallel(){
  const {api,driver,read,taskId,projectId,view,send,start}=await setup(goal);
  const launch=()=>api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,'用户选定资料 P2');
  const [r,again,manual]=await Promise.all([launch(),launch(),send(start)]);
  assert.equal(manual.ok,false);assert.deepEqual(r,again);assert(r.ok && r.groupId,r.message);
  assert.equal(driver.concurrent,2);
  const snap=await read(),task=snap.tasks[taskId];
  assert.equal(task.routing?.mode,'auto');assert.equal(task.routing?.pool.length,2);
  assert.equal(taskInputDeliveryState(snap,taskId,undefined,'input'),'accepted');
  assert.equal(taskInputDeliveryState({...snap,project:{...snap.project,id:'other'}},taskId,undefined,'input'),'unsent');
  assert.deepEqual(driver.records.map(r=>r.agentId),['codex','antigravity']);
  for(const row of (await view()).rows){
    assert.equal(row.session?.runtime?.projectInputPin?.indexHash,task.parallel?.memoryHash);
    const prompt=row.session!.runtime!.context.prompt;
    assert.match(prompt,/用户选定资料 P2/);assert.match(prompt,/只完成上述职责/);
    assert.match(prompt,/预算不超过四千元/);assert.doesNotMatch(prompt,/另一个项目的私有目标/);
  }
  assert(!(await launch()).ok);
  assert.equal(driver.records.length,2);
  driver.reply(1,'风险证据 B');driver.reply(0,'成本证据 A');
  await until(async()=>(await view()).merge?.status==='running','自动汇总');
  assert.equal(driver.records.length,3);
  assert.match(driver.records[2].prompt,/风险证据 B/);assert.match(driver.records[2].prompt,/成本证据 A/);
  driver.reply(2,'统一结论');
  await api.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'统一结论');
  await api.syncRuntime();await wait();assert.equal(driver.records.length,3);
  api.dispose();
}
async function routing(){
  for(const scenario of ['single','user','offline','one','named','busy','recent','recovered','pin-changed']){
    const {api,driver,base,projectId,taskId,read}=await setup(scenario==='named'?'只用 Antigravity 调研北京和上海':
      ['busy','recent','recovered'].includes(scenario)?'润色会议邀请':goal);
    if(scenario==='one')driver.dispatchProfiles=()=>[{id:'codex',connectionId:'configured',tool:'codex'}];
    if(scenario==='offline'){
      const prior=base.resolveProjectAgentConnection.bind(base);
      base.resolveProjectAgentConnection=async(p,id)=>id==='codex'?{ok:false,message:'未连接'}:prior(p,id);
    }
    if(['busy','recent','recovered'].includes(scenario)){
      const id=(await api.createTaskWithAttachments('前一项工作',[],projectId)).taskId!;
      await api.dispatchProjectTask(projectId,id,'codex',undefined,false,undefined,'single');
      if(scenario!=='busy')driver.emit('run-1',quota);
      if(scenario==='recovered')driver.emit('run-1',{status:'running',incident:{...quota.incident!,status:'resolved',resolvedReason:'activity_resumed'}});
      if(scenario==='recovered')driver.reply(0,'已恢复');
      await api.flushRuntime();
    }
    if(scenario==='pin-changed'){
      const prior=base.resolveProjectAgentConnection.bind(base);
      base.resolveProjectAgentConnection=async(p,id)=>{
        const r=await prior(p,id);
        base.mutateRuntimeProject(p,d=>{d.tasks[taskId].title='新的要求';});
        return r;
      };
    }
    const r=await api.dispatchProjectTask(projectId,taskId,scenario==='user'?'antigravity':'codex',undefined,false,undefined,
      ['user','single'].includes(scenario)?'single':'auto');
    if(scenario==='pin-changed'){
      assert(!r.ok);assert.equal(driver.records.length,0);api.dispose();continue;
    }
    assert(r.ok && !r.groupId,scenario+': '+r.message);
    const expected=['single','one','recovered'].includes(scenario)?'codex':'antigravity';
    const selected=driver.records.filter(x=>x.taskId===taskId);
    assert.equal(selected.length,1);assert.equal(selected[0].agentId,expected,scenario);
    if(scenario==='named'){
      driver.emit('run-1',quota);await wait();
      assert.equal(driver.records.length,1);
      assert((await read()).tasks[taskId].routing?.handoffDisabled);
    }
    api.dispose();
  }
}

async function handoff(kind:'quota'|'rejected'|'unsafe-stop'|'replay'|'other-error'|'unknown'|'permission'|'changed'|'closed'|'alternate-offline') {
  const {api,driver,base,taskId,projectId,read}=await withThird();
  if(kind==='rejected')driver.rejectQuota.add('codex');
  if(kind==='unknown')driver.block.add('codex');
  const receipt=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,'只读资料 Q');
  const id=receipt.sessionId!;
  assert.equal(driver.records[0].agentId,'codex');
  if(kind==='unsafe-stop')driver.stopOk=false;
  if(kind==='alternate-offline'){
    const prior=base.resolveProjectAgentConnection.bind(base);
    base.resolveProjectAgentConnection=async(p,id)=>id==='antigravity'?{ok:false,message:'连接失效'}:prior(p,id);
  }
  if(kind!=='rejected' && kind!=='unknown'){
    driver.reply(0,'公开检查点 1');
    if(kind==='other-error')driver.emit('run-1',{status:'failed',error:'刷新后重试',incident:{...quota.incident!,status:'recovering'}});
    else driver.emit('run-1',quota);
    await api.flushRuntime();
    base.mutateRuntimeProject(projectId,d=>{
      d.sessions[id].runtime!.context.prompt='旧的私有指令';
      if(kind==='permission')d.sessions[id].runtime!.request={kind:'permission',id:'p',prompt:'许可待答'} as NonNullable<typeof d.sessions[string]['runtime']>['request'];
      if(kind==='closed')d.tasks[taskId].manualClosure={manual:'discard',at:new Date().toISOString()};
      if(kind==='changed')for(const agent of ['antigravity','claude'])d.runtimeConnections![agent].connectionId+='-new';
      d.project.description='最新项目目标 V2';d.project.goalSource='human';d.project.goalRevision=2;
    });
  }
  let client=api;
  if(kind==='replay'){api.dispose();client=createRuntimeDataSource(base,driver);assert((await client.syncRuntime()).ok);}
  if(['other-error','unsafe-stop','changed','unknown','permission','closed'].includes(kind)){
    await wait();
    assert.equal(driver.records.length,1,kind);
    if(kind==='unsafe-stop' || kind==='changed')assert((await read()).tasks[taskId].routing?.pause?.message);
    if(kind==='other-error')assert(!quotaExhausted((await read()).sessions[id]));
    client.dispose();return;
  }
  await until(async()=>driver.records.length===2 && driver.records[1].status==='running',kind);
  assert.equal(driver.records[1].agentId,kind==='alternate-offline'?'claude':'antigravity');
  assert.match(driver.records[1].prompt,/只读资料 Q/);
  assert.doesNotMatch(driver.records[1].prompt,/旧的私有指令/);
  if(kind!=='rejected'){
    assert.match(driver.records[1].prompt,/公开检查点 1/);
    assert.match(driver.records[1].prompt,/最新项目目标 V2/);
  }
  const old=(await read()).sessions[id];
  assert(old.linkedAsHistory && old.runtime?.stoppedConfirmed && old.runtime.handedOffTo);
  if(kind==='quota'){
    driver.reply(1,'公开检查点 2');
    driver.emit('run-2',{...quota,incident:{...quota.incident!,id:'b'}});
    await until(async()=>driver.records.length===3 && (await read()).sessions[(await read()).tasks[taskId].sessionIds[2]]?.status==='running','第二次断额');
    assert.equal(driver.records[2].agentId,'claude');
    const resumed=await read();assert.equal(resumed.sessions[resumed.tasks[taskId].sessionIds[2]].runtime?.automaticHandoff,true);
    assert.match(driver.records[2].prompt,/公开检查点 1.*公开检查点 2/s);
    driver.emit('run-3',{...quota,incident:{...quota.incident!,id:'c'}});
    await until(async()=>!!(await read()).tasks[taskId].routing?.pause,'无备用连接');
    await client.syncRuntime();await wait();assert.equal(driver.records.length,3);
  }
  client.dispose();
}

function proposal(input:RuntimeAssistInput):RuntimeAssistReceipt{
  const time=new Date().toISOString();
  return {...input,startedAt:time,acceptedAt:time,finishedAt:time,sourceSessionId:'source',actualTokens:42,
    budgetEnforcement:'soft',budgetExceeded:false,contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',
    output:{parallel:true,parts:[{role:'risk',quote:'可行性'},{role:'cost',quote:'企业活动'}]}};
}
async function semantic(){
  for(const scenario of ['valid','mismatch','invalid','quota','failure','changed']){
    const {api,driver,base,projectId,taskId,read}=await setup('请为下一年度的企业活动策划一份完整的可行性报告');
    const seen:RuntimeAssistInput[]=[];
    driver.assist=async input=>{
      seen.push(input);
      const r=proposal(input);
      if(scenario==='mismatch')r.projectId='unrelated';
      if(scenario==='invalid')r.output={parallel:true,parts:[{role:'risk',quote:'伪造'},{role:'build',quote:'可行性'}]};
      if(scenario==='quota')throw Error('usage limit exceeded');
      if(scenario==='failure')throw Error('timeout');
      if(scenario==='changed')base.mutateRuntimeProject(projectId,d=>{d.tasks[taskId].title='新目标';});
      return r;
    };
    base.mutateRuntimeProject(projectId,d=>{
      d.project.description='项目机密';d.tasks[taskId].brief={background:'报价机密',deliverable:'',plan:'',criteria:[]};
    });
    const r=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert.equal(seen.length,1);
    assert.doesNotMatch(seen[0].prompt,/项目机密|报价机密/);
    assert.equal(driver.records.length,scenario==='changed'?0:scenario==='valid'?2:1,scenario);
    assert.equal(!!r.groupId,scenario==='valid',scenario);
    assert.equal((await read()).tasks[taskId].routing?.planner?.actualTokens,scenario==='valid'?42:undefined);
    if(scenario==='quota')assert.equal(driver.records[0].agentId,'antigravity');
    api.dispose();
  }
}
async function contents(){
  const {api,read,taskId}=await setup();
  const task=(await read()).tasks[taskId];
  const note={id:'id',at:'',noteSource:{noteId:'n',lineIndex:0},text:goal};
  assert.equal(taskObjective({...task,inputs:[note],originalTitle:goal}),'');
  const selection={before:'',after:'',quote:goal,offset:0};
  const picked={...task,noteWork:{independent:true,units:[goal]} as typeof task.noteWork};
  assert.equal(taskObjective({...picked,inputs:[{...note,noteSource:{...note.noteSource,selection}}]}),goal);
  assert.equal(taskObjective({...picked,inputs:[{...note,noteSource:{...note.noteSource,selection,
    answerRef:{id:'x',answerHash:'h',scope:'full'}}}]}),'');
  assert.equal(taskObjective({...task,inputs:[note],originalTitle:goal,noteWork:{instruction:'整理清单'} as typeof task.noteWork}),'整理清单');
  api.dispose();
}
void (async()=>{
  localPlanning();await contents();await parallel();await routing();await semantic();await boundMerge();
  for(const kind of ['quota','rejected','replay','alternate-offline','unsafe-stop','changed','other-error','unknown','permission','closed'] as const)
    await handoff(kind);
  console.log('PASS automatic routing, pinned dispatch, one delivery, isolated planning and bounded quota recovery.');
})();

async function boundMerge(){
  for(const all of [true,false]){
    const {api,driver,view,read,base,projectId,taskId}=await setup(goal);
    const r=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert(r.ok && r.groupId);
    base.mutateRuntimeProject(projectId,d=>{
      d.runtimeConnections!.codex.connectionId='another-account';
      if(all)d.runtimeConnections!.antigravity.connectionId='another-profile';
    });
    driver.reply(0,'甲');driver.reply(1,'乙');
    if(all){
      await until(async()=>!!(await view()).group.attention,'新连接不接收原任务结果');
      assert.equal(driver.records.length,2);
      assert(!(await read()).tasks[taskId].parallel?.merge);
    }else{
      await until(async()=>!!(await view()).merge?.runtime?.runId,'原汇总人的配置变更时换人');
      assert.equal(driver.records[2].agentId,'antigravity');
      assert.equal(driver.records[2].connectionId,'test-antigravity');
    }
    api.dispose();
  }
}
