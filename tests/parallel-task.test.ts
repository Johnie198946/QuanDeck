import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {parallelView,parallelScope,type ParallelCommand,validateParallelPlan} from '../src/data/parallelTask';
import {currentRelayReply,relayTaskProgress} from '../src/data/relayReply';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {homeBoardCards} from '../src/data/projections/homeBoardData';
import {inboxRows} from '../src/data/projections/agentInboxData';
import {projectDispatchRecords} from '../src/data/projectRelayMemory';
import {analysisAdmission} from '../src/data/projections/analysisTaskExecution';
import type {RuntimeDriver,RuntimeRunInput,RuntimeEvent,RuntimeRunRecord,RuntimeAction} from '../src/data/runtimeContracts';

const data=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k),
}});

class Peer implements RuntimeDriver {
  relayTasks=true;
  records:RuntimeRunRecord[]=[];
  clock=Date.now()+10000;
  listener=(_e:RuntimeEvent)=>{};
  reject=new Set<string>();
  block=new Set<string>();
  started=0;
  concurrent=0;
  stopOk=true;
  subscribe(fn:(e:RuntimeEvent)=>void){this.listener=fn;return ()=>{};}
  listRuns=()=>this.records;
  scan=async()=>[];
  readRelayBrief=()=>({text:['任务卡公开说明'],files:[]});
  async run(input:RuntimeRunInput) {
    const suffix=String(this.records.length+1);
    const row:RuntimeRunRecord={...input,runId:'run-'+suffix,sessionId:'source-'+suffix,acceptance:'acknowledged',
      acceptedAt:new Date(this.clock++).toISOString(),events:[],status:'queued'};
    this.records.push(row);
    this.concurrent=Math.max(this.concurrent,++this.started);
    await new Promise(resolve=>setTimeout(resolve,5));
    this.started--;
    if(this.reject.has(input.agentId)){
      Object.assign(row,{acceptance:'rejected',status:'failed',stoppedConfirmed:true,acceptedAt:'',sessionId:''});
      throw Error('未能启动测试程序');
    }
    if(this.block.has(input.agentId)){
      Object.assign(row,{acceptance:'unknown',acceptedAt:'',status:'failed',stoppedConfirmed:true});
      throw Error('等待受理超时');
    }
    this.emit(row.runId,{status:'running'});
    return row;
  }
  emit(runId:string,patch:Partial<RuntimeEvent>){
    const run=this.records.find(row=>row.runId===runId)!;
    const sequence=run.events!.length+1;
    const event:RuntimeEvent={id:runId+'-'+sequence,sequence,runId,sessionId:run.sessionId,at:new Date(this.clock++).toISOString(),...patch};
    run.events!.push(event);
    if(event.status)run.status=event.status;
    if(event.stoppedConfirmed!==undefined)run.stoppedConfirmed=event.stoppedConfirmed;
    this.listener(event);
  }
  reply(index:number,text:string) {
    const {runId}=this.records[index];
    this.emit(runId,{status:'waiting_reply',turnCompleted:true,reply:{id:'reply-'+runId+'-'+this.clock,text}});
  }
  async control(runId:string,action:RuntimeAction){
    if(action==='stop')this.emit(runId,{status:'paused',stoppedConfirmed:this.stopOk});
    if(action==='archive')this.emit(runId,{status:'done',stoppedConfirmed:this.stopOk});
    if(action==='cancel')this.emit(runId,{status:'cancelled',stoppedConfirmed:this.stopOk});
    return {stoppedConfirmed:this.stopOk};
  }
}
const plan={coordinatorId:'codex',assignments:[
  {agentId:'codex',instruction:'核算独立预算'}, {agentId:'antigravity',instruction:'核实现场容量'},
]};
async function setup(){
  data.clear();
  const base=new LocalWorkdeckDataSource(), driver=new Peer(), api=createRuntimeDataSource(base,driver);
  await api.createProject({name:'另一个项目的私有目标'});
  const projectId=(await api.createProject({name:'春季会议方案'})).projectId!;
  for (const tool of ['codex','antigravity'] as const) {
    assert((await api.registerAgent({id:tool,name:tool,short:tool,color:'#123456'})).ok);
    assert((await api.bindRuntimeConnection(tool,{tool,connectionId:'test-'+tool,projectPath:'/test'})).ok);
  }
  const taskId=(await api.createTaskWithAttachments('准备会议选址建议',[],projectId)).taskId!;
  await api.addTaskInput(projectId,taskId,'预算不超过四千元','input');
  const read=async()=>(await base.getProjectSnapshot(projectId))!;
  const initial=await read();
  const start:ParallelCommand={kind:'start',plan,expectedScope:parallelScope(initial,initial.tasks[taskId])};
  const send=(cmd:ParallelCommand)=>api.runParallelTask(projectId,taskId,cmd);
  const view=async()=>{await api.flushRuntime();const s=await read();return parallelView(s,s.tasks[taskId])!;};
  const merge=async(allowPartial=false)=>{
    const v=await view();
    return send({kind:'merge',expectedSources:v.stamp,groupId:v.group.id,coordinatorId:'codex',allowPartial});
  };
  return {driver,api,base,projectId,taskId,read,view,send,start,merge};
}
async function full() {
  const {api,driver,projectId,taskId,send,start,view,read,merge}=await setup();
  const [a,b]=await Promise.all([send(start),send(start)]);
  assert(a.ok,a.message);assert.deepEqual(a,b);assert.equal(driver.concurrent,2);
  const [left,right]=driver.records;
  assert.notEqual(left.workItemId,right.workItemId);assert.equal(left.parallelGroupId,right.parallelGroupId);
  assert.deepEqual(driver.records.map(row=>row.connectionId),['test-codex','test-antigravity']);
  for(const run of driver.records){
    assert.match(run.prompt!,/春季会议方案/);assert.match(run.prompt!,/预算不超过四千元/);
    assert.match(run.prompt!,/任务卡公开说明/);assert.doesNotMatch(run.prompt!,/另一个项目的私有目标/);
    assert.equal(run.prompt!.split('项目台账（').length,2);
  }
  assert.match(left.prompt!,/核算独立预算/);assert.doesNotMatch(left.prompt!,/核实现场容量/);
  assert.match(right.prompt!,/核实现场容量/);assert.doesNotMatch(right.prompt!,/核算独立预算/);
  const live=await view();assert.equal(live.rows[0].session!.runtime!.projectInputPin!.indexHash,live.group.memoryHash);
  assert.deepEqual(live.rows[0].session!.runtime!.projectInputPin,live.rows[1].session!.runtime!.projectInputPin);
  assert.equal((await api.dispatchProjectTask(projectId,taskId,'codex')).ok,false);
  assert.equal((await send(start)).ok,false);
  driver.reply(1,'容量报告：可接待四十人');
  assert.equal((await merge(true)).ok,false);
  driver.reply(0,'预算报告：两千元');
  const ready=await view(), draft=await read();
  assert(!analysisAdmission(draft,draft.tasks[taskId]).mayStart);
  assert.equal(ready.label,'正在整理结果');
  assert.equal(buildProjectBranches(draft).find(row=>row.taskId===taskId)?.status,'正在整理结果');
  assert.match(relayTaskProgress(draft,taskId)!.label,/正在整理结果/);
  assert(!currentRelayReply(draft,taskId));
  assert.doesNotMatch(JSON.stringify(projectDispatchRecords(draft,taskId)),/容量报告|预算报告/);
  assert.equal(Object.keys(draft.tasks).length,1);
  assert.equal((await send({kind:'merge',groupId:ready.group.id,coordinatorId:'codex',expectedSources:'stale'})).ok,false);
  assert.equal(driver.records.length,2);
  const [one,two]=await Promise.all([merge(),merge()]);
  assert(one.ok,one.message);assert.deepEqual(one,two);assert.equal(driver.records.length,3);
  const result=driver.records.at(-1)!;
  assert(!result.workItemId);assert.equal(result.agentId,'codex');assert(!result.sourceSessionId);
  assert(result.prompt!.indexOf('预算报告')<result.prompt!.indexOf('容量报告'));
  assert.equal(result.prompt!.split('容量报告').length,2);
  assert.equal((await merge()).ok,false);
  driver.reply(2,'汇总结果待确认');
  const done=await view();
  assert.equal(done.group.merge?.sources.length,2);
  const snapshot=await read();
  assert.equal(currentRelayReply(snapshot,taskId)?.round.reply,'汇总结果待确认');
  assert.equal(currentRelayReply(snapshot,taskId)?.confirmed,false);
  assert.equal(snapshot.tasks[taskId].completion,null);
  assert.equal(snapshot.collaboration!.tasks[taskId].status,'ready');
  assert.equal((await api.controlSession(done.rows[0].session!.id,'reply',{prompt:'重复修改'})).ok,false);
  const reopened=await new LocalWorkdeckDataSource().getProjectSnapshot(projectId);
  assert.deepEqual(reopened?.tasks[taskId].parallel,done.group);
  api.dispose();
}
async function failure(retry:boolean) {
  const {driver,api,send,start,view,merge}=await setup();
  driver.reject.add('antigravity');
  assert((await send(start)).ok);
  driver.reply(0,'已到的公开材料');
  const old=await view();
  assert.equal(old.omitted.length,1);assert(old.ready);assert(!old.rows[0].retryable);
  assert.equal((await merge()).ok,false);
  driver.reject.clear();
  if(retry) {
    const receipt=await api.retryDispatch(old.rows[1].session!.id);
    assert(receipt.ok,receipt.message);
    assert.equal(driver.records.length,3);
    assert.equal(driver.records[2].workItemId,driver.records[1].workItemId);
    assert.notEqual(driver.records[2].dispatchId,driver.records[1].dispatchId);
    assert.doesNotMatch(driver.records[2].prompt!,/已到的公开材料/);
    assert.equal((await api.retryDispatch(old.rows[1].session!.id)).ok,false);
    driver.reply(2,'重试收到了');
    assert((await merge()).ok);assert.equal((await view()).group.merge!.omitted.length,0);
  } else {
    const result=await merge(true);assert(result.ok,result.message);
    assert.match(driver.records.at(-1)!.prompt!,/本次缺失/);
    assert.equal((await view()).group.merge!.omitted.length,1);
  }
  api.dispose();
}
async function cancelFirst(){
  const {driver,api,send,start,view,merge,read,taskId}=await setup();
  await send(start);
  driver.reply(1,'第二份');
  const v=await view();
  assert((await api.controlSession(v.rows[0].session!.id,'cancel')).ok);
  const partial=await view();
  assert(partial.ready);
  const snapshot=await read();
  assert.equal(homeBoardCards([snapshot],[],new Map(),Date.now()).find(row=>row.taskId===taskId)?.state,'running');
  assert.equal(buildProjectBranches(snapshot).find(row=>row.taskId===taskId)?.status,'正在整理结果');
  assert(inboxRows([snapshot]).some(row=>row.task.id===taskId));
  assert((await merge(true)).ok);
  const merged=await view();
  assert((await api.controlSession(merged.merge!.id,'cancel')).ok);
  await view();
  assert(homeBoardCards([await read()],[],new Map(),Date.now()).some(row=>row.taskId===taskId));
  assert((await api.retryDispatch(merged.merge!.id)).ok);
  api.dispose();
}
async function recheckAfterRestart(){
  const {api,base,driver,projectId,send,start,view,taskId}=await setup();
  driver.block.add('antigravity');
  await send(start);
  driver.reply(0,'保留这一份结果');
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
  assert.equal(driver.records.length,1);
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
  const {api,base,driver,send,start,merge,view,projectId,taskId,read}=await setup();
  assert((await send(start)).ok);
  driver.reply(0,'第一份');
  driver.reply(1,'第二份');
  const before=await view();
  assert.equal(before.rows[0].session?.runtime?.projectInputPin?.indexHash,before.group.memoryHash);
  assert.deepEqual(before.rows[0].session?.runtime?.projectInputPin,before.rows[1].session?.runtime?.projectInputPin);
  base.mutateRuntimeProject(projectId,d=>{
    d.project.description='新增要求大巴停车位';
    d.project.goalSource='human';
    d.project.goalRevision=(d.project.goalRevision??0)+1;
    d.runtimeConnections!.codex.projectPath='/another';
  });
  const changed=await merge();
  assert(!changed.ok);assert.match(changed.message!,/目录/);
  assert.equal(driver.records.length,2);assert(driver.records.every(r=>!r.stoppedConfirmed));
  base.mutateRuntimeProject(projectId,d=>{d.runtimeConnections!.codex.projectPath='/test';});
  driver.readRelayBrief=()=>({text:['x'.repeat(4*1024*1024)],files:[]});
  const huge=await merge();
  assert(!huge.ok);assert.match(huge.message!,/容量/);
  assert(driver.records.every(r=>!r.stoppedConfirmed));
  driver.readRelayBrief=()=>({text:['任务卡公开说明'],files:[]});
  assert((await merge()).ok);
  assert.match(driver.records.at(-1)!.prompt!,/新增要求大巴停车位/);
  const after=await view();
  assert.notEqual(after.merge?.runtime?.projectInputPin?.indexHash,before.group.memoryHash);
  driver.reply(2,'整合内容');
  await view();
  base.mutateRuntimeProject(projectId,d=>{d.sessions[after.merge!.id].runtime!.parallelGroupId='foreign';});
  const altered=await read();
  assert.equal(currentRelayReply(altered,taskId),undefined);
  assert.equal(parallelView(altered,altered.tasks[taskId])?.merge,undefined);
  api.dispose();
}
async function guards(){
  assert.throws(()=>validateParallelPlan({...plan,assignments:[plan.assignments[0],plan.assignments[0]]}),/不同/);
  const {api,driver,send,start,view,merge,projectId,taskId}=await setup();
  assert.equal((await send({...start,kind:'start',plan,expectedScope:'changed'})).ok,false);
  assert.equal(driver.records.length,0);
  driver.block.add('antigravity');
  await send(start);
  driver.reply(0,'独立材料');
  const unknown=await view();
  assert(!unknown.ready);assert.equal((await merge(true)).ok,false);
  assert.equal((await api.retryDispatch(unknown.rows[1].session!.id)).ok,false);
  assert.equal((await api.controlSession(unknown.rows[1].session!.id,'resume')).ok,false);
  assert.equal(driver.records.length,2);
  assert.equal((await api.runParallelTask(projectId,taskId,{kind:'retry',groupId:'invalid',sessionId:'invalid'})).ok,false);
  api.dispose();
}
async function until(check:()=>Promise<boolean>,name:string) {
  const end=Date.now()+5000;
  while (Date.now()<end) {
    if (await check()) return;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  assert.fail('timeout: '+name);
}

const quota:Partial<RuntimeEvent>={status:'failed',error:'可用额度不足',incident:{
  id:'quota-1',code:'quota',kind:'failure',status:'open',title:'可用额度不足',message:'可用额度不足',detectedAt:new Date().toISOString(),
}};
async function singleTransfer(){
  const {api,driver,taskId,projectId,base,read}=await setup();
  const first=await api.dispatchProjectTask(projectId,taskId,'codex');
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
async function automaticTransfer(){
  const {api,driver,view,read,send,start,taskId}=await setup();
  await send(start);
  const first=(await view()).rows[0].member;
  driver.emit('run-1',quota);
  driver.reply(1,'现场容量已核实，容纳三十人');
  await until(async()=>(await view()).rows[0].session?.status==='running' && driver.records.length===3,'接替');
  const next=driver.records[2];
  assert.equal(next.workItemId,first.id);assert.equal(next.connectionId,'test-antigravity');
  assert.match(next.prompt,/核算独立预算/);assert.doesNotMatch(next.prompt,/现场容量已核实/);
  driver.reply(2,'接手确认预算三千元');
  await until(async()=>!!(await view()).merge?.runtime?.runId,'汇总');
  assert.equal(driver.records.length,4);
  const merged=driver.records.at(-1)!;
  assert.equal(merged.agentId,'antigravity');
  assert(!merged.workItemId);assert.match(merged.prompt,/现场容量已核实/);assert.match(merged.prompt,/接手确认预算三千元/);
  driver.reply(3,'最终答复');
  await api.flushRuntime();
  assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'最终答复');
  await api.syncRuntime();await new Promise(resolve=>setTimeout(resolve,300));
  assert.equal(driver.records.length,4);
  api.dispose();
}
async function automaticReview() {
  const {driver,api,send,start,view,taskId,projectId,base}=await setup();
  const other=(await api.createTaskWithAttachments('调整 venue.xlsx',[],projectId)).taskId!;
  await api.dispatchProjectTask(projectId,other,'codex');
  assert(start.kind==='start');
  await send({...start,plan:{...plan,assignments:plan.assignments.map(m=>({...m,instruction:'编写 venue.xlsx'}))}});
  assert.match(driver.records[1].prompt,/项目内已有相关任务/);
  assert.match(driver.records[2].prompt,/改为独立复核/);
  driver.reply(1,'甲');driver.reply(2,'乙');
  await api.flushRuntime();api.dispose();
  const restored=createRuntimeDataSource(base,driver);
  assert((await restored.syncRuntime()).ok);
  await until(async()=>driver.records.length===4 && (await view()).merge?.status==='running','重启后自动汇总');
  await restored.flushRuntime();
  assert.equal((await view()).group.merge?.sources.length,2);
  assert.equal(driver.records[3].taskId,taskId);
  driver.emit('run-4',quota);
  await until(async()=>driver.records.length===5 && (await view()).merge?.status==='running','汇总人接替');
  assert.equal(driver.records[4].agentId,'antigravity');assert(!driver.records[4].workItemId);
  assert.match(driver.records[4].prompt,/甲/);assert.match(driver.records[4].prompt,/乙/);
  restored.dispose();
}
void (async()=>{await singleTransfer();await automaticTransfer();await automaticReview();await full();await failure(true);await failure(false);await cancelFirst();await recheckAfterRestart();await directoryAndMemory();await guards();console.log('Parallel tasks passed');})();
