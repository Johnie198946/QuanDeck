import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeService } from '../agent-bridge.mjs';
import { detectWorkBuddy, probeWorkBuddy, workBuddyInvocation } from './workbuddy.mjs';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRuntimeDriver } from './driver.mjs';

test('WorkBuddy opens the detected desktop app without passing a prompt or claiming execution', async () => {
  let app = { app: '/Applications/WorkBuddy.app', version: '5.11.3' };
  const launches = [];
  const service = createBridgeService({
    platform: 'darwin',
    detectWorkBuddy: async () => app,
    openWorkBuddy: async (...args) => launches.push(args),
    findBinary: async () => null,
    validDirectory: async () => '/verified/project',
  });
  try {
    const { tools } = await service.tools();
    assert.equal(tools.find(tool => tool.tool === 'workbuddy')?.version, '5.11.3');
    const receipt = await service.test({ tool: 'workbuddy', projectPath: '/project' });
    assert.equal(receipt.projectPath, '/verified/project');
    assert.equal(receipt.desktopVersion, '5.11.3');
    assert.equal(receipt.discussionOpen, true);
    assert.equal(receipt.login, 'unknown');
    assert.ok(Object.values(receipt.capabilities).every(value => value === false));
    assert.deepEqual(launches, []);
    const result = await service.discuss({ connectionId: receipt.connectionId });
    assert.equal(result.status, 'opened');
    assert.equal(result.needsPaste, true);
    assert.deepEqual(launches, [[app.app]]);
    app = null;
    await assert.rejects(service.discuss({ connectionId: receipt.connectionId }), /未找到可用的 WorkBuddy/);
    assert.equal(launches.length, 1);
  } finally {
    await service.runtime.close();
  }
});

test('absence of a WorkBuddy CLI on Windows returns no connection', async () => {
  assert.equal(await detectWorkBuddy({ platform: 'win32', env:{}, home:'/missing' }), null);
});

const connection = { tool: 'workbuddy', binary: '/Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy', projectPath: process.cwd(), connectionId: 'workbuddy' };
const streamPeer = `
let permissionSession;
require('node:readline').createInterface({input:process.stdin}).on('line', body => {
  const packet = JSON.parse(body);
  if (packet.type === 'control_response') {
    const decision=packet.response.response;
    process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,session_id:permissionSession,
      result:decision.allowed && decision.updatedInput.file_path==='receipt.txt' ? 'read approved' : 'read declined'})+'\\n');
    return;
  }
  const text = packet.message.content[0].text;
  const session_id = process.argv.at(-1);
  const frame = event => process.stdout.write(JSON.stringify({ session_id, ...event })+'\\n');
  frame({type:'system',subtype:'init',permissionMode:text.includes('mismatched approval') ? 'bypassPermissions' : process.argv[1]});
  frame({type:'result',is_error:false,subtype:'success',result:'prior history'});
  frame({type:'user',message:packet.message});
  if (text.includes('request read permission')) {
    permissionSession=session_id;
    frame({type:'control_request',session_id:undefined,request_id:'read-once',request:{subtype:'can_use_tool',tool_name:'Read',input:{file_path:'receipt.txt'}}});
    return;
  }
  if (text.includes('hold pending')) return setInterval(() => {}, 1000);
  if (text.includes('simulate login error')) {
    frame({type:'assistant',message:{content:[{type:'text',text:'Please log in'}]}});
    frame({type:'result',is_error:true,subtype:'error_during_execution',errors:['Authentication required']});
    return;
  }
  if (text.includes('simulate tool call')) frame({type:'assistant',message:{content:[{type:'tool_use',name:'Read',id:'tool-1'}]}});
  const reply = text.match(/QD-[a-z0-9-]+/)?.[0] || text;
  frame({type:'result',is_error:false,subtype:'success',result:reply,usage:{total_tokens:200},_meta:{'codebuddy.ai/turnUsage':{scope:'turn',kind:'snapshot',total:{usage:{input_tokens:5,output_tokens:7}}}}});
});
`;
function fixture(calls) {
  return (binary,args,options) => {
    calls.push({args, options, binary});
    const index = args.findIndex(arg => arg === '--resume' || arg === '--session-id');
    return spawn(process.execPath,['-e',streamPeer,args[args.indexOf('--permission-mode')+1],args[index+1]],options);
  };
}

