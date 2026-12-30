import assert from 'node:assert/strict';
import test from 'node:test';
import {access,mkdtemp,readFile,writeFile,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createSystemAssistant} from './system-assistance.mjs';
import {createCodexConversations} from './codex-conversations.mjs';

function fixture({getCodexApprovalMode,markdownContext,getConversationDirectory,initialNoteThreads=[],onCall}={}){
  let connection={connectionId:'configured',binary:process.execPath,tool:'codex'},identity='one',model='native',n=0,bindings=initialNoteThreads;
  const clients=[],turns=[];
  const service=createSystemAssistant({initialNoteThreads,getConversationDirectory,getConnection:()=>connection,getCodexApprovalMode,markdownContext,saveNoteThreads:rows=>{bindings=structuredClone(rows)},
    initializeRuntime:async(_,handlers)=>{
      let thread,sequence=0;
      const notify=handlers.onNotification;
      const client={child:{},notify,closed:false,async close(){this.closed=true},async call(method,params,timeout){
        const override=await onCall?.({method,params,timeout,notify});
        if(override!==undefined)return override;
        if(method==='config/read')return {config:{}};
        if(method==='account/read')return {account:identity?{type:'chatgpt',accountId:identity}:null};
        if(method==='thread/start'||method==='thread/resume'){
          thread=params.threadId??'session-'+(++n);
          client.policy=params;
          return {thread:{id:thread},cwd:params.cwd,model,modelProvider:'openai',approvalPolicy:params.approvalPolicy,
            approvalsReviewer:params.approvalsReviewer,sandbox:{type:params.sandbox==='danger-full-access'?'dangerFullAccess':'workspaceWrite'}};
        }
        if(method==='model/list'){client.checks=(client.checks??0)+1;return {data:[{model}]}}
        if(method!=='turn/start')throw Error('unexpected '+method);
        turns.push(params);
        const id='turn-'+turns.length;
        notify('turn/started',{threadId:thread,turn:{id}});
        notify('item/completed',{threadId:thread,turnId:id,item:{type:'agentMessage',text:'ok'}});
        notify('thread/tokenUsage/updated',{threadId:thread,tokenUsage:{total:{totalTokens:++sequence*7}}});
        notify('turn/completed',{threadId:thread,turn:{id,status:'completed'}});
        return {turn:{id}};
      }};
      clients.push(client);
      handlers.onClient(client);
      return client;
    },
  });
  const ask=(requestId,noteId='a',channel='direct',projectId='personal-knowledge',signal)=>service.assist({
    requestId,projectId,kind:'note-question',...connection,agentRelay:true,prompt:requestId,
    noteThread:{noteId,selectionSession:true,channel},timeoutMs:2000},undefined,{signal});
  const read=(requestId,directory,tools=[])=>service.assist({
    requestId,projectId:'p',kind:'note-question',...connection,agentRelay:true,prompt:requestId,projectResearch:true,
    noteThread:{noteId:'a',selectionSession:true,channel:'studio-research'},timeoutMs:2000},
    undefined,{projectFiles:{projectId:'p',directory,tools}});
  return {service,clients,turns,ask,read,bindings:()=>bindings,account:value=>identity=value,
    configure:()=>{connection={...connection}},model:value=>model=value};
}

test('a temporary question neither reads nor replaces the main note session and cannot be replayed after disposal',async()=>{
  const f=fixture();
  const temporary=id=>f.service.assist({requestId:id,projectId:'personal-knowledge',kind:'note-question',
    tool:'codex',connectionId:'configured',agentRelay:true,prompt:'只问一次',
    noteThread:{noteId:'a',channel:'direct',selectionSession:true,temporary:true,parentRequestId:'root'},timeoutMs:2000});
  try{
    const root=await f.ask('root'),before=f.bindings();
    const [preview,duplicate]=await Promise.all([temporary('preview'),temporary('preview')]);
    assert.notEqual(preview.sourceSessionId,root.sourceSessionId);
    assert.equal(duplicate.sourceSessionId,preview.sourceSessionId);
    assert.deepEqual(f.bindings(),before);
    await assert.rejects(temporary('preview'),{code:'PREVIEW_FINISHED'});
    assert.equal(f.turns.length,2);
    assert.equal((await f.ask('again')).sourceSessionId,root.sourceSessionId);
  }finally{await f.service.close()}
});

