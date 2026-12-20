import assert from 'node:assert/strict';
import test from 'node:test';
import {codexSessionModel} from './codex-model.mjs';
import {createSystemAssistant} from './system-assistance.mjs';

const original = {modelProvider:'openai',model:'native',reasoningEffort:'high'};
const native = {effectiveModel:'native'};
const standard = {model:'account',isDefault:true};
const missing = {data:[{model:'first'},standard]};
const selected = {effectiveModel:'account',modelSource:'codex-account-default'};

function fixture({config={},type='chatgpt',pages=[missing],fail}={}) {
  const calls=[];
  return {calls,async call(method,params) {
    calls.push(method);
    if(method===fail)throw Error('timed out');
    if(method==='config/read')return {config};
    if(method==='account/read'){
      assert.deepEqual(params,{refreshToken:false});
      return {account:type?{type}:null};
    }
    assert.equal(method,'model/list');
    assert.equal(params.includeHidden,true);
    return pages[params.cursor??0];
  }};
}

test('a native model on a later page or a hidden entry wins over every proposed default',async()=>{
  for(const entry of [{model:'native',hidden:true},{model:'alias',id:'native'}]){
    const rpc=fixture({pages:[{...missing,nextCursor:'1'},{data:[entry]}]});
    assert.deepEqual(await codexSessionModel(rpc,'/work',original),native);
    if(!process.env.OPENAI_BASE_URL)assert.deepEqual(rpc.calls,['model/list','model/list']);
  }
});

test('only an unambiguous ChatGPT account default may replace an unavailable native model',async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  for(const type of ['chatgpt','chatgptAuthTokens']){
    const rpc=fixture({type,pages:[{data:[{model:'first'}],nextCursor:'1'},{data:[standard]}]});
    assert.deepEqual(await codexSessionModel(rpc,'/workspace',original),selected);
    assert.deepEqual(rpc.calls,['model/list','model/list','config/read','account/read']);
  }
});

test('an empty, partial, looping or ambiguous catalog and discovery failures never select another model',async()=>{
  for(const args of [
    {pages:[{}]},{pages:[{data:[]}]},{pages:[{data:[{model:'other'}]}]},
    {pages:[{data:[standard,{}]}]},{pages:[{data:[standard,{model:'second',isDefault:true}]}]},
    {pages:[{data:[{...standard,hidden:true}]}]},
    {pages:[{...missing,nextCursor:'1'},{data:[{model:'other'}],nextCursor:'1'}]},
    {pages:[{...missing,nextCursor:'1'},{data:[]}]},
    {fail:'model/list'},{fail:'config/read'},{fail:'account/read'},
  ]){
    const rpc=fixture(args);
    assert.deepEqual(await codexSessionModel(rpc,'/work',original),native);
    assert.ok(rpc.calls.length<=(args.fail==='account/read'?5:3));
  }
});

test('a transient account read gets at most one metadata recheck before sending, including a fresh catalog',async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  for(const initial of [null, 'error']){
    for(const final of ['chatgpt','apiKey','changed','listed',null]){
      let accounts=0, catalogs=0;
      const base=fixture();
      const rpc={async call(method,params,timeout){
        assert.ok(timeout>0&&timeout<=8000);
        if(method==='account/read'){
          assert.equal(params.refreshToken,false);
          if(++accounts===1){
            if(initial)throw Error('cold start');
            return {account:null};
          }
          return {account:final?{type:final==='apiKey'?final:'chatgpt'}:null};
        }
        if(method==='model/list'&&++catalogs===2){
          if(final==='changed')return {data:[{model:'different',isDefault:true}]};
          if(final==='listed')return {data:[standard,{model:'native'}]};
        }
        return base.call(method,params);
      }};
      assert.deepEqual(await codexSessionModel(rpc,'/work',original),final==='chatgpt'?selected:native);
      assert.equal(accounts,2);
      assert.equal(catalogs,final&&final!=='apiKey'?2:1);
    }
  }
});

