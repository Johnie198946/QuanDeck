import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRuntimeDriver } from './driver.mjs';
import { spawn } from 'node:child_process';
import { createSystemAssistant } from './system-assistance.mjs';
import { commandInvocation } from '../agent-bridge.mjs';
const binary=fileURLToPath(new URL('./fixtures/system-peer.mjs',import.meta.url));
const connection={connectionId:'first',tool:'codex',binary,nodePath:process.execPath,projectPath:'/old-project-must-not-be-read'};
const schema={type:'object',properties:{schemaVersion:{const:'quandeck.ai.classify.v1'},binding:{properties:{requestId:{const:'system1'},projectId:{const:'new-project'},sourceSeq:{const:0},inputId:{const:'input1'}}}}};
const input={requestId:'system1',projectId:'new-project',connectionId:'first',tool:'codex',kind:'classify',prompt:'Only analyze explicit input',outputSchema:schema,maxTokens:2000,timeoutMs:2000};
test('system Codex runs in an empty isolated new session, separate from business runs and events',async()=>{
 const events=[],driver=createRuntimeDriver({getConnection:()=>connection,getCodexApprovalMode:()=>assert.fail('background analysis read a user grant'),onEvent:event=>events.push(event)});
 try{const [a,b]=await Promise.all([driver.assist(input),driver.assist(input)]);assert.equal(a.sourceSessionId,b.sourceSessionId);assert.equal(a.projectId,'new-project');assert.equal(a.actualTokens,23);assert.equal(a.contextPolicy,'new-isolated-session');assert.equal(a.toolPolicy,'read-only-isolated');assert.deepEqual(driver.listRuns(),[]);assert.deepEqual(events,[]);await assert.rejects(driver.assist({...input,prompt:'changed'}),/不能复用/);const next=await driver.assist({...input,requestId:'system2'});assert.notEqual(a.sourceSessionId,next.sourceSessionId);}finally{await driver.close();}
});
test('integration review uses the same isolated system adapter and cannot become a business run', async () => {
 const events = [], driver = createRuntimeDriver({ getConnection: () => connection, onEvent: event => events.push(event) });
 try {
  const receipt = await driver.assist({ ...input, requestId: 'integration-review', kind: 'integration' });
  assert.equal(receipt.requestId, 'integration-review');
  assert.equal(receipt.toolPolicy, 'read-only-isolated');
  assert.equal(receipt.contextPolicy, 'new-isolated-session');
  assert.deepEqual(driver.listRuns(), []); assert.deepEqual(events, []);
 } finally { await driver.close(); }
});
test('unconfirmed sandbox, unsupported first tool and any attempted system tool fail closed',async()=>{
 for(const tool of ['codex','dsh']){
   const driver=createRuntimeDriver({
     getConnection:()=>({...connection,tool}),
     spawnProcess:(cmd,args,options)=>spawn(cmd,args,{...options,env:{...options.env,QUANDECK_TEST_SCENARIO:'unsafe'}})
   });
   try { await assert.rejects(driver.assist({...input,tool}),{code:'SYSTEM_ADAPTER_UNSUPPORTED'});assert.equal(driver.listRuns().length,0); }
   finally{await driver.close()}
 }
 const driver=createRuntimeDriver({getConnection:()=>connection});try{await assert.rejects(driver.assist({...input,prompt:'REQUEST_TOOL'}),error=>error.code==='SYSTEM_TOOL_POLICY');}finally{await driver.close();}
});
test('system timeout has explicit unknown acceptance and never resends the same request',async()=>{
 const driver = createRuntimeDriver({ getConnection: () => connection });
 try {
  const request = { ...input, prompt: 'RETRY_TIMEOUT', timeoutMs: 1000 };
  const retriedWithoutReply = error => error.code === 'SYSTEM_TIMEOUT' && error.acceptance === 'unknown' && error.modelAcknowledged && error.modelRetried && error.retryGraceUsed;
  await assert.rejects(driver.assist(request), retriedWithoutReply);
  await assert.rejects(driver.assist(request), retriedWithoutReply);
  assert.equal(driver.listRuns().length, 0);
 } finally { await driver.close(); }
});
test('an acknowledged connectivity retry gets bounded grace without dispatching a second hello',async()=>{
 const driver=createRuntimeDriver({getConnection:()=>connection});
 try {
  const request={...input,kind:'connectivity',waitForReconnect:true,prompt:'RETRY_TIMEOUT',timeoutMs:1000};
  const pending=driver.assist(request);
  const repeated=driver.assist(request);
  const [a,b]=await Promise.allSettled([pending,repeated]);
  assert.equal(a.status,'rejected');
  assert.equal(a.reason.code,'SYSTEM_TIMEOUT');
  assert.equal(a.reason.retryGraceUsed,true);
  assert.equal(a.reason.acceptance,'unknown');
  assert.equal(a.reason,b.reason);
 } finally {await driver.close();}
});
test('closing driver cancels system inference promptly instead of waiting for the request timeout',async()=>{
 const driver=createRuntimeDriver({getConnection:()=>connection});const pending=driver.assist({...input,prompt:'TIMEOUT',timeoutMs:90000}).catch(error=>error);await new Promise(resolve=>setTimeout(resolve,60));const start=Date.now();await driver.close();const result=await pending;assert.equal(result.code,'SYSTEM_INTERRUPTED');assert(Date.now()-start<1500);assert.equal(driver.listRuns().length,0);
});
test('Claude system requests explicitly disable tools, settings, MCP and history; missing usage remains null',async()=>{
 let options;
 const sdk={query:value=>{options=value.options;return{close(){},async *[Symbol.asyncIterator](){yield{type:'system',subtype:'init',session_id:'real-claude-system',tools:[]};yield{type:'result',subtype:'success',session_id:'real-claude-system',is_error:false,structured_output:{ok:true},modelUsage:{model:{}}};}};}};
 const driver=createRuntimeDriver({getConnection:()=>({...connection,tool:'claude'}),systemSdk:sdk});
 try{const receipt=await driver.assist({...input,tool:'claude'});assert.deepEqual(options.tools,[]);assert.deepEqual(options.settingSources,[]);assert.deepEqual(options.skills,[]);assert.deepEqual(options.plugins,[]);assert.deepEqual(options.mcpServers,{});assert.equal(options.strictMcpConfig,true);assert.equal(options.persistSession,false);assert.equal(options.maxBudgetUsd,undefined);assert.equal(options.taskBudget,undefined);assert.equal(options.resume,undefined);assert.notEqual(options.cwd,connection.projectPath);assert.equal(receipt.actualTokens,null);assert.equal(receipt.sourceSessionId,'real-claude-system');assert.deepEqual(driver.listRuns(),[]);}finally{await driver.close();}
});

test('Codex selected link allows native browsing but blocks command execution in that same mode', async () => {
  const driver = createRuntimeDriver({getConnection:()=>connection,getCodexApprovalMode:()=>assert.fail('isolated lookup read a user grant')});
  const question = {...input, kind:'note-question', prompt:'CHECK_NOTE_LINK',
    noteThread:{noteId:'note-with-link',selectionSession:true}, noteLinks:['https://github.com/octocat/Hello-World']};
  try {
    const answer = await driver.assist(question);
    assert.equal(answer.toolPolicy, 'native-web-search');
    assert.equal(answer.output.answer, 'native tool reply');
    const isolated=await driver.assist({...question,requestId:'public-only',codexApprovalMode:'full',
      noteThread:{...question.noteThread,channel:'idea-sources'}});
    assert.equal(isolated.toolPolicy,'native-web-search');
    assert.equal(isolated.contextPolicy,'new-isolated-session');
    await assert.rejects(driver.assist({...question, requestId:'forbidden-command', prompt:'CHECK_NOTE_LINK COMMAND'}), error=>error.code==='SYSTEM_TOOL_POLICY');
    await assert.rejects(driver.assist({...question, requestId:'plain-note', noteLinks:undefined}), error=>error.code==='SYSTEM_TOOL_POLICY');
    assert.deepEqual(driver.listRuns(), []);
  } finally { await driver.close(); }
});

