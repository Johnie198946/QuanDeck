import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath}from'node:url';import path from'node:path';
import {createClaudeRuntime,scanClaudeSessions,loadClaudeSdk,reportedClaudeTokens}from'./claude.mjs';
const binary=fileURLToPath(new URL('./fixtures/claude-peer.mjs',import.meta.url));
const connection={tool:'claude',binary,nodePath:process.execPath,projectPath:path.dirname(binary)};
const until=async p=>{for(let i=0;i<200;i++){if(p())return;await new Promise(r=>setTimeout(r,10));}throw Error('timeout');};
test('missing or partial Claude usage stays unknown instead of inventing zero',()=>{assert.equal(reportedClaudeTokens(undefined),null);assert.equal(reportedClaudeTokens({model:{}}),null);assert.equal(reportedClaudeTokens({model:{inputTokens:10}}),null);assert.equal(reportedClaudeTokens({model:{inputTokens:10,outputTokens:-1}}),null);assert.equal(reportedClaudeTokens({model:{inputTokens:0,outputTokens:0}}),0);assert.equal(reportedClaudeTokens({model:{inputTokens:12,outputTokens:4,cacheReadInputTokens:2,cacheCreationInputTokens:1}}),19);});
test('official Claude SDK performs handshake, acknowledged message, public output, tokens and close',async()=>{const events=[];const c=await createClaudeRuntime(connection,{onNotification:(method,params)=>events.push({method,params})});try{const start=await c.call('thread/start');assert.ok(start.thread.id);const receipt=await c.call('turn/start',{input:[{text:'hello'}]});assert.ok(receipt.turn.id);await until(()=>events.some(e=>e.method==='turn/completed'));assert.equal(events.find(e=>e.method==='thread/tokenUsage/updated').params.tokenUsage.total.totalTokens,19);assert.equal(events.find(e=>e.method==='item/completed').params.item.text,'公开结论');}finally{await c.close();}});
test('official SDK permission callback waits and translates deny into actual control response',async()=>{let request;const events=[];const c=await createClaudeRuntime(connection,{onRequest:r=>{request=r;},onNotification:(m,p)=>events.push(m)});try{await c.call('thread/start');await c.call('turn/start',{input:[{text:'permission'}]});await until(()=>request);assert.equal(request.params.command,'echo contract');assert.equal(events.includes('turn/completed'),false);c.reply(request.id,{decision:'decline'});await until(()=>events.includes('turn/completed'));}finally{await c.close();}});
test('official SDK structured question keeps question text as native answer key',async()=>{let request;const events=[];const c=await createClaudeRuntime(connection,{onRequest:r=>{request=r;},onNotification:(m,p)=>events.push(m)});try{await c.call('thread/start');await c.call('turn/start',{input:[{text:'question'}]});await until(()=>request);assert.equal(request.params.questions[0].id,'去几天？');c.reply(request.id,{answers:{'去几天？':{answers:['三天']}}});await until(()=>events.includes('turn/completed'));}finally{await c.close();}});
test('Claude official SDK session queries stay within configured directory',async()=>{let dir;const now=Date.now();const result=await scanClaudeSessions({connectionId:'c',projectPath:'/my-project'},{now,sdk:{listSessions:async opts=>{dir=opts.dir;return[{sessionId:'s',cwd:'/my-project',summary:'讨论',lastModified:now},{sessionId:'foreign',cwd:'/other',lastModified:now}]},getSessionMessages:async()=>[{type:'assistant',uuid:'a',message:{stop_reason:'end_turn',content:[{type:'thinking',thinking:'private'},{type:'text',text:'公开'}]}}]}});assert.equal(dir,'/my-project');assert.equal(result.sessions.length,1);assert.equal(result.sessions[0].replies[0].text,'公开');});