test('typing only prepares discovery, then verifies the current account and approval mode at submission',async()=>{
  let mode='full';
  const calls=[];
  const f=fixture({getConversationDirectory:async()=>({directory:tmpdir()}),getCodexApprovalMode:()=>mode,
    onCall:({method,params})=>{calls.push([method,params])}});
  const prepare=()=>f.service.prepareConversation('configured','personal-knowledge',tmpdir());
  try{
    await Promise.all([prepare(),prepare()]);
    assert.deepEqual(calls,[['account/read',{refreshToken:false}]]);
    assert.equal(f.bindings().length,0);
    assert.equal(f.turns.length,0);
    mode='manual';
    f.account('current');
    const reply=await f.ask('message');
    assert.equal(f.clients.length,1);
    assert.equal(f.clients[0].policy.sandbox,'workspace-write');
    assert.equal(calls.filter(([method])=>method==='account/read').length,2);
    assert.equal(calls.filter(([method])=>method==='turn/start').length,1);
    assert.equal(f.turns[0].input[0].text.split('\n').at(-1),'message');
    assert.equal((await f.ask('follow-up')).sourceSessionId,reply.sourceSessionId);
    assert.equal(f.clients.length,1);
    assert.equal(f.turns.length,2);
  }finally{await f.service.close()}
});

test('a live project conversation takes precedence over another input preparation',async()=>{
  const f=fixture({getConversationDirectory:async()=>tmpdir()});
  const prepare=()=>f.service.prepareConversation('configured','project',tmpdir(),true);
  const ask=requestId=>f.service.assist({requestId,projectId:'project',kind:'project-chat',connectionId:'configured',
    tool:'codex',agentRelay:true,prompt:requestId,noteThread:{noteId:'project-note'},timeoutMs:2000});
  try{
    await prepare();
    const first=await ask('first');
    await prepare();
    const next=await ask('next');
    assert.equal(first.sourceSessionId,next.sourceSessionId);
    assert.equal(f.clients.length,1);
    assert.equal(f.turns.length,2);
  }finally{await f.service.close()}
});

test('project discussions resume only at the same task or comparison scope',async()=>{
  const f=fixture();
  const ask=(requestId,discussionScope)=>f.service.assist({requestId,projectId:'a',kind:'project-chat',
    connectionId:'configured',tool:'codex',agentRelay:true,prompt:requestId,
    noteThread:{noteId:'project-note',discussionScope},timeoutMs:2000});
  try{
    const root=await ask('project'),a=await ask('task-a','task-a'),b=await ask('task-b','task-b');
    assert.equal(new Set([root,a,b].map(r=>r.sourceSessionId)).size,3);
    assert.equal((await ask('return-a','task-a')).sourceSessionId,a.sourceSessionId);
    assert.equal((await ask('return-project')).sourceSessionId,root.sourceSessionId);
  }finally{await f.service.close()}
});

test('a pending discovery cannot delay a paste, retry the turn or serve a later note',async()=>{
  let release,started,reads=0;
  const first=new Promise(resolve=>started=resolve);
  const pending=new Promise(resolve=>release=resolve);
  const f=fixture({getConversationDirectory:async()=>tmpdir(),onCall:({method})=>{
    if(method==='account/read'&&!reads++){started();return pending}
  }});
  try{
    const preparing=f.service.prepareConversation('configured','personal-knowledge',tmpdir());
    await first;
    await f.ask('pasted');
    assert.ok(f.clients[0].closed);
    release();
    await preparing;
    await f.ask('separate','b');
    assert.equal(f.clients.length,3);
    assert.deepEqual(f.turns.map(t=>t.input[0].text.split('\n').at(-1)),['pasted','separate']);
  }finally{release();await f.service.close()}
});

