import assert from 'node:assert/strict';
import test from 'node:test';
import { codexAccountModel, codexTaskModel, confirmCodexModel } from './codex-model.mjs';

test('Codex discovery shares a deadline with paginated model reads and never refreshes credentials', async t => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const calls = [];
  const rpc = {async call(method, params, timeout) {
    calls.push([method,timeout]);
    if (method === 'config/read') { now += 4000; return {config:{}}; }
    if (method === 'account/read') {
      assert.equal(params.refreshToken,false);
      now += 11000;
      return {account:{type:'chatgpt'}};
    }
    if (!params.cursor) {
      now += 6000;
      return {data:[{model:'first'}],nextCursor:'next'};
    }
    now += timeout;
    throw Error('request timed out');
  }};
  await assert.rejects(codexTaskModel(rpc, '/project', 'another'), /连接准备超时（model\/list）/);
  assert.deepEqual(calls,[['config/read',5000],['account/read',12000],['model/list',7000],['model/list',4000]]);
  assert.equal(now,25000);
});

test('stock ChatGPT uses an accessible inherited model or the catalog default; an explicit choice is authoritative', async () => {
  const calls=[];
  const rpc={async call(method,params) {
    calls.push(method);
    if (method==='account/read') return {account:{type:'chatgpt'}};
    assert.equal(method,'model/list');
    return params.cursor ? {data:[{model:'user-model'}]} :
      {data:[{model:'account-default',isDefault:true}],nextCursor:'next'};
  }};
  assert.equal(await codexAccountModel(rpc,{model:'unavailable'}),'account-default');
  assert.equal(await codexAccountModel(rpc,{model:'user-model'}),'user-model');
  assert.equal(await codexAccountModel(rpc,{},'user-model'),'user-model');
  await assert.rejects(codexAccountModel(rpc,{},'unavailable'),/unavailable.*account-default/);
  calls.length=0;
  assert.equal(await codexAccountModel(rpc,{model_provider:'custom'},'custom-model'),'custom-model');
  assert.equal(calls.length,0);
});

test('unsupported discovery, API key accounts and incomplete catalogs preserve native selection',async()=>{
  assert.equal(await codexAccountModel({call:async()=>({account:{type:'apiKey'}})}, {model:'api-model'}), undefined);
  const rpc={call:async method=>method==='account/read'?{account:{type:'chatgpt'}}:{data:[{model:'maybe',isDefault:true}],nextCursor:'same'}};
  assert.equal(await codexAccountModel(rpc,{model:'other'}),undefined);
  assert.equal(await codexAccountModel({call:async()=>{throw Error('unavailable')}},{},'explicit'),'explicit');
});

test('task capabilities belong to the selected entry on the existing catalog read',async()=>{
  const entries=[
    {model:'default',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'low'}]},
    {model:'chosen',supportedReasoningEfforts:[{reasoningEffort:'medium'}]},
  ];
  for(const requested of ['chosen',undefined]){
    const calls=[];
    const result=await codexTaskModel({async call(method,params){
      calls.push(method);
      if(method==='config/read')return {config:{model:'unavailable'}};
      if(method==='account/read')return {account:{type:'chatgpt'}};
      return params.cursor?{data:[entries[1]]}:{data:[entries[0]],nextCursor:'second'};
    }},'/project',requested);
    assert.equal(result.model,requested??'default');
    assert.equal(result.catalogEntry,entries[requested?1:0]);
    assert.deepEqual(calls,['config/read','account/read','model/list','model/list']);
  }
});

test('transient catalog timeouts and source model changes cannot silently dispatch a different model', async () => {
  const rpc={call:async method=>{if(method==='account/read') return {account:{type:'chatgpt'}}; throw Error('源端 model/list 超时');}};
  await assert.rejects(codexAccountModel(rpc,{model:'obsolete'}),/超时/);
  assert.throws(()=>confirmCodexModel('requested','other'),{code:'MODEL_MISMATCH'});
  confirmCodexModel('requested','requested');
  confirmCodexModel('requested',undefined);
});

test('cold account discovery retries only its read and never starts another turn', async () => {
  const calls=[];
  const rpc={async call(method, params, ms){
    calls.push([method,ms]);
    if(method==='config/read')return {config:{}};
    if(calls.length===2) throw Error('源端 account/read 超时，受理结果未知');
    if(method==='account/read')return {account:{type:'chatgpt'}};
    return {data:[{model:'chosen',isDefault:true}]};
  }};
  assert.equal((await codexTaskModel(rpc,'/project')).model,'chosen');
  assert.deepEqual(calls,[['config/read',5000],['account/read',12000],['account/read',12000],['model/list',7000]]);
  let attempts=0;
  await assert.rejects(codexTaskModel({call:async method=>{
    if(method==='config/read')return {config:{}};
    attempts++;throw Error('timeout');
  }},'/project'),/Agent 连接准备超时（account\/read）/);
  assert.equal(attempts,2);
});