test('WorkBuddy dispatch acknowledges actual source input, receives results and resumes its original session', async () => {
  const calls = [], events = new EventEmitter();
  const runtime = createRuntimeDriver({getConnection:() => connection,spawnProcess:fixture(calls)});
  runtime.subscribe(event => {
    if (event.reply) events.emit('reply',event.reply);
    if (event.status === 'failed') events.emit('failed-turn',event.error);
  });
  try {
    const first = once(events,'reply');
    const record = await runtime.run({connectionId:connection.connectionId,dispatchId:'workbuddy-run',prompt:'simulate tool call'});
    assert.equal(record.acceptance,'acknowledged');
    assert.equal((await first)[0].text,'simulate tool call');
    assert.equal(runtime.read(record.runId).tokens,12);
    assert(runtime.read(record.runId).events.some(event => event.step?.label === 'Read'));
    const second = once(events,'reply');
    await runtime.control(record.runId,'reply',{prompt:'return next reply'});
    assert.equal((await second)[0].text,'return next reply');
    assert.equal(runtime.read(record.runId).tokens,24);
    assert.equal(calls[1].args[calls[1].args.indexOf('--resume')+1],record.sessionId);
    const failed = once(events,'failed-turn');
    await runtime.control(record.runId,'reply',{prompt:'simulate login error'});
    assert.match((await failed)[0],/登录/);
    assert.equal(runtime.read(record.runId).stoppedConfirmed,true);
    assert.equal(runtime.read(record.runId).lastReply,'return next reply');
    assert(calls.every(call => call.options.env.CODEBUDDY_FORCE_LITE_WB_BUNDLE === '1' &&
      call.args.includes('--print') && !call.args.includes('--dangerously-skip-permissions') && call.options.cwd === process.cwd()));
    await runtime.control(record.runId,'stop');
    await runtime.control(record.runId,'resume',{prompt:'hold pending'});
    assert.equal((await runtime.control(record.runId,'cancel')).status,'cancelled');
    assert.equal(calls.at(-1).args[calls.at(-1).args.indexOf('--resume')+1],record.sessionId);
  } finally { await runtime.close(); }
});

test('only an owned final WorkBuddy child exit diagnostic restores a missing stop receipt', async () => {
  const exited = {runId:'stopped',sessionId:'original',sequence:3,status:'failed',diagnostic:'WorkBuddy 已退出，未交回完整成果'};
  const prior = {runId:exited.runId,sessionId:exited.sessionId,dispatchId:'prior',projectId:'project',taskId:'task',
    connectionId:connection.connectionId,protocol:'workbuddy-stream',purpose:'execution',status:'failed',
    acceptedAt:new Date().toISOString(),acceptance:'acknowledged',sequence:3,stoppedConfirmed:false,events:[exited]};
  for (const evidence of [prior,{...prior,events:[{...exited,diagnostic:'网络超时'}]},
    {...prior,resumePending:true},{...prior,sequence:4},{...prior,adopted:true}]) {
    const runtime=createRuntimeDriver({getConnection:()=>connection,initialRuns:[evidence],spawnProcess:fixture([])});
    try { assert.equal(runtime.read(exited.runId).stoppedConfirmed,evidence===prior); }
    finally { await runtime.close(); }
  }
});

test('an in-turn WorkBuddy permission can be answered once on its live input pipe', async () => {
  const runtime = createRuntimeDriver({ getConnection:() => connection, spawnProcess:fixture([]) });
  const events = new EventEmitter();
  runtime.subscribe(e => { if (e.request) events.emit('request', e.request); if (e.reply) events.emit('reply', e.reply); });
  try {
    const waiting = once(events,'request');
    const run = await runtime.run({connectionId:connection.connectionId, dispatchId:'wb-permission', prompt:'request read permission'});
    const [request] = await waiting;
    assert.equal(runtime.read(run.runId).status, 'waiting_permission');
    const completed = once(events,'reply');
    await runtime.control(run.runId,'reply',{requestId:request.id, requestToken:request.token, decision:'allowed-once'});
    assert.equal((await completed)[0].text, 'read approved');
    await assert.rejects(runtime.control(run.runId,'reply',{requestId:request.id,requestToken:request.token,decision:'allowed-once'}), /已更新|已过期/);
  } finally { await runtime.close(); }
});