test('only one concurrent submission can claim a prepared client for its trusted owner',async()=>{
  const f=fixture({getConversationDirectory:async r=>({directory:tmpdir(),projectId:r.noteThread.noteId==='b'?'other':'owner'})});
  try{
    await f.service.prepareConversation('configured','owner',tmpdir());
    await f.ask('different','b');
    assert.equal(f.clients[0].policy,undefined);
    const [a,c]=await Promise.all([f.ask('one','a'),f.ask('two','c')]);
    assert.notEqual(a.sourceSessionId,c.sourceSessionId);
    assert.equal(f.clients.length,3);
    assert.equal(f.clients.filter(client=>client.policy).length,3);
    assert.equal(f.turns.length,3);
  }finally{await f.service.close()}
});

test('reconfiguration, stale account, deleted project or unexpected activity invalidates a spare',async()=>{
  const f=fixture({getConversationDirectory:async()=>tmpdir()});
  const prepare=()=>f.service.prepareConversation('configured','personal-knowledge',tmpdir());
  try{
    for(const event of ['turn/started','account/login/completed','config/changed']){
      await prepare();
      f.clients.at(-1).notify(event,{});
      assert.ok(f.clients.at(-1).closed);
    }
    await prepare();
    const stale=f.clients.at(-1);
    f.configure();
    await f.ask('changed');
    assert.ok(stale.closed);
    assert.equal(f.turns.length,1);
    await prepare();
    await f.service.stopProject('personal-knowledge');
    assert.ok(f.clients.every(client=>client.closed));
    const count=f.clients.length;
    await prepare();
    assert.equal(f.clients.length,count);
  }finally{await f.service.close()}
});

test('late startup notifications require matching accounts and never authorize a changed account',async()=>{
  for(const changed of [false,true]){
    let reads=0;
    const f=fixture({getConversationDirectory:async()=>tmpdir(),onCall:({method})=>{if(method==='account/read')reads++}});
    try{
      await f.service.prepareConversation('configured','personal-knowledge',tmpdir());
      f.clients[0].notify('account/updated',{});
      if(changed)f.account('changed');
      await f.ask('one');
      assert.equal(f.clients.length,changed?2:1);
      assert.equal(f.clients[0].closed,changed);
      assert.equal(reads,3); // discovery, startup confirmation, actual submission
      assert.equal(f.turns.length,1);
    }finally{await f.service.close()}
  }
});

test('unused preparations expire, and shutdown waits for late initialization without opening a turn',async t=>{
  // Directory stat is real I/O. Hold the expiry clock still until preparation
  // completes, including on a busy host where stat alone can exceed 30 ms.
  t.mock.timers.enable({apis:['setTimeout']});
  const pool=createCodexConversations({prepareMs:30});
  const original={tool:'codex',binary:process.execPath};
  let closingCount=0,closed=0,reads=0,start,release;
  const rpc={async close(){closingCount++;await new Promise(resolve=>setImmediate(resolve));closed++},async call(){reads++}};
  const init={original,cwd:tmpdir(),projectId:'p',connect:async h=>{h.onClient(rpc);return rpc}};
  try{
    await pool.prepare({...init,original:{...original,tool:'claude'}});
    assert.equal(reads,0);
    await pool.prepare(init);
    t.mock.timers.tick(29);
    assert.equal(closingCount,0);
    t.mock.timers.tick(1);
    assert.equal(closingCount,1);
    await pool.close();
    assert.equal(closed,1);
    assert.equal(reads,1);
    const entered=new Promise(resolve=>start=resolve),gate=new Promise(resolve=>release=resolve);
    const ready=pool.prepare({...init,connect:async h=>{start();await gate;return init.connect(h)}});
    assert.equal(await Promise.race([entered.then(()=>true),ready.then(()=>false)]),true,'late preparation did not enter connect');
    const closing=pool.close();
    release();
    await closing;
    assert.equal(closed,2);
    assert.equal(reads,1);
  }finally{release?.();await pool.close()}
});

