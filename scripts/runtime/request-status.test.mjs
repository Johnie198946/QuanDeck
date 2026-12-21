import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { createRuntimeDriver } from './driver.mjs';

// A silent App Server peer: after an answer it deliberately emits no progress event.
// This reproduces the native UI bug that ordinary fast-finishing fixtures conceal.
async function harness({relay=false, failure, expectFailure=false, modelProvider, reasoningEffort, catalogEntry, onModelFallback}={}) {
  const writes = [];
  let child, onAnswer;
  const driver = createRuntimeDriver({
    onModelFallback,
    ...(relay && {markdownContext:async()=>{throw Error('unrequested vault read')},getCodexBrowserMode: ()=>'ego-lite',findEgoBrowser:()=>{ throw Error('Unexpected browser selection'); }}),
    getConnection: () => ({ connectionId: 'connection', tool: 'codex', binary: '/test/codex', projectPath: '/test/project', model: 'legacy-pin' }),
    spawnProcess() {
      child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      let exited = false;
      child.kill = () => { if (!exited) { exited = true; child.emit('exit', 0); child.emit('close', 0); } };
      child.stdin = new Writable({ write(chunk, _encoding, done) {
        const message = JSON.parse(chunk.toString());
        writes.push(message);
        const error = failure?.(message.method, writes);
        if (error) {
          send({id:message.id, error});
          done();
          return;
        }
        if (message.method === 'initialize') send({ id: message.id, result: {} });
        if (message.method === 'config/read') send({ id: message.id, result: { config: {} } });
        if (message.method === 'account/read') send({ id: message.id, result: { account: {type:'chatgpt'} } });
        if (message.method === 'model/list') send({ id: message.id, result: { data: [catalogEntry ?? {model:'fixture-model', isDefault:true}] } });
        if (message.method === 'thread/start') send({ id: message.id, result: { thread: { id: 'thread' }, model:'agent-model', modelProvider, reasoningEffort } });
        if (message.method === 'turn/start') {
          send({ id: message.id, result: { turn: { id: 'turn' } } });
          send({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } });
        }
        if (message.method === 'turn/interrupt') send({ id: message.id, result: {} });
        if (!message.method) onAnswer?.(message);
        done();
      } });
      child.stdin.on('finish', child.kill);
      return child;
    },
  });
  function send(message) { child.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); }
  const attempt = driver.run({ relay, dispatchId: 'dispatch', connectionId: 'connection', projectId: 'project', taskId: 'task', prompt: 'Create the requested guide' });
  if (expectFailure) {
    try {
      await assert.rejects(attempt);
      return {run:driver.listRuns()[0],writes};
    } finally { await driver.close(); }
  }
  const run = await attempt;
  return {
    driver, writes, child, runId: run.runId,
    read: () => driver.read(run.runId),
    send,
    onAnswer(callback) { onAnswer = callback; },
    request(id, kind = 'permission') { send({ id, method: kind === 'permission' ? 'item/commandExecution/requestApproval' : 'item/tool/requestUserInput', params: { threadId: 'thread', reason: 'Task operation', questions: [{ id: 'choice', question: 'Choose an option' }] } }); },
    answer(id, decision = 'allowed-once') { return driver.control(run.runId, 'reply', { requestId: String(id), decision }); },
    question(id) { return driver.control(run.runId, 'reply', { requestId: String(id), answer: { answers: { choice: { answers: ['A'] } } } }); },
    close: () => driver.close(),
  };
}

const timeout = {code:-32000, message:'workspace routing discovery timed out'};
test('startup corrects only matching, stopped preflight diagnostics without changing the historical event', async () => {
  const incident = {id:'old',status:'open',kind:'failure',code:'unknown_acceptance'};
  const event = {runId:'run',sessionId:'container',status:'failed',sequence:1,stoppedConfirmed:true,incident,
    diagnostic:'源端 account/read 超时，受理结果未知'};
  const run = {...event,dispatchId:'dispatch',connectionId:'connection',acceptance:'rejected',health:{incident},events:[event]};
  for (const override of [{},{acceptance:'unknown'},{acceptedAt:'2026-01-01T04:00:00Z'},{stoppedConfirmed:false},
    {events:[{...event,runId:'other'}]},{events:[{...event,diagnostic:'源端 turn/start 超时，受理结果未知'}]}]) {
    const record = {...run,...override};
    const driver = createRuntimeDriver({getConnection:()=>({connectionId:'connection',tool:'codex'}),initialRuns:[record]});
    try {
      const [recovered]=driver.listRuns();
      assert.deepEqual(recovered.events,record.events);
      assert.equal(recovered.health.incident.code,Object.keys(override).length ? 'unknown_acceptance' : 'connection_timeout');
      if (!Object.keys(override).length) {
        assert.equal(recovered.controls.canReply,false);
        assert.equal(recovered.controls.canResume,false);
      }
    } finally {await driver.close();}
  }
});

