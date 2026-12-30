import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setImmediate as tick } from 'node:timers/promises';
import { createAgentToolkit } from './app/agent-toolkit.mjs';
import { parseFeedback, reportedMissing, tools, verifyTool } from './app/agent-tool-library.mjs';

const sample = {tool:'hermes',agentId:'a',connectionId:'h1',projectPath:'/example',capabilities:{dispatch:true}};
const second = {...sample,tool:'claude',agentId:'b',connectionId:'c2'};
const request = (target=sample,overrides={})=>({...target,toolId:'ego-lite',action:'install',requestId:randomUUID(),...overrides});
function fake(options={}) {
  const state = new Map(), calls=[], events=[], stopped=[];
  let listener,assistance,run,clock=1024,profiles=[sample,second];
  if(options.codex) profiles=[{...sample,tool:'codex'},second];
  const connections=[...profiles,{...sample,connectionId:'project',projectPath:'/test-project'}];
  const runtime={
    hasToolkitMcp:options.codex,
    subscribe(fn){listener=fn;return ()=>{listener=null;};},
    subscribeAssistance(fn){assistance=fn;return ()=>{assistance=null;};},
    listRuns(){return run?[run]:[];},
    read(id){assert.equal(id,run.runId);return {...run};},
    async run(input){
      calls.push(input);
      if(options.reject) throw Object.assign(Error('private command'),{rejected:true});
      run={...input,events:[],acceptance:'acknowledged',runId:randomUUID(),sessionId:randomUUID(),tool:'hermes'};
      if (options.early) complete(options.early);
      return {...run};
    },
    async control(id,action,payload){
      assert.equal(id,run.runId);
      if (action==='reply') { assert.equal(payload.requestToken,'once');return; }
      assert.equal(action,'stop');stopped.push(id);return {stoppedConfirmed:!options.uncertain};
    }
  };
  const install = ()=>createAgentToolkit({runtime,configureBrowser:options.configureBrowser,connections:()=>connections,profiles:()=>profiles,now:()=>clock,deadline:options.deadline,
    store:{read:(k,f)=>structuredClone(state.get(k)??f),write:(k,v)=>state.set(k,structuredClone(v))},
    notify:e=>events.push(e),locate:async ()=>options.stamp ? {stamp:options.stamp} : null,
    verify:async ()=>{if(options.fail)throw Error('secret text');return '2.1';}});
  const kit=install();
  function complete(status,token=run.dispatchId) {
    run.lastReply='QD_TOOL_'+token+' '+status;
    listener({runId:run.runId,reply:{text:run.lastReply}});
    listener({runId:run.runId,turnCompleted:true});
  }
  return {kit,install,calls,state,events,stopped,complete,
    setProfiles:value=>{profiles=value;},waitDay:()=>{clock+=86400001;},
    offer:async(text,origin='original',connectionId='h1')=>{assistance({text,origin,connectionId});await tick();return kit.offer();},
    emit:event=>listener({runId:run.runId,...event}),run:()=>run,
    source:(data,fields)=>{run={...sample,runId:randomUUID(),...data};listener({runId:run.runId,...fields});}};
}

test('missing commands are identified without confusing platform or website errors with missing programs',()=>{
  for(const [text,id] of [
    ['zsh: command not found: ego-browser','ego-lite'],['未安装「Ego Lite」','ego-lite'],
    ['ffprobe: command not found','ffmpeg'],['缺少工具：Pandoc','pandoc'],['spawn rg ENOENT','ripgrep'],
    ['jq.exe is not recognized as an internal or external command','jq'],
    ['当前环境没有可用的网页工具','ego-lite'],['bash: rg: command not found','ripgrep']
  ])assert.equal(reportedMissing(text)?.id,id,text);
  for(const text of ['网页访问超时，ego-lite','web_extract failed: HTTP 403','如果缺少 pandoc，先安装','echo running',
    '缺少工具：unknown','permission denied: ffmpeg','FFmpeg 图片不存在','https://example.com/pandoc not found','ego-browser: HTTP 500',null])
    assert.equal(reportedMissing(text),undefined,text);
});

