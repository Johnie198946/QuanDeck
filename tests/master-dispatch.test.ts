import assert from 'node:assert/strict';
import {setup,full,partial,reject,until} from './parallel-fixture';
import {readPlan} from '../src/data/semanticRouting';
import {taskObjective} from '../src/data/taskRouting';
import {canCompleteReply} from '../src/data/taskClosure';
import {currentRelayReply} from '../src/data/relayReply';
import {buildProjectRelayMemory,projectDispatchRecords} from '../src/data/projectRelayMemory';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {LocalWorkdeckDataSource} from '../src/data/repository';

async function rounds(){
  const c=await setup('核对甲馆的含税报价与座位，只做建议，不订票');
  const {driver,api,taskId,projectId,read,master,phase,assign,evaluate,view}=c;
  const dispatch=()=>api.dispatchProjectTask(projectId,taskId,'antigravity',undefined,false,'仅供主责核对的材料');
  const [a,b]=await Promise.all([dispatch(),dispatch()]);
  assert.deepEqual(a,b);
  assert(a.ok,a.message);
  assert.equal(driver.records.length,1);
  const root=driver.records[0];
  assert.equal(root.agentId,'codex');
  assert.equal(root.workItemId,undefined);
  assert.match(root.prompt,/仅供主责核对的材料/);
  assert.match(root.prompt,/预算不超过四千元/);
  assert.equal((await master()).sessionId,a.sessionId);
  assert.equal((await master()).phase,'planning');
  await assign();
  await phase('nodes');
  await until(async()=>driver.records.length===3,'初始分工');
  assert.equal(driver.concurrent,2);
  assert.equal(driver.records[1].agentId,root.agentId);
  const one=driver.records[1],two=driver.records[2];
  assert.notEqual(one.sessionId,root.sessionId);
  assert.match(one.prompt,/核算独立预算/);
  assert.match(two.prompt,/核实现场容量/);
  assert.doesNotMatch(one.prompt,/核实现场容量|仅供主责|任务卡公开说明|不超过四千|另一个项目|核对甲馆/);
  assert.doesNotMatch(two.prompt,/核算独立预算|仅供主责|任务卡公开说明|不超过四千|另一个项目|核对甲馆/);
  driver.reply(2,'座位充足，确认六十席');
  await until(async()=>!!(await read()).sessions[(await view()).rows[1].member.sessionId].runtime?.nodeReleased,'到齐前立即关闭已结束 node');
  assert.equal(two.stoppedConfirmed,true);
  assert.equal(driver.turns.length,0);
  assert.equal((await api.controlSession((await view()).rows[1].member.sessionId,'reply',{prompt:'追加'})).ok,false);
  driver.reply(1,'场租三千已核实。税费五万未核实。');
  await evaluate([partial(1,['场租三千已核实。'],'仅核实税费，提供依据'),full(2)]);
  assert.match(driver.turns[0].prompt,/存在可独立采用的正确片段.*必须选 partial/);
  await phase('nodes');
  assert.equal(driver.records.length,4);
  const revised=driver.records[3];
  assert.match(revised.prompt,/仅核实税费/);
  assert.doesNotMatch(revised.prompt,/六十席|三千已核实|五万|仅供主责/);
  assert.notEqual(revised.workItemId,one.workItemId);
  driver.reply(1,'过期九万');
  driver.reply(3,'错误税率，证据不明');
  await evaluate([reject(1,'查原始税表，仅反馈有效税率')]);
  await phase('nodes');
  assert.equal(driver.records.length,5);
  assert.match(driver.records[4].prompt,/查原始税表/);
  api.dispose();
  const restored=createRuntimeDataSource(c.base,driver);
  assert((await restored.syncRuntime()).ok);
  driver.reply(4,'税率未取得，任意数字');
  await phase('reviewing');
  await c.decide({overall:'须单列待核实税费',assessments:[reject(1,'缺正式含税证明')]});
  await phase('delivery');
  assert.equal(driver.records.length,5,'初派加两次整改，不得启动第四轮');
  assert.equal(driver.turns.length,4);
  assert(driver.turns.every(t=>t.runId===root.runId && t.sourceSessionId===root.sessionId));
  assert(driver.records.slice(1).every(r=>r.stoppedConfirmed));
  assert.equal(new Set(driver.records.map(r=>r.sessionId)).size,5);
  const merge=driver.turns.at(-1)!.prompt;
  assert.match(merge,/场租三千已核实/);
  assert.match(merge,/六十席/);
  assert.match(merge,/缺正式含税证明/);
  assert.doesNotMatch(merge,/过期九万|五万|错误税率|任意数字/);
  assert(!currentRelayReply(await read(),taskId));
  driver.reply(0,'场租三千，六十席。含税合计仍需核实，未代订。');
  await restored.flushRuntime();
  const reloaded=(await new LocalWorkdeckDataSource().getProjectSnapshot(projectId))!;
  const reply=currentRelayReply(reloaded,taskId)!;
  assert.equal(reply.session.id,a.sessionId);
  assert.equal(reply.session.rounds.length,1);
  assert.equal(reply.confirmed,false);
  assert.equal(reloaded.tasks[taskId].parallel?.merge?.pending?.length,1);
  assert(!canCompleteReply(reloaded,taskId,reply,true));
  const {ledger,blackboard}=buildProjectRelayMemory(reloaded,projectId);
  const trace=ledger.tasks.find(t=>t.key===taskId)?.coordination!;
  assert.equal(trace.reviews?.length,3);
  assert.equal(trace.attempts.length,4);
  assert.deepEqual(trace.attempts.map(v=>v.round),[1,1,2,3]);
  assert(trace.attempts.every(t=>t.disposed));
  assert.deepEqual(blackboard.tasks.find(t=>t.key===taskId)?.coordination,trace.board);
  assert.doesNotMatch(JSON.stringify(projectDispatchRecords(reloaded,taskId)),/仅核实税费|查原始税表|错误税率|过期九万/);
  assert.equal((await restored.retryDispatch((await view()).rows[0].member.sessionId)).ok,false);
  restored.dispose();
}
async function scopedEvidence(){
  const audit='核验单A3记载无障碍验收已经通过。',drill='演练单R4记载回滚演练推迟。';
  const next='运维负责补约见证人。',anchor='分开核对两项记录';
  const c=await setup([anchor,audit,drill,next,'只给建议，不发布。'].join('\n'));
  const {api,projectId,taskId,driver,decide,read,master,phase,evaluate}=c;
  const start=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,'仅供主责核验的旧草稿');
  assert(start.ok,start.message);
  const plan=(evidence:unknown)=>({objective:'确认两项验收记录',actions:'独立核对',method:'逐条回读',
    criteria:['区分推迟和未通过'],overlap:'汇总处理',
    assignments:[{agent:'A1',instruction:'核对无障碍验收，交回原文和状态',boundary:'仅核对验收',quote:anchor,evidence},
      {agent:'A2',instruction:'核对演练和接手人，交回原文和状态',boundary:'仅核对演练',quote:anchor,evidence:[drill,next]}]});
  const route=(await read()).tasks[taskId].routing!,control=await master(),goal=taskObjective((await read()).tasks[taskId]);
  const parse=(value:unknown)=>readPlan(JSON.stringify({turn:control.turn,...plan(value)}),control,route.pool,goal);
  for(const invalid of [['伪造的结论'],['仅供主责核验的旧草稿'],['另一个项目的私有目标'],[''],[1],audit,null,[audit,audit]])
    assert.equal(parse(invalid),undefined);
  await decide(plan(['伪造的结论']));
  await until(async()=>!!(await master()).repair,'原主会话校正证据');
  assert.match(driver.turns.at(-1)!.prompt,/assignments\[0\]\.evidence/);
  assert.doesNotMatch(driver.turns.at(-1)!.prompt,/伪造的结论/);
  assert.equal(driver.records.length,1);
  assert.equal((await master()).sessionId,start.sessionId);
  await decide(plan([audit]));
  await phase('nodes');
  const [,first,second]=driver.records;
  assert.match(first.prompt,/核验单A3记载无障碍验收已经通过/);
  assert.doesNotMatch(first.prompt,/演练单R4|补约见证人/);
  assert.match(second.prompt,/演练单R4记载回滚演练推迟/);
  assert.match(second.prompt,/运维负责补约见证人/);
  assert.doesNotMatch(second.prompt,/核验单A3/);
  for(const node of [first,second]){
    assert.doesNotMatch(node.prompt,/分开核对两项记录|仅供主责核验|预算不超过四千元|任务卡公开说明|另一个项目/);
  }
  driver.reply(1,'验收通过，仅本份回复标志');
  driver.reply(2,'演练未通过');
  await evaluate([full(1),reject(2,'对照演练单，区分推迟与未通过')]);
  await phase('nodes');
  const correction=driver.records[3];
  assert.notEqual(correction.sessionId,second.sessionId);
  assert.match(correction.prompt,/演练单R4记载回滚演练推迟/);
  assert.doesNotMatch(correction.prompt,/核验单A3|仅本份回复标志/);
  driver.reply(3,'演练推迟，运维补约');
  await evaluate([full(2)]);
  await phase('delivery');
  driver.reply(0,'验收通过，演练推迟。');
  await api.flushRuntime();
  const stored=(await new LocalWorkdeckDataSource().getProjectSnapshot(projectId))!;
  const {ledger,blackboard}=buildProjectRelayMemory(stored,projectId);
  const record=ledger.tasks.find(t=>t.key===taskId)!.coordination!;
  assert.deepEqual(record.nodes?.map(n=>n.evidence),[[audit],[drill,next]]);
  assert.deepEqual(blackboard.tasks.find(t=>t.key===taskId)?.coordination,record.board);
  assert(record.attempts.every(a=>a.disposed));
  assert.equal(currentRelayReply(stored,taskId)?.session.id,start.sessionId);
  api.dispose();
}
async function slideDelivery(){
  const c=await setup('为春季会议准备两页 PPT，给出逐页大纲。');
  const {api,projectId,taskId,driver,assign,phase,evaluate}=c;
  const start=await api.dispatchProjectTask(projectId,taskId,'codex');
  assert.ok(start.ok,start.message);
  await assign();
  await phase('nodes');
  assert.doesNotMatch(driver.records[0].prompt,/## P01 短标题/);
  for(const r of driver.records.slice(1)){
    assert.match(r.prompt,/仅就分配给你的页面.*## P01 短标题/);
    assert.doesNotMatch(r.prompt,/预算不超过四千元/);
  }
  driver.reply(1,'甲馆可用。');
  driver.reply(2,'会议厅有二十个座位。');
  await evaluate([full(1),full(2)]);
  await phase('delivery');
  assert.match(driver.turns.at(-1)!.prompt,/## P01 短标题.*结论：.*画面：.*素材：/);
  driver.reply(0,'## P01 选址\n甲馆可用。\n## P02 容量\n有二十个座位。');
  await api.flushRuntime();
  api.dispose();
}
async function repairPlan(extraFailure:boolean){
  const left='东区签收十件。',right='西区退回两件。';
  const {api,projectId,taskId,decide,driver,master,read,phase}=await setup(left+right+'两份分开核对，主责汇总。');
  const start=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false);
  assert(start.ok,start.message);
  const initial=await master();
  const plan={objective:'核对签收',actions:'分别查账',method:'逐笔核对',overlap:'主责合并',
    criteria:['区分签收和退回'],assignments:[left,right].map((line,i)=>({
      agent:'A'+(i+1),instruction:'复核'+line,boundary:'只回报本区',quote:line,evidence:[line]}))};
  const malformed={...plan,assignments:plan.assignments.map(a=>({...a,criteria:['不得传播的计划内容']}))};
  const wrongTypes={...plan,actions:['第一步','第二步'],assignments:plan.assignments.map(a=>({...a,agent:'codex'}))};
  await decide(extraFailure?wrongTypes:malformed);
  await until(async()=>!!(await master()).repair,'原会话纠正嵌套的验收条件');
  assert.equal(driver.records.length,1);
  const request=driver.turns[0];
  assert.equal(request.runId,driver.records[0].runId);
  assert.match(request.prompt,/criteria.*顶层/);
  assert.match(request.prompt,/agent.*instruction.*boundary.*quote.*evidence/);
  assert.match(request.prompt,/actions.*字符串/);
  assert.match(request.prompt,/agent.*roster.*key.*A1.*A2/);
  assert.doesNotMatch(request.prompt,/不得传播的计划内容/);
  assert.notEqual((await master()).turn,initial.turn);
  assert.equal((await master()).sessionId,initial.sessionId);
  if(extraFailure){
    await decide({...plan,assignments:[{...plan.assignments[0],'外来字段勿复述':'私有值'}]});
    await until(async()=>!!(await master()).issue,'纠正仍无效时等待处理');
    assert.equal(driver.turns.length,1);
    assert.equal(driver.records.length,1);
    assert.doesNotMatch((await master()).issue!,/外来字段勿复述|私有值/);
    assert(!(await read()).tasks[taskId].parallel);
    assert(!currentRelayReply(await read(),taskId));
    const failed=await master();
    const cmd={kind:'continue' as const,groupId:failed.groupId,turn:failed.turn};
    assert(!(await api.runParallelTask(projectId,taskId,{...cmd,turn:initial.turn})).ok);
    assert((await api.runParallelTask(projectId,taskId,cmd)).ok);
    assert.equal(driver.turns.length,2);
    assert.doesNotMatch(driver.turns[1].prompt,/外来字段勿复述|私有值/);
  }
  await decide(plan);
  await phase('nodes');
  assert.equal(driver.records.length,3);
  assert.equal((await master()).sessionId,initial.sessionId);
  assert.equal((await master()).repair,undefined);
  assert.match(driver.records[1].prompt,/东区签收十件/);
  assert.doesNotMatch(driver.records[1].prompt,/西区退回|不得传播的计划内容|区分签收和退回/);
  assert.deepEqual((await read()).tasks[taskId].parallel!.members.map(m=>m.round),[1,1]);
  api.dispose();
}
void rounds().then(scopedEvidence).then(slideDelivery).then(()=>repairPlan(false)).then(()=>repairPlan(true))
  .then(()=>console.log('PASS one master, precise plan repairs, isolated nodes, bound receipts and three rounds.'));
