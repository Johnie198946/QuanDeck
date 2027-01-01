import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readdir,rm,stat,writeFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createSystemAssistant} from './system-assistance.mjs';
import {createNativeConversations} from './native-conversations.mjs';
import {configuredAnalysisConnection,configuredRelayConnection,isAnalysisReceipt} from '../../desktop/app/assistant-protocol.mjs';
import {composeStudio} from '../../desktop/app/travel-studio.mjs';

function input(tool='hermes',extra={}) {
  return {requestId:randomUUID(),projectId:'personal-knowledge',kind:'note-question',tool,connectionId:tool,
    noteThread:{noteId:'first',selectionSession:true,channel:'travel-dialogue',dialogueScope:'a'},
    timeoutMs:30000,agentRelay:true,reportSentPrompt:true,prompt:'想去旅行',...extra};
}

async function fixture(t,tool='hermes',options={}) {
  const folder=await mkdtemp(path.join(tmpdir(),'qd-user-relay-'));
  const row={tool,binary:process.execPath,projectPath:folder,connectionId:tool,
    ...tool==='workbuddy'&&{protocol:'workbuddy-stream'}};
  const clients=[],calls=[],bindings=[];
  let current=row,gate;
  const initializeRuntime=async(connection,callbacks)=>{
    const id='session-'+clients.length;
    const request=(method,params)=>callbacks.onRequest({method,id:'permission',params});
    const emit=(method,params)=>callbacks.onNotification(method,params);
    const rpc={
      dir:connection.projectPath,closed:false,canLoadSession:true,emit,request,mode:callbacks.approvalMode,
      close:async function(){if(!this.closed){this.closed=true;callbacks.onExit?.(Error('closed'))}},
      notify(method){calls.push(method)},
      reply(id,result){rpc.response=result},reject(){rpc.rejected=true},
      async call(method,params){
        calls.push(method);
        if(method==='session/new'||method==='session/load'){
          if(gate)await gate.promise;
          if(options.failure)throw options.failure;
          if(this.closed)throw Error('closed');
          if(params.sessionId)emit('session/update',{sessionId:params.sessionId,
            update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'history'}}});
          return {sessionId:params.sessionId||id,models:{currentModelId:'from-source'}};
        }
        if(method==='session/resume')return {};
        assert.equal(method,'session/prompt');
        const {sessionId}=params;
        if(options.prompt)return options.prompt({emit,request,rpc,sessionId,params});
        const chunk=(text,sessionUpdate='agent_message_chunk',target=sessionId)=>emit('session/update',
          {sessionId:target,update:{sessionUpdate,content:{type:'text',text}}});
        chunk('private','agent_thought_chunk');
        chunk('other','agent_message_chunk','different-session');
        chunk('想看');chunk('什么？');chunk('想看什么？');
        return {stopReason:'end_turn',usage:{totalTokens:10}};
      }
    };
    clients.push(rpc);
    callbacks.onClient?.(rpc);
    return rpc;
  };
  const config={getConnection:()=>current,initializeRuntime,modelConfigDirectory:path.join(folder,'models'),
    getAgentApprovalMode:options.getMode ?? (()=> 'manual'),saveNoteThreads:list=>bindings.push(list)};
  const assistant=createSystemAssistant(config);
  t.after(async()=>{await assistant.close();await rm(folder,{recursive:true,force:true})});
  return {assistant,clients,calls,bindings,row,config,
    replace:()=>{current={...row}},hold:()=>gate=Promise.withResolvers()};
}

test('changing approval discards prepared and idle processes and blocks a stale in-flight launch',async t=>{
  let mode='manual';
  const {assistant,clients,calls,hold}=await fixture(t,'antigravity',{getMode:()=>mode});
  await assistant.prepareTravelIdeas('antigravity','dialogue');
  mode='full';
  const first=await assistant.assist(input('antigravity'));
  assert(clients[0].closed);
  assert.equal(clients[1].mode,'full');
  await assistant.prepareTravelIdeas('antigravity','dialogue');
  assert.equal(clients.length,2,'idle preparation never starts with full access');
  mode='manual';
  const next=await assistant.assist(input('antigravity'));
  assert(clients[1].closed);
  assert.equal(clients[2].mode,'manual');
  assert.equal(first.sourceSessionId,next.sourceSessionId);
  mode='full';
  const opening=hold();
  const late=assert.rejects(assistant.assist(input('antigravity')),{code:'SYSTEM_CONNECTION_CHANGED'});
  for(let i=0;i<200 && clients.length<4;i++)await wait(5);
  mode='manual';
  opening.resolve();
  await late;
  assert.equal(clients.length,4);
  assert.equal(calls.filter(call=>call==='session/prompt').length,2);
});