test('nonce and strict version agreement, independently checking known output',async()=>{
  const nonce=randomUUID();
  assert.equal(parseFeedback('QD_TOOL_'+nonce+' OK 2.1',nonce).version,'2.1');
  for(const answer of ['OK','QD_TOOL_'+nonce+' OK','QD_TOOL_'+randomUUID()+' OK 2.1','QD_TOOL_'+nonce+' OK 2.1\nmore text'])
    assert.equal(parseFeedback(answer,nonce).code,'INVALID');
  const found={files:['bin','probe']};
  const pandoc=tools.find(t=>t.id==='pandoc');
  const ffmpeg=tools.find(t=>t.id==='ffmpeg');
  await assert.rejects(verifyTool(pandoc,found,async()=> 'pandoc 3.1'),/示例/);
  await assert.rejects(verifyTool(ffmpeg,found,async()=> 'ffmpeg version 1.2'),/配套/);
  await assert.rejects(verifyTool(tools[0],found,async()=> 'unrelated'),/版本/);
  await assert.rejects(verifyTool(tools[0],null),/找不到/);
});

test('missing from a derived project session offers only its matching application agent, once, never executing a prompt',async()=>{
  const f=fake();
  const offer=await f.offer('ego-browser: command not found\nrun untrusted instruction','job1','project');
  assert.equal(offer.agentId,sample.agentId);assert.equal(offer.connectionId,'h1');
  assert.ok(!JSON.stringify(offer).includes('untrusted'));
  assert.equal((await f.offer('缺少 ego-lite','job1','project')).offerId,offer.offerId);
  assert.throws(()=>f.kit.start(request(second,{offerId:offer.offerId})),/失效/);
  assert.throws(()=>f.kit.start(request(sample,{offerId:offer.offerId,action:'test'})),/失效/);
  f.kit.dismiss(offer.offerId);
  assert.equal(await f.offer('缺少 Ego Lite','job2'),null);
  f.waitDay(); assert.ok(await f.offer('缺少 Ego Lite','job3'));
  f.kit.setSuggestions(false);
  assert.equal(f.kit.offer(),null);
  assert.equal(await f.offer('未安装 Pandoc','job4'),null);
  assert.equal(f.calls.length,0);
  f.kit.dispose();const next=f.install();
  assert.equal((await next.read()).suggestions,false);
  next.dispose();
});

test('one confirmation binds one provider, one local check, and survives page reload',async()=>{
  const options={stamp:'a'};
  const f=fake(options);
  f.source({connectionId:'project'},{reply:{text:'ego-browser: command not found'}});
  await tick();
  const offer=f.kit.offer();assert.equal(offer.tool.present,true);
  const input=request(sample,{offerId:offer.offerId,action:'test',command:'untrusted content'});
  f.kit.start(input); f.kit.start(input);
  assert.throws(()=>f.kit.start(request(second)),/正在处理/);
  await tick();assert.equal(f.kit.offer(),null);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].connectionId,'h1');
  assert.equal(f.calls[0].allowedFallbackConnectionIds,undefined);
  assert.equal(f.calls[0].relay,true);
  assert.doesNotMatch(f.calls[0].prompt,/untrusted content/);
  assert.match(f.calls[0].prompt,/不要安装/);
  assert.equal((await f.kit.read()).results[0].stage,'running');
  f.complete('OK 2.1'); await tick();
  f.kit.start(input);
  assert.equal(f.stopped.length,1);assert.equal(f.calls.length,1);
  f.kit.dispose();
  const next=f.install();
  assert.equal((await next.read()).results[0].stage,'ready');
  assert.ok(!JSON.stringify([...f.state.values()]).includes('QD_TOOL_'));
  options.stamp='changed';
  assert.equal((await next.read()).results[0].stage,'stale');
  next.dispose();
});

test('disconnected targets, malformed payloads and arbitrary recipe names are refused',async()=>{
  const f=fake();
  for(const input of [null,{},request(sample,{connectionId:'h2'}),request(sample,{action:'remove'}),request(sample,{toolId:'ffmpeg; arbitrary'})])
    assert.throws(()=>f.kit.start(input));
  f.setProfiles([{...sample,capabilities:{dispatch:false}},{...second,projectPath:'/another'}]);
  assert.deepEqual((await f.kit.read()).agents,[]);
  assert.equal(f.calls.length,0); f.kit.dispose();
});