test('changing the desktop mode drops an idle client but resumes the original note with the new settings',async()=>{
  let mode='full';
  const f=fixture({getCodexApprovalMode:()=>mode});
  try{
    const first=await f.ask('start');
    assert.equal(f.clients[0].policy.sandbox,'danger-full-access');
    await f.ask('same');
    assert.equal(f.clients.length,1);
    for(const next of ['manual','ai','full']){
      const previous=f.clients.at(-1);
      mode=next;
      const result=await f.ask('next-'+next);
      assert.equal(result.sourceSessionId,first.sourceSessionId);
      assert.ok(previous.closed);
      const {threadId,sandbox,approvalsReviewer}=f.clients.at(-1).policy;
      assert.equal(threadId,first.sourceSessionId);
      assert.equal(sandbox,next==='full'?'danger-full-access':'workspace-write');
      assert.equal(approvalsReviewer,next==='ai'?'auto_review':'user');
    }
    assert.equal(f.turns.length,5);
    assert.equal(f.bindings().length,1);
  }finally{await f.service.close()}
});

test('a downgrade during prompt preparation never sends the note with an earlier grant',async()=>{
  let mode='full';
  const f=fixture({getCodexApprovalMode:()=>mode,markdownContext:async()=>{mode='manual'}});
  try{
    await assert.rejects(f.ask('downgrade','a','studio-briefing'),{code:'CODEX_APPROVAL_CHANGED',acceptance:'rejected'});
    assert.ok(f.clients[0].closed);
    assert.equal(f.turns.length,0);
    assert.equal(f.bindings().length,0);
    await f.ask('resend','a','studio-briefing');
    assert.equal(f.turns.length,1);
    assert.equal(f.clients[1].policy.sandbox,'workspace-write');
  }finally{await f.service.close()}
});

test('bound direct turns share only a healthy verified process, without model checks and per-turn usage',async()=>{
  const f=fixture();
  try{
    const a=await f.ask('first'),b=await f.ask('second');
    assert.equal(a.sourceSessionId,b.sourceSessionId);
    assert.equal(f.clients.length,1);
    assert.equal(f.clients[0].checks??0,0);
    assert.equal(a.actualTokens,7);assert.equal(b.actualTokens,7);
    assert.equal(f.turns.length,2);
    assert.equal(f.turns[1].input[0].text,'second');
    const other=await f.ask('other','b');
    const writing=await f.ask('write','a','studio-research');
    assert.notEqual(a.sourceSessionId,other.sourceSessionId);
    assert.notEqual(a.sourceSessionId,writing.sourceSessionId);
    assert.equal(f.clients.length,3);
    f.service.forgetNote('a');
    assert.ok(f.clients[0].closed&&f.clients[2].closed&&!f.clients[1].closed);
    await f.service.stopProject('personal-knowledge');
    assert.ok(f.clients.every(client=>client.closed));
  }finally{await f.service.close()}
});

test('an account event, a changed connection or a different signed-in user invalidates an idle client',async()=>{
  const f=fixture();
  try{
    const a=await f.ask('first');
    f.clients[0].notify('account/updated',{});
    assert.ok(f.clients[0].closed);
    const b=await f.ask('second');
    assert.equal(a.sourceSessionId,b.sourceSessionId);
    f.configure();
    const c=await f.ask('third');
    assert.equal(b.sourceSessionId,c.sourceSessionId);
    assert.equal(f.clients.length,3);
    assert.ok(f.clients[1].closed);
    f.account('two');
    const d=await f.ask('fourth');
    assert.equal(d.noteConversation,'new');
    assert.notEqual(d.sourceSessionId,c.sourceSessionId);
    assert.ok(f.clients[2].closed);
    assert.equal(f.turns[3].input[0].text,'fourth');
    assert.equal(f.bindings().length,1);
    assert.equal(f.bindings()[0][1].accountScope.length,64);
    f.account(null);
    await assert.rejects(f.ask('unknown'),{code:'CODEX_ACCOUNT_UNVERIFIED',acceptance:'rejected'});
    assert.equal(f.turns.length,4);
  }finally{await f.service.close()}
});

test('an immediate follow-up waits for idle account cleanup before recreating its directory',async()=>{
  const f=fixture();
  let release,follow;
  const closing=new Promise(resolve=>{release=resolve});
  try{
    const first=await f.ask('first');
    const client=f.clients[0],directory=client.policy.cwd;
    assert.equal(directory,join(tmpdir(),'quandeck-note-selection-'+f.bindings()[0][1].workspaceId));
    client.close=async()=>{client.closed=true;await closing};
    client.notify('account/updated',{});
    // Hold the old process in shutdown with the directory already gone.
    await rmdir(directory);
    follow=f.ask('second');
    await delay(30);
    await assert.rejects(access(directory),{code:'ENOENT'});
    release();
    assert.equal((await follow).sourceSessionId,first.sourceSessionId);
    await access(directory);
    assert.equal(f.turns.length,2);
  }finally{release();await follow?.catch(()=>{});await f.service.close()}
});