test('standalone flight lookup uses the public web tool without a saved notebook thread', async () => {
  const driver = createRuntimeDriver({getConnection:()=>connection});
  try {
    const receipt = await driver.assist({...input, kind:'flight-lookup', prompt:'CHECK_NOTE_LINK',
      projectId:'flight-search'});
    assert.equal(receipt.toolPolicy,'native-web-search');
    assert.equal(receipt.webLookupCompleted,true);
    assert.equal(receipt.contextPolicy,'new-isolated-session');
    assert.equal(receipt.noteConversation,undefined);
    assert.deepEqual(driver.listRuns(),[]);
  } finally { await driver.close(); }
});

test('an interactive flight search allows native MCP and user approvals in a fresh thread without project or vault context',async()=>{
  const unexpected=()=>assert.fail('a flight form cannot read a project directory or the vault');
  const driver=createRuntimeDriver({getConnection:()=>connection,markdownContext:unexpected,getConversationDirectory:unexpected});
  let approvals=0;
  try{
    const askAgentPermission=async ({choices})=>{
      approvals++;
      return choices.findIndex(choice=>choice.scope==='deny');
    };
    const query=id=>driver.assist({...input,kind:'flight-lookup',agentRelay:true,projectId:'flight-search',
      requestId:id,prompt:'Trip.com MCP search_flights'},undefined,{askAgentPermission});
    const first=await query('form-1'),second=await query('form-2');
    assert.equal(first.toolPolicy,'agent-defaults');
    assert.equal(first.contextPolicy,'new-agent-session');
    assert.equal(first.output.answer,'choice=decline');
    assert.equal(approvals,2);
    assert.notEqual(first.sourceSessionId,second.sourceSessionId);
  }finally{await driver.close();}
});

test('Claude flight searches expose native search without any preselected websites', async () => {
  const sdk = {query:({options})=>({close(){},async *[Symbol.asyncIterator](){
    assert.deepEqual(options.tools,['WebSearch']);
    assert.equal((await options.canUseTool('WebSearch',{query:'flight schedule'})).behavior,'allow');
    assert.equal((await options.canUseTool('Bash',{command:'none'})).behavior,'deny');
    yield {type:'system',subtype:'init',session_id:'claude-flights',tools:['WebSearch']};
    yield {type:'result',subtype:'success',session_id:'claude-flights',is_error:false,result:'only the timetable is available'};
  }})};
  const driver = createRuntimeDriver({getConnection:()=>({...connection,tool:'claude'}),systemSdk:sdk});
  try {
    const receipt = await driver.assist({...input,kind:'flight-lookup',tool:'claude',projectId:'flight-search'});
    assert.equal(receipt.toolPolicy,'native-web-search');
    assert.equal(receipt.output.answer,'only the timetable is available');
    assert.equal(receipt.webLookupCompleted,false);
  } finally { await driver.close(); }
});

test('Claude selected link exposes only WebFetch and scopes permission to the referenced repository', async () => {
  const repo = 'https://github.com/octocat/Hello-World';
  const sdk = {query:({options})=>({close(){},async *[Symbol.asyncIterator](){
    assert.deepEqual(options.tools,['WebFetch']);
    assert.equal(options.strictMcpConfig,true);
    for (const [name,url,behavior] of [
      ['WebFetch',repo,'allow'],
      ['WebFetch','https://raw.githubusercontent.com/octocat/Hello-World/master/README','allow'],
      ['WebFetch','https://github.com/octocat/other/blob/main/README','deny'],
      ['WebFetch','http://127.0.0.1/','deny'],
      ['Bash',repo,'deny'],
    ]) assert.equal((await options.canUseTool(name,{url})).behavior,behavior);
    yield {type:'system',subtype:'init',session_id:'claude-note-link',tools:['WebFetch']};
    yield {type:'assistant',session_id:'claude-note-link',message:{content:[{type:'tool_use',name:'WebFetch'}]}};
    yield {type:'result',subtype:'success',session_id:'claude-note-link',is_error:false,result:'reference answer'};
  }})};
  const driver = createRuntimeDriver({getConnection:()=>({...connection,tool:'claude'}),systemSdk:sdk});
  try {
    const receipt = await driver.assist({...input,kind:'note-question',tool:'claude',
      noteThread:{noteId:'note-with-link',selectionSession:true},noteLinks:[repo]});
    assert.equal(receipt.toolPolicy,'native-web-fetch');
    assert.equal(receipt.output.answer,'reference answer');
  } finally { await driver.close(); }
});

test('Claude system analysis resolves verified Windows npm wrappers to Node without a shell', async () => {
 const folder = String.raw`C:\Users\test & Work\AppData\Roaming\npm`;
 const entry = folder + String.raw`\node_modules\@anthropic-ai\claude-code\cli.js`;
 const node = String.raw`C:\Node Runtime\node.exe`;
 for (const extension of ['cmd', 'bat']) {
  let sdkOptions, launched;
  const shim = folder + '\\claude.' + extension;
  const argv = [entry, '--input-format', 'stream-json', '中文 "quoted"\n%PATH% ! & | $(never-execute)'];
  const resolve = (binary, args, _platform, options) => commandInvocation(binary, args, 'win32', {
   ...options, env: {},
   readFile: async file => file.endsWith('package.json') ? '{"name":"@anthropic-ai/claude-code"}' : '@"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
   isFile: async file => [entry, node].includes(file),
  });
  const sdk = { query: ({ options }) => {
   sdkOptions = options;
   options.spawnClaudeCodeProcess({ args: argv, cwd: options.cwd, env: {}, signal: options.abortController.signal });
   return { close() {}, async *[Symbol.asyncIterator]() { yield { type: 'result', subtype: 'success', session_id: 'system-windows-claude', is_error: false, structured_output: { ok: true }, modelUsage: {} }; } };
  } };
  const driver = createRuntimeDriver({
   getConnection: () => ({ ...connection, tool: 'claude', binary: shim, nodePath: node }),
   commandInvocation: resolve, systemSdk: sdk,
   spawnProcess: (binary, args, options) => { launched = { binary, args, options }; return {}; },
  });
  try {
   const receipt = await driver.assist({ ...input, tool: 'claude' });
   assert.equal(sdkOptions.pathToClaudeCodeExecutable, entry);
   assert.deepEqual(sdkOptions.tools, []);
   assert.equal(sdkOptions.strictMcpConfig, true);
   assert.equal(launched.binary, node);
   assert.deepEqual(launched.args, argv);
   assert.equal(launched.options.shell, false);
   assert.equal(launched.options.cwd, sdkOptions.cwd);
   assert.notEqual(sdkOptions.cwd, connection.projectPath);
   assert.equal(receipt.sourceSessionId, 'system-windows-claude');
   assert.deepEqual(driver.listRuns(), []);
  } finally { await driver.close(); }
 }
});