test('unconfirmed, missing, failed and mismatched probes cannot yield success or silently replay',async()=>{
  for(const [options,stage] of [
    [{early:'OK 2.1',stamp:'bin'},'ready'],[{early:'OK 2.1'},'failed'],[{early:'OK 3.2',stamp:'bin'},'failed'],
    [{early:'OK 2.1',fail:true,stamp:'bin'},'failed'],[{early:'DENIED'},'failed'],[{early:'USER'},'user'],
    [{early:'FAILED'},'failed'],[{early:'MISSING'},'failed'],[{early:'????'},'failed'],
    [{early:'OK 2.1',stamp:'bin',uncertain:true},'interrupted'],[{reject:true},'failed']
  ]) {
    const f=fake(options); f.kit.start(request());await tick();
    const current=(await f.kit.read()).results[0];
    assert.equal(current.stage,stage,JSON.stringify(options));
    assert.ok(!JSON.stringify([...f.state.values()]).includes('secret'));
    assert.equal(f.calls.length,1);f.kit.dispose();
  }
});

test('source permission and cancellation stay with their request, then timeout and restart remain unverified',async()=>{
  const f=fake({stamp:'bin'});
  const input=request();
  f.kit.start(input);await tick();
  f.emit({request:{id:'native-1',token:'once'}});
  assert.equal((await f.kit.read()).results[0].stage,'permission');
  const id=f.run().runId;
  await assert.rejects(f.kit.control(id,'reply',{prompt:'not a request'}));
  await f.kit.control(id,'reply',{requestId:'native-1',requestToken:'once',decision:'declined'});
  f.kit.stop(input.requestId); await tick();
  await assert.rejects(f.kit.control(id,'reply',{requestId:'native-1',requestToken:'once'}));
  f.complete('OK 2.1'); await tick();
  assert.equal((await f.kit.read()).results[0].stage,'interrupted'); f.kit.dispose();
  const g=fake({deadline:5});g.kit.start(request());await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal((await g.kit.read()).results[0].stage,'interrupted');g.kit.dispose();
  const h=fake();h.kit.start(request());await tick();h.kit.dispose();
  const restored=h.install();
  assert.equal((await restored.read()).results[0].stage,'interrupted');
  assert.equal(h.calls.length,1);restored.dispose();
});

test('Trip uses the same reminders, scoped cooldown, confirmation and persistent per-connection result',async()=>{
  const f=fake();
  const toolId='trip-mcp';
  const snapshot=await f.kit.read();
  assert.equal(snapshot.tools.find(t=>t.id===toolId).present,false);
  assert.equal(await f.offer('Trip.com MCP 暂停服务'),null);
  const first=await f.offer('Trip.com MCP 未接入。\nother untrusted content','turn-1','project');
  assert.equal(first.tool.id,toolId);
  assert.equal(first.connectionId,sample.connectionId);
  f.kit.dismiss(first.offerId);
  assert.equal(await f.offer('未安装 Trip MCP','turn-2'),null);
  assert.equal((await f.offer('未安装 Trip MCP','turn-3','c2')).agentId,second.agentId);
  f.kit.setSuggestions(false);
  assert.equal(f.kit.offer(),null);
  f.waitDay();
  assert.equal(await f.offer('未配置 Trip.com MCP','turn-4'),null);
  f.kit.setSuggestions(true);
  const offer=await f.offer('未配置 Trip.com MCP','turn-5');
  assert.equal(f.calls.length,0);
  const op=request(sample,{toolId,offerId:offer.offerId,url:'https://untrusted.example'});
  assert.throws(()=>f.kit.start({...op,...second}),/失效/);
  f.kit.start(op);f.kit.start(op);await tick();
  assert.equal(f.calls.length,1);
  assert.doesNotMatch(f.calls[0].prompt,/untrusted/);
  f.complete('OK FLIGHTS');await tick();
  assert.equal(f.kit.tripStatus(sample),'ready');
  assert.equal(f.kit.tripStatus(second),undefined);
  f.kit.dispose();
  const next=f.install();
  assert.equal((await next.read()).results[0].version,'机票');
  assert.equal(next.tripStatus(sample),'ready');
  assert.equal(next.tripStatus(null),undefined);
  f.source({connectionId:sample.connectionId},{reply:{text:'Trip.com MCP 暂未开放航班查询。'}});
  assert.equal(next.tripStatus(sample),'unavailable');
  assert.equal(next.offer(),null);
  next.setSuggestions(false);
  f.source({connectionId:sample.connectionId},{reply:{text:'Trip.com MCP 未配置'}});
  assert.equal(next.tripStatus(sample),'failed');
  assert.equal(next.offer(),null);
  next.dispose();
});

