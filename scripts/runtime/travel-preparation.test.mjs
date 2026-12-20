import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';
import {createSystemAssistant} from './system-assistance.mjs';

const idea=(requestId,channel='travel-ideas')=>({
  requestId,connectionId:'current',tool:'codex',kind:'note-question',agentRelay:true,
  noteThread:{noteId:'trip',selectionSession:true,channel},projectId:'personal-knowledge',
  prompt:'打开山顶花园，沿小径赏花',timeoutMs:5000,
});

function fixture({pause,failFirst=false,efforts,current,config={},burst}={}){
  let connection={connectionId:'current',tool:'codex',model:'chosen'};
  const clients=[];
  const assistant=createSystemAssistant({
    getConnection:id=>id==='current'?connection:undefined,
    initializeRuntime:async({projectPath:cwd},options)=>{
      const id='empty-'+clients.length;
      const client={
        id,cwd,options,calls:[],closed:false,
        async close(){client.closed=true;options.onExit()},
        async call(method,params){
          client.calls.push({method,params});
          if(method==='config/read')return {config};
          if(method==='account/read'){
            options.onNotification('account/updated',{authMode:'chatgpt'});
            if(pause){pause.started.resolve();await pause.ready.promise}
            return {account:{type:'chatgpt'}};
          }
          if(method==='model/list')return {data:[
            {model:'chosen',supportedReasoningEfforts:efforts?.map(reasoningEffort=>({reasoningEffort}))},
            {model:'next',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'medium'}]},
          ]};
          if(method==='thread/start'){
            if(failFirst&&id==='empty-0')throw Error('unavailable');
            return {thread:{id},model:params.model,reasoningEffort:params.config?.model_reasoning_effort??current};
          }
          if(method==='turn/start'){
            for(const delta of burst?.chunks??['首选'])options.onNotification('item/agentMessage/delta',{threadId:id,itemId:'one',delta});
            if(burst){burst.started.resolve();await burst.ready.promise}
            options.onNotification('item/completed',{threadId:id,item:{type:'agentMessage',id:'one',text:'首选地点'}});
            options.onNotification('turn/completed',{threadId:id,turn:{status:'completed'}});
            return {turn:{id:'turn'}};
          }
          throw Error(method);
        },
      };
      clients.push(client);
      options.onClient(client);
      return client;
    },
  });
  return {
    ...assistant,clients,
    change:()=>{connection={...connection,model:'next'}},
    turns:()=>clients.flatMap(c=>c.calls.filter(({method})=>method==='turn/start')),
    async shutdown(){
      await assistant.close();
      assert.ok(clients.every(c=>c.closed&&!existsSync(c.cwd)));
    },
  };
}

test('only a one-use place recommendation lowers effort, with or without a prepared client',async()=>{
  const config=Object.freeze({model_reasoning_effort:'ultra'});
  const f=fixture({config,current:'ultra',efforts:['low','medium','ultra']});
  try{
    await f.prepareTravelIdeas('current');
    assert.equal(f.turns().length,0);
    const requests=[idea('first'),idea('sources','idea-sources'),idea('more'),
      idea('flights','flights'),idea('plan','idea'),idea('follow-up')];
    for(const request of requests)await f.assist(request);
    assert.equal(f.turns().length,requests.length);
    for(const [i,client] of f.clients.entries()){
      const recommendation=requests[i].noteThread.channel==='travel-ideas';
      const start=client.calls.find(c=>c.method==='thread/start').params;
      assert.equal(start.ephemeral,recommendation?true:undefined);
      assert.deepEqual(start.config,recommendation?{model_reasoning_effort:'low'}:undefined);
      assert.equal(client.options.configOverrides,undefined);
      assert.equal(client.calls.filter(c=>c.method==='model/list').length,1);
      assert.deepEqual(client.calls.at(-1).params,{
        threadId:client.id,model:'chosen',input:[{type:'text',text:requests[i].prompt}],
      });
    }
    assert.equal(config.model_reasoning_effort,'ultra');
  }finally{await f.shutdown()}
});