test('unverified Claude Windows wrapper is rejected before SDK or shell execution', async () => {
 let invoked = false;
 const driver = createRuntimeDriver({
  getConnection: () => ({ ...connection, tool: 'claude', binary: String.raw`C:\Unverified\claude.cmd` }),
  commandInvocation: (binary, args) => commandInvocation(binary, args, 'win32', { readFile: async () => 'echo unrelated', isFile: async () => false, env: {} }),
  systemSdk: { query: () => { invoked = true; throw new Error('must not call SDK'); } },
  spawnProcess: () => { invoked = true; throw new Error('must not start shell'); },
 });
 try {
  await assert.rejects(driver.assist({ ...input, tool: 'claude' }), failure => failure.code === 'SYSTEM_ADAPTER_UNSUPPORTED' && failure.acceptance === 'rejected' && failure.actualTokens === 0);
  assert.equal(invoked, false);
  assert.deepEqual(driver.listRuns(), []);
 } finally { await driver.close(); }
});

// Historical maxTokens metadata must never regain enforcement, even for background calls.
test('system assistance ignores legacy token limits and permits omitted maxTokens', async () => {
 const driver = createRuntimeDriver({ getConnection: () => connection });
 try {
  for (const maxTokens of [undefined, 1, 0]) {
   const receipt = await driver.assist({ ...input, requestId: `no-cap-${maxTokens}`, maxTokens });
   assert.equal(receipt.actualTokens, 23);
   assert.equal(receipt.budgetEnforcement, 'source');
   assert.equal(receipt.tokenLimit, null);
   assert.equal(receipt.budgetExceeded, false);
  }
 } finally { await driver.close(); }
});

test('a source retry gets one bounded grace period on the same admitted model request',async()=>{
 const driver=createRuntimeDriver({getConnection:()=>connection});
 try {
  const receipt=await driver.assist({...input,requestId:'recovered-transport',prompt:'RETRY_RECOVER EXPECT_LOW_EFFORT',timeoutMs:1000});
  assert.equal(receipt.actualTokens,23);assert(receipt.sourceSessionId);assert.deepEqual(driver.listRuns(),[]);
 }finally{await driver.close();}
});
test('title normalization leaves the model and reasoning to the native session',async()=>{
 const driver=createRuntimeDriver({getConnection:()=>connection});
 try {const receipt=await driver.assist({...input,requestId:'quick-title',kind:'title',prompt:'Normalize title'});assert.equal(receipt.actualTokens,23);}finally{await driver.close();}
});

test('a valid project summary above 64 KB reaches the isolated Agent without truncation', async () => {
 let received;
 const prompt = '真实项目台帐。'.repeat(6000);
 const sdk = { query: value => {
  received = value.prompt;
  return { close() {}, async *[Symbol.asyncIterator]() {
   yield { type: 'result', subtype: 'success', session_id: 'large-project-summary', is_error: false, structured_output: { ok: true }, modelUsage: {} };
  } };
 } };
 const driver = createRuntimeDriver({ getConnection: () => ({ ...connection, tool: 'claude' }), systemSdk: sdk });
 try {
  const result = await driver.assist({ ...input, tool: 'claude', kind: 'summary', prompt });
  assert(Buffer.byteLength(prompt) > 65536);
  assert.equal(received, prompt);
  assert.equal(result.sourceSessionId, 'large-project-summary');
  assert.deepEqual(driver.listRuns(), []);
 } finally { await driver.close(); }
});


test('actual streamed text, reasoning or increasing usage outlive transport deadline without another inference', async () => {
 for (const mode of ['text', 'reasoning', 'usage']) {
  const driver = createRuntimeDriver({getConnection:()=>connection});
  try {
   const began = Date.now();
   const receipt = await driver.assist({...input, requestId:`active-${mode}`, prompt:`IDLE_STREAM ${mode}`, timeoutMs:1000});
   assert(Date.now()-began > 1500, 'same request must survive the old wall-clock timeout + grace');
   assert.equal(receipt.actualTokens,23);
   assert.deepEqual(driver.listRuns(),[]);
  } finally { await driver.close(); }
 }
});

test('retry/status/empty deltas and repeated usage or fragments cannot keep a system request alive', async () => {
 for (const mode of ['noise','replay']) {
  const driver = createRuntimeDriver({getConnection:()=>connection});
  try {
   const began=Date.now();
   await assert.rejects(driver.assist({...input,requestId:`idle-${mode}`,prompt:`IDLE_STREAM ${mode}`,timeoutMs:1000}), failure => {
    assert.equal(failure.code,'SYSTEM_TIMEOUT');
    assert.equal(failure.acceptance,'unknown');
    assert.equal(failure.modelProgressed,mode==='replay');
    return true;
   });
   assert(Date.now()-began<2200, 'non-progress must not refresh the deadline');
  } finally { await driver.close(); }
 }
});

test('a stream that stops producing still times out and reports output-idle instead of ongoing network failure', async () => {
 const driver=createRuntimeDriver({getConnection:()=>connection});
 try {
  const began=Date.now();
  await assert.rejects(driver.assist({...input,requestId:'stalled-output',prompt:'IDLE_STREAM stalled',timeoutMs:1000}), failure => {
   assert.equal(failure.code,'SYSTEM_TIMEOUT');assert.equal(failure.modelProgressed,true);
   assert.match(failure.message,/持续无新增内容或用量/);assert.doesNotMatch(failure.message,/连接持续重试/);
   assert(failure.lastModelProgressAt);return true;
  });
  assert(Date.now()-began>3000);assert(Date.now()-began<4200);
 }finally{await driver.close();}
});

const note = { ...input, kind: 'note-question', prompt: '翻译\n\nNOTE_PLAIN_TEXT' };
delete note.outputSchema;

test('Codex note questions send plain text and stream the complete visible answer', async () => {
  const driver = createRuntimeDriver({ getConnection: () => connection });
  try {
    const previews = [];
    const receipt = await driver.assist(note, progress => { if (progress.text) previews.push(progress.text); });
    const expected = '一行翻译。\n' + '原样输出 '.repeat(60);
    assert.equal(previews[0], '一行翻译。');
    assert.equal(previews.at(-1), expected);
    assert(previews.every(text => !text.includes('模型推理')));
    assert.deepEqual(receipt.output, { answer: expected });
    assert.deepEqual(driver.listRuns(), []);
    await assert.rejects(driver.assist({ ...note, requestId: 'missing-schema', kind: 'classify' }),
      { code: 'SYSTEM_REQUEST_INVALID' });
  } finally { await driver.close(); }
});

test('Claude note questions stream text with no format tool or JSON schema', async () => {
  const output = '正文。\n  ';
  const sdk = { query({ prompt, options }) {
    assert.equal(prompt, note.prompt);
    assert.equal(options.outputFormat, undefined);
    assert.equal(options.includePartialMessages, true);
    return { close() {}, async *[Symbol.asyncIterator]() {
      yield { type: 'system', subtype: 'init', session_id: 'one', tools: [] };
      for (const delta of [{type:'thinking_delta',thinking:'private'}, {type:'text_delta',text:'正文'}, {type:'text_delta',text:'。\n  '}]) {
        yield { type: 'stream_event', event: { type: 'content_block_delta', delta } };
      }
      yield { type: 'assistant', message: { id: 'one', content: [{ type: 'text', text: output }] } };
      yield { type: 'result', subtype: 'success', result: output };
    } };
  } };
  const driver = createRuntimeDriver({ getConnection: () => ({ ...connection, tool: 'claude' }), systemSdk: sdk });
  try {
    const previews = [];
    const reply = await driver.assist({ ...note, tool: 'claude' }, ({text}) => { if (text) previews.push(text); });
    assert.deepEqual(reply.output, { answer: output });
    assert.equal(previews[0], '正文');
    assert.equal(previews.at(-1), output);
  } finally { await driver.close(); }
});

