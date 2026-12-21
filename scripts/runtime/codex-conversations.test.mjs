import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createSystemAssistant} from './system-assistance.mjs';
import {createCodexConversations} from './codex-conversations.mjs';

function fixture(){
  let connection={connectionId:'configured',binary:process.execPath,tool:'codex'},identity='one',model='native',n=0,bindings=[];
  const clients=[],turns=[];
  const service=createSystemAssistant({getConnection:()=>connection,saveNoteThreads:rows=>{bindings=structuredClone(rows)},
    initializeRuntime:async(_,handlers)=>{
      let thread,sequence=0;
      const notify=handlers.onNotification;
      const client={child:{},notify,closed:false,async close(){this.closed=true},async call(method,params){
        if(method==='config/read')return {config:{}};
        if(method==='account/read')return {account:identity?{type:'chatgpt',accountId:identity}:null};
        if(method==='thread/start'||method==='thread/resume'){
          thread=params.threadId??'session-'+(++n);
          return {thread:{id:thread},model,modelProvider:'openai'};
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
  const ask=(requestId,noteId='a',channel='direct',projectId='personal-knowledge')=>service.assist({
    requestId,projectId,kind:'note-question',...connection,agentRelay:true,prompt:requestId,
    noteThread:{noteId,selectionSession:true,channel},timeoutMs:2000});
  const read=(requestId,directory,tools=[])=>service.assist({
    requestId,projectId:'p',kind:'note-question',...connection,agentRelay:true,prompt:requestId,projectResearch:true,
    noteThread:{noteId:'a',selectionSession:true,channel:'studio-research'},timeoutMs:2000},
    undefined,{projectFiles:{projectId:'p',directory,tools}});
  return {service,clients,turns,ask,read,bindings:()=>bindings,account:value=>identity=value,
    configure:()=>{connection={...connection}},model:value=>model=value};
}

test('bound direct turns share only a healthy verified process, with fresh model checks and per-turn usage',async()=>{
  const f=fixture();
  try{
    const a=await f.ask('first'),b=await f.ask('second');
    assert.equal(a.sourceSessionId,b.sourceSessionId);
    assert.equal(f.clients.length,1);
    if(!process.env.OPENAI_BASE_URL)assert.equal(f.clients[0].checks,2);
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

test('a stale native catalog does not let the next prompt leave on an idle client',async t=>{
  if(process.env.OPENAI_BASE_URL)return t.skip('custom provider');
  const f=fixture();
  try{
    await f.ask('first');
    f.model('different');
    await assert.rejects(f.ask('pending'),{code:'CODEX_MODEL_UNAVAILABLE',acceptance:'rejected'});
    assert.equal(f.turns.length,1);assert.ok(f.clients[0].closed);
  }finally{await f.service.close()}
});

test('a bounded pool drops the oldest idle entry, then expires and cleans up the last one',async()=>{
  const pool=createCodexConversations({idleMs:35,capacity:1});
  const entries=[];
  try {
    for(const key of ['a','b']){
      const entry=await pool.acquire({key,original:{binary:process.execPath},projectId:'p',cwd:await mkdtemp(join(tmpdir(),'qd-pool-')),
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
