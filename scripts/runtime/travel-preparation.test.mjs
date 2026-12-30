import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';
import {createSystemAssistant} from './system-assistance.mjs';

const config={
  'mcp_servers.quandeck_places':{url:'https://www.t-react.com/quandeck/v1/travel/mcp',required:false,startup_timeout_sec:2},
  'mcp_servers.quandeck_tripadvisor':{url:'https://docs.terra.tripadvisor.com/mcp',required:false,startup_timeout_sec:2},
};

const idea=(requestId,channel='travel-ideas')=>({
  requestId,connectionId:'current',tool:'codex',kind:'note-question',agentRelay:true,
  noteThread:{noteId:'trip',selectionSession:true,channel},projectId:'personal-knowledge',
  prompt:'打开山顶花园，沿小径赏花',timeoutMs:5000,
});

function fixture({pause,failFirst=false,current,burst,catalog}={}){
  let connection={connectionId:'current',tool:'codex',model:'obsolete'};
  let nativeModel='chosen';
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
          if(method==='thread/start'){
            options.onNotification('account/updated',{authMode:'chatgpt'});
            if(pause){pause.started.resolve();await pause.ready.promise}
            if(failFirst&&id==='empty-0')throw Error('unavailable');
            return {thread:{id},model:nativeModel,reasoningEffort:current,...catalog&&{modelProvider:'openai'}};
          }
          if(method==='model/list'&&catalog)return {data:catalog};
          if(method==='config/read')return {config:{}};
          if(method==='account/read'&&catalog)return {account:{type:'chatgpt'}};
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
    change:()=>{connection={...connection};nativeModel='next'},
    turns:()=>clients.flatMap(c=>c.calls.filter(({method})=>method==='turn/start')),
    async shutdown(){
      await assistant.close();
      assert.ok(clients.every(c=>c.closed&&!existsSync(c.cwd)));
    },
  };
}

test('home intent preparation has no turn until send and cannot be taken by a trip',async()=>{
  const f=fixture();
  try{
    await f.prepareTravelIdeas('current','intent');
    assert.equal(f.turns().length,0);
    await f.assist(idea('unrelated'));
    assert.equal(f.clients[0].calls.filter(v=>v.method==='turn/start').length,0);
    await f.assist(idea('home','studio-intent'));
    assert.equal(f.clients.length,2);
    assert.equal(f.clients[0].calls.filter(v=>v.method==='turn/start').length,1);
    assert.equal(f.turns().length,2);
    await f.assist(idea('another','studio-intent'));
    assert.equal(f.clients.length,3);
  }finally{await f.shutdown()}
});

test('selecting a presentation leaves the prepared trip available and the Agent in charge',async()=>{
  const f=fixture({current:'high'});
  try{
    await f.prepareTravelIdeas('current');
    await f.assist(idea('decide','studio-intent'));
    assert.equal(f.clients[0].calls.filter(v=>v.method==='turn/start').length,0);
    await f.assist(idea('place'));
    await f.assist(idea('write','studio-briefing'));
    assert.equal(f.clients.length,3);
    for(const [i,c] of f.clients.entries()){
      const start=c.calls.find(v=>v.method==='thread/start').params;
      assert.deepEqual(start,{cwd:c.cwd,config,...i!==2&&{ephemeral:true}});
      const turns=c.calls.filter(v=>v.method==='turn/start');
      assert.equal(turns.length,1);
      assert.deepEqual(Object.keys(turns[0].params).sort(),['input','threadId']);
    }
  }finally{await f.shutdown()}
});

