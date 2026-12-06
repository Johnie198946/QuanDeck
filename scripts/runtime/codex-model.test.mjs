import assert from 'node:assert/strict';
import test from 'node:test';
import { codexAccountModel, confirmCodexModel } from './codex-model.mjs';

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

test('transient catalog timeouts and source model changes cannot silently dispatch a different model', async () => {
  const rpc={call:async method=>{if(method==='account/read') return {account:{type:'chatgpt'}}; throw Error('源端 model/list 超时');}};
  await assert.rejects(codexAccountModel(rpc,{model:'obsolete'}),/超时/);
  assert.throws(()=>confirmCodexModel('requested','other'),{code:'MODEL_MISMATCH'});
  confirmCodexModel('requested','requested');
  confirmCodexModel('requested',undefined);
});
