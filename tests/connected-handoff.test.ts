import assert from 'node:assert/strict';
import {setup,until,quota,full} from './parallel-fixture';
import {TOOL_LABELS,type ToolId} from '../src/integration/contracts';
import {dispatchableProfiles} from '../src/integration/agentProfiles';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {taskExecutionStream} from '../src/data/projections/taskExecutionStream';
import {projectSpaceTaskActivity} from '../src/data/projections/projectSpaceTaskActivity';
import {currentRelayReply} from '../src/data/relayReply';
import type {RuntimeDriver} from '../src/data/runtimeContracts';

// Two named connections use a protocol already present in the project.
// Application validation ids and project-scoped transport ids deliberately differ.
const agents:[string,ToolId][]=[
  ['codex','codex'],['antigravity','antigravity'],['workbuddy','workbuddy'],['claude','claude'],
  ['dsh','dsh'],['hermes','hermes'],['custom-writer','codex'],['custom-editor','antigravity'],
];
const goal='整理本次开放日开场稿';
async function project(){
  const c=await setup(goal);
  for(const [id,tool] of agents.slice(2)){
    const name=id===tool?TOOL_LABELS[tool]:id;
    assert((await c.api.registerAgent({id,name,short:name,color:'#123456'})).ok);
    assert((await c.api.bindRuntimeConnection(id,{tool,connectionId:'test-'+id,projectPath:'/test',capabilities:{dispatch:true}})).ok);
  }
  const profiles=agents.map(([id,tool])=>({id,tool,connectionId:'app-'+id,capabilities:{dispatch:true},profileRevision:'profile-'+id}));
  c.driver.dispatchProfiles=()=>profiles;
  const start=async(id='codex')=>{
    const run=await c.api.dispatchProjectTask(c.projectId,c.taskId,id,undefined,false,undefined,'single');
    assert(run.ok,run.message);
    await c.api.flushRuntime();
    return run.sessionId!;
  };
  return {...c,profiles,start,group:c.start};
}

async function pairs(){
  const seen=new Set<string>();
  for(const [from,originalTool] of agents){
    const {api,driver,base,read,projectId,taskId,start}=await project();
    try{
      const first=await start(from);
      let session=first;
      for(const [to,tool] of agents){
        if(to===from)continue;
        const i=driver.records.length-1, label=from+' → '+to;
        const text='来自当前执行的正文 '+i;
        assert.equal(driver.records[i].agentId,from);
        driver.reply(i,text);
        await api.flushRuntime();
        const reply=currentRelayReply(await read(),taskId);
        assert.equal(reply?.session.id,session,label);
        const memory='此次安排为参观第 '+(i+1)+' 展厅';
        base.mutateRuntimeProject(projectId,d=>{
          d.project.notebookMemory={quotes:[],discussions:[],conversations:[
            {noteId:'n',turnId:'a',tasks:[taskId],at:new Date().toISOString(),request:memory},
            {noteId:'m',turnId:'b',tasks:['unrelated'],at:new Date().toISOString(),request:'无关项目草稿'},
          ]};
        });
        const next=await api.handoffSession(session,to);
        assert(next.ok,label+' '+next.message);
        assert.equal(next.dispatchReceipt,'transferred');
        assert.equal(driver.records.length,i+2,label);
        const run=driver.records[i+1];
        assert.equal(run.connectionId,'test-'+to,label);
        assert.equal(run.agentId,to,label);
        assert.equal(run.taskId,taskId);
        assert.equal(run.sourceSessionId,undefined);
        assert.equal(run.resumeFromRunId,undefined);
        assert.notEqual(run.sessionId,driver.records[i].sessionId);
        for(const expected of [goal,text,memory,'默认只给最终正文','原授权不转移','不追问是否采用'])
          assert(run.prompt?.includes(expected),label+' '+expected);
        assert.doesNotMatch(run.prompt!,/无关项目草稿|另一个项目的私有目标/);
        driver.emit(run.runId,{status:'running',step:{label:'任务执行'}});
        driver.emit(run.runId,{status:'running',step:{label:'核对第 '+i+' 处安排'}});
        await api.flushRuntime();
        const d=await read();
        assert.equal(d.sessions[session].runtime?.handedOffTo,next.sessionId);
        assert.equal(d.sessions[session].linkedAsHistory,true);
        assert.equal(d.sessions[next.sessionId!].runtime?.predecessorSessionId,session);
        assert(!d.sessions[next.sessionId!].runtime?.automaticHandoff);
        assert.equal(d.sessions[next.sessionId!].runtime?.connection.tool,tool);
        assert(!d.tasks[taskId].completion);
        assert(!currentRelayReply(d,taskId));
        const stream=taskExecutionStream(buildProjectBranches(d).find(b=>b.taskId===taskId)!);
        assert.equal(stream.agentId,to,label);
        assert.equal(stream.tool,tool,label);
        assert.deepEqual(stream.steps.map(s=>s.label),['核对第 '+i+' 处安排']);
        const events=projectSpaceTaskActivity(d,taskId);
        const prior=events.find(e=>e.kind==='reply'&&e.body===text);
        assert.equal(prior?.agentId,from);
        assert.equal(prior?.tool,originalTool);
        assert(!events.some(e=>e.kind==='progress'&&e.title==='任务执行'));
        const back=await api.handoffSession(next.sessionId!,from);
        assert(back.ok,label+' return '+back.message);
        assert.equal(driver.records.length,i+3);
        assert.equal(driver.records.at(-1)?.connectionId,'test-'+from);
        assert(driver.records.at(-1)?.prompt?.includes(text));
        session=back.sessionId!;
        seen.add(label);
      }
      assert.equal(new Set(driver.records.map(r=>r.sessionId)).size,driver.records.length);
    }finally{api.dispose();}
  }
  assert.equal(seen.size,56);
  console.log('Passed 56 directed handoffs plus 56 running returns across six tools and two named profiles.');
}