async function savedNote(){
  const first=fixture();
  try{
    await first.ask('original');
    return first.bindings();
  }finally{await first.service.close()}
}

test('a cold follow-up recovers a slow or incomplete account read before resuming and sending exactly once',async()=>{
  const initialNoteThreads=await savedNote();
  for(const first of [Error('Agent 连接准备超时（account/read）'),Error('workspace routing discovery failed'),{account:null},{account:{type:'chatgpt'}}]){
    const calls=[],timeouts=[];
    const f=fixture({initialNoteThreads,onCall:({method,params,timeout})=>{
      calls.push(method);
      if(method!=='account/read')return;
      assert.deepEqual(params,{refreshToken:false});
      timeouts.push(timeout);
      if(timeouts.length===1){
        if(first instanceof Error)throw first;
        return first;
      }
    }});
    try{
      const result=await f.ask('follow-up');
      assert.equal(result.noteConversation,'resumed');
      assert.equal(result.sourceSessionId,initialNoteThreads[0][1].sourceSessionId);
      assert.deepEqual(calls.slice(0,4),['account/read','account/read','config/read','thread/resume']);
      assert.equal(timeouts.length,2);
      assert.ok(Math.max(...timeouts)>3000&&timeouts[0]+timeouts[1]<=12000);
      assert.equal(f.turns.length,1);
      assert.equal(f.turns[0].input[0].text,'follow-up');
      assert.equal(f.bindings()[0][1].accountScope,initialNoteThreads[0][1].accountScope);
    }finally{await f.service.close()}
  }
});

test('cancelling an account read or losing a turn acknowledgement never sends the prompt twice',async()=>{
  const initialNoteThreads=await savedNote();
  for(const cancel of [true,false]){
    const stop=new AbortController();
    const calls=[];
    const f=fixture({initialNoteThreads,onCall:({method})=>{
      calls.push(method);
      if(cancel&&method==='account/read'){
        stop.abort(Error('cancelled'));
        throw Error('workspace routing discovery failed');
      }
      if(method==='turn/start')throw Error('request timed out after dispatch');
    }});
    try{
      await assert.rejects(f.ask('once','a','direct','personal-knowledge',stop.signal));
      assert.equal(calls.filter(method=>method==='turn/start').length,cancel?0:1);
      assert.equal(calls.filter(method=>method==='account/read').length,1);
      assert.equal(f.clients.length,1);
      assert.deepEqual(f.bindings(),initialNoteThreads);
    }finally{await f.service.close()}
  }
});

test('missing ownership or explicit sign-out keeps the original binding and never opens a thread',async()=>{
  const initialNoteThreads=await savedNote();
  for(const [problem,count,code] of [
    [Error('Agent 连接准备超时（account/read）'),2,'CODEX_ACCOUNT_UNVERIFIED'],
    [{account:null},2,'CODEX_ACCOUNT_UNVERIFIED'],
    [{account:{type:'apiKey'}},1,'CODEX_ACCOUNT_UNVERIFIED'],
    [{account:null,requiresOpenaiAuth:true},1,'CODEX_LOGIN_REQUIRED'],
    [Object.assign(Error('private diagnostic'),{status:401}),1,'CODEX_LOGIN_REQUIRED'],
  ]){
    const calls=[];
    const f=fixture({initialNoteThreads,onCall:({method})=>{
      calls.push(method);
      if(problem instanceof Error)throw problem;
      return problem;
    }});
    try{
      await assert.rejects(f.ask('hold'),err=>{
        assert.equal(err.code,code);
        assert.equal(err.acceptance,'rejected');
        assert.equal(err.actualTokens,0);
        assert.match(err.message,/未发送/);
        assert.doesNotMatch(err.message,/private diagnostic|请重新测试连接/);
        return true;
      });
      assert.deepEqual(calls,Array(count).fill('account/read'));
      assert.deepEqual(f.bindings(),initialNoteThreads);
      assert.ok(f.clients[0].closed);
    }finally{await f.service.close()}
  }
});