test('DSH note questions preserve plain text without an appended schema', async () => {
  const dsh = { ...connection, tool: 'dsh', projectPath: fileURLToPath(new URL('./fixtures', import.meta.url)), binary: fileURLToPath(new URL('./fixtures/dsh-system-peer.mjs', import.meta.url)) };
  const driver = createRuntimeDriver({ getConnection: () => dsh });
  try {
    const previews = [];
    const reply = await driver.assist({ ...note, tool: 'dsh' }, ({text}) => { if (text) previews.push(text); });
    assert.deepEqual(reply.output, { answer: '正常译文' });
    assert.deepEqual(previews, ['正常译文']);
  } finally { await driver.close(); }
});

test('custom Codex routing survives a note request and cleanup waits only on shutdown', async () => {
  for (const [config, requirements] of [
    [{ model_provider:'private-llm' }], [{ profile:'work' }], [{ openai_base_url:'https://example.invalid' }],
    [{ model_providers:{ openai:{ http_headers:{ custom:'keep' } } } }], [{chatgpt_base_url:'https://example.invalid'}],
    [{}, {modelProvider:'openai'}], [{}, {modelProviders:{openai:{}}}], [{}, 'older-server'],
  ]) {
    let release;
    const closed = new Promise(resolve => { release = resolve; });
    const assistant = createSystemAssistant({ getConnection: () => connection, initializeRuntime: async (_, { onNotification }) => ({
      async call(method, params) {
        if (method === 'config/read') return { config };
        if (method === 'configRequirements/read') {
          if (requirements === 'older-server') throw new Error('method not supported');
          return { requirements };
        }
        if (method === 'thread/start') {
          assert.equal(params.modelProvider, undefined);
          return { thread:{id:'one'}, sandbox:{type:'readOnly'}, approvalPolicy:'never', instructionSources:[] };
        }
        if (method === 'mcpServerStatus/list') return { data:[] };
        if (method === 'turn/start') {
          onNotification('item/completed', { item:{type:'agentMessage',text:'Hello'} });
          onNotification('turn/completed', { turn:{status:'completed'} });
          return { turn:{id:'test'} };
        }
        throw new Error(method);
      },
      close: () => closed,
    }) });
    try {
      const receipt = await assistant.assist(note);
      assert.equal(receipt.output.answer, 'Hello');
      let shutdownFinished = false;
      const closing = assistant.close().then(() => { shutdownFinished = true; });
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(shutdownFinished, false);
      release(); await closing;
    } finally { release(); await assistant.close(); }
  }
});

test('knowledge analysis and project reviews keep the structured contract on the native route', async () => {
  const driver = createRuntimeDriver({ getConnection: () => connection });
  try {
    for (const [projectId, tag] of [['personal-knowledge', 'personal'], ['other-project','other']]) {
      const result = await driver.assist({ ...input, projectId, requestId: projectId, kind:'integration', prompt:'CHECK_INTEGRATION_STREAM '+tag });
      assert.equal(result.toolPolicy, 'read-only-isolated');
      assert.equal(result.output.result.decision, 'keep_note');
    }
  } finally { await driver.close(); }
});

for (const kind of ['project-understanding','inspiration-extraction','activity-review','canvas-workflow','connectivity','title','task-priority','task-start-brief']) {
  test(kind + ' uses the native model and effort with a read-only structured answer', async () => {
    const driver = createRuntimeDriver({getConnection: () => ({...connection, model:'configured-model'})});
    try {
      const receipt = await driver.assist({...input, kind, prompt:'CHECK_QUICK_STRUCTURED_STREAM'});
      assert.equal(receipt.effectiveModel, 'native-peer');
      assert.equal(receipt.output.result.decision, 'keep_note');
      assert.equal(receipt.toolPolicy, 'read-only-isolated');
      assert.equal(receipt.contextPolicy, 'new-isolated-session');
    } finally { await driver.close(); }
  });
}
test('connectivity timeouts do not extend the deadline after Codex retries', async () => {
  const driver = createRuntimeDriver({ getConnection: () => connection });
  try {
    await assert.rejects(driver.assist({...input, kind:'connectivity', prompt:'RETRY_TIMEOUT', timeoutMs:1000}),
      failure => failure.code === 'SYSTEM_TIMEOUT' && failure.modelAcknowledged && failure.modelRetried && !failure.retryGraceUsed);
  } finally { await driver.close(); }
});

test('independent questions get different conversations; followups resume only the authorized answer, then branch by replay',async()=>{
  const d=createRuntimeDriver({getConnection:()=>connection});
  const ask=(id,noteId,parentRequestId)=>d.assist({...note,requestId:id,prompt:'TEST_NOTE_CONVERSATION',
    noteThread:{noteId,...(parentRequestId && {parentRequestId,history:'previous A'})}});
  try {
    const a=await ask('a','n1'),b=await ask('b','n1');assert.notEqual(a.sourceSessionId,b.sourceSessionId);
    const separate=await ask('first-other','n2');assert.notEqual(separate.sourceSessionId,a.sourceSessionId);assert.equal(separate.noteConversation,'new');
    const c=await ask('c','n1','a');assert.equal(c.sourceSessionId,a.sourceSessionId);assert.equal(c.noteConversation,'resumed');
    const branch=await ask('d','n1','a');assert.notEqual(branch.sourceSessionId,a.sourceSessionId);assert.equal(branch.output.answer,'replayed');
    const other=await ask('e','n2','c');assert.notEqual(other.sourceSessionId,c.sourceSessionId);assert.equal(other.noteConversation,'replayed');
    d.forgetNote('n1');await assert.rejects(ask('f','n1','b'), {code:'NOTE_REMOVED'});
  } finally {await d.close();}
});

test('selected passages resume the note across restart and isolate different notes, projects and old sessions', async () => {
  let persisted;
  const options = {getConnection:()=>connection,saveNoteThreads:rows=>{persisted=structuredClone(rows)}};
  const ask = (driver,requestId,noteId,projectId,selectionSession=true,channel)=>driver.assist({
    ...note,requestId,projectId,prompt:'TEST_NOTE_CONVERSATION',noteThread:{noteId,selectionSession,channel}
  });
  const first = createRuntimeDriver(options);
  let source, ideaSource;
  try {
    const legacy = await ask(first,'legacy','one','personal',false);
    const [one,two] = await Promise.all([ask(first,'first','one','personal'),ask(first,'elsewhere','two','personal')]);
    source = one.sourceSessionId;
    const idea=await ask(first,'idea-first','one','personal',true,'idea');
    ideaSource=idea.sourceSessionId;
    assert.notEqual(ideaSource,source);
    assert.notEqual(source,legacy.sourceSessionId);
    assert.notEqual(source,two.sourceSessionId);
    const linked = await ask(first,'linked','one','project-p');
    assert.notEqual(linked.sourceSessionId,source);
    assert.equal((await ask(first,'linked-again','one','project-p')).sourceSessionId,linked.sourceSessionId);
  } finally {await first.close();}
  const restarted = createRuntimeDriver({...options,initialNoteThreads:persisted});
  try {
    const next = await ask(restarted,'reopened','one','personal');
    assert.equal(next.sourceSessionId,source);
    assert.equal(next.noteConversation,'resumed');
    const idea=await ask(restarted,'idea-reopened','one','personal',true,'idea');
    assert.equal(idea.sourceSessionId,ideaSource);
    assert.equal(idea.noteConversation,'resumed');
    restarted.forgetNote('one');
    assert.ok(persisted.every(([,binding])=>binding.noteId!=='one'));
  } finally {await restarted.close();}
});