test('an unsupported account API or a changed catalog never blocks the native model',async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  for(const rpcCode of [-32601,-32603]){
    const base=fixture();
    let catalogs=0;
    const rpc={async call(method,params){
      if(method==='account/read')throw Object.assign(Error('rpc failure'),{sourceRejected:true,rpcCode});
      if(method==='model/list'&&++catalogs===2)return {data:[standard,{model:'native'}]};
      return base.call(method,params);
    }};
    assert.deepEqual(await codexSessionModel(rpc,'/work',original),native);
    assert.equal(catalogs,rpcCode===-32601?1:2);
  }
});

test('old servers, custom endpoints and non-ChatGPT accounts keep their own routing',async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous===undefined)delete process.env.OPENAI_BASE_URL;else process.env.OPENAI_BASE_URL=previous});
  delete process.env.OPENAI_BASE_URL;
  for(const session of [{model:'native'},{...original,modelProvider:'third-party'}]){
    const rpc=fixture();
    assert.deepEqual(await codexSessionModel(rpc,'/work',session),native);
    assert.deepEqual(rpc.calls,[]);
  }
  for(const config of [{model_provider:'custom'},{model_providers:{openai:{}}},{profile:'work'},
      {openai_base_url:'https://example.invalid'},{chatgpt_base_url:'https://example.invalid'}]){
    assert.deepEqual(await codexSessionModel(fixture({config}),'/work',original),native);
    const rpc=fixture();
    assert.deepEqual(await codexSessionModel(rpc,'/work',original,config),native);
    assert.deepEqual(rpc.calls,[]);
  }
  for(const type of ['apiKey','other',null])assert.deepEqual(await codexSessionModel(fixture({type}),'/work',original),native);
  process.env.OPENAI_BASE_URL='https://example.invalid';
  const rpc=fixture();
  assert.deepEqual(await codexSessionModel(rpc,'/work',original),native);
  assert.deepEqual(rpc.calls,[]);
});

test('a prepared session is silent until claimed and only the account exception adds a model to a single turn',async t=>{
  const previous=process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_BASE_URL;
  t.after(()=>{if(previous!==undefined)process.env.OPENAI_BASE_URL=previous});
  for(const fallback of [false,true]){
    const notices=[],turns=[];
    const connection={tool:'codex',connectionId:'connected',model:'legacy'};
    const rpc=fixture({pages:[fallback?missing:{data:[standard,{model:'native'}]}]});
    const system=createSystemAssistant({
      getConnection:()=>connection,onModelFallback:m=>notices.push(m),
      initializeRuntime:async({projectPath},options)=>{
        const client={close:async()=>{},async call(method,params){
          if(method==='thread/start'){
            assert.deepEqual(params,{cwd:projectPath,ephemeral:true});
            return {...original,thread:{id:'source'}};
          }
          if(method!=='turn/start')return rpc.call(method,params);
          turns.push(params);
          options.onNotification('item/completed',{threadId:'source',item:{type:'agentMessage',id:'a',text:'推荐'}});
          options.onNotification('turn/completed',{threadId:'source',turn:{status:'completed'}});
          return {turn:{id:'turn'}};
        }};
        options.onClient(client);
        return client;
      },
    });
    try{
      await system.prepareTravelIdeas('connected');
      assert.deepEqual([notices,turns],[[],[]]);
      const result=await system.assist({requestId:'idea',tool:'codex',connectionId:'connected',kind:'note-question',
        agentRelay:true,projectId:'personal-knowledge',noteThread:{noteId:'trip',selectionSession:true,channel:'travel-ideas'},
        prompt:'推荐一个地点',timeoutMs:2000});
      assert.deepEqual(turns,[{threadId:'source',...fallback&&{model:'account'},input:[{type:'text',text:'推荐一个地点'}]}]);
      assert.equal(result.effectiveModel,fallback?'account':'native');
      assert.equal(result.modelSource,fallback?'codex-account-default':undefined);
      assert.equal(notices.length,fallback?1:0);
      if(fallback)assert.match(notices[0],/Codex 账户默认模型 account/);
    } finally {await system.close()}
  }
});