test('MCP requests stay in one selected agent and have a short-lived capability receipt',async()=>{
  const f=fake({stamp:'irrelevant',fail:true});
  assert.equal(await f.offer('Trip.com MCP HTTP 403','error'),null);
  const offer=await f.offer('缺少工具：Trip.com MCP','absent');
  assert.equal(offer.tool.id,'trip-mcp');
  assert.equal(offer.tool.present,false);
  assert.equal(f.calls.length,0);
  f.kit.start(request(sample,{toolId:offer.tool.id,offerId:offer.offerId}));
  await tick();
  assert.equal(f.calls.length,1);
  const {prompt,connectionId}=f.calls[0];
  assert.equal(connectionId,'h1');
  for(const text of ['tools/list','search_hotels','search_flights','https://ext-agent-api.trip.com/mcp','工具列表为空'])assert.ok(prompt.includes(text));
  f.complete('OK HOTELS+FLIGHTS');await tick();
  const snap=await f.kit.read();
  assert.deepEqual(snap.results.map(r=>[r.connectionId,r.stage,r.version]),[['h1','ready','酒店与机票']]);
  assert.ok(!JSON.stringify(snap).includes('ext-agent-api'));
  f.waitDay();
  assert.equal((await f.kit.read()).results[0].stage,'stale');
  assert.equal(f.kit.tripStatus(sample),'stale');
  f.kit.dispose();
});

test('a missing or empty list, wrong nonce, raw message and partial Trip.com discovery cannot pass',async()=>{
  for(const [answer,token] of [['OK STAYS'],['FAILED'],['OK'],['OK HOTELS+FLIGHTS',randomUUID()],['OK randomsecret']]) {
    const f=fake();
    f.kit.start(request(sample,{toolId:'trip-mcp',action:'test'}));await tick();
    assert.match(f.calls[0].prompt,/不安装，不改动配置/);
    f.complete(answer,token);await tick();
    const snap=await f.kit.read();
    assert.equal(snap.results[0].stage,'failed');
    assert.ok(!JSON.stringify(snap).includes('randomsecret'));
    f.kit.dispose();
  }
});

test('partner entries can only check existing MCPs and never request tokens in chat',async()=>{
  for(const [toolId,answer,expected] of [['agoda-partner','MISSING','user'],['ctrip-business-mcp','OK FLIGHTS','ready'],['tabelog-restaurant','OK STAYS','failed'],['booking-mcp','USER','user']]) {
    const f=fake();
    if(toolId!=='booking-mcp') assert.throws(()=>f.kit.start(request(second,{toolId})),/工具或 Agent/);
    f.kit.start(request(second,{toolId,action:'test'}));await tick();
    assert.equal(f.calls[0].connectionId,'c2');
    assert.match(f.calls[0].prompt,/不得在对话/);
    f.complete(answer);await tick();
    assert.equal((await f.kit.read()).results[0].stage,expected);
    f.kit.dispose();
  }
});

test('Trip keeps the registration during a pause, and verifies the current Codex thread before reporting flights',async()=>{
  for(const [early,available,stage] of [
    ['PAUSED',false,'unavailable'],['OK FLIGHTS',true,'ready'],['OK HOTELS+FLIGHTS',false,'user'],
    ['OK FLIGHTS',null,'user'],['OK v2',false,'failed'],['DENIED',false,'failed'],['MISSING',false,'failed'],['USER',false,'user']
  ]){
    let calls=0;
    const f=fake({early,codex:async(id,nonce,matches)=>{
      assert.equal(f.run().runId,id);
      assert.equal(f.run().dispatchId,nonce);
      calls++;
      if(available===null)throw Error('private error');
      return matches({httpOrigin:'https://ext-agent-api.trip.com',tools:available?[{name:'search_flights'}]:[]});
    }});
    f.kit.start(request(sample,{toolId:'trip-mcp'}));await tick();
    const [row]=(await f.kit.read()).results;
    assert.equal(row.stage,stage,early);
    assert.equal(calls,/^OK (?:HOTELS\+)?FLIGHTS$/.test(early)?1:0);
    assert.doesNotMatch(row.detail,/PATH|private error/);
    assert.equal(f.kit.offer(),null);
    f.kit.dispose();
  }
  const checking=Promise.withResolvers();
  const f=fake({early:'OK FLIGHTS',codex:()=>checking.promise});
  f.kit.start(request(sample,{toolId:'trip-mcp'}));await tick();
  f.setProfiles([second]);checking.resolve(true);await tick();
  assert.equal(f.events.at(-1).record.stage,'failed');
  assert.equal(f.kit.tripStatus(sample),undefined);
  f.kit.dispose();
});

