import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';
import {createSystemAssistant} from './system-assistance.mjs';

const idea=(requestId,channel='travel-ideas')=>({
  requestId,connectionId:'current',tool:'codex',kind:'note-question',agentRelay:true,
  noteThread:{noteId:'trip',selectionSession:true,channel},projectId:'personal-knowledge',
  prompt:'打开山顶花园，沿小径赏花',timeoutMs:5000,
});

function fixture({pause,failFirst=false}={}){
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
          if(method==='config/read')return {config:{}};
          if(method==='account/read'){
            options.onNotification('account/updated',{authMode:'chatgpt'});
            if(pause){pause.started.resolve();await pause.ready.promise}
            return {account:{type:'chatgpt'}};
          }
          if(method==='model/list')return {data:[{model:'chosen'},{model:'next'}]};
          if(method==='thread/start'){
            if(failFirst&&id==='empty-0')throw Error('unavailable');
            return {thread:{id},model:params.model};
          }
          if(method==='turn/start'){
            options.onNotification('item/agentMessage/delta',{threadId:id,itemId:'one',delta:'首选'});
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
  const f=fixture({pause});
  try{
    const prepared=f.prepareTravelIdeas('current');
    await pause.started.promise;
    const sending=f.assist(idea('pasted'));
    assert.equal(f.turns().length,0);
    pause.ready.resolve();
    await prepared;
    assert.equal((await sending).sourceSessionId,'empty-0');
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