test('an unavailable openai model uses only the account default, records its source and never replays a prompt', async t => {
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  const notices=[];
  const h=await harness({relay:true,modelProvider:'openai',onModelFallback:message=>{
    notices.push(message);
    throw Error('closed window');
  }});
  try {
    const turns=h.writes.filter(m=>m.method==='turn/start');
    assert.equal(turns.length,1);
    assert.equal(turns[0].params.model,'fixture-model');
    assert.ok(!Object.hasOwn(turns[0].params,'effort'));
    const run=h.read();
    assert.equal(run.acceptance,'acknowledged');
    assert.equal(run.model,'fixture-model');
    assert.equal(run.modelSource,'codex-account-default');
    assert.equal(notices.length,1);
    assert.match(notices[0],/Codex 账户默认模型 fixture-model/);
    assert.ok(run.events.some(event=>event.notice===notices[0]));
  } finally {await h.close();}
});

test('the fallback task emits exactly one turn with compatible effort, original prompt and explicit notice', async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  const notices=[];
  const h=await harness({relay:true,modelProvider:'openai',reasoningEffort:'persistent',onModelFallback:m=>notices.push(m),
    catalogEntry:{model:'alt',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'low'}],defaultReasoningEffort:'low'}});
  try {
    const turns=h.writes.filter(m=>m.method==='turn/start');
    assert.equal(turns.length,1);
    assert.equal(turns[0].params.effort,'low');
    assert.equal(turns[0].params.model,'alt');
    assert.deepEqual(turns[0].params.input,[{type:'text',text:'Create the requested guide'}]);
    assert.match(notices[0],/agent-model.*alt.*low/);
  } finally {await h.close();}
});

test('two spaced account server rejections and stable missing model stop before submitting the task', async t => {
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  const reads=[];
  const {run,writes}=await harness({relay:true,modelProvider:'openai',expectFailure:true,failure:method=>{
    if (method!=='account/read') return;
    reads.push(performance.now());
    return {code:-32000,message:'temporary account failure'};
  }});
  assert.equal(reads.length,2);
  assert.ok(reads[1]-reads[0]>=700);
  assert.equal(writes.filter(m=>m.method==='model/list').length,2);
  assert.equal(writes.filter(m=>m.method==='thread/start').length,1);
  assert.equal(run.acceptance,'rejected');
  assert.equal(run.stoppedConfirmed,true);
  assert.ok(!writes.some(m=>m.method==='turn/start'));
});

test('task startup without a known provider skips discovery and never replays legacy model fields', async () => {
  const h=await harness({relay:true,failure:method=>['account/read','config/read','model/list'].includes(method)&&timeout});
  try {
    const methods=h.writes.map(m=>m.method);
    assert.deepEqual(methods,['initialize','initialized','thread/start','turn/start']);
    const thread=h.writes.find(m=>m.method==='thread/start').params;
    const turn=h.writes.find(m=>m.method==='turn/start').params;
    for (const params of [thread,turn]) for (const key of ['effort','model','modelProvider','config'])
      assert.ok(!Object.hasOwn(params,key),key);
    assert.equal(turn.input[0].text,'Create the requested guide');
    assert.equal(h.read().acceptance,'acknowledged');
  } finally {await h.close();}
});

test('a failed session start cannot send a prompt or retry an authentication rejection', async () => {
  for(const [error,incident] of [
    [{code:-32000,message:'Agent 连接准备超时（thread/start）'},'connection_timeout'],
    [{code:401,message:'Authentication required'},'login']
  ]) {
    const {run,writes}=await harness({relay:true,expectFailure:true,failure:method=>method==='thread/start' && error});
    assert.equal(writes.filter(m=>m.method==='thread/start').length,1);
    assert.equal(run.acceptance,'rejected');
    assert.equal(run.stoppedConfirmed,true);
    assert.equal(run.health.incident.code,incident);
    assert.ok(!writes.some(m=>m.method==='turn/start'));
  }
});

test('a lost turn receipt cannot trigger discovery retries or a duplicate prompt', async () => {
  const {run,writes}=await harness({relay:true,expectFailure:true,
    failure:method=>method==='turn/start' && {code:-32000,message:'源端 turn/start 超时，受理结果未知'}});
  assert.equal(writes.filter(m=>m.method==='turn/start').length,1);
  assert.equal(run.acceptance,'unknown');
  assert.equal(run.health.incident.code,'unknown_acceptance');
});

