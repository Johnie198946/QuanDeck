import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {EventEmitter,once} from 'node:events';
import {mkdtemp,realpath,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createBridgeService} from '../agent-bridge.mjs';
import {createAgentApprovalSettings} from './agent-approval-settings.mjs';

function fakeAgy() {
  const send = frame => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...frame})+'\n');
  let pending;
  const mode=process.env.QD_TEST_MODE, sid='agy-source-'+process.pid;
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
    const {id,method,params,result}=JSON.parse(line);
    const respond=result=>send({id,result});
    if(method==='initialize') return respond({protocolVersion:1,agentInfo:{name:mode==='wrong'?'other':'Antigravity ACP Server',version:'1.2.3'},
      agentCapabilities:{loadSession:true,_meta:{antigravity:{turnUsage:true}}}});
    if(method==='session/new' || method==='session/load'){
      if (mode==='login') return send({id,error:{code:-32000,message:'authentication required'}});
      if (method==='session/load') send({method:'session/update',params:{sessionId:params.sessionId,
        update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'old replay'}}}});
      return respond({sessionId:params.sessionId || sid,models:{currentModelId:'model-from-source'}});
    }
    if (!method && pending && id==='choice') {
      pending(JSON.stringify(result.outcome));
      pending=null;
    }
    if (method!=='session/prompt') return;
    const text=params.prompt[0].text;
    const chunk=(text,sessionUpdate='agent_message_chunk',sessionId=params.sessionId)=>
      send({method:'session/update',params:{sessionId,update:{sessionUpdate,content:{type:'text',text}}}});
    const finish=text=>{chunk(text);respond({stopReason:'end_turn',usage:{totalTokens:13}});};
    chunk('foreign','agent_message_chunk','someone-else');
    chunk('hidden','agent_thought_chunk');
    if(mode==='quota'){
      const notice='⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 1h4m30s.';
      if(text.endsWith('cite'))return finish('以下为故障提示示例：'+notice);
      chunk('\n⚠ Individual quo');
      return finish(notice.slice('⚠ Individual quo'.length)+'\n');
    }
    if(text.includes('Connection test from QuanDeck'))return finish(mode==='bad'?'bad':'{"reply":"hello"}');
    if (text.endsWith('permission')) {
      pending=finish;
      return send({id:'choice',method:'session/request_permission',params:{sessionId:params.sessionId,
        toolCall:{title:'Read report',rawInput:{path:'report.md'}},options:[
          {kind:'allow_once',optionId:'native-once'},{kind:'allow_always',optionId:'native-rule'},
          {kind:'reject_once',optionId:'native-no'},{kind:'unknown',optionId:'unknown'}]}});
    }
    if(text.endsWith('cancel'))return chunk('start');
    if(text.endsWith('continue'))return finish(params.sessionId);
    chunk('ha');finish('ha');
  });
}

async function fixture(t,mode='ok',getAgentApprovalMode) {
  const projectPath=await realpath(await mkdtemp(join(tmpdir(),'qd-agy-')));
  const calls=[], bus=new EventEmitter(), events=[];
  const service=createBridgeService({getAgentApprovalMode,dshModelDirectory:join(projectPath,'config'),spawnProcess(_binary,args,options) {
    calls.push({args,cwd:options.cwd});
    return spawn(process.execPath,['-e','('+fakeAgy.toString()+')()'],{...options,env:{...options.env,QD_TEST_MODE:mode}});
  }});
  service.runtime.subscribe(event=>{
    events.push(event);
    if (event.request) bus.emit('request',event.request);
    if (event.reply) bus.emit('reply',event.reply);
  });
  t.after(async()=>{await service.runtime.close();await rm(projectPath,{recursive:true,force:true});});
  const tool='antigravity';
  const connect=()=>service.test({tool,binary:process.execPath,projectPath});
  const probe=connectionId=>service.probe({connectionId,tool,requestId:'test-probe'});
  return {connect,probe,service,calls,events,bus,projectPath};
}

