import assert from 'node:assert/strict';
import {spawn,type SpawnOptions} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {plan,clearFixtureStorage} from './parallel-fixture';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {parallelScope} from '../src/data/parallelTask';
import {currentRelayReply} from '../src/data/relayReply';
import {confirmRelayReplyCommand} from '../src/data/collaboration';
import type {RuntimeDriver,RuntimeRunRecord} from '../src/data/runtimeContracts';

const {createRuntimeDriver}=require(path.resolve('scripts/runtime/driver.mjs'));
const {commandInvocation}=require(path.resolve('scripts/agent-bridge.mjs'));
const binary=path.resolve('scripts/runtime/fixtures/protocol-peer.mjs');

async function exercise(tool:'codex'|'dsh',crash=false){
  clearFixtureStorage();
  const directory=await mkdtemp(path.join(os.tmpdir(),'qd-team-protocol-'));
  const driver:RuntimeDriver & {close():Promise<void>;listRuns():RuntimeRunRecord[]}=createRuntimeDriver({
    getConnection:(connectionId:string)=>({connectionId,tool,binary,nodePath:process.execPath,projectPath:directory,
      ...(tool==='dsh' && {provider:'deepseek-official',model:'test-contract'})}),
    commandInvocation,spawnProcess:(cmd:string,args:string[],options:SpawnOptions)=>spawn(cmd,args,{
      ...options,env:{...options.env,QUANDECK_TEST_SCENARIO:crash?'master-dispatch-crash':'master-dispatch'},
    }),
  });
  driver.relayTasks=true;
  const base=new LocalWorkdeckDataSource(),api=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await api.createProject({name:'合成场地核对项目'})).projectId!;
    const assignments=[{...plan.assignments[0],agentId:tool},{...plan.assignments[1],agentId:'custom-reader'}];
    for(const {agentId:id} of assignments){
      const added=await api.registerAgent({id,name:id,short:id,color:'#123456'});
      assert(added.ok,added.message);
      const bound=await api.bindRuntimeConnection(id,{tool,connectionId:'test-'+id,projectPath:directory});
      assert(bound.ok,bound.message);
    }
    const taskId=(await api.createTaskWithAttachments('核对场地预算、税价与容量，只提供建议',[],projectId)).taskId!;
    const read=async()=>(await base.getProjectSnapshot(projectId))!;
    const first=await read();
    const start=await api.runParallelTask(projectId,taskId,{kind:'start',plan:{coordinatorId:tool,assignments},
      expectedScope:parallelScope(first,first.tasks[taskId])});
    assert(start.ok,start.message);
    for(let i=0;i<400;i++){
      await api.flushRuntime();
      const s=await read();
      if(currentRelayReply(s,taskId) || s.tasks[taskId].routing?.master?.issue)break;
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    const s=await read(),task=s.tasks[taskId],master=task.routing!.master!;
    const reply=currentRelayReply(s,taskId);
    assert(reply,JSON.stringify({phase:master.phase,issue:master.issue,
      runs:(await driver.listRuns()).map(r=>[r.agentId,r.status,r.acceptance,r.events?.at(-1)?.error])}));
    assert.equal(reply.session.id,start.sessionId);
    assert.equal(reply.session.rounds.length,1);
    assert.equal(reply.session.rounds[0].reply,'场租三千，会场六十席，新含税价三千二百');
    assert.equal(task.parallel?.reviews?.length,2);
    const runs=await driver.listRuns(),nodes=runs.filter(r=>r.workItemId),owner=runs.find(r=>!r.workItemId)!;
    assert.equal(runs.length,crash?5:4);
    assert.equal(nodes.length,crash?4:3);
    assert.equal(new Set(runs.map(r=>r.sessionId)).size,runs.length);
    assert(runs.every(r=>r.taskWorkspace?.directory && r.parallelGroupId===master.groupId));
    assert.equal(new Set(runs.map(r=>r.taskWorkspace?.directory)).size,runs.length);
    if(crash){
      const capacity=task.parallel!.members[1];
      assert.equal(capacity.agentId,tool);
      assert.equal(capacity.round,2);
      assert.equal(capacity.takeovers?.length,1);
      assert.equal(capacity.takeovers![0].agentId,'custom-reader');
      const original=s.sessions[capacity.takeovers![0].sessionId];
      assert.equal(original.dispatchPhase,'acknowledged');
      assert.equal(original.linkedAsHistory,true);
      assert(!original.rounds.length);
      assert.notEqual(original.runtime?.runId,s.sessions[capacity.sessionId].runtime?.runId);
      assert.equal(task.parallel?.merge?.sources.length,3);
    }
    assert.equal(owner.sessionId,reply.session.source?.sessionId);
    assert.equal(owner.events?.filter(e=>e.turnCompleted).length,4);
    assert(task.parallel!.reviews!.every(r=>r.receipt.sourceSessionId===owner.sessionId));
    assert(nodes.every(r=>r.nodeReleased && r.stoppedConfirmed && !r.prompt && !r.events?.length));
    const closed=await api.collaborate(confirmRelayReplyCommand(s,taskId,undefined,reply,true));
    assert(closed.ok,closed.message);
    assert((await driver.listRuns()).every(r=>r.stoppedConfirmed));
    console.log('PASS '+tool+(crash?' after worker process exit':'')+' native master and node protocol, separate folders, selective merge and confirmed release.');
  } finally {
    api.dispose();
    await driver.close();
    await rm(directory,{recursive:true,force:true});
  }
}
void (async()=>{
  for(const tool of ['codex','dsh'] as const){await exercise(tool);await exercise(tool,true);}
})().catch(error=>{console.error(error);process.exitCode=1;});