test('a note relay forwards the original prompt and resumes only the live request after browser interaction', async () => {
  const h = await harness({relay:true});
  try {
    const turns = () => h.writes.filter(message => message.method === 'turn/start');
    assert.equal(turns()[0].params.input[0].text, 'Create the requested guide');
    assert.deepEqual(h.writes.find(message=>message.method==='thread/start').params,{cwd:'/test/project'});
    assert.deepEqual(Object.keys(turns()[0].params).sort(),['input','threadId']);
    h.send({method:'item/completed',params:{threadId:'thread',item:{type:'agentMessage',id:'message',text:'浏览器可能会提示是否允许定位。'}}});
    assert.equal(h.read().status,'running');
    assert.ok(!h.read().events.some(event=>event.request));
    h.send({id:81,method:'item/tool/requestUserInput',params:{threadId:'thread',questions:[{id:'check',question:'是否已在原窗口处理？'}]}});
    const request=h.read().events.at(-1).request;
    assert.equal(h.read().status,'waiting_reply');
    assert.equal(request.targetSessionId,'thread');
    assert.ok(request.token);
    const answer={answers:{check:{answers:['我已拒绝定位，请继续。']}}};
    const respond=requestToken=>h.driver.control(h.runId,'reply',{requestId:request.id,requestToken,answer});
    await assert.rejects(respond('old-token'),/请求已更新/);
    assert.equal(h.writes.some(message=>message.id===81 && message.result),false);
    assert.equal((await respond(request.token)).status,'running');
    assert.deepEqual(h.writes.find(message=>message.id===81 && message.result).result,answer);
    assert.equal(turns().length,1);
  } finally { await h.close(); }
});

for (const decision of ['allowed-once', 'rejected', 'cancelled']) {
  test(`answering the last permission (${decision}) resumes status without another source event`, async () => {
    const h = await harness();
    try {
      h.request(1);
      assert.equal(h.read().status, 'waiting_permission');
      const result = await h.answer(1, decision);
      assert.equal(result.status, 'running');
      assert.equal(result.events.at(-1).requestResolved, '1');
      assert.equal(result.events.at(-1).status, 'running');
      assert.deepEqual(h.writes.find(message => message.id === 1 && message.result).result, { decision: ({ 'allowed-once': 'accept', rejected: 'decline', cancelled: 'cancel' })[decision] });
      const sent = h.writes.length;
      await assert.rejects(h.answer(1), /过期/);
      assert.equal(h.writes.length, sent);
    } finally { await h.close(); }
  });
}

test('pending permissions take priority; resolving each outstanding request preserves the remaining wait', async () => {
  const h = await harness();
  try {
    h.request(1);
    h.request(2, 'question');
    h.request(3);
    assert.equal(h.read().status, 'waiting_permission');
    h.send({ method: 'item/started', params: { threadId: 'thread', item: { type: 'commandExecution', command: 'ongoing independent work' } } });
    assert.equal(h.read().status, 'waiting_permission');
    assert.equal((await h.answer(1)).status, 'waiting_permission');
    assert.equal((await h.answer(3)).status, 'waiting_reply');
    assert.equal((await h.question(2)).status, 'running');
    assert.deepEqual(h.read().events.filter(event => event.requestResolved).map(event => [event.requestResolved, event.status]), [['1', 'waiting_permission'], ['3', 'waiting_reply'], ['2', 'running']]);
  } finally { await h.close(); }
});

test('a question alone resumes immediately and preserves the exact answer object', async () => {
  const h = await harness();
  try {
    h.request(7, 'question');
    assert.equal(h.read().status, 'waiting_reply');
    assert.equal((await h.question(7)).status, 'running');
    assert.deepEqual(h.writes.find(message => message.id === 7 && message.result).result, { answers: { choice: { answers: ['A'] } } });
  } finally { await h.close(); }
});

for (const [sourceStatus, expected] of [['completed', 'waiting_reply'], ['interrupted', 'paused'], ['failed', 'failed']]) {
  test(`a request from a ${sourceStatus} turn cannot send an answer or revive the run`, async () => {
    const h = await harness();
    try {
      h.request(1);
      h.send({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: sourceStatus } } });
      const sent = h.writes.length;
      await assert.rejects(h.answer(1), /过期|停止/);
      assert.equal(h.writes.length, sent);
      assert.equal(h.read().status, expected);
      h.request(2);
      assert.equal(h.read().status, expected);
      assert.ok(h.writes.at(-1).error);
    } finally { await h.close(); }
  });
}

for (const [action, expected] of [['stop', 'paused'], ['cancel', 'cancelled'], ['archive', 'done']]) {
  test(`a stale response after ${action} cannot change status or send a source answer`, async () => {
    const h = await harness();
    try {
      h.request(1);
      await h.driver.control(h.runId, action);
      const sent = h.writes.length;
      await assert.rejects(h.answer(1), /过期/);
      assert.equal(h.writes.length, sent);
      assert.equal(h.read().status, expected);
    } finally { await h.close(); }
  });
}

test('failed reply transmission keeps the request pending', async () => {
  const h = await harness();
  try {
    h.request(1);
    h.child.stdin.destroy();
    await assert.rejects(h.answer(1), /连接已关闭/);
    assert.equal(h.read().status, 'waiting_permission');
    assert.equal(h.read().events.some(event => event.requestResolved === '1'), false);
  } finally { h.child.kill(); await h.close(); }
});

test('source completion during reply wins over the local resolved-request status', async () => {
  const h = await harness();
  try {
    h.request(1);
    h.onAnswer(() => h.send({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } } }));
    assert.equal((await h.answer(1)).status, 'waiting_reply');
    assert.equal(h.read().events.at(-1).requestResolved, '1');
    assert.equal(h.read().events.at(-1).status, undefined);
  } finally { await h.close(); }
});