test('Studio accepts user-selected native relays, never a desktop-only WorkBuddy or an automatic analysis',async t=>{
  for(const tool of ['workbuddy','hermes']){
    const {row,assistant}=await fixture(t,tool);
    assert.equal(configuredAnalysisConnection([row],[row]),undefined);
    assert.equal(configuredRelayConnection([row],[row]),row);
    if(tool==='workbuddy')assert.equal(configuredRelayConnection([row],[{...row,protocol:undefined}]),undefined);
    const req=input(tool);
    const reply={...req,toolPolicy:'agent-defaults',contextPolicy:'new-agent-session',sourceSessionId:'a'};
    assert.ok(isAnalysisReceipt(reply,req,reply.contextPolicy));
    assert.equal(isAnalysisReceipt(reply,{...req,agentRelay:false},reply.contextPolicy),false);
    await assert.rejects(assistant.assist({...req,agentRelay:false}),{code:'SYSTEM_ADAPTER_UNSUPPORTED'});
    await assert.rejects(assistant.assist(input(tool,{kind:'task-decision'})),{code:'SYSTEM_ADAPTER_UNSUPPORTED'});
  }
});

test('travel entry sends exactly one original message after an empty preparation, previews public text and reuses a bound ACP session',async t=>{
  const {assistant,clients,calls,bindings,row}=await fixture(t);
  const ask=async(question)=>{
    const events=[];
    let packet;
    const response=await composeStudio({mode:'ideas',dialogue:true,noteId:'first',requestId:randomUUID(),revision:1,question,context:''},{
      trip:true,connection:row,dialogueScope:'a',current:()=>true,signal:new AbortController().signal,readLibrary:()=>({notes:[]}),
      assist:(request,...rest)=>{packet=request;return assistant.assist(request,...rest)},
      progress:e=>events.push(e),
    });
    assert.equal(response.shape.answer,'想看什么？');
    assert.ok(packet.agentRelay&&packet.prompt.startsWith(question));
    assert.ok(events.some(e=>e.text==='想看'));
    assert.equal(events.find(e=>e.source==='dispatching')?.sourceSetup,
      response.stats[0].conversation==='resumed'?'reused':'prepared');
    assert.doesNotMatch(JSON.stringify(events),/history|private|other/);
    return response;
  };
  await Promise.all(['intent','dialogue','dialogue'].map(kind=>assistant.prepareTravelIdeas('hermes',kind)));
  assert.deepEqual(calls,['session/new']);
  assert.equal(bindings.length,0);
  assert.equal((await ask('我过年想去日本')).stats[0].conversation,'new');
  assert.equal((await ask('从上海出发')).stats[0].conversation,'resumed');
  assert.equal(clients.length,1);
  assert.deepEqual(calls,['session/new','session/prompt','session/prompt']);
  assert.equal(bindings.length,2);
  await assistant.close();
  assert.equal(clients[0].closed,true);
  await assert.rejects(stat(clients[0].dir),{code:'ENOENT'});
});

test('typing and sending overlap a single opening session, changes and removal invalidate reuse',async t=>{
  const {assistant,clients,calls,replace,hold}=await fixture(t);
  const opening=hold();
  const init=assistant.prepareTravelIdeas('hermes','dialogue');
  const packet=input();
  const first=assistant.assist(packet);
  assert.equal(assistant.assist(packet),first);
  opening.resolve();
  await init;
  const answer=await first;
  assert.equal(answer.actualTokens,10);
  assert.equal(answer.effectiveModel,'from-source');
  assert.deepEqual(calls,['session/new','session/prompt']);
  replace();
  const cold=await assistant.assist(input());
  assert.equal(clients[0].closed,true);
  assert.equal(cold.sourceSessionId,answer.sourceSessionId);
  assert.equal(cold.output.answer,'想看什么？');
  assert.deepEqual(calls.slice(-2),['session/load','session/prompt']);
  const next=await assistant.assist(input('hermes',{noteThread:{...packet.noteThread,noteId:'second'}}));
  assert.notEqual(next.sourceSessionId,cold.sourceSessionId);
  assert.notEqual(clients[2].dir,clients[1].dir);
  assistant.forgetNote('first');
  assert.equal(clients[1].closed,true);
  assert.equal(clients[2].closed,false);
  await assistant.stopProject('personal-knowledge');
  assert.equal(clients[2].closed,true);
});