test('knowledge reasoning extends the idle deadline only for distinct completed reasoning items', async () => {
  const d=createRuntimeDriver({getConnection:()=>connection});
  const request=(projectId,mode)=>d.assist({...input,kind:'integration',projectId,requestId:projectId+mode,prompt:'IDLE_STREAM '+mode,timeoutMs:1000});
  try {
    assert.equal((await request('personal-knowledge','completed-reasoning')).actualTokens,23);
    await assert.rejects(request('personal-knowledge','duplicate-reasoning'),e=>e.code==='SYSTEM_TIMEOUT' && e.modelProgressed);
    await assert.rejects(request('other-project','completed-reasoning'),e=>e.code==='SYSTEM_TIMEOUT' && !e.modelProgressed);
  } finally {await d.close();}
});

test('reopening the desktop restores the correct note follow-up binding without storing any note text',async()=>{
  let persisted;
  const options={getConnection:()=>connection,saveNoteThreads:rows=>{persisted=structuredClone(rows)}};
  const ask=(d,requestId,parentRequestId)=>d.assist({...note,requestId,prompt:'TEST_NOTE_CONVERSATION first text',noteThread:{noteId:'persisted-note',...(parentRequestId && {parentRequestId,history:'private earlier answer'})}});
  const first=createRuntimeDriver(options);let original;
  try {original=await ask(first,'first-persisted');} finally {await first.close();}
  assert.doesNotMatch(JSON.stringify(persisted),/first text|answer|private/);
  const reopened=createRuntimeDriver({...options,initialNoteThreads:persisted});
  try {
    const reply=await ask(reopened,'second-persisted','first-persisted');
    assert.equal(reply.noteConversation,'resumed');assert.equal(original.sourceSessionId,reply.sourceSessionId);
    reopened.forgetNote('persisted-note');assert.equal(persisted.length,0);
  } finally {await reopened.close();}
});

test('deleting a source invalidates all downstream native chats while the referring note remains usable', async()=>{
  const d=createRuntimeDriver({getConnection:()=>connection});
  const ask=(requestId,sourceNoteIds=[],parentRequestId,prompt='TEST_NOTE_CONVERSATION')=>d.assist({...note,requestId,prompt,
    noteThread:{noteId:'B',sourceNoteIds,...(parentRequestId && {parentRequestId,history:'redacted lineage'})}});
  try {
    const parent=await ask('uses-A',['A']);
    const child=await ask('child-of-A',[],'uses-A');
    assert.equal(child.sourceSessionId,parent.sourceSessionId);
    const pending=ask('referenced-late',['A'],undefined,'SILENT');
    d.forgetNote('A');
    await assert.rejects(pending);
    const safe=await ask('clean-followup',[],'child-of-A');
    assert.equal(safe.noteConversation,'replayed');
    assert.notEqual(safe.sourceSessionId,child.sourceSessionId);
    assert.equal((await ask('new-in-B')).noteConversation,'new');
    await assert.rejects(ask('stale-material',['A']), {code:'NOTE_REMOVED'});
  } finally {await d.close();}
});