async function race(){
  const {api,start,driver,profiles,read}=await project();
  try{
    const session=await start();
    const [one,other,same]=await Promise.all([
      api.handoffSession(session,'claude'),api.handoffSession(session,'hermes'),api.handoffSession(session,'claude'),
    ]);
    assert(one.ok,one.message);
    assert.deepEqual(same,one);
    assert.equal(other.ok,false,'a different selection must not share the pending success');
    assert.equal((await api.handoffSession(session,'hermes')).ok,false,'an old drawer must not accept a different target');
    assert((await api.handoffSession(session,'claude')).ok);
    assert.equal(driver.records.length,2);
    assert.equal(driver.records.at(-1)?.agentId,'claude');
    const back=await api.handoffSession(one.sessionId!,'custom-writer');
    assert(back.ok,back.message);
    assert.equal((await api.handoffSession(session,'claude')).ok,false,'the target has already handed off');
    const stable=await read();
    profiles.splice(profiles.findIndex(p=>p.id==='antigravity'),1);
    assert.equal((await api.handoffSession(back.sessionId!,'antigravity')).ok,false);
    assert.deepEqual((await read()).sessions[back.sessionId!],stable.sessions[back.sessionId!]);
    assert.equal(driver.records.length,3);
  }finally{api.dispose();}
}