test('a cold ACP session distinguishes handshake, session creation and dispatch, preserving repeated tagged deltas',async t=>{
  const {assistant}=await fixture(t,'hermes',{prompt({emit,sessionId}){
    for(const text of ['哈','哈'])emit('session/update',{sessionId,update:{
      sessionUpdate:'agent_message_chunk',messageId:'reply-one',content:{type:'text',text}}});
    return {stopReason:'end_turn'};
  }});
  const stages=[];
  const result=await assistant.assist(input(),e=>stages.push(e.stage));
  assert.deepEqual(stages.slice(0,4),['connecting','opening','opened','dispatching']);
  assert.equal(result.output.answer,'哈哈');
});

test('a live connection replaced during session creation cannot send the pending note',async t=>{
  const {assistant,calls,clients,hold,replace}=await fixture(t);
  const opening=hold();
  const flight=assistant.assist(input());
  while(!calls.length)await wait(3);
  replace();opening.resolve();
  await assert.rejects(flight,e=>e.code==='SYSTEM_CONNECTION_CHANGED'&&e.acceptance==='rejected');
  assert.equal(clients[0].closed,true);
  assert.deepEqual(calls,['session/new']);
});

test('credential maintenance does not reopen a live Hermes process, while removal and model changes do',async t=>{
  const folder=await mkdtemp(path.join(tmpdir(),'qd-synthetic-settings-'));
  const previous=process.env.HERMES_HOME;
  process.env.HERMES_HOME=folder;
  t.after(async()=>{
    if(previous===undefined)delete process.env.HERMES_HOME;
    else process.env.HERMES_HOME=previous;
    await rm(folder,{recursive:true,force:true});
  });
  const auth=path.join(folder,'auth.json');
  await writeFile(auth,'{}');
  const {assistant,clients,calls}=await fixture(t);
  await assistant.prepareTravelIdeas('hermes','dialogue');
  await writeFile(auth,'{"synthetic":true}');
  const first=await assistant.assist(input());
  await writeFile(auth,'{}');
  const second=await assistant.assist(input());
  assert.equal(first.sourceSessionId,second.sourceSessionId);
  assert.deepEqual(calls,['session/new','session/prompt','session/prompt']);
  await writeFile(path.join(folder,'config.yaml'),'model: offline');
  await assistant.assist(input());
  assert.equal(clients.length,2);
  assert.equal(clients[0].closed,true);
  await unlink(auth);
  await assistant.assist(input());
  assert.equal(clients.length,3);
  assert.equal(clients[1].closed,true);
  await assistant.prepareTravelIdeas('hermes','dialogue');
  await writeFile(path.join(folder,'config.yaml'),'model: different');
  const next=input();
  next.noteThread.noteId='new-note';
  await assistant.assist(next);
  assert.equal(clients.length,5);
  assert.equal(clients[3].closed,true);
  assert.deepEqual(calls.slice(-3),['session/new','session/new','session/prompt']);
});

test('an unclaimed input expires without a model call, settles outstanding shutdown and releases its scratch folder',async t=>{
  const {clients,config,calls}=await fixture(t);
  // The deadline starts before the real filesystem checks. Exercise both
  // orderings without relying on the host completing those reads in 60 ms.
  t.mock.timers.enable({apis:['setTimeout']});
  const cache=createNativeConversations({...config,prepareMs:60});
  t.after(()=>cache.close());
  const pending=cache.prepare('hermes');
  t.mock.timers.tick(60);
  await pending;
  assert.equal(clients.length,0);
  assert.deepEqual(calls,[]);
  await cache.prepare('hermes');
  assert.equal(clients.length,1);
  t.mock.timers.tick(59);
  assert.equal(clients[0].closed,false);
  t.mock.timers.tick(1);
  assert.equal(clients[0].closed,true);
  await cache.close();
  assert.deepEqual(calls,['session/new']);
  await assert.rejects(stat(clients[0].dir),{code:'ENOENT'});
  assert.deepEqual(await readdir(path.dirname(config.modelConfigDirectory)),[]);
});