test('a late startup account notification must be confirmed before sending, with no second turn on changes',async()=>{
  const initialNoteThreads=await savedNote();
  for(const event of ['same','different','unknown','config/changed','account/login/completed']){
    let reads=0;
    const f=fixture({initialNoteThreads,onCall:({method,notify})=>{
      if(method==='thread/resume')notify(event.includes('/')?event:'account/updated',{});
      if(method==='account/read'&&++reads>1){
        if(event==='different')return {account:{type:'chatgpt',accountId:'other'}};
        if(event==='unknown')return {account:null};
      }
    }});
    try{
      if(event==='same'){
        assert.equal((await f.ask('confirmed')).noteConversation,'resumed');
        assert.equal(reads,2);
        assert.equal(f.turns.length,1);
      }else{
        await assert.rejects(f.ask('hold'),{acceptance:'rejected'});
        assert.equal(f.turns.length,0);
        assert.deepEqual(f.bindings(),initialNoteThreads);
      }
    }finally{await f.service.close()}
  }
});

test('only a verified personal direct thread from its own legacy scratch directory can move into the first output directory',async t=>{
  const initialNoteThreads=await savedNote();
  const original=initialNoteThreads[0][1];
  const directory=await mkdtemp(join(tmpdir(),'qd-personal-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const old=join(tmpdir(),'quandeck-note-selection-'+original.workspaceId);
  let migrated;
  for(const scenario of ['same','interrupted','wrong-cwd','wrong-id','wrong-receipt','unverified','project','different-account','restart']){
    const calls=[];
    const binding=scenario==='restart'?migrated:initialNoteThreads;
    const f=fixture({initialNoteThreads:binding,getConversationDirectory:async()=>({directory,personalNote:scenario!=='project'}),
      onCall:({method,params})=>{
        calls.push(method);
        if(method==='thread/read'){
          assert.deepEqual(params,{threadId:original.sourceSessionId,includeTurns:false});
          const cwd=scenario==='interrupted'?directory:scenario==='wrong-cwd'?join(directory,'other'):old;
          return {thread:{id:scenario==='wrong-id'?'other':params.threadId,cwd}};
        }
        if(method==='thread/resume'&&scenario==='wrong-receipt')return {thread:{id:params.threadId},cwd:old};
      }});
    try{
      if(scenario==='unverified')f.account(null);
      if(scenario==='different-account')f.account('other');
      if(scenario.startsWith('wrong-')||scenario==='unverified'){
        await assert.rejects(f.ask('hold'),{acceptance:'rejected'});
        assert.equal(f.turns.length,0);
        assert.deepEqual(f.bindings(),binding);
        if(scenario!=='wrong-receipt')assert.ok(!calls.includes('thread/resume'));
        if(scenario==='unverified')assert.ok(!calls.includes('thread/read'));
      }else{
        const result=await f.ask('follow-up');
        const resume=['same','interrupted','restart'].includes(scenario);
        assert.equal(result.noteConversation,resume?'resumed':'new',scenario);
        assert.equal(calls.includes('thread/read'),resume&&scenario!=='restart');
        assert.equal(calls.includes('thread/resume'),resume);
        assert.equal(f.turns.length,1);
        assert.equal(f.clients[0].policy.cwd,directory);
        if(resume)assert.equal(f.turns[0].threadId,original.sourceSessionId);
        if(scenario==='same'){
          migrated=f.bindings();
          assert.ok(migrated[0][1].fileScope);
          assert.equal(migrated[0][1].accountScope,original.accountScope);
        }
      }
    }finally{await f.service.close()}
  }
});

test('a new directory or tool schema creates a fresh process and a fresh thread',async()=>{
  const f=fixture();
  try{
    const a=await f.read('first','/synthetic-a'),b=await f.read('second','/synthetic-b');
    const c=await f.read('third','/synthetic-b',[{name:'read_project_file'}]);
    assert.notEqual(a.sourceSessionId,b.sourceSessionId);
    assert.notEqual(c.sourceSessionId,b.sourceSessionId);
    assert.equal(f.clients.length,3);
    assert.ok(f.clients[0].closed&&f.clients[1].closed);
    assert.equal(f.turns[2].input[0].text,'third');
  }finally{await f.service.close()}
});

test('a stale catalog cannot block a native turn on an idle client',async t=>{
  if(process.env.OPENAI_BASE_URL)return t.skip('custom provider');
  const f=fixture();
  try{
    await f.ask('first');
    f.model('different');
    await f.ask('pending');
    assert.equal(f.turns.length,2);assert.equal(f.clients[0].checks??0,0);
  }finally{await f.service.close()}
});

test('a bounded pool drops the oldest idle entry, then expires and cleans up the last one',async()=>{
  const pool=createCodexConversations({idleMs:35,capacity:1});
  const entries=[];
  try {
    for(const key of ['a','b']){
      const cwd=await mkdtemp(join(tmpdir(),'qd-pool-'));
      const entry=await pool.acquire({key,original:{binary:process.execPath},projectId:'p',cwd,
        cleanup:()=>rm(cwd,{recursive:true,force:true}),
        signal:new AbortController().signal,handlers:{},connect:async()=>({child:{},call:async()=>({account:{type:'chatgpt',accountId:key}}),
          async close(){this.closed=true}})});
      entry.session={model:'test'};entry.threadId=key;
      assert.ok(pool.park(entry));entries.push(entry);
    }
    assert.ok(entries[0].rpc.closed);
    await delay(100);
    assert.ok(entries[1].rpc.closed);
  }finally{await pool.close()}
});

test('project outputs survive session shutdown, cold paths never reuse an old cwd, tool permissions are unchanged', async t=>{
  const first=await mkdtemp(join(tmpdir(),'qd-first-'));
  const second=await mkdtemp(join(tmpdir(),'qd-second-'));
  t.after(async()=>{for(const dir of [first,second])await rm(dir,{recursive:true,force:true})});
  let directory=first;
  const f=fixture({getCodexApprovalMode:()=> 'manual',getConversationDirectory:async()=>directory});
  const html=join(first,'汇报.html');
  await writeFile(html,'<h1>交付文件</h1>');
  try{
    const one=await f.ask('写一份 HTML 汇报','a','direct','p');
    assert.equal(f.clients[0].policy.cwd,first);
    assert.equal(f.clients[0].policy.sandbox,'workspace-write');
    assert.match(f.turns[0].input[0].text,/当前工作目录.*Downloads/);
    assert.ok(f.turns[0].input[0].text.endsWith('写一份 HTML 汇报'));
    assert.equal((await f.ask('继续','a','direct','p')).sourceSessionId,one.sourceSessionId);
    directory=second;
    assert.notEqual((await f.ask('换目录','a','direct','p')).sourceSessionId,one.sourceSessionId);
    assert.ok(f.clients[0].closed);
    assert.equal(f.clients[1].policy.cwd,second);
    assert.equal(await readFile(html,'utf8'),'<h1>交付文件</h1>');
    await writeFile(join(second,'版本二.html'),'v2');
    await f.service.assist({requestId:'single',projectId:'personal-knowledge',kind:'note-question',connectionId:'configured',
      tool:'codex',agentRelay:true,prompt:'整理汇报',noteThread:{noteId:'b',selectionSession:true,scopedWriting:true},timeoutMs:2000});
    assert.equal(f.clients.at(-1).policy.cwd,second);
    assert.ok(f.clients.at(-1).closed);
    await f.service.assist({requestId:'chat',projectId:'p',kind:'project-chat',connectionId:'configured',
      tool:'codex',agentRelay:true,prompt:'项目对话',noteThread:{noteId:'project-analysis'},timeoutMs:2000});
    assert.equal(f.clients.at(-1).policy.cwd,second);
    f.service.forgetNote('a');
  }finally{await f.service.close()}
  assert.equal(await readFile(html,'utf8'),'<h1>交付文件</h1>');
  assert.equal(await readFile(join(second,'版本二.html'),'utf8'),'v2');
});