async function interrupted(stage:'before'|'list'|'stop'|'prepare'|'request'|'wrong-tool'){
  const {api,start,driver,base,read,projectId,taskId,profiles}=await project();
  try{
    const id=await start();
    const t=profiles.find(p=>p.id==='hermes')!;
    const transport:RuntimeDriver=driver;
    const control=transport.control.bind(driver),list=transport.listRuns!.bind(driver);
    let stops=0;
    if(stage==='before')t.capabilities.dispatch=false;
    if(stage==='wrong-tool')t.tool='codex';
    if(stage==='list'||stage==='request')transport.listRuns=async()=>{
      if(stage==='list')t.profileRevision='another-profile';
      else{
        driver.emit(driver.records[0].runId,{status:'waiting_permission',request:{kind:'permission',id:'only',prompt:'读取文件'}});
        await api.flushRuntime();
      }
      return list();
    };
    transport.control=async(run,action,payload)=>{
      if(action==='stop'){
        stops++;
        if(stage==='stop')profiles.splice(profiles.indexOf(t),1);
      }
      return control(run,action,payload);
    };
    if(stage==='prepare'){
      base.mutateRuntimeProject(projectId,d=>{d.tasks[taskId].attachments=[{id:'a',name:'a.txt',type:'text/plain',size:2}];});
      transport.prepareAttachments=async()=>{
        t.profileRevision='new-account';
        return [{id:'a',name:'a.txt',path:'/test/a.txt'}];
      };
    }
    const result=await api.handoffSession(id,'hermes');
    assert.equal(result.ok,false,stage+' '+result.message);
    assert.equal(stops,stage==='stop'||stage==='prepare'?1:0,stage);
    assert.equal(driver.records.length,1,stage);
    const original=(await read()).sessions[id];
    assert(!original.linkedAsHistory && !original.runtime!.handedOffTo,stage);
    if(stage==='request')assert.equal(original.runtime?.request?.id,'only');
  }finally{api.dispose();}
}

async function parallel(){
  const {api,driver,view,read,taskId,projectId,assign,phase,decide,evaluate}=await project();
  try{
    const launched=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert(launched.ok,launched.message);
    await assign();await phase('nodes');
    const [lead,peer]=(await view()).rows;
    // Only an empty, normally completed turn leaves the choice to the review.
    driver.reply(1,'');
    driver.reply(2,'容量依据');
    await phase('reviewing');
    assert(!(await api.handoffSession(lead.session!.id,'custom-writer')).ok);
    const roster=(await read()).tasks[taskId].routing!.pool;
    const agent='A'+(roster.findIndex(a=>a.id==='custom-writer')+1);
    await decide({overall:'重新核对预算',assessments:[full(2)],redispatch:[{source:1,agent,instruction:'补足报价'}]});
    await phase('nodes');
    const active=await view();
    assert.equal(active.rows[0].member.agentId,'custom-writer');
    assert.equal(active.rows[0].member.id,lead.member.id);
    assert.equal(active.group.coordinatorId,'codex');
    assert.equal(active.rows[1].session!.id,peer.session!.id);
    assert.equal(driver.records[3].connectionId,'test-custom-writer');
    assert.match(driver.records[3].prompt!,/核算独立预算/);
    assert.doesNotMatch(driver.records[3].prompt!,/容量依据/);
    driver.reply(3,'预算依据');
    await evaluate([full(1)]);await phase('delivery');
    const merge=(await view()).merge!;
    assert.equal(merge.id,launched.sessionId);
    assert(!(await api.handoffSession(merge.id,'workbuddy')).ok);
    assert.equal(driver.records.length,4);
    for(const term of ['容量依据','预算依据','默认只给最终正文'])assert(driver.turns.at(-1)!.prompt.includes(term),term);
    driver.reply(0,'合并后的正文');
    await api.flushRuntime();
    assert.equal(currentRelayReply(await read(),taskId)?.round.reply,'合并后的正文');
  }finally{api.dispose();}
}

async function namedCoordinator(){
  const {api,driver,group,send,assign,phase,view,evaluate}=await project();
  try{
    const launch=await send({...group,plan:{...group.plan,coordinatorId:'custom-writer'}});
    assert(launch.ok,launch.message);
    await assign();await phase('nodes');
    const [first,second]=(await view()).rows;
    driver.emit('run-2',quota);
    await until(async()=>driver.records.length===4,'同协议下仍需使用原主 Agent 的指定连接接手');
    await phase('nodes');
    const current=await view();
    assert.equal(current.group.coordinatorId,'custom-writer');
    assert.equal(current.rows[0].member.id,first.member.id);
    assert.equal(current.rows[1].member.sessionId,second.member.sessionId);
    assert.equal(driver.records[3].connectionId,'test-custom-writer');
    assert.equal(driver.records[3].agentId,driver.records[0].agentId);
    assert.notEqual(driver.records[3].sessionId,driver.records[0].sessionId);
    assert.equal(driver.turns.length,0);
    driver.reply(2,'容量凭证');driver.reply(3,'预算凭证');
    await evaluate([full(1),full(2)]);await phase('delivery');
    assert.equal((await view()).merge?.id,launch.sessionId);
    assert.match(driver.turns.at(-1)!.prompt,/预算凭证.*容量凭证/);
  }finally{api.dispose();}
}