test('WorkBuddy model probe uses its real result, a disposable empty workspace and disabled tools', async () => {
  const calls = [];
  const result = await probeWorkBuddy(connection,{spawnProcess:fixture(calls)});
  assert.match(result.text,/^QD-/);
  assert.notEqual(calls[0].options.cwd,connection.projectPath);
  assert.equal(calls[0].args[calls[0].args.indexOf('--tools')+1],'');
  assert(calls[0].args.includes('--strict-mcp-config'));
  assert(calls[0].args.includes('--no-session-persistence'));
});

test('detects a verified standalone npm CLI, even without a WorkBuddy desktop app', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(),'workbuddy-npm-'));
  const root = path.join(home, 'Library/Application Support/QuanDeck/tools/workbuddy-cli/node_modules/@tencent-ai/codebuddy-code');
  const manifest = path.join(root, 'package.json'), binary = path.join(root,'bin/codebuddy');
  try {
    await mkdir(path.dirname(binary), {recursive:true});
    await writeFile(binary, '#!/usr/bin/env node\n');
    await writeFile(manifest, JSON.stringify({name:'other-cli',bin:{codebuddy:'./bin/codebuddy'}}));
    const options = {platform:'darwin',env:{},home,apps:[],searchDirs:[]};
    assert.equal(await detectWorkBuddy(options),null);
    await writeFile(manifest, JSON.stringify({name:'@tencent-ai/codebuddy-code',version:'2.188.1',bin:{codebuddy:'./bin/codebuddy'}}));
    const detected = await detectWorkBuddy(options);
    assert.equal(detected.cliVersion,'2.188.1');
    assert.equal(detected.loginBinary,detected.binary);
    assert.match(detected.binary,/codebuddy-code[\\/]bin[\\/]codebuddy$/);
    assert.equal(workBuddyInvocation(detected, ['--version']).env.CODEBUDDY_FORCE_LITE_WB_BUNDLE,'0');
  } finally { await rm(home,{recursive:true,force:true}); }
});

test('one-click setup installs once, waits for authorization and verifies before returning the binding', async () => {
  const { connectWorkBuddy } = await import('../agent-bridge.mjs');
  const stages = [];
  let installations = 0, probes = 0, authorizations = 0;
  const receipt = {connectionId:'workbuddy-setup', status:'ready', capabilities:{dispatch:true}};
  const service = {
    test: async () => receipt,
    probe: async () => ++probes === 1 ? {status:'failed',code:'login'} : {status:'connected'},
  };
  const options = {
    signal:new AbortController().signal,
    discover:async () => installations ? {loginBinary:'/vendor/cli'} : null,
    install:async () => { installations++; },
    authorize:async (binary, _cwd, {onWaiting}) => { assert.equal(binary,'/vendor/cli'); onWaiting(); authorizations++; },
    onStage:stage => stages.push(stage),
  };
  const result = await connectWorkBuddy(service, '/empty', options);
  assert.equal(result.connectionId, receipt.connectionId);
  assert.equal(result.login, 'signed_in');
  assert.deepEqual(stages,['installing','checking','authorizing','waiting','checking']);
  assert.equal(authorizations,1);
  await connectWorkBuddy(service, '/empty', options);
  assert.equal(installations,1);
  assert.equal(authorizations,1);
  await assert.rejects(connectWorkBuddy({...service,probe:async()=>({status:'failed',message:'模型暂不可用'})},'/empty',options), /模型暂不可用/);
});

test('WorkBuddy uses its own saved native mode on the next turn and keeps pending decisions live', async () => {
  let preference = 'manual';
  const calls = [], events = new EventEmitter();
  const runtime = createRuntimeDriver({
    getConnection: () => connection, spawnProcess: fixture(calls),
    getCodexApprovalMode: () => 'full',
    getAgentApprovalMode: tool => { assert.equal(tool,'workbuddy'); return preference; },
  });
  runtime.subscribe(e => { if (e.request) events.emit('ask', e.request); if (e.reply) events.emit('reply', e.reply); });
  try {
    const waiting = once(events,'ask');
    const run = await runtime.run({connectionId: connection.connectionId, dispatchId:'native-wb', prompt:'request read permission', approvalMode:'full'});
    const [request] = await waiting;
    const modeArg = call => call.args[call.args.indexOf('--permission-mode') + 1];
    assert.equal(modeArg(calls[0]), 'default');
    preference = 'ai';
    assert.deepEqual(runtime.listPendingPermissionRuns()[0].pendingPermissions, [request]);
    await assert.rejects(runtime.control(run.runId,'reply',{prompt:'continue'}), /授权或问题/);
    const denied = once(events,'reply');
    await runtime.control(run.runId,'reply',{requestId:request.id,requestToken:request.token,decision:'rejected'});
    assert.equal((await denied)[0].text, 'read declined');
    assert.deepEqual(runtime.listPendingPermissionRuns(), []);
    for (const [selected, native] of [['ai','auto'], ['full','bypassPermissions'], ['manual','default']]) {
      preference = selected;
      const reply = once(events,'reply');
      await runtime.control(run.runId, 'reply', {prompt:'next turn'});
      await reply;
      assert.equal(modeArg(calls.at(-1)), native);
      assert(calls.at(-1).args.includes(run.sessionId));
    }
    await assert.rejects(runtime.control(run.runId,'reply',{prompt:'mismatched approval'}), /授权方式/);
  } finally { await runtime.close(); }
});

