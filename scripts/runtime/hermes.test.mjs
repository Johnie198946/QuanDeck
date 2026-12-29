import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { createBridgeService } from '../agent-bridge.mjs';

const peer = `
let buffer = '', waiting;
const send = frame => process.stdout.write(JSON.stringify({jsonrpc:'2.0', ...frame})+'\\n');
process.stdin.on('data', data => {
  buffer += data;
  let newline;
  while ((newline = buffer.indexOf('\\n')) >= 0) {
    const {id,method,params,result} = JSON.parse(buffer.slice(0,newline));
    buffer = buffer.slice(newline+1);
    const reply = result => send({id,result});
    if (!method && id === 'native-approval' && waiting) {
      waiting.update(JSON.stringify(result.outcome));
      send({id:waiting.id,result:{stopReason:'end_turn'}});
      waiting=undefined;
      continue;
    }
    if (method === 'initialize') reply({protocolVersion:1,agentInfo:{name:'hermes-agent'},agentCapabilities:{loadSession:true}});
    if (method === 'session/new') reply({sessionId:'source-hermes'});
    if (method === 'session/load') reply({});
    if (method === 'session/prompt') {
      const text = params.prompt[0].text;
      const update = chunk => send({method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:chunk}}}});
      if (text === 'request permission') {
        waiting = {id,update};
        send({id:'native-approval',method:'session/request_permission',params:{sessionId:params.sessionId,toolCall:{title:'Read receipt',rawInput:{command:'cat receipt.txt'}},options:[
          {optionId:'allow_once',kind:'allow_once'}, {optionId:'allow_always',kind:'allow_always'}, {optionId:'deny',kind:'reject_once'}
        ]}});
        continue;
      }
      update(text.slice(0,3));
      update(text.slice(3));
      update(text);
      reply({stopReason:'end_turn',usage:{totalTokens:14}});
    }
  }
});`;

test('Hermes ACP deduplicates the final replay, reports real turn usage, and resumes the same source', async () => {
  const calls = [];
  const service = createBridgeService({
    spawnProcess(binary, args, options) {
      calls.push(args);
      return spawn(process.execPath, ['-e', peer], options);
    },
  });
  const events = new (await import('node:events')).EventEmitter();
  service.runtime.subscribe(event => { if (event.reply) events.emit('reply', event.reply); });
  try {
    const connection = await service.test({tool:'hermes',binary:process.execPath,projectPath:process.cwd()});
    assert.equal(connection.protocol,'hermes-acp');
    assert.equal(connection.capabilities.resume,true);
    const first = once(events,'reply');
    const run = await service.runtime.run({connectionId:connection.connectionId,dispatchId:'hermes-fixture',prompt:'first answer'});
    assert.equal(run.acceptance,'acknowledged');
    assert.equal((await first)[0].text,'first answer');
    assert.equal(service.runtime.read(run.runId).tokens,14);
    await service.runtime.control(run.runId,'stop');
    const second = once(events,'reply');
    await service.runtime.control(run.runId,'resume',{prompt:'second answer'});
    assert.equal((await second)[0].text,'second answer');
    assert.equal(service.runtime.read(run.runId).sessionId,'source-hermes');
    assert.equal(service.runtime.read(run.runId).tokens,28);
    assert(calls.every(args => args.length === 1 && args[0] === 'acp'));
  } finally {
    await service.runtime.close();
  }
});

test('Hermes ACP waits for the source-scoped single-use decision from settings', async () => {
  const service = createBridgeService({spawnProcess: (_binary, _args, options) => spawn(process.execPath,['-e',peer],options)});
  const events = new (await import('node:events')).EventEmitter();
  service.runtime.subscribe(event => { if (event.request) events.emit('request', event.request); if (event.reply) events.emit('reply', event.reply); });
  try {
    const connection = await service.test({tool:'hermes',binary:process.execPath,projectPath:process.cwd()});
    const waiting = once(events,'request');
    const run = await service.runtime.run({connectionId:connection.connectionId, dispatchId:'hermes-permission', prompt:'request permission'});
    const [request] = await waiting;
    assert.equal(connection.capabilities.permissions, true);
    assert.deepEqual(request.permissionOptions.map(option => option.scope), ['once','deny','cancel']);
    assert.equal(service.runtime.listPendingPermissionRuns()[0].pendingPermissions[0].token,request.token);
    const response = once(events,'reply');
    await service.runtime.control(run.runId,'reply',{requestId:request.id,requestToken:request.token,decision:'allowed-once'});
    assert.deepEqual(JSON.parse((await response)[0].text), {outcome:'selected',optionId:'allow_once'});
    assert.deepEqual(service.runtime.listPendingPermissionRuns(),[]);
  } finally { await service.runtime.close(); }
});

test('Hermes uses its advertised session edit mode and restores approval when the conversation is resumed', async () => {
  const {openAcpSession}=await import('./acp.mjs');
  const connection={tool:'hermes',projectPath:process.cwd()};
  const changes=[];
  let currentModeId='default';
  const rpc={canLoadSession:true,call:async(method,params)=>{
    if(method==='session/set_mode'){
      changes.push(params);
      currentModeId=params.modeId;
      return {};
    }
    return {sessionId:'sample',modes:{currentModeId,availableModes:[{id:'default'},{id:'dont_ask'}]}};
  }};
  await openAcpSession(rpc,connection,undefined,'full');
  await openAcpSession(rpc,connection,'sample','full');
  await openAcpSession(rpc,connection,'sample','manual');
  assert.deepEqual(changes,[{sessionId:'sample',modeId:'dont_ask'},{sessionId:'sample',modeId:'default'}]);
  currentModeId='accept_edits';
  await openAcpSession(rpc,connection,'sample',undefined);
  assert.equal(changes.length,2,'an untouched conversation inherits its source policy');
  const locked={canLoadSession:true,call:async()=>({modes:{currentModeId:'dont_ask',availableModes:[{id:'dont_ask'}]}})};
  await assert.rejects(openAcpSession(locked,connection,'sample','manual'),{notSent:true});
});