async function explicitChoice(){
  const {api,driver,projectId,taskId,read}=await project();
  try{
    const original=await api.dispatchProjectTask(projectId,taskId,'hermes',undefined,false,undefined,'single');
    assert(original.ok,original.message);
    const stale=await api.dispatchProjectTask(projectId,taskId,'claude',undefined,false,undefined,'single');
    assert.equal(stale.ok,false);
    const next=await api.handoffSession(original.sessionId!,'codex');
    assert(next.ok,next.message);
    const route=(await read()).tasks[taskId].routing!;
    assert.equal(route.mode,'single');
    assert.equal(route.handoffDisabled,true);
    assert.deepEqual(route.pool.map(p=>p.id),['codex']);
    driver.emit('run-2',quota);
    await api.flushRuntime();
    await api.syncRuntime();
    await new Promise(resolve=>setTimeout(resolve,320));
    assert.equal(driver.records.length,2,'a manual choice cannot silently revert to automatic failover');
  }finally{api.dispose();}
}

async function wrongReceipt(){
  const {api,driver,start,read}=await project();
  try{
    const id=await start();
    const run=driver.run.bind(driver);
    driver.run=async input=>({...await run(input),agentId:'custom-editor'});
    const result=await api.handoffSession(id,'antigravity');
    assert.equal(result.ok,false,'the right tool with a wrong named identity is not acceptance');
    assert.notEqual((await read()).sessions[result.sessionId!].dispatchPhase,'acknowledged');
    assert.equal(driver.records.length,2);
  }finally{api.dispose();}
}

async function rejected(){
  const {api,driver,start,read}=await project();
  try{
    const original=await start();
    driver.reply(0,'第一版内容');
    await api.flushRuntime();
    driver.reject.add('workbuddy');
    const declined=await api.handoffSession(original,'workbuddy');
    assert(!declined.ok);
    assert.equal((await read()).sessions[declined.sessionId!].dispatchPhase,'rejected');
    const retry=await api.handoffSession(declined.sessionId!,'claude');
    assert(retry.ok,retry.message);
    assert.equal(driver.records.length,3);
    assert.match(driver.records[2].prompt!,/第一版内容/);
  }finally{api.dispose();}
}

async function run(){
  const defaults=agents.map(([agentId,tool])=>({agentId,tool,connectionId:'app-'+agentId,projectPath:'/x',capabilities:{dispatch:true}}));
  const terminal=(['cursor','opencode'] as const).map(tool=>({agentId:tool,tool,connectionId:'app-'+tool,projectPath:'/x',capabilities:{dispatch:false}}));
  const all=[...defaults,...terminal];
  assert.deepEqual(dispatchableProfiles(all,all),defaults);
  const saved={...defaults[2],capabilities:undefined};
  assert.deepEqual(dispatchableProfiles([saved],defaults),[saved]);
  assert.deepEqual(dispatchableProfiles([saved],terminal),[]);
  assert.deepEqual(dispatchableProfiles([{...saved,capabilities:{dispatch:false}}],defaults),[]);
  await pairs();
  await race();
  await parallel();
  await namedCoordinator();
  await explicitChoice();
  await wrongReceipt();
  await rejected();
  for(const stage of ['before','list','stop','prepare','request','wrong-tool'] as const)await interrupted(stage);
  console.log('Connected handoff guards passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