test('full driver Claude bridge returns acknowledged receipt and preserves source identity across resume',async()=>{
 const {createRuntimeDriver}=await import('./driver.mjs');const conn={...connection,connectionId:'claude-contract'};const d=createRuntimeDriver({getConnection:()=>conn});try{const r=await d.run({dispatchId:'first',projectId:'p',taskId:'t',agentId:'claude',connectionId:conn.connectionId,prompt:'hello'});assert.equal(r.acceptance,'acknowledged');await until(()=>d.read(r.runId).status==='waiting_reply');assert.equal(d.read(r.runId).lastReply,'公开结论');await d.control(r.runId,'stop');await d.control(r.runId,'resume',{prompt:'again'});await until(()=>d.read(r.runId).events.filter(e=>e.reply).length===2);assert.equal(d.read(r.runId).sessionId,r.sessionId);}finally{await d.close();}
});
test('Claude does not announce running before the actual SDK source acknowledges a turn',async()=>{
 const events=[];const c=await createClaudeRuntime(connection,{onNotification:(method,params)=>events.push({method,params})});try{await c.call('thread/start');const receipt=c.call('turn/start',{input:[{text:'delayed'}]});await new Promise(resolve=>setTimeout(resolve,30));assert.equal(events.some(e=>e.method==='turn/started'),false);await receipt;await until(()=>events.some(e=>e.method==='turn/completed'));assert.equal(events.filter(e=>e.method==='turn/started').length,1);}finally{await c.close();}
});

test('Claude passes only the selected native mode to its SDK and verifies it before admitting a prompt', async () => {
  for (const [mode,native] of [['manual','default'],['ai','auto'],['full','bypassPermissions']]) {
    const switches = [];
    let options, finish;
    const sdk = { query: (params) => {
      options = params.options;
      return {
        async *[Symbol.asyncIterator]() { await new Promise(resolve => {finish=resolve;}); },
        initializationResult: async () => ({}),
        setPermissionMode: async selected => { switches.push(selected); },
        close: () => finish(),
      };
    }};
    const runtime = await createClaudeRuntime(connection, {sdk, approvalMode:mode});
    try {
      await runtime.call('thread/start');
      assert.equal(options.permissionMode, native);
      assert.equal(options.allowDangerouslySkipPermissions, mode === 'full' ? true : undefined);
      assert.deepEqual(switches, mode === 'manual' ? [] : [native]);
      assert.equal(typeof options.canUseTool, 'function');
    } finally { await runtime.close(); }
  }
});

test('Claude user conversations honor global changes, verify the SDK receipt and never decide source requests',async t=>{
  const {createSystemAssistant}=await import('./system-assistance.mjs');
  const modes=[], replies=[];
  let mode='full', mismatch=false;
  const sdk={query:({options})=>{
    modes.push([options.permissionMode, options.allowDangerouslySkipPermissions]);
    return {close(){},async *[Symbol.asyncIterator](){
      const session_id=options.resume||options.sessionId;
      yield {type:'system',subtype:'init',permissionMode:mismatch?'default':options.permissionMode,session_id};
      replies.push(await options.canUseTool('Read',{file_path:'fixture.txt'},{}));
      yield {type:'result',subtype:'success',session_id,result:'ok'};
    }};
  }};
  const assistant=createSystemAssistant({getConnection:()=>connection,sdk,getAgentApprovalMode:()=>mode});
  t.after(()=>assistant.close());
  const ask=requestId=>assistant.assist({requestId,tool:'claude',connectionId:'claude',kind:'note-question',
    projectId:'personal-knowledge',agentRelay:true,noteThread:{noteId:'note',selectionSession:true},
    prompt:'test',approvalMode:'full',timeoutMs:5000},undefined,{askAgentPermission:async()=>1});
  const first=await ask('c1');
  for(const selected of ['ai','manual']){
    mode=selected;
    assert.equal((await ask('c-'+mode)).sourceSessionId,first.sourceSessionId);
  }
  assert.deepEqual(modes,[['bypassPermissions',true],['auto',undefined],['default',undefined]]);
  assert.deepEqual(replies.map(row=>row.behavior),['deny','deny','deny']);
  mismatch=true;mode='full';
  await assert.rejects(ask('c-mismatch'),/授权方式/);
  assert.equal(replies.length,3);
});