test('all travel channels inherit the source model and reasoning, with no model lookup or override',async()=>{
  for(const current of ['none','minimal','low','high','ultra',undefined]){
    const f=fixture({current});
    try{
      await f.prepareTravelIdeas('current');
      assert.equal(f.turns().length,0);
      const requests=[idea('first'),idea('sources','idea-sources'),idea('more'),idea('flights','flights'),
        idea('plan','itinerary-draft'),idea('check','itinerary-check'),idea('follow-up')];
      for(const request of requests) {
        const answer=await f.assist(request);
        assert.equal(answer.effectiveModel,'chosen');
        assert.equal(answer.toolPolicy,'agent-defaults');
      }
      assert.equal(f.clients.length,requests.length);
      for(const [i,client] of f.clients.entries()){
        assert.deepEqual(client.calls.map(c=>c.method),['config/read','thread/start','turn/start']);
        const fast=['travel-ideas','itinerary-draft'].includes(requests[i].noteThread.channel);
        assert.deepEqual(client.calls[1].params,{cwd:client.cwd,config,...fast&&{ephemeral:true}});
        assert.deepEqual(client.calls[2].params,{threadId:client.id,input:[{type:'text',text:requests[i].prompt}]});
        assert.equal(client.options.configOverrides,undefined);
      }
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
    assert.deepEqual(idle.calls.map(c=>c.method),['config/read','thread/start']);
    assert.deepEqual(idle.calls.at(-1).params,{cwd:idle.cwd,ephemeral:true,config});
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
    assert.deepEqual(idle.calls.at(-1).params,{threadId:idle.id,input:[{type:'text',text:idea('first').prompt}]});
    assert.notEqual((await f.assist(idea('more'))).sourceSessionId,idle.id);
    assert.equal(f.turns().length,3);
  }finally{await f.shutdown()}
});

test('pasting during startup claims the pending thread even on startup account notifications',async()=>{
  const pause={started:Promise.withResolvers(),ready:Promise.withResolvers()};
  const f=fixture({pause,current:'high'});
  try{
    const prepared=f.prepareTravelIdeas('current');
    await pause.started.promise;
    const sending=f.assist(idea('pasted'));
    assert.equal(f.turns().length,0);
    pause.ready.resolve();
    await prepared;
    assert.equal((await sending).sourceSessionId,'empty-0');
    assert.ok(!Object.hasOwn(f.turns()[0].params,'effort'));
    assert.equal(f.clients.length,1);
    assert.equal(f.turns().length,1);
  }finally{pause.ready.resolve();await f.shutdown()}
});

test('an expired, changed, failed or closed preparation falls back before sending exactly once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const condition of ['expired','model','account','config','failed','closed']){
    const f=fixture({failFirst:condition==='failed'});
    try{
      await f.prepareTravelIdeas('current');
      if(condition==='expired')t.mock.timers.tick(46000);
      if(condition==='model')f.change();
      if(condition==='account')f.clients[0].options.onNotification('account/updated',{});
      if(condition==='config')f.clients[0].options.onNotification('config/changed',{});
      if(condition==='closed')await f.clients[0].close();
      const result=await f.assist(idea(condition));
      assert.equal(result.sourceSessionId,'empty-1',condition);
      assert.equal(result.effectiveModel,condition==='model'?'next':'chosen');
      assert.equal(f.turns().length,1);
    }finally{await f.shutdown()}
  }
});

test('a prepared thread sends exactly once without fetching the model catalog',async t=>{
  if(process.env.OPENAI_BASE_URL)return t.skip('custom provider');
  const catalog=[{model:'chosen'}],f=fixture({catalog});
  try{
    await f.prepareTravelIdeas('current');
    assert.deepEqual(f.clients[0].calls.map(c=>c.method),['config/read','thread/start']);
    catalog[0].model='other';
    await f.assist(idea('unavailable'));
    assert.equal(f.turns().length,1);
    assert.equal(f.clients.length,1);
    assert.ok(!f.clients[0].calls.some(c=>c.method==='model/list'));
  }finally{await f.shutdown()}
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

test('itinerary drafts consume an unused thread once, opening a separate session for later segments',async()=>{
  const f=fixture({current:'ultra'});
  try{
    await f.prepareTravelIdeas('current');
    const idle=f.clients[0];
    assert.equal(f.turns().length,0);
    await f.assist(idea('day1','itinerary-draft'));
    assert.equal(f.clients.length,1);
    assert.deepEqual(idle.calls.map(c=>c.method),['config/read','thread/start','turn/start']);
    assert.deepEqual(idle.calls[1].params,{cwd:idle.cwd,ephemeral:true,config});
    assert.equal(idle.calls[2].params.threadId,idle.id);
    await f.assist(idea('next','itinerary-draft'));
    await f.assist(idea('price','itinerary-check'));
    assert.equal(f.turns().length,3);
    for(const client of f.clients){
      assert.deepEqual(client.calls.filter(c=>c.method==='thread/start').at(-1).params.config,config);
      assert.equal(client.calls.some(c=>c.method==='thread/resume'),false);
    }
    for(const {params} of f.turns()){
      assert.ok(!Object.hasOwn(params,'model'));
      assert.equal(Object.hasOwn(params,'effort'),false);
    }
  }finally{await f.shutdown()}
});