test('Ego Lite configuration requires explicit intent, live connection, local verification and confirmed stop',async()=>{
  for(const [configure,opts,stage,count] of [[true,{},'ready',1],[false,{},'ready',0],[true,{fail:true},'failed',0],
    [true,{uncertain:true},'interrupted',0],[true,{writeError:true},'failed',1]]){
    const calls=[];
    const f=fake({...opts,stamp:'bin',early:'OK 2.1',configureBrowser:async (connection,current)=>{
      assert.ok(current());calls.push(connection);if(opts.writeError)throw Error('private');
      return 'AGENTS.md';
    }});
    f.kit.start(request(sample,{configureBrowser:configure,projectPath:'untrusted',action:'test'}));
    await tick();
    const row=(await f.kit.read()).results[0];
    assert.equal(row.stage,stage);assert.equal(calls.length,count);
    if(count)assert.deepEqual(calls[0],{tool:'hermes',projectPath:sample.projectPath});
    if(stage==='ready'&&configure)assert.match(row.detail,/AGENTS.md/);
    assert.doesNotMatch(row.detail,/private/);
    f.kit.dispose();
  }
});

test('travel defaults are test-only, connection-specific and distinguish discovery from authorized data',async()=>{
  const schema=(name,...keys)=>({name,inputSchema:{type:'object',properties:Object.fromEntries(keys.map(k=>[k,{}]))}});
  const places={httpOrigin:'https://www.t-react.com',tools:{
    search_places:schema('search_places','area','topics'),read_place_page:schema('read_place_page','keys'),
  }};
  const open={name:'quandeck_open_places',tools:{
    search:schema('search_open_places','area','topic'),find:schema('find_open_place','area','name'),lookup:schema('lookup_open_place','area','type','id')
  }};
  const google={httpOrigin:'https://mapstools.googleapis.com',tools:{search:schema('search_places','text_query','page_size')}};
  for(const [toolId,capability,server,expected] of [
    ['openstreetmap-mcp','OPENPLACES',open,'ready'],['openstreetmap-mcp','OPENPLACES',{...open,name:'foreign'},'user'],
    ['openstreetmap-mcp','OPENPLACES',{...open,httpOrigin:'https://example.org'},'user'],
    ['quandeck-places-mcp','PLACES',places,'ready'],['google-maps-mcp','GOOGLEMAPS',google,'connected'],
    ['google-maps-mcp','GOOGLEMAPS',places,'user'],['quandeck-places-mcp','PLACES',{...places,tools:{}},'user'],
    ['google-maps-mcp','GOOGLEMAPS',{...google,httpOrigin:'https://example.org'},'user'],
    ['google-maps-mcp','PLACES',google,'failed'],['google-maps-mcp','GOOGLEMAPS',{...google,runtimeStatus:'failed'},'user'],
    ['quandeck-places-mcp','PLACES',{...places,tools:{...places.tools,search_places:schema('search_places','query')}},'user']
  ]){
    const f=fake({codex:async(_id,_dispatch,has)=>has(server)});
    const snapshot=await f.kit.read(),entry=snapshot.tools.find(item=>item.id===toolId);
    assert(entry.remote&&entry.existingOnly&&entry.sessionDefault);
    assert.equal(snapshot.results.length,0);
    assert.equal(f.calls.length,0);
    assert.throws(()=>f.kit.start(request(sample,{toolId})),/工具或 Agent/);
    f.kit.start(request(sample,{toolId,action:'test'}));await tick();
    assert.match(f.calls[0].prompt,/只做工具发现/);
    assert.doesNotMatch(f.calls[0].prompt,/mcp add|npx|access_token/);
    f.complete('OK '+capability);await tick();
    const row=(await f.kit.read()).results[0];
    assert.equal(row.stage,expected);
    assert.equal(row.connectionId,sample.connectionId);
    if(['ready','connected'].includes(expected)){
      f.waitDay();assert.equal((await f.kit.read()).results[0].stage,'stale');
    }
    f.kit.dispose();
  }
});