test('abort during a claimed preparation never sends the draft and closes the owned process',async t=>{
  const {assistant,clients,hold,calls}=await fixture(t);
  const opening=hold();
  const signal=new AbortController();
  const waiting=assistant.prepareTravelIdeas('hermes','dialogue');
  while(!calls.length)await wait(2);
  const task=assistant.assist(input(),undefined,{signal:signal.signal});
  signal.abort(Error('cancelled'));
  opening.resolve();
  await assert.rejects(task,/cancelled/);
  await waiting;
  await assistant.close();
  assert.equal(clients[0].closed,true);
  assert.deepEqual(calls,['session/new']);
});

test('a joined preparation failure does not silently launch a second preflight or send any message',async t=>{
  const {assistant,calls,hold,clients}=await fixture(t,'hermes',{failure:Error('Agent 连接准备超时（session/new）')});
  const gate=hold();
  const preparing=assistant.prepareTravelIdeas('hermes','dialogue');
  const request=assistant.assist(input());
  gate.resolve();
  await assert.rejects(request,e=>e.code==='HERMES_SESSION_UNAVAILABLE'&&e.acceptance==='rejected'&&e.notSent);
  await preparing;
  assert.equal(clients.length,1);
  assert.deepEqual(calls,['session/new']);
  assert.equal(clients[0].closed,true);
  await assert.rejects(stat(clients[0].dir),{code:'ENOENT'});
});

test('an ACP prompt can only forward its own one-time approval and preserves the original source option',async t=>{
  const allowed=Promise.withResolvers();
  const {assistant}=await fixture(t,'hermes',{async prompt({request,rpc,sessionId,emit}){
    rpc.reply=(id,result)=>allowed.resolve(result);
    request('session/request_permission',{sessionId,toolCall:{title:'read'},
      options:[{kind:'allow_once',optionId:'allow_once'},{kind:'allow_always',optionId:'unknown'}]});
    const result=await allowed.promise;
    assert.equal(result.outcome.optionId,'allow_once');
    emit('session/update',{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ok'}}});
    return {stopReason:'end_turn'};
  }});
  let decisions=0;
  await assistant.assist(input(),undefined,{askAgentPermission:async info=>{
    decisions++;
    assert.deepEqual(info.choices.map(x=>x.scope),['once','cancel']);
    return 0;
  }});
  assert.equal(decisions,1);
});

test('DSH streams only current public text before the terminal message, drops replay and does not count previews as completion',async t=>{
  const preview=Promise.withResolvers(),finish=Promise.withResolvers();
  const {assistant,calls}=await fixture(t,'dsh',{async prompt({emit,sessionId}){
    const frame=(type,data,seq,target=sessionId)=>emit('session.event',{sessionId:target,event:{type,seq,data:{turn:1,step:1,...data}}});
    const delta=(type,text,seq,turn=1)=>frame('assistant/chunk',{turn,chunk:{type,index:0,text}},seq);
    frame('turn/start',{},1);
    delta('reasoning-delta','private',2);
    delta('text-delta','foreign',3,2);
    delta('text-delta','首段',4);
    delta('text-delta','首段',4);
    delta('text-delta','追问',5);
    void finish.promise.then(()=>{
      frame('assistant/message',{message:{id:'one',content:[{type:'text',text:'首段追问？'}]},usage:{totalTokens:7}},6);
      frame('turn/end',{reason:{kind:'completed'}},7);
    });
    return {messageId:'one'};
  }});
  await assistant.prepareTravelIdeas('dsh','dialogue');
  const messages=[];
  const answer=assistant.assist(input('dsh'),e=>{if(e.text){messages.push(e.text);preview.resolve(e.text)}});
  assert.equal(await preview.promise,'首段');
  finish.resolve();
  const result=await answer;
  assert.deepEqual(calls,['session/prompt']);
  assert.equal(result.output.answer,'首段追问？');
  assert.equal(result.actualTokens,7);
  assert.doesNotMatch(messages.join(' '),/private|foreign|首段首段/);
});

test('DSH reports source authentication failure immediately without echoing its diagnostic or resending',async t=>{
  const {assistant,calls}=await fixture(t,'dsh',{async prompt({emit,sessionId}){
    emit('session.event',{sessionId,event:{type:'turn/end',data:{reason:{kind:'error',error:{message:'API key not configured. PRIVATE_DETAIL'}}}}});
    return {messageId:'one'};
  }});
  await assert.rejects(assistant.assist(input('dsh')),e=>e.incident==='login'&&/身份验证/.test(e.message)&&!e.message.includes('PRIVATE_DETAIL'));
  assert.deepEqual(calls,['session/prompt']);
});