test('recovery and model changes respect the selected model and never increase an existing lower effort',async()=>{
  for(const [expected,options] of [
    ['low',{efforts:['low','high'],config:{model_reasoning_effort:'high'},failFirst:true}],
    [undefined,{efforts:['medium','high'],current:'high'}],
    [undefined,{efforts:['minimal','low'],current:'minimal',config:{model_reasoning_effort:'minimal'}}],
    [undefined,{efforts:['none','low'],config:{model_reasoning_effort:'none'}}],
    [undefined,{efforts:['low'],current:'low'}],
    [undefined,{efforts:['low'],current:'high',config:{model_provider:'custom'}}],
    [undefined,{efforts:['low'],current:'high',switchModel:true}],
  ]){
    const f=fixture(options);
    try{
      await f.prepareTravelIdeas('current');
      if(options.switchModel)f.change();
      await f.assist(idea('next'));
      const turns=f.turns();
      assert.equal(turns.length,1);
      const start=f.clients.at(-1).calls.find(c=>c.method==='thread/start').params;
      assert.equal(start.config?.model_reasoning_effort,expected);
      assert.ok(!Object.hasOwn(turns[0].params,'effort'));
      assert.equal(turns[0].params.model,options.switchModel?'next':'chosen');
    }finally{await f.shutdown()}
  }
});

test('a burst ending in the first name is visible before another delta or the final snapshot',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const burst={chunks:['{"picks":[["','山顶','花园'],started:Promise.withResolvers(),ready:Promise.withResolvers()};
  const f=fixture({burst});
  const messages=[];
  try{
    const reply=f.assist(idea('burst'),event=>{if(event.text)messages.push(event.text)});
    await burst.started.promise;
    assert.deepEqual(messages,[burst.chunks[0]]);
    t.mock.timers.tick(16);
    assert.deepEqual(messages,[burst.chunks[0],burst.chunks.join('')]);
    const client=f.clients[0];
    client.options.onNotification('item/agentMessage/delta',{threadId:client.id,itemId:'one',delta:'待补全'});
    burst.ready.resolve();
    await reply;
    t.mock.timers.tick(100);
    assert.deepEqual(messages,[burst.chunks[0],burst.chunks.join(''),'首选地点']);
  }finally{burst.ready.resolve();await f.shutdown()}
});

test('an empty warmup never sends the draft and only one matching recommendation can claim it',async()=>{
  const f=fixture();
  try{
    await Promise.all([f.prepareTravelIdeas('current'),f.prepareTravelIdeas('current')]);
    const [idle]=f.clients;
    assert.equal(f.clients.length,1);
    assert.equal(idle.closed,false);
    assert.deepEqual(idle.calls.map(c=>c.method),['config/read','account/read','model/list','thread/start']);
    assert.deepEqual(idle.calls.at(-1).params,{cwd:idle.cwd,ephemeral:true,model:'chosen'});
    assert.doesNotMatch(JSON.stringify(idle.calls),/山顶花园|首选/);
    assert.equal(idle.options.configOverrides,undefined);
    const background=await f.assist(idea('sources','idea-sources'));
    assert.notEqual(background.sourceSessionId,idle.id);
    const messages=[];
    const first=await f.assist(idea('first'),event=>{if(event.text)messages.push(event.text)});
    assert.equal(first.sourceSessionId,idle.id);
    assert.equal(first.effectiveModel,'chosen');
    assert.equal(first.toolPolicy,'agent-defaults');
    assert.deepEqual(messages,['首选','首选地点']);
    assert.deepEqual(idle.calls.at(-1).params,{threadId:idle.id,model:'chosen',input:[{type:'text',text:idea('first').prompt}]});
    assert.notEqual((await f.assist(idea('more'))).sourceSessionId,idle.id);
    assert.equal(f.turns().length,3);
  }finally{await f.shutdown()}
});