test('Antigravity uses the shared choice only on user turns, including a return to manual in the same task and note',async t=>{
  const values=new Map();
  const settings=createAgentApprovalSettings({read:key=>values.get(key),write:(key,value)=>values.set(key,value)});
  settings.setAll('full');
  const {connect,service,bus,calls,probe}=await fixture(t,'ok',settings.selected);
  const {connectionId,tool}=await connect();
  await probe(connectionId);
  const full=call=>call.args.includes('--dangerously-skip-permissions');
  assert(!calls.some(full),'connection and model checks stay unprivileged');
  const reply=once(bus,'reply');
  const run=await service.runtime.run({connectionId,dispatchId:'global',prompt:'repeat',approvalMode:'manual'});
  await reply;
  assert(full(calls.at(-1)));
  assert(!full(calls.at(-2)),'the connection check cannot double as a full-access process');
  const ask=requestId=>service.runtime.assist({kind:'note-question',requestId,connectionId,tool,
    agentRelay:true,projectId:'personal-knowledge',noteThread:{noteId:'tools',selectionSession:true},
    prompt:'continue',approvalMode:'full',timeoutMs:5000});
  const note=await ask('note-full');
  assert(full(calls.at(-1)));
  const count=calls.length;
  settings.setAll('manual');
  const resumed=await ask('note-manual');
  assert.equal(resumed.sourceSessionId,note.sourceSessionId);
  assert(calls.length>count && !full(calls.at(-1)),'a full-access process cannot be reused');
  const next=once(bus,'reply');
  await service.runtime.control(run.runId,'reply',{prompt:'continue'});
  assert.equal((await next)[0].text,run.sessionId);
  assert(!full(calls.at(-1)));
  settings.setAll('ai');
  await ask('note-ai');
  assert(!full(calls.at(-1)),'AI mode may never turn into full access');
});

test('agy validates protocol, tests the model in a disposable directory and reports sign-in failures',async t=>{
  const {connect,probe,calls,projectPath}=await fixture(t);
  const connection=await connect();
  assert.equal(connection.protocol,'antigravity-acp');
  assert.equal(connection.cliVersion,'1.2.3');
  for(const key of ['dispatch','resume','usage','permissions']) assert.equal(connection.capabilities[key],true);
  const [a,b]=await Promise.all([probe(connection.connectionId),probe(connection.connectionId)]);
  assert.equal(a.status,'connected');
  assert.deepEqual(a,b);
  assert.match(a.message,/model-from-source/);
  assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.args.join(' ')==='acp --process-per-session'));
  assert.notEqual(calls[1].cwd,projectPath);
  await assert.rejects(stat(calls[1].cwd),{code:'ENOENT'});
  const wrong=await fixture(t,'wrong');
  await assert.rejects(wrong.connect(),/协议/);
  for (const mode of ['login','bad']) {
    const failed=await fixture(t,mode);
    const result=await failed.probe((await failed.connect()).connectionId);
    assert.equal(result.status,'failed');
    if (mode==='login') assert.match(result.message,/agy login/);
  }
});

test('agy standalone quota notice is a failed turn, never a successful task, probe or chat answer', {timeout:15000},async t=>{
  const {connect,probe,service,bus,events}=await fixture(t,'quota');
  const {connectionId,tool}=await connect();
  const result=await probe(connectionId);
  assert.equal(result.status,'failed');
  assert.match(result.message,/可用额度不足/);
  const onFailure=new Promise(resolve=>{
    const off=service.runtime.subscribe(event=>{
      if(event.status==='failed'||event.reply){off();resolve(event);}
    });
  });
  const run=await service.runtime.run({connectionId,dispatchId:'quota-1',relay:true,purpose:'execution',
    projectId:'p',taskId:'t',agentId:tool,parallelGroupId:'team-'+'b'.repeat(36),prompt:'report'});
  const failed=await onFailure;
  assert.equal(failed.runId,run.runId);
  assert.equal(failed.incident?.code,'quota');
  assert(!failed.reply && !failed.turnCompleted && failed.turnInterrupted);
  assert(!events.some(e=>e.reply||e.turnCompleted));
  const chat={kind:'project-chat',requestId:'quota-chat',tool,connectionId,projectId:'p',agentRelay:true,
    noteThread:{noteId:'quota-note'},prompt:'report',timeoutMs:5000};
  await assert.rejects(service.runtime.assist(chat),{code:'SYSTEM_PROVIDER_FAILED',incident:'quota'});
  const normal=once(bus,'reply');
  await service.runtime.run({connectionId,dispatchId:'quote-in-article',prompt:'cite'});
  assert.match((await normal)[0].text,/提示示例.*Individual quota/);
});

test('agy uses the owned output directory, exact public deltas, usage and the same source on resume',async t=>{
  const {connect,service,bus,calls,events,projectPath}=await fixture(t);
  const {connectionId}=await connect();
  const first=once(bus,'reply');
  const input={connectionId,dispatchId:'agy-first',relay:true,purpose:'execution',projectId:'p',
    taskId:'t',agentId:'antigravity',parallelGroupId:'team-'+'a'.repeat(36),prompt:'repeat'};
  const run=await service.runtime.run(input);
  assert.equal(run.taskWorkspace.role,'folder');
  assert.equal(run.taskWorkspace.source,projectPath);
  assert.equal(run.taskWorkspace.directory,calls.at(-1).cwd);
  assert.equal((await first)[0].text,'haha');
  assert.equal(service.runtime.read(run.runId).tokens,13);
  assert.equal(service.runtime.read(run.runId).model,'model-from-source');
  await assert.rejects(service.runtime.run({...input,parallelGroupId:'team-'+'b'.repeat(36)}),/IDEMPOTENCY/);
  await service.runtime.control(run.runId,'stop');
  const answer=once(bus,'reply');
  await service.runtime.control(run.runId,'resume',{prompt:'continue'});
  assert.equal((await answer)[0].text,run.sessionId);
  assert.equal(service.runtime.read(run.runId).tokens,26);
  assert.equal(calls.at(-1).cwd,run.taskWorkspace.directory);
  assert.doesNotMatch(JSON.stringify(events),/foreign|hidden|old replay/);
});