test('project research uses the evidence instructions and returns the digest of the actual model input', async () => {
  const driver = createRuntimeDriver({ getConnection: () => connection });
  try {
    const prompt = 'CHECK_CODE_RESEARCH';
    const response = await driver.assist({...note, prompt, projectResearch:true,
      noteThread:{noteId:'example'}, projectId:'example-project'});
    const {createHash} = await import('node:crypto');
    assert.equal(response.output.answer, 'checked');
    assert.equal(response.sentPromptSha256, createHash('sha256').update(prompt).digest('hex'));
    assert.match(response.instructionSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(driver.listRuns(), []);
  } finally { await driver.close(); }
});

test('only native project bindings admit Agent-initiated reads for the correct project and thread',async () => {
  const reads=[];
  const projectFiles={projectId:'project1',directory:'/synthetic',tools:[{name:'read_project_file'}],
    async call(name,args) {
      reads.push([name,args]);
      return {content:{text:'chosen on demand'},file:{path:args.path,startLine:1,endLine:1,sha256:'synthetic'}};
    }};
  async function run(scope,thread,tool,kind='note-question',projectResearch=true) {
    const assistant=createSystemAssistant({getConnection:()=>connection,initializeRuntime:async (_, {onRequest,onNotification})=>({
      async call(method,params) {
        if (method==='config/read') return {config:{}};
        if (method==='configRequirements/read') return {requirements:null};
        if (method==='mcpServerStatus/list') return {data:[]};
        if (method==='thread/start') {
          assert.equal(params.dynamicTools.length,scope?.projectId==='project1' && projectResearch?1:0);
          return {thread:{id:'session'},sandbox:{type:'readOnly'},approvalPolicy:'never',instructionSources:[]};
        }
        if (method==='turn/start') {
          if (kind==='integration') assert.deepEqual(params.outputSchema,schema);
          onRequest({id:'one',method:'item/tool/call',params:{threadId:thread,tool,arguments:{path:'design.md'}}});
          return {};
        }
        throw new Error(method);
      },
      reject(){}, async close(){},
      reply(_,response) {
        assert.equal(response.success,true);
        const read=JSON.parse(response.contentItems[0].text).text;
        const text=kind==='integration'?JSON.stringify({answer:read}):read;
        onNotification('item/completed',{threadId:'session',item:{type:'agentMessage',text}});
        onNotification('turn/completed',{threadId:'session',turn:{status:'completed'}});
      },
    })});
    try {
      return await assistant.assist({...note,kind,projectId:'project1',projectResearch,projectFiles,...(kind==='integration' && {outputSchema:schema})},undefined,{projectFiles:scope});
    } finally { await assistant.close(); }
  }
  assert.equal((await run(projectFiles,'session','read_project_file')).projectFileAccess.files[0].path,'design.md');
  await assert.rejects(run(undefined,'session','read_project_file'),{code:'SYSTEM_TOOL_POLICY'});
  await assert.rejects(run({...projectFiles,projectId:'other'},'session','read_project_file'),{code:'SYSTEM_TOOL_POLICY'});
  await assert.rejects(run(projectFiles,'wrong-session','read_project_file'),{code:'SYSTEM_TOOL_POLICY'});
  await assert.rejects(run(projectFiles,'session','shell'),{code:'SYSTEM_TOOL_POLICY'});
  const structured=await run(projectFiles,'session','read_project_file','integration');
  assert.deepEqual(structured.output,{answer:'chosen on demand'});
  assert.deepEqual(structured.projectFileAccess.files.map(f=>f.path),['design.md']);
  assert.ok(structured.sentPromptSha256);
  await assert.rejects(run(projectFiles,'session','read_project_file','integration',false),{code:'SYSTEM_TOOL_POLICY'});
  assert.equal(reads.length,2);
});

test('project chat stops its admitted provider process, acknowledges only the owner and preserves other requests', async () => {
  const {createAssistantRequests}=await import('../../desktop/app/assistant-protocol.mjs');
  const {randomUUID}=await import('node:crypto');
  const requests=createAssistantRequests(),driver=createRuntimeDriver({getConnection:()=>connection});
  const id=randomUUID();
  let accepted;
  const admitted=new Promise(resolve=>{accepted=resolve;});
  try {
    const answer=requests.run(1,id,signal=>driver.assist({...input,requestId:id,kind:'note-question',
      prompt:'TIMEOUT',timeoutMs:30000,noteThread:{noteId:'my-note'}},p=>{if(p.stage==='accepted')accepted();},{signal}));
    const rejected=assert.rejects(answer, failure=>failure.code==='SYSTEM_USER_CANCELLED');
    await admitted;
    assert.deepEqual(await requests.stop(2,id),{requestId:id,stopped:false});
    assert.deepEqual(await requests.stop(1,id),{requestId:id,stopped:true});
    await rejected;
    const another = await driver.assist({...input,requestId:'after-user-stop'});
    assert.equal(another.output.schemaVersion,'quandeck.ai.classify.v1');
  } finally { await driver.close(); }
});

test('assistant cancellation waits for a terminal acknowledgement and respects a completed reply', async () => {
  const {createAssistantRequests}=await import('../../desktop/app/assistant-protocol.mjs');
  const {randomUUID}=await import('node:crypto');
  const registry=createAssistantRequests(), id=randomUUID();
  let finish;
  const answer=registry.run(1,id,()=>new Promise(resolve=>{finish=resolve;}));
  await Promise.resolve();
  const stop=registry.stop(1,id);
  finish('ready');
  assert.equal(await answer,'ready');
  assert.deepEqual(await stop,{requestId:id,stopped:false});
});

test('an immediately stopped assistant request never starts inference',async()=>{
  const {createAssistantRequests}=await import('../../desktop/app/assistant-protocol.mjs');
  const {randomUUID}=await import('node:crypto');
  const registry=createAssistantRequests(),id=randomUUID();
  let invoked=false;
  const assistant=createSystemAssistant({getConnection:()=>{invoked=true;return connection;}});
  const result=registry.run(1,id,signal=>assistant.assist(input,undefined,{signal})).catch(e=>e.code);
  assert.deepEqual(await registry.stop(1,id),{requestId:id,stopped:true});
  assert.equal(await result,'SYSTEM_USER_CANCELLED');
  assert.equal(invoked,false);
});

test('Claude project chat uses the SDK persistent session and original cwd across restarts; lost sessions fail explicitly', async () => {
  const sessions=new Map(), saved=[], optionsSeen=[];
  let wrongReceipt=false;
  const sdk={query:({prompt,options})=>{
    optionsSeen.push(options);
    const sessionId=options.resume || options.sessionId;
    if(options.resume) assert.ok(sessions.has(sessionId), 'resumed an unknown session');
    const history=sessions.get(sessionId) ?? [];
    history.push(prompt); sessions.set(sessionId,history);
    const source=wrongReceipt ? 'WRONG_SESSION' : sessionId;
    return {close(){},async *[Symbol.asyncIterator](){
      yield {type:'system',subtype:'init',session_id:source,tools:[]};
      yield {type:'result',subtype:'success',session_id:source,is_error:false,result:history.join(' / ')};
    }};
  }};
  const open=()=>createRuntimeDriver({getConnection:()=>({...connection,tool:'claude'}),systemSdk:sdk,
    initialNoteThreads:saved,saveNoteThreads:rows=>saved.splice(0,saved.length,...structuredClone(rows))});
  const chat=(d,id,prompt)=>d.assist({...note,requestId:id,tool:'claude',kind:'project-chat',projectResearch:true,prompt,noteThread:{noteId:'analysis'}});
  let d=open();
  try {
    const one=await chat(d,'claude-one','问题一');
    await d.close(); d=open();
    const two=await chat(d,'claude-two','问题二');
    assert.equal(two.sourceSessionId,one.sourceSessionId);assert.equal(two.projectConversation,'resumed');
    assert.equal(two.output.answer,'问题一 / 问题二');
    const [first,next]=optionsSeen;
    assert.equal(first.persistSession,true);assert.equal(next.resume,first.sessionId);
    assert.equal(next.sessionId,undefined);assert.equal(next.cwd,first.cwd);
    assert.match(next.systemPrompt,/按用户要求的深度和格式作答/);assert.deepEqual(next.tools,[]);
    wrongReceipt=true;
    await assert.rejects(chat(d,'claude-wrong','不应进入不同会话'),{code:'SYSTEM_RECEIPT_INVALID'});
  } finally {await d.close();}
});

test('DSH continues legacy project chats in process and modern project chats across restarts', async()=>{
  const dsh={...connection,tool:'dsh',projectPath:fileURLToPath(new URL('./fixtures',import.meta.url)),binary:fileURLToPath(new URL('./fixtures/dsh-system-peer.mjs',import.meta.url))};
  let bindings=[];
  const open=()=>createRuntimeDriver({getConnection:()=>dsh,initialNoteThreads:bindings,saveNoteThreads:rows=>{bindings=structuredClone(rows);}});
  let runtime=open();
  const ask=(requestId,projectId)=>runtime.assist({...note,tool:'dsh',projectId,requestId,kind:'project-chat',projectResearch:true,noteThread:{noteId:'analysis-'+projectId}});
  const previous=process.env.QD_FIXTURE_MODERN;
  try {
    delete process.env.QD_FIXTURE_MODERN;
    const first=await ask('legacy-first','legacy'), second=await ask('legacy-next','legacy');
    assert.equal(first.output.answer,'初建');assert.equal(second.output.answer,'恢复');
    assert.equal(second.sourceSessionId,first.sourceSessionId);
    await runtime.close(); runtime=open();
    const rehydrated=await runtime.assist({...note,tool:'dsh',projectId:'legacy',requestId:'legacy-reopen',kind:'project-chat',
      projectResearch:true,noteThread:{noteId:'analysis-legacy'},projectChatHistory:[{connectionId:'first',问题:'之前的问题',回复:'已记住蓝色'}]});
    assert.equal(rehydrated.projectConversation,'restored');
    assert.notEqual(rehydrated.sourceSessionId,first.sourceSessionId);
    assert.equal(rehydrated.output.answer,'恢复上次蓝色答案');
    process.env.QD_FIXTURE_MODERN='1';
    const modern=await ask('modern-first','modern');
    await runtime.close(); runtime=open();
    const resumed=await ask('modern-reopen','modern');
    assert.equal(modern.output.answer,'初建');assert.equal(resumed.output.answer,'恢复');
    assert.equal(resumed.sourceSessionId,modern.sourceSessionId);assert.equal(resumed.projectConversation,'resumed');
  } finally {
    if(previous===undefined)delete process.env.QD_FIXTURE_MODERN;else process.env.QD_FIXTURE_MODERN=previous;
    await runtime.close();
  }
});

test('only the initial project provider inherits legacy saved replies; resumed sessions receive only the latest input', async()=>{
  const prompts=[];
  const sdk={query:({prompt,options})=>{
    prompts.push(prompt);
    return {close(){},async *[Symbol.asyncIterator](){
      yield {type:'result',subtype:'success',session_id:options.resume || options.sessionId,is_error:false,result:'收到'};
    }};
  }};
  const runtime=createRuntimeDriver({getConnection:id=>({...connection,connectionId:id,tool:'claude'}),systemSdk:sdk});
  const history=[{回复:'旧版的历史问答'},{connectionId:'provider-b',回复:'仅乙的答案'}];
  const ask=(requestId,connectionId)=>runtime.assist({...note,requestId,connectionId,tool:'claude',kind:'project-chat',projectResearch:true,
    noteThread:{noteId:'analysis'},projectChatHistory:history,prompt:'最新完整项目记忆及本次问题'});
  try {
    await ask('old-1','provider-a');await ask('old-2','provider-a');await ask('other','provider-b');
    assert.match(prompts[0],/旧版的历史问答/);assert.doesNotMatch(prompts[0],/仅乙的答案/);
    assert.equal(prompts[1],'最新完整项目记忆及本次问题');
    assert.doesNotMatch(prompts[2],/旧版的历史问答/);assert.match(prompts[2],/仅乙的答案/);
  } finally {await runtime.close();}
});

test('note Agent web capability grants Codex web search without requiring an attached link', async () => {
 const driver=createRuntimeDriver({getConnection:()=>connection});
 const request={...input, kind:'note-question', prompt:'CHECK_NOTE_LINK', noteAgentWeb:true,
   noteThread:{noteId:'flight-note',selectionSession:true}};
 try {
   const receipt=await driver.assist(request);
   assert.equal(receipt.toolPolicy,'native-web-search');
   assert.equal(receipt.webLookupCompleted,true);
   await assert.rejects(driver.assist({...request,requestId:'blocked-flight-command',prompt:'CHECK_NOTE_LINK COMMAND'}),
     error=>error.code==='SYSTEM_TOOL_POLICY');
 } finally {await driver.close();}
});

test('Claude note Agent web capability grants web search with no shell or unrelated browsing access', async () => {
 const sdk={query:({options})=>({close(){},async *[Symbol.asyncIterator](){
   assert.deepEqual(options.tools,['WebSearch']);
   assert.equal((await options.canUseTool('WebSearch',{query:'SZX KIX 2027-02-04 flights'})).behavior,'allow');
   assert.equal((await options.canUseTool('Bash',{})).behavior,'deny');
   assert.equal((await options.canUseTool('WebFetch',{url:'https://example.com'})).behavior,'deny');
   yield {type:'system',subtype:'init',session_id:'claude-flight',tools:['WebSearch']};
   yield {type:'assistant',session_id:'claude-flight',message:{content:[{type:'tool_use',name:'WebSearch'}]}};
   yield {type:'user',session_id:'claude-flight',message:{content:[{type:'tool_result',content:'search response'}]}};
   yield {type:'result',subtype:'success',session_id:'claude-flight',is_error:false,result:'source answer'};
 }})};
 const driver=createRuntimeDriver({getConnection:()=>({...connection,tool:'claude'}),systemSdk:sdk});
 try {
   const receipt=await driver.assist({...input,kind:'note-question',tool:'claude',noteAgentWeb:true,
     noteThread:{noteId:'claude-flight-note',selectionSession:true}});
   assert.equal(receipt.toolPolicy,'native-web-search');
   assert.equal(receipt.webLookupCompleted,true);
 } finally {await driver.close();}
});

test('user-directed questions keep source tools, hand off permissions, and share one scoped idea/selection thread',async()=>{
  const driver=createRuntimeDriver({getConnection:()=>connection});
  try {
    let calls=0;
    const askAgentPermission=async ({summary,choices})=>{
      assert.match(summary,/browser demo/);
      calls++;
      return choices.findIndex(choice=>choice.scope==='deny');
    };
    const turn = (requestId,channel,projectId='demo') => driver.assist({...note,requestId,projectId,agentRelay:true,
      noteThread:{noteId:'one',selectionSession:true,channel}},undefined,{askAgentPermission});
    const first=await turn('idea-direct','idea');
    assert.equal(first.output.answer,'choice=decline');
    assert.equal(first.toolPolicy,'agent-defaults');
    const next=await turn('selection-direct');
    assert.equal(next.contextPolicy,'resumed-agent-session');
    assert.equal(next.sourceSessionId,first.sourceSessionId);
    assert.notEqual((await turn('check-direct','place-check')).sourceSessionId,first.sourceSessionId);
    assert.notEqual((await turn('project-scope',undefined,'other')).sourceSessionId,first.sourceSessionId);
    const research=await turn('market-research','studio-research');
    assert.notEqual(research.sourceSessionId,first.sourceSessionId);
    const report=await turn('monthly-report','studio-briefing');
    assert.notEqual(report.sourceSessionId,research.sourceSessionId);
    assert.equal((await turn('add-evidence','studio-research')).sourceSessionId,research.sourceSessionId);
    assert.equal((await turn('resume-original')).sourceSessionId,first.sourceSessionId);
    assert.equal(calls,8);
  } finally {await driver.close();}
});

test('overlapping note selections and ideas own separate sessions, stop individually, and keep the original binding', async () => {
  let bindings;
  const driver=createRuntimeDriver({getConnection:()=>connection,saveNoteThreads:rows=>{bindings=structuredClone(rows);}});
  const ask=(requestId,askAgentPermission,signal)=>driver.assist({...note,requestId,agentRelay:true,
    noteThread:{noteId:'parallel-note',selectionSession:true,...(requestId==='first-live' && {channel:'idea'})}
  },undefined,{askAgentPermission,signal});
  const deny=async ({choices})=>choices.findIndex(choice=>choice.scope==='deny');
  let hold, accepted;
  const ready=new Promise(resolve=>{accepted=resolve;});
  const gate=new Promise(resolve=>{hold=resolve;});
  try {
    const saved=await ask('establish',deny);
    const primary=ask('first-live',async data=>{accepted();await gate;return deny(data);});
    await ready;
    const second=await ask('second-live',deny);
    assert.notEqual(second.sourceSessionId,saved.sourceSessionId);
    assert.equal(second.contextPolicy,'new-agent-session');
    assert.equal(second.output.answer,'choice=decline');
    const abort=new AbortController();
    const other=ask('stop-only-this', async data=>{
      abort.abort(Object.assign(Error('stop this one'),{code:'SYSTEM_USER_CANCELLED'}));
      await gate;
      return deny(data);
    },abort.signal);
    await assert.rejects(other,{code:'SYSTEM_USER_CANCELLED'});
    assert.equal(bindings.length,1);
    assert.equal(bindings[0][1].sourceSessionId,saved.sourceSessionId);
    hold();
    assert.equal((await primary).sourceSessionId,saved.sourceSessionId);
    assert.equal((await ask('after',deny)).sourceSessionId,saved.sourceSessionId);
  } finally { hold(); await driver.close(); }
});

test('quick travel suggestions and background sources are independent of the vault and the full consultation',async()=>{
  let reads=0,bindings=[];
  const driver=createRuntimeDriver({getConnection:()=>connection,
    markdownContext:async()=>{reads++;return ''},saveNoteThreads:rows=>{bindings=structuredClone(rows)}});
  let resume,ready;
  const gate=new Promise(resolve=>{resume=resolve});
  const started=new Promise(resolve=>{ready=resolve});
  const send=(requestId,channel)=>driver.assist({...note,requestId,agentRelay:true,
    noteThread:{noteId:'idea-subjects',channel,selectionSession:true}},undefined,{
    askAgentPermission:async({choices})=>{
      if(channel==='idea-sources'){ready();await gate}
      return choices.findIndex(c=>c.scope==='deny');
    }});
  try{
    const original=await send('full-consultation','idea');
    const before=reads;
    const first=await send('idea-text','travel-ideas');
    assert.notEqual(first.sourceSessionId,original.sourceSessionId);
    assert.equal(first.toolPolicy,'agent-defaults');
    assert.equal(first.contextPolicy,'new-agent-session');
    const sources=send('public-pages','idea-sources');
    await started;
    assert.equal(reads,before);
    const more=await send('idea-more','travel-ideas');
    assert.notEqual(more.sourceSessionId,original.sourceSessionId);
    assert.notEqual(more.sourceSessionId,first.sourceSessionId);
    assert.equal(reads,before);
    resume();
    const pages=await sources;
    assert.notEqual(pages.sourceSessionId,more.sourceSessionId);
    assert.equal(pages.toolPolicy,'agent-defaults');
    assert.equal(pages.contextPolicy,'new-agent-session');
    const beforeTickets=reads;
    const flight=await send('ticket-check','flights');
    assert.equal(reads,beforeTickets);
    assert.notEqual(flight.sourceSessionId,original.sourceSessionId);
    assert.equal(flight.toolPolicy,'agent-defaults');
    assert.equal(flight.contextPolicy,'new-agent-session');
    assert.equal((await send('back-to-ideas','idea')).sourceSessionId,original.sourceSessionId);
    assert.equal(bindings.length,1);
    assert.equal(bindings[0][1].sourceSessionId,original.sourceSessionId);
    assert.equal((await send('next-consultation','idea')).sourceSessionId,original.sourceSessionId);
  }finally{resume();await driver.close()}
});

test('guide media lookup receives native public web only, no workspace context and a structured answer',async()=>{
  const driver=createRuntimeDriver({getConnection:()=>connection,markdownContext:()=>{throw Error('project notes should not be read');}});
  try{
    const result=await driver.assist({...input,kind:'guide-photos',prompt:'CHECK_GUIDE_PHOTOS',outputSchema:{
      type:'object',properties:{photos:{type:'array',items:{type:'string'}}}}});
    assert.equal(result.toolPolicy,'native-web-search');
    assert.equal(result.webLookupCompleted,true);
    assert.deepEqual(result.output,{photos:[]});
    assert.equal(result.contextPolicy,'new-isolated-session');
  }finally{await driver.close();}
});

test('workspace Chat rereads selected evidence with fresh provider sessions, forwarding the original tool approvals',async()=>{
  const bindings=[];
  const driver=createRuntimeDriver({getConnection:()=>connection,saveNoteThreads:rows=>bindings.push(...rows)});
  let calls=0;
  try{
    const turn=requestId=>driver.assist({...note,requestId,workspaceChat:true,agentRelay:true,
      noteThread:{noteId:'global',selectionSession:true,sourceNoteIds:['evidence']}},
      undefined,{askAgentPermission:async({choices})=>{calls++;return choices.findIndex(c=>c.scope==='deny')}});
    const first=await turn('chat-a'),second=await turn('chat-b');
    assert.equal(calls,2);
    assert.equal(first.output.answer,'choice=decline');
    assert.equal(first.toolPolicy,'agent-defaults');
    assert.equal(second.contextPolicy,'new-agent-session');
    assert.notEqual(first.sourceSessionId,second.sourceSessionId);
    assert.deepEqual(bindings,[]);
    assert.deepEqual(driver.listRuns(),[]);
  }finally{await driver.close()}
});

test('travel consultation relays only public status updates and requires a separate final answer',async()=>{
  const run=async(final,progress)=>{
    const agent=createSystemAssistant({getConnection:()=>connection,initializeRuntime:async(_, {onNotification})=>({
      async call(method){
        if(method==='thread/start')return {thread:{id:'only'}};
        if(method==='turn/start'){
          const emit=(item,threadId='only')=>onNotification('item/completed',{threadId,item});
          emit({id:'r',type:'reasoning',text:'内部记录'});
          emit({id:'t',type:'mcpToolCall',text:'参数'});
          emit({id:'f',type:'agentMessage',phase:'commentary',text:'其他旅行'},'different');
          emit({id:'c',type:'agentMessage',phase:'commentary',text:'正在对照已订时段。'});
          if(final)emit({id:'a',type:'agentMessage',phase:'final_answer',text:final});
          onNotification('turn/completed',{threadId:'only',turn:{status:'completed'}});
          return {turn:{id:'fixture'}};
        }
        throw new Error(method);
      },async close(){},
    })});
    try{return await agent.assist({...note,agentRelay:true,projectId:'personal-knowledge',
      noteThread:{noteId:'trip',channel:'travel-consult',selectionSession:true}},e=>progress.push(e))}
    finally{await agent.close()}
  };
  const events=[];
  const result=await run('两种调整方式',events);
  assert.equal(result.output.answer,'两种调整方式');
  assert.deepEqual(events.filter(e=>e.commentary).map(e=>e.commentary),['正在对照已订时段。']);
  assert.doesNotMatch(JSON.stringify(events),/内部记录|参数|其他旅行/);
  await assert.rejects(run('',[]));
});

test('project-bound writing uses the current projection without resuming another note scope or adding vault excerpts',async()=>{
  let reads=0;
  const driver=createRuntimeDriver({getConnection:()=>connection,markdownContext:async()=>{reads++;return 'UNRELATED'}});
  const send=(id,scope)=>driver.assist({...note,requestId:id,agentRelay:true,
    noteThread:{noteId:'writing-ownership',channel:'studio-briefing',selectionSession:true,scopedWriting:scope}},undefined,{
    askAgentPermission:async({choices})=>choices.findIndex(c=>c.scope==='deny')});
  try{
    const before=await send('personal-writing',false);
    const prior=reads;
    const one=await send('project-writing',true);
    const two=await send('moved-writing',true);
    assert.equal(reads,prior);
    assert.notEqual(one.sourceSessionId,before.sourceSessionId);
    assert.notEqual(two.sourceSessionId,one.sourceSessionId);
    for(const answer of [one,two]){
      assert.equal(answer.contextPolicy,'new-agent-session');
      assert.equal(answer.toolPolicy,'agent-defaults');
    }
  }finally{await driver.close()}
});

test('studio flushes the tail of a public burst during a pause and resumes after a scoped retry',async()=>{
  const events=[],turns=[];
  const assistant=createSystemAssistant({getConnection:()=>connection,
    getConversationDirectory:async()=>process.cwd(),
    initializeRuntime:async(_, {onNotification})=>({
      async call(method,params){
        if(method==='thread/start')return {thread:{id:'one'}};
        if(method!=='turn/start')throw Error(method);
        turns.push(params.input[0].text);
        const emit=(key,data)=>onNotification(key,{threadId:'one',turnId:'t',...data});
        emit('turn/started',{turn:{id:'t'}});
        emit('item/started',{item:{id:'progress',type:'agentMessage',phase:'commentary'}});
        emit('item/agentMessage/delta',{itemId:'progress',delta:'仅在源会话显示'});
        emit('item/completed',{item:{id:'progress',type:'agentMessage',phase:'commentary',text:'仅在源会话显示'}});
        emit('error',{willRetry:true,error:{message:'request timed out: confidential provider text'}});
        const message='Falling back from WebSockets to HTTPS transport. confidential transport detail';
        emit('warning',{message,threadId:'unrelated'});
        emit('warning',{message,turnId:'another'});
        emit('warning',{message});
        const delta=text=>emit('item/agentMessage/delta',{itemId:'a',delta:text});
        delta('{"answer":"');
        delta('已收到首段');
        await new Promise(r=>setTimeout(r,70));
        assert.ok(events.some(e=>e.text==='{"answer":"已收到首段'));
        const text='{"answer":"已收到首段。"}';
        emit('item/completed',{item:{type:'agentMessage',phase:'final_answer',id:'a',text}});
        emit('turn/completed',{turn:{id:'t',status:'completed'}});
        return {turn:{id:'t'}};
      },async close(){}
    })});
  try{
    const result=await assistant.assist({...note,agentRelay:true,reportSentPrompt:true,projectId:'personal-knowledge',
      noteThread:{noteId:'writing',selectionSession:true,scopedWriting:true,inApp:true}},e=>events.push(e));
    assert.equal(result.output.answer,'{"answer":"已收到首段。"}');
    assert.equal(turns.length,1);
    assert.ok(turns[0].endsWith(note.prompt));
    assert.match(turns[0],/无需生成文件/);
    assert.doesNotMatch(turns[0],/请直接保存在/);
    assert.deepEqual(events.filter(e=>e.stage==='reconnecting'),[
      {stage:'reconnecting',issue:'network'},{stage:'reconnecting',transport:'https'}]);
    assert.doesNotMatch(JSON.stringify(events),/仅在源会话显示|confidential/);
  }finally{await assistant.close()}
});