test('pasting during account discovery shares the pending preparation even on account/read notifications',async()=>{
  const pause={started:Promise.withResolvers(),ready:Promise.withResolvers()};
  const f=fixture({pause,current:'high',efforts:['low','high']});
  try{
    const prepared=f.prepareTravelIdeas('current');
    await pause.started.promise;
    const sending=f.assist(idea('pasted'));
    assert.equal(f.turns().length,0);
    pause.ready.resolve();
    await prepared;
    assert.equal((await sending).sourceSessionId,'empty-0');
    assert.equal(f.turns()[0].params.effort,'low');
    assert.equal(f.clients.length,1);
    assert.equal(f.turns().length,1);
  }finally{pause.ready.resolve();await f.shutdown()}
});

test('an expired, changed, failed or closed preparation falls back before sending exactly once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const condition of ['expired','model','account','failed','closed']){
    const f=fixture({failFirst:condition==='failed'});
    try{
      await f.prepareTravelIdeas('current');
      if(condition==='expired')t.mock.timers.tick(46000);
      if(condition==='model')f.change();
      if(condition==='account')f.clients[0].options.onNotification('account/updated',{});
      if(condition==='closed')await f.clients[0].close();
      const result=await f.assist(idea(condition));
      assert.equal(result.sourceSessionId,'empty-1',condition);
      assert.equal(result.effectiveModel,condition==='model'?'next':'chosen');
      assert.equal(f.turns().length,1);
    }finally{await f.shutdown()}
  }
});

test('cancellation, project removal and exit release idle and pending processes without any turn',async()=>{
  const pause={started:Promise.withResolvers(),ready:Promise.withResolvers()};
  const f=fixture({pause});
  try{
    const controller=new AbortController();
    const preparing=f.prepareTravelIdeas('current');
    await pause.started.promise;
    const reply=f.assist(idea('cancelled'),undefined,{signal:controller.signal});
    controller.abort(Object.assign(Error('stop'),{code:'SYSTEM_USER_CANCELLED'}));
    await assert.rejects(reply,{code:'SYSTEM_USER_CANCELLED'});
    pause.ready.resolve();
    await preparing;
    await f.prepareTravelIdeas('current');
    await f.stopProject('personal-knowledge');
    await f.prepareTravelIdeas('current');
    assert.ok(f.clients.every(c=>c.closed));
    f.unblockProject('personal-knowledge');
    await f.prepareTravelIdeas('current');
    assert.equal(f.clients.at(-1).closed,false);
  }finally{pause.ready.resolve();await f.shutdown()}
  assert.equal(f.turns().length,0);
});

test('itinerary drafts reuse discovery only, starting a fresh full-effort thread for each segment',async()=>{
  const f=fixture({config:{model_reasoning_effort:'ultra'},current:'ultra',efforts:['low','ultra']});
  try{
    await f.prepareTravelIdeas('current');
    const idle=f.clients[0];
    assert.equal(f.turns().length,0);
    await f.assist(idea('day1','itinerary-draft'));
    assert.equal(f.clients.length,1);
    const [recommendation,first]=idle.calls.filter(c=>c.method==='thread/start');
    assert.equal(recommendation.params.config.model_reasoning_effort,'low');
    assert.deepEqual(first.params,{cwd:idle.cwd,model:'chosen',ephemeral:true});
    assert.equal(idle.calls.filter(c=>c.method==='model/list').length,1);
    await f.assist(idea('next','itinerary-draft'));
    await f.assist(idea('price','itinerary-check'));
    assert.equal(f.turns().length,3);
    for(const client of f.clients){
      assert.equal(client.calls.filter(c=>c.method==='thread/start').at(-1).params.config,undefined);
      assert.equal(client.calls.some(c=>c.method==='thread/resume'),false);
    }
    for(const {params} of f.turns()){
      assert.equal(params.model,'chosen');
      assert.equal(Object.hasOwn(params,'effort'),false);
    }
  }finally{await f.shutdown()}
});