test('agy forwards only offered approval IDs, rejects stale decisions and cancels with stop proof',async t=>{
  const {connect,service,bus,calls}=await fixture(t);
  const {connectionId}=await connect();
  const wait=once(bus,'request');
  const run=await service.runtime.run({connectionId,dispatchId:'agy-choice',prompt:'permission'});
  const [request]=await wait;
  assert.equal(calls.length,2,'one settings test and one checked task process, with live approval callbacks');
  assert.deepEqual(request.permissionOptions.map(o=>o.scope),['once','rule','deny','cancel']);
  const response={requestId:request.id,requestToken:request.token,approvalOptionId:request.permissionOptions[0].id};
  const reply=value=>service.runtime.control(run.runId,'reply',value);
  await assert.rejects(reply({...response,requestToken:'stale'}),/更新/);
  await assert.rejects(reply({...response,approvalOptionId:'not-offered'}),/选项/);
  const next=once(bus,'reply');
  await reply(response);
  assert.deepEqual(JSON.parse((await next)[0].text),{outcome:'selected',optionId:'native-once'});
  assert.deepEqual(service.runtime.listPendingPermissionRuns(),[]);
  const second=await service.runtime.run({connectionId,dispatchId:'agy-cancel',prompt:'cancel'});
  await service.runtime.control(second.runId,'cancel');
  const cancelled=service.runtime.read(second.runId);
  assert.equal(cancelled.status,'cancelled');
  assert.equal(cancelled.stoppedConfirmed,true);
});

test('agy relays user chats with scoped memory, resumed session and explicit approvals, never automatic analysis',async t=>{
  const {configuredAnalysisConnection,configuredRelayConnection,questionAnswer}=await import('../../desktop/app/assistant-protocol.mjs');
  const {connect,service}=await fixture(t);
  const {connectionId,tool}=await connect();
  const rows=[{tool,connectionId}];
  assert.equal(configuredAnalysisConnection(rows,rows),undefined);
  assert.equal(configuredRelayConnection(rows,rows),rows[0]);
  const chat={kind:'project-chat',requestId:'agy-chat',tool,connectionId,projectId:'p',agentRelay:true,
    noteThread:{noteId:'project-note'},prompt:'repeat',timeoutMs:3000};
  const memory=[];
  const options={
    loadProjectMemory:async()=>{memory.push('initial');return {memoryRevision:'v1',sourceNoteIds:[],prompt:'initial memory'};},
    loadProjectUpdates:async(_,version)=>{memory.push(version);return {memoryRevision:'v2',sourceNoteIds:[],prompt:'latest update'};},
  };
  await assert.rejects(service.runtime.assist({kind:'task-decision',requestId:'agy-decision',projectId:'p',tool,
    connectionId,agentRelay:true,prompt:'retired planner',timeoutMs:10000}),{code:'SYSTEM_ADAPTER_UNSUPPORTED'});
  const chatResult=await service.runtime.assist(chat,undefined,options);
  assert.equal(questionAnswer(chat,chatResult),'haha');
  assert.equal(chatResult.actualTokens,13);
  const second={...chat,requestId:'agy-reply',prompt:'continue'};
  const resumed=await service.runtime.assist(second,undefined,options);
  assert.equal(questionAnswer(second,resumed),chatResult.sourceSessionId);
  assert.equal(resumed.contextPolicy,'resumed-agent-session');
  assert.deepEqual(memory,['initial','v1']);
  const note={...chat,requestId:'agy-note',kind:'note-question',noteThread:{noteId:'other',selectionSession:true},prompt:'permission'};
  const response=await service.runtime.assist(note,undefined,{askAgentPermission:async request=>{
    assert.equal(request.tool,tool);
    assert.match(request.summary,/Read report/);
    return request.choices.findIndex(choice=>choice.scope==='deny');
  }});
  assert.notEqual(response.sourceSessionId,chatResult.sourceSessionId);
  assert.deepEqual(JSON.parse(questionAnswer(note,response)),{outcome:'selected',optionId:'native-no'});
  await assert.rejects(service.runtime.assist({...chat,requestId:'agy-background',agentRelay:false}),{code:'SYSTEM_ADAPTER_UNSUPPORTED'});
  assert.equal(service.runtime.listRuns().length,0);
});