test('user chat reuses an empty WorkBuddy input pipe, requires source echo and resumes with the saved approval mode',async t=>{
  const row={...connection,binary:process.execPath,protocol:'workbuddy-stream'};
  const calls=[],events=[],decisions=[];
  let mode='manual';
  const runtime=createRuntimeDriver({getConnection:()=>row,spawnProcess:fixture(calls),getAgentApprovalMode:()=>mode});
  t.after(()=>runtime.close());
  const message=(prompt,requestId)=>runtime.assist({tool:'workbuddy',connectionId:row.connectionId,kind:'note-question',
    agentRelay:true,projectId:'personal-knowledge',requestId,prompt,reportSentPrompt:true,timeoutMs:30000,
    noteThread:{noteId:'trip',selectionSession:true,channel:'travel-dialogue'}},e=>events.push(e),{
    askAgentPermission:async request=>{decisions.push(request);return 0},
  });
  await runtime.prepareTravelIdeas(row.connectionId,'dialogue');
  assert.equal(calls.length,1);
  assert.deepEqual(events,[]);
  const first=await message('request read permission','wb-note-1');
  assert.equal(calls.length,1);
  assert.equal(first.output.answer,'read approved');
  assert.equal(first.toolPolicy,'agent-defaults');
  assert.ok(events.some(e=>e.sentPrompt==='request read permission'));
  assert.doesNotMatch(JSON.stringify(events),/prior history/);
  assert.equal(decisions.length,1);
  assert.match(decisions[0].summary,/receipt.txt/);
  mode='full';
  const next=await message('hello','wb-note-2');
  assert.equal(calls.length,2);
  assert.ok(calls[1].args.includes('--resume'));
  assert.ok(calls[1].args.includes('bypassPermissions'));
  assert.equal(next.sourceSessionId,first.sourceSessionId);
  assert.equal(next.contextPolicy,'resumed-agent-session');
  assert.equal(next.output.answer,'hello');
  assert.equal(next.actualTokens,12);
  await assert.rejects(message('simulate login error','wb-note-3'),e=>e.incident==='login'&&/身份验证/.test(e.message));
  assert.equal(calls.length,3);
});


test('a failed WorkBuddy node releases its idle adapter after the child exit receipt',async t=>{
  const projectPath=await mkdtemp(path.join(os.tmpdir(),'qd-wb-release-'));
  const calls=[],events=new EventEmitter();
  const runtime=createRuntimeDriver({getConnection:()=>({...connection,projectPath}),spawnProcess:fixture(calls)});
  t.after(async()=>{await runtime.close();await rm(projectPath,{recursive:true,force:true});});
  runtime.subscribe(e=>{if(e.status==='failed')events.emit('failure',e);});
  const failed=once(events,'failure');
  const run=await runtime.run({connectionId:connection.connectionId,projectId:'meeting',taskId:'venue',
    purpose:'execution',relay:true,parallelGroupId:'team-'+'1'.repeat(36),workItemId:'part-'+'2'.repeat(36),
    agentId:'workbuddy',dispatchId:'wb-node',prompt:'simulate login error'});
  assert.equal((await failed)[0].stoppedConfirmed,true);
  const ref={projectId:'meeting',taskId:'venue',groupId:run.parallelGroupId,memberId:run.workItemId,
    runId:run.runId,dispatchId:'wb-node'};
  await runtime.releaseNode(ref);
  await runtime.releaseNode(ref);
  assert.equal(calls.length,1);
  assert.equal(runtime.read(run.runId).nodeReleased,true);
  assert.deepEqual(runtime.read(run.runId).events,[]);
  await assert.rejects(runtime.control(run.runId,'resume'),/分工/);
});
